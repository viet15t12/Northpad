//! Google OAuth 2.0 + PKCE loopback authentication and OS Keyring refresh token storage.

use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use base64::Engine;
use rand::RngCore;
use serde::Deserialize;
use sha2::{Digest, Sha256};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpListener;
use tokio::sync::oneshot;

use crate::error::{AppError, AppResult};
use crate::sync::{
    GoogleAccountInfo, GoogleOAuthConfig, GOOGLE_DRIVE_APPDATA_SCOPE, GOOGLE_OAUTH_SCOPES,
};

const KEYRING_SERVICE: &str = "com.esach.app";
const KEYRING_USERNAME: &str = "google_drive_refresh_token";
const DEFAULT_USERINFO_URL: &str = "https://openidconnect.googleapis.com/v1/userinfo";
const DEFAULT_REVOKE_URL: &str = "https://oauth2.googleapis.com/revoke";
const OAUTH_TIMEOUT_SECS: u64 = 180;

pub trait TokenStore: Send + Sync {
    fn get_refresh_token(&self) -> AppResult<Option<String>>;
    fn set_refresh_token(&self, token: &str) -> AppResult<()>;
    fn delete_refresh_token(&self) -> AppResult<()>;
}

pub struct KeyringTokenStore;

impl KeyringTokenStore {
    fn entry() -> AppResult<keyring::Entry> {
        keyring::Entry::new(KEYRING_SERVICE, KEYRING_USERNAME).map_err(|e| {
            AppError::Auth(format!(
                "Không thể khởi tạo OS Keyring ({e}). Trên Linux, hãy đảm bảo dịch vụ Secret Service (gnome-keyring hoặc kwallet) đang chạy."
            ))
        })
    }
}

impl TokenStore for KeyringTokenStore {
    fn get_refresh_token(&self) -> AppResult<Option<String>> {
        let entry = Self::entry()?;
        match entry.get_password() {
            Ok(pw) if !pw.trim().is_empty() => Ok(Some(pw)),
            Ok(_) => Ok(None),
            Err(keyring::Error::NoEntry) => Ok(None),
            Err(e) => Err(AppError::Auth(format!(
                "Không thể đọc token từ OS Keyring ({e}). Trên Linux, hãy kiểm tra gnome-keyring hoặc kwallet đang hoạt động."
            ))),
        }
    }

    fn set_refresh_token(&self, token: &str) -> AppResult<()> {
        let entry = Self::entry()?;
        entry.set_password(token).map_err(|e| {
            AppError::Auth(format!(
                "Không thể lưu refresh token vào OS Keyring ({e}). Trên Linux, hãy đảm bảo gnome-keyring hoặc kwallet đang chạy và đã mở khoá."
            ))
        })
    }

    fn delete_refresh_token(&self) -> AppResult<()> {
        let entry = Self::entry()?;
        match entry.delete_credential() {
            Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
            Err(e) => Err(AppError::Auth(format!(
                "Không thể xoá token khỏi OS Keyring ({e})."
            ))),
        }
    }
}

#[derive(Debug, Clone)]
struct CachedAccessToken {
    token: String,
    expires_at: Instant,
}

pub struct OAuthManager {
    token_store: Arc<dyn TokenStore>,
    http: reqwest::Client,
    access_token: Mutex<Option<CachedAccessToken>>,
    needs_reauth: AtomicBool,
    active_cancel: Mutex<Option<oneshot::Sender<()>>>,
    userinfo_url: String,
    revoke_url: String,
}

impl OAuthManager {
    pub fn new(token_store: Arc<dyn TokenStore>) -> Self {
        Self::with_endpoints(
            token_store,
            DEFAULT_USERINFO_URL.to_string(),
            DEFAULT_REVOKE_URL.to_string(),
        )
    }

    pub fn with_endpoints(
        token_store: Arc<dyn TokenStore>,
        userinfo_url: String,
        revoke_url: String,
    ) -> Self {
        let http = reqwest::Client::builder()
            .timeout(Duration::from_secs(30))
            .build()
            .unwrap_or_else(|_| reqwest::Client::new());
        Self {
            token_store,
            http,
            access_token: Mutex::new(None),
            needs_reauth: AtomicBool::new(false),
            active_cancel: Mutex::new(None),
            userinfo_url,
            revoke_url,
        }
    }

    pub fn needs_reauth(&self) -> bool {
        self.needs_reauth.load(Ordering::SeqCst)
    }

    pub fn mark_needs_reauth(&self) {
        let _ = self.token_store.delete_refresh_token();
        if let Ok(mut guard) = self.access_token.lock() {
            *guard = None;
        }
        self.needs_reauth.store(true, Ordering::SeqCst);
    }

    pub fn has_refresh_token(&self) -> AppResult<bool> {
        Ok(self.token_store.get_refresh_token()?.is_some())
    }

    pub fn cancel_sign_in(&self) {
        if let Ok(mut guard) = self.active_cancel.lock() {
            if let Some(tx) = guard.take() {
                let _ = tx.send(());
            }
        }
    }

    pub async fn sign_in(
        &self,
        cfg: &GoogleOAuthConfig,
        open_browser: impl FnOnce(&str) -> AppResult<()>,
    ) -> AppResult<GoogleAccountInfo> {
        self.cancel_sign_in();

        let (verifier, challenge) = generate_pkce();
        let state = generate_random_token(24);

        let listener = TcpListener::bind("127.0.0.1:0")
            .await
            .map_err(|e| AppError::Auth(format!("Không mở được cổng loopback OAuth: {e}")))?;
        let port = listener
            .local_addr()
            .map_err(|e| AppError::Auth(format!("Không đọc được cổng loopback: {e}")))?
            .port();
        let redirect_uri = format!("http://127.0.0.1:{port}");

        let auth_url = build_auth_url(cfg, &redirect_uri, &challenge, &state)?;

        let (cancel_tx, mut cancel_rx) = oneshot::channel::<()>();
        if let Ok(mut guard) = self.active_cancel.lock() {
            *guard = Some(cancel_tx);
        }

        if let Err(e) = open_browser(&auth_url) {
            self.cancel_sign_in();
            return Err(e);
        }

        let deadline = tokio::time::Instant::now() + Duration::from_secs(OAUTH_TIMEOUT_SECS);
        let code = loop {
            let remaining = deadline.saturating_duration_since(tokio::time::Instant::now());
            if remaining.is_zero() {
                self.clear_cancel();
                return Err(AppError::Auth(
                    "Hết thời gian chờ đăng nhập Google (3 phút). Vui lòng thử lại.".to_string(),
                ));
            }

            let accept_res = tokio::select! {
                _ = &mut cancel_rx => {
                    self.clear_cancel();
                    return Err(AppError::Auth("Đã huỷ quá trình đăng nhập Google.".to_string()));
                }
                _ = tokio::time::sleep(remaining) => {
                    self.clear_cancel();
                    return Err(AppError::Auth(
                        "Hết thời gian chờ đăng nhập Google (3 phút). Vui lòng thử lại.".to_string(),
                    ));
                }
                res = listener.accept() => res,
            };

            let (mut stream, _) = match accept_res {
                Ok(pair) => pair,
                Err(e) => {
                    self.clear_cancel();
                    return Err(AppError::Auth(format!("Lỗi kết nối loopback OAuth: {e}")));
                }
            };

            let mut buf = vec![0u8; 8192];
            let n = match stream.read(&mut buf).await {
                Ok(n) if n > 0 => n,
                _ => continue,
            };
            let req_text = String::from_utf8_lossy(&buf[..n]);
            let Some(request_line) = req_text.lines().next() else {
                continue;
            };
            let mut parts = request_line.split_whitespace();
            let method = parts.next().unwrap_or("");
            let target = parts.next().unwrap_or("/");
            if method != "GET" || target.starts_with("/favicon.ico") {
                let _ = write_html_response(&mut stream, 404, "Not Found", "Not Found").await;
                continue;
            }

            let parsed_url = match url::Url::parse(&format!("http://127.0.0.1{target}")) {
                Ok(u) => u,
                Err(_) => {
                    let _ = write_html_response(
                        &mut stream,
                        400,
                        "Bad Request",
                        "Yêu cầu không hợp lệ.",
                    )
                    .await;
                    continue;
                }
            };

            let query: HashMap<String, String> = parsed_url.query_pairs().into_owned().collect();

            if let Some(oauth_err) = query.get("error") {
                let _ = write_html_response(
                    &mut stream,
                    200,
                    "OK",
                    "<h3>Đăng nhập bị huỷ</h3><p>Bạn có thể đóng tab này và quay lại Northpad.</p>",
                )
                .await;
                self.clear_cancel();
                return Err(AppError::Auth(format!(
                    "Google từ chối đăng nhập: {oauth_err}"
                )));
            }

            let received_state = query.get("state").map(|s| s.as_str()).unwrap_or("");
            if received_state != state {
                let _ = write_html_response(
                    &mut stream,
                    400,
                    "Bad Request",
                    "<h3>Trạng thái bảo mật (state) không khớp</h3>",
                )
                .await;
                continue;
            }

            if let Some(code) = query.get("code").filter(|c| !c.is_empty()) {
                let _ = write_html_response(
                    &mut stream,
                    200,
                    "OK",
                    "<h3>Đăng nhập thành công!</h3><p>Bạn có thể đóng tab này và quay lại Northpad.</p>",
                )
                .await;
                break code.clone();
            }

            let _ = write_html_response(
                &mut stream,
                400,
                "Bad Request",
                "<h3>Thiếu mã xác thực (code)</h3>",
            )
            .await;
        };

        self.clear_cancel();

        // Exchange authorization code for tokens
        let form = [
            ("code", code.as_str()),
            ("client_id", cfg.client_id.as_str()),
            ("client_secret", cfg.client_secret.as_str()),
            ("redirect_uri", redirect_uri.as_str()),
            ("grant_type", "authorization_code"),
            ("code_verifier", verifier.as_str()),
        ];

        let resp = self
            .http
            .post(&cfg.token_uri)
            .form(&form)
            .send()
            .await
            .map_err(|e| AppError::Network(format!("Không thể kết nối tới Google OAuth: {e}")))?;

        let status = resp.status();
        let body_text = resp
            .text()
            .await
            .map_err(|e| AppError::Network(format!("Đọc phản hồi OAuth lỗi: {e}")))?;

        if !status.is_success() {
            return Err(AppError::Auth(format!(
                "Đổi mã OAuth thất bại ({status}): {body_text}"
            )));
        }

        let token_resp: TokenResponse = serde_json::from_str(&body_text)
            .map_err(|e| AppError::Auth(format!("Phản hồi token Google không hợp lệ: {e}")))?;

        if let Some(ref granted) = token_resp.scope {
            let has_drive_scope = granted
                .split_whitespace()
                .any(|s| s == GOOGLE_DRIVE_APPDATA_SCOPE);
            if !has_drive_scope {
                return Err(AppError::Auth(
                    "Bạn chưa cấp quyền Google Drive (drive.appdata) trên màn hình đồng ý của Google. Vui lòng đăng nhập lại và tick chọn ô quyền truy cập Google Drive."
                        .to_string(),
                ));
            }
        }

        let refresh_token = token_resp.refresh_token.ok_or_else(|| {
            AppError::Auth(
                "Google không trả về refresh_token. Hãy thử thu hồi quyền ứng dụng trên Google Account rồi đăng nhập lại."
                    .to_string(),
            )
        })?;

        self.token_store.set_refresh_token(&refresh_token)?;
        self.store_access_token(&token_resp.access_token, token_resp.expires_in.unwrap_or(3600));
        self.needs_reauth.store(false, Ordering::SeqCst);

        let account = self.fetch_userinfo(&token_resp.access_token).await?;
        Ok(account)
    }

    pub async fn get_valid_access_token(&self, cfg: &GoogleOAuthConfig) -> AppResult<String> {
        if let Ok(guard) = self.access_token.lock() {
            if let Some(ref cached) = *guard {
                if Instant::now() + Duration::from_secs(60) < cached.expires_at {
                    return Ok(cached.token.clone());
                }
            }
        }

        let refresh_token = self.token_store.get_refresh_token()?.ok_or_else(|| {
            if self.needs_reauth() {
                AppError::NeedsReauth(
                    "Phiên đăng nhập Google đã hết hạn hoặc bị thu hồi. Vui lòng đăng nhập lại."
                        .to_string(),
                )
            } else {
                AppError::Auth("Chưa đăng nhập tài khoản Google.".to_string())
            }
        })?;

        let form = [
            ("client_id", cfg.client_id.as_str()),
            ("client_secret", cfg.client_secret.as_str()),
            ("refresh_token", refresh_token.as_str()),
            ("grant_type", "refresh_token"),
        ];

        let resp = self
            .http
            .post(&cfg.token_uri)
            .form(&form)
            .send()
            .await
            .map_err(|e| AppError::Network(format!("Không thể làm mới token Google: {e}")))?;

        let status = resp.status();
        let body_text = resp
            .text()
            .await
            .map_err(|e| AppError::Network(format!("Đọc phản hồi làm mới token lỗi: {e}")))?;

        if !status.is_success() {
            let err_code = serde_json::from_str::<OAuthErrorBody>(&body_text)
                .ok()
                .and_then(|b| b.error);
            if err_code.as_deref() == Some("invalid_grant") {
                let _ = self.token_store.delete_refresh_token();
                if let Ok(mut guard) = self.access_token.lock() {
                    *guard = None;
                }
                self.needs_reauth.store(true, Ordering::SeqCst);
                return Err(AppError::NeedsReauth(
                    "Phiên đăng nhập Google đã hết hạn hoặc bị thu hồi (invalid_grant). Vui lòng đăng nhập lại."
                        .to_string(),
                ));
            }
            return Err(AppError::Auth(format!(
                "Làm mới token Google thất bại ({status}): {body_text}"
            )));
        }

        let token_resp: TokenResponse = serde_json::from_str(&body_text)
            .map_err(|e| AppError::Auth(format!("Phản hồi refresh token không hợp lệ: {e}")))?;

        if let Some(new_rt) = token_resp.refresh_token.as_deref() {
            if !new_rt.is_empty() {
                let _ = self.token_store.set_refresh_token(new_rt);
            }
        }
        self.store_access_token(&token_resp.access_token, token_resp.expires_in.unwrap_or(3600));
        self.needs_reauth.store(false, Ordering::SeqCst);
        Ok(token_resp.access_token)
    }

    pub async fn sign_out(&self, _cfg: &GoogleOAuthConfig) -> AppResult<()> {
        self.cancel_sign_in();
        if let Ok(Some(rt)) = self.token_store.get_refresh_token() {
            let _ = self
                .http
                .post(&self.revoke_url)
                .form(&[("token", rt.as_str())])
                .send()
                .await;
        }
        self.token_store.delete_refresh_token()?;
        if let Ok(mut guard) = self.access_token.lock() {
            *guard = None;
        }
        self.needs_reauth.store(false, Ordering::SeqCst);
        Ok(())
    }

    async fn fetch_userinfo(&self, access_token: &str) -> AppResult<GoogleAccountInfo> {
        let resp = self
            .http
            .get(&self.userinfo_url)
            .bearer_auth(access_token)
            .send()
            .await
            .map_err(|e| AppError::Network(format!("Không lấy được thông tin tài khoản Google: {e}")))?;
        let status = resp.status();
        let text = resp
            .text()
            .await
            .map_err(|e| AppError::Network(format!("Đọc thông tin tài khoản Google lỗi: {e}")))?;
        if !status.is_success() {
            return Err(AppError::Auth(format!(
                "Lấy thông tin tài khoản Google thất bại ({status}): {text}"
            )));
        }
        let parsed: UserinfoResponse = serde_json::from_str(&text)
            .map_err(|e| AppError::Auth(format!("Dữ liệu tài khoản Google không hợp lệ: {e}")))?;
        Ok(GoogleAccountInfo {
            email: parsed.email,
            name: parsed.name,
            picture: parsed.picture,
        })
    }

    fn store_access_token(&self, token: &str, expires_in_secs: u64) {
        if let Ok(mut guard) = self.access_token.lock() {
            *guard = Some(CachedAccessToken {
                token: token.to_string(),
                expires_at: Instant::now() + Duration::from_secs(expires_in_secs),
            });
        }
    }

    fn clear_cancel(&self) {
        if let Ok(mut guard) = self.active_cancel.lock() {
            *guard = None;
        }
    }
}

#[derive(Debug, Deserialize)]
struct TokenResponse {
    access_token: String,
    expires_in: Option<u64>,
    refresh_token: Option<String>,
    scope: Option<String>,
}

#[derive(Debug, Deserialize)]
struct OAuthErrorBody {
    error: Option<String>,
}

#[derive(Debug, Deserialize)]
struct UserinfoResponse {
    email: String,
    name: Option<String>,
    picture: Option<String>,
}

pub fn generate_pkce() -> (String, String) {
    let verifier = generate_random_token(48);
    let challenge = compute_pkce_challenge(&verifier);
    (verifier, challenge)
}

pub fn compute_pkce_challenge(verifier: &str) -> String {
    let digest = Sha256::digest(verifier.as_bytes());
    URL_SAFE_NO_PAD.encode(digest)
}

fn generate_random_token(num_bytes: usize) -> String {
    let mut bytes = vec![0u8; num_bytes];
    rand::thread_rng().fill_bytes(&mut bytes);
    URL_SAFE_NO_PAD.encode(bytes)
}

fn build_auth_url(
    cfg: &GoogleOAuthConfig,
    redirect_uri: &str,
    code_challenge: &str,
    state: &str,
) -> AppResult<String> {
    let mut url = url::Url::parse(&cfg.auth_uri)
        .map_err(|e| AppError::InvalidInput(format!("auth_uri không hợp lệ: {e}")))?;
    url.query_pairs_mut()
        .append_pair("client_id", &cfg.client_id)
        .append_pair("redirect_uri", redirect_uri)
        .append_pair("response_type", "code")
        .append_pair("scope", GOOGLE_OAUTH_SCOPES)
        .append_pair("code_challenge", code_challenge)
        .append_pair("code_challenge_method", "S256")
        .append_pair("state", state)
        .append_pair("access_type", "offline")
        .append_pair("prompt", "consent");
    Ok(url.to_string())
}

async fn write_html_response(
    stream: &mut tokio::net::TcpStream,
    status: u16,
    reason: &str,
    body_inner: &str,
) -> std::io::Result<()> {
    let html = format!(
        "<!doctype html><html lang=\"vi\"><head><meta charset=\"utf-8\"><title>Northpad — Google OAuth</title><style>body{{font-family:system-ui,sans-serif;max-width:480px;margin:80px auto;padding:24px;text-align:center;color:#111}}</style></head><body>{body_inner}</body></html>"
    );
    let resp = format!(
        "HTTP/1.1 {status} {reason}\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
        html.len(),
        html
    );
    stream.write_all(resp.as_bytes()).await
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::{Arc, Mutex};
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    use tokio::net::TcpListener;

    #[derive(Default)]
    struct InMemoryTokenStore {
        token: Mutex<Option<String>>,
    }

    impl TokenStore for InMemoryTokenStore {
        fn get_refresh_token(&self) -> AppResult<Option<String>> {
            Ok(self.token.lock().unwrap().clone())
        }
        fn set_refresh_token(&self, token: &str) -> AppResult<()> {
            *self.token.lock().unwrap() = Some(token.to_string());
            Ok(())
        }
        fn delete_refresh_token(&self) -> AppResult<()> {
            *self.token.lock().unwrap() = None;
            Ok(())
        }
    }

    #[test]
    fn pkce_challenge_is_valid_s256_base64url() {
        let (verifier, challenge) = generate_pkce();
        assert!(verifier.len() >= 43);
        assert!(!challenge.contains('='));
        assert!(!challenge.contains('+'));
        assert!(!challenge.contains('/'));
        assert_eq!(challenge, compute_pkce_challenge(&verifier));
    }

    #[tokio::test]
    async fn sign_in_loopback_exchanges_code_and_rejects_bad_state() {
        let mock_listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let mock_addr = mock_listener.local_addr().unwrap();

        let server = tokio::spawn(async move {
            for _ in 0..2 {
                let (mut sock, _) = mock_listener.accept().await.unwrap();
                let mut buf = vec![0u8; 4096];
                let n = sock.read(&mut buf).await.unwrap();
                let req = String::from_utf8_lossy(&buf[..n]);
                let body = if req.starts_with("POST /token") {
                    r#"{"access_token":"at_123","expires_in":3600,"refresh_token":"rt_secret","token_type":"Bearer"}"#
                } else {
                    r#"{"email":"user@example.com","name":"Test User","picture":"https://example.com/p.png"}"#
                };
                let resp = format!(
                    "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\n\r\n{}",
                    body.len(),
                    body
                );
                sock.write_all(resp.as_bytes()).await.unwrap();
            }
        });

        let store = Arc::new(InMemoryTokenStore::default());
        let mgr = OAuthManager::with_endpoints(
            store.clone(),
            format!("http://{mock_addr}/userinfo"),
            format!("http://{mock_addr}/revoke"),
        );
        let cfg = GoogleOAuthConfig {
            client_id: "cid".into(),
            client_secret: "csec".into(),
            auth_uri: "https://accounts.google.com/o/oauth2/auth".into(),
            token_uri: format!("http://{mock_addr}/token"),
        };

        let account = mgr
            .sign_in(&cfg, |auth_url| {
                let parsed = url::Url::parse(auth_url).unwrap();
                let params: std::collections::HashMap<_, _> =
                    parsed.query_pairs().into_owned().collect();
                let redirect_uri = params.get("redirect_uri").unwrap().clone();
                let state = params.get("state").unwrap().clone();
                tokio::spawn(async move {
                    let client = reqwest::Client::new();
                    let bad = client
                        .get(format!("{redirect_uri}?code=abc&state=WRONG"))
                        .send()
                        .await
                        .unwrap();
                    assert_eq!(bad.status(), 400);
                    let ok = client
                        .get(format!("{redirect_uri}?code=good_code&state={state}"))
                        .send()
                        .await
                        .unwrap();
                    assert_eq!(ok.status(), 200);
                });
                Ok(())
            })
            .await
            .unwrap();

        server.await.unwrap();
        assert_eq!(account.email, "user@example.com");
        assert_eq!(store.get_refresh_token().unwrap().as_deref(), Some("rt_secret"));
        assert!(!mgr.needs_reauth());
    }

    #[tokio::test]
    async fn refresh_token_invalid_grant_clears_keyring_and_sets_needs_reauth() {
        let mock_listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let mock_addr = mock_listener.local_addr().unwrap();

        let server = tokio::spawn(async move {
            let (mut sock, _) = mock_listener.accept().await.unwrap();
            let mut buf = vec![0u8; 4096];
            let _ = sock.read(&mut buf).await.unwrap();
            let body = r#"{"error":"invalid_grant","error_description":"Token has been expired or revoked."}"#;
            let resp = format!(
                "HTTP/1.1 400 Bad Request\r\nContent-Type: application/json\r\nContent-Length: {}\r\n\r\n{}",
                body.len(),
                body
            );
            sock.write_all(resp.as_bytes()).await.unwrap();
        });

        let store = Arc::new(InMemoryTokenStore::default());
        store.set_refresh_token("expired_rt").unwrap();
        let mgr = OAuthManager::with_endpoints(
            store.clone(),
            format!("http://{mock_addr}/userinfo"),
            format!("http://{mock_addr}/revoke"),
        );
        let cfg = GoogleOAuthConfig {
            client_id: "cid".into(),
            client_secret: "csec".into(),
            auth_uri: "https://accounts.google.com/o/oauth2/auth".into(),
            token_uri: format!("http://{mock_addr}/token"),
        };

        let err = mgr.get_valid_access_token(&cfg).await.unwrap_err();
        server.await.unwrap();
        assert!(matches!(err, AppError::NeedsReauth(_)));
        assert!(mgr.needs_reauth());
        assert_eq!(store.get_refresh_token().unwrap(), None);
    }

    #[tokio::test]
    async fn sign_in_rejects_token_missing_drive_appdata_scope() {
        let mock_listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let mock_addr = mock_listener.local_addr().unwrap();

        let server = tokio::spawn(async move {
            let (mut sock, _) = mock_listener.accept().await.unwrap();
            let mut buf = vec![0u8; 4096];
            let _ = sock.read(&mut buf).await.unwrap();
            let body = r#"{"access_token":"at_no_drive","expires_in":3600,"refresh_token":"rt_no_drive","scope":"openid https://www.googleapis.com/auth/userinfo.email"}"#;
            let resp = format!(
                "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\n\r\n{}",
                body.len(),
                body
            );
            sock.write_all(resp.as_bytes()).await.unwrap();
        });

        let store = Arc::new(InMemoryTokenStore::default());
        let mgr = OAuthManager::with_endpoints(
            store.clone(),
            format!("http://{mock_addr}/userinfo"),
            format!("http://{mock_addr}/revoke"),
        );
        let cfg = GoogleOAuthConfig {
            client_id: "cid".into(),
            client_secret: "csec".into(),
            auth_uri: "https://accounts.google.com/o/oauth2/auth".into(),
            token_uri: format!("http://{mock_addr}/token"),
        };

        let err = mgr
            .sign_in(&cfg, |auth_url| {
                let parsed = url::Url::parse(auth_url).unwrap();
                let params: std::collections::HashMap<_, _> =
                    parsed.query_pairs().into_owned().collect();
                let redirect_uri = params.get("redirect_uri").unwrap().clone();
                let state = params.get("state").unwrap().clone();
                tokio::spawn(async move {
                    let client = reqwest::Client::new();
                    let _ = client
                        .get(format!("{redirect_uri}?code=good_code&state={state}"))
                        .send()
                        .await;
                });
                Ok(())
            })
            .await
            .unwrap_err();

        server.await.unwrap();
        assert!(matches!(err, AppError::Auth(_)));
        assert_eq!(store.get_refresh_token().unwrap(), None);
    }
}
