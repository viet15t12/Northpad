//! Extensible text translation subsystem with `TranslationProvider` trait & registry.

pub mod google_free;

use std::collections::HashMap;
use std::future::Future;
use std::pin::Pin;
use std::sync::Arc;

use serde::{Deserialize, Serialize};

use crate::error::{AppError, AppResult};

const MAX_TRANSLATE_CHARS: usize = 5000;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TranslateRequest {
    pub text: String,
    pub source_lang: Option<String>,
    pub target_lang: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct TranslateResult {
    pub translated_text: String,
    pub detected_source_lang: Option<String>,
    pub target_lang: String,
    pub provider: String,
}

pub trait TranslationProvider: Send + Sync {
    fn id(&self) -> &'static str;

    fn translate<'a>(
        &'a self,
        req: &'a TranslateRequest,
    ) -> Pin<Box<dyn Future<Output = AppResult<TranslateResult>> + Send + 'a>>;
}

pub struct TranslationRegistry {
    providers: HashMap<String, Arc<dyn TranslationProvider>>,
    default_provider_id: String,
}

impl TranslationRegistry {
    pub fn new(default_provider_id: impl Into<String>) -> Self {
        Self {
            providers: HashMap::new(),
            default_provider_id: default_provider_id.into(),
        }
    }

    pub fn with_default_providers() -> Self {
        let mut reg = Self::new(google_free::PROVIDER_ID);
        reg.register(Arc::new(google_free::GoogleFreeProvider::new()));
        reg
    }

    pub fn register(&mut self, provider: Arc<dyn TranslationProvider>) {
        self.providers.insert(provider.id().to_string(), provider);
    }

    pub async fn translate(
        &self,
        mut req: TranslateRequest,
        provider_id: Option<&str>,
    ) -> AppResult<TranslateResult> {
        let trimmed = req.text.trim();
        if trimmed.is_empty() {
            return Err(AppError::InvalidInput(
                "Đoạn văn bản cần dịch đang trống.".to_string(),
            ));
        }
        if trimmed.chars().count() > MAX_TRANSLATE_CHARS {
            return Err(AppError::InvalidInput(format!(
                "Đoạn văn bản quá dài (tối đa {MAX_TRANSLATE_CHARS} ký tự mỗi lần dịch)."
            )));
        }
        let target = req.target_lang.trim();
        if target.is_empty() {
            return Err(AppError::InvalidInput(
                "Thiếu ngôn ngữ đích để dịch.".to_string(),
            ));
        }
        req.text = trimmed.to_string();
        req.target_lang = target.to_string();

        let chosen_id = provider_id
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .unwrap_or(&self.default_provider_id);

        let provider = self.providers.get(chosen_id).ok_or_else(|| {
            AppError::NotFound(format!("Không tìm thấy nhà cung cấp dịch '{chosen_id}'."))
        })?;

        provider.translate(&req).await
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    use tokio::net::TcpListener;

    struct DummyProvider;

    impl TranslationProvider for DummyProvider {
        fn id(&self) -> &'static str {
            "dummy"
        }

        fn translate<'a>(
            &'a self,
            req: &'a TranslateRequest,
        ) -> Pin<Box<dyn Future<Output = AppResult<TranslateResult>> + Send + 'a>> {
            Box::pin(async move {
                Ok(TranslateResult {
                    translated_text: format!("[{}] {}", req.target_lang, req.text),
                    detected_source_lang: Some("en".into()),
                    target_lang: req.target_lang.clone(),
                    provider: self.id().into(),
                })
            })
        }
    }

    #[tokio::test]
    async fn registry_routes_default_and_named_providers_and_validates_input() {
        let mut reg = TranslationRegistry::new("google_free");
        reg.register(Arc::new(DummyProvider));

        let err_empty = reg
            .translate(
                TranslateRequest {
                    text: "   ".into(),
                    source_lang: None,
                    target_lang: "vi".into(),
                },
                Some("dummy"),
            )
            .await
            .unwrap_err();
        assert!(matches!(err_empty, AppError::InvalidInput(_)));

        let ok = reg
            .translate(
                TranslateRequest {
                    text: "Hello".into(),
                    source_lang: None,
                    target_lang: "vi".into(),
                },
                Some("dummy"),
            )
            .await
            .unwrap();
        assert_eq!(ok.translated_text, "[vi] Hello");
        assert_eq!(ok.provider, "dummy");
    }

    #[tokio::test]
    async fn google_free_provider_parses_multi_segment_response_and_detected_lang() {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();

        let server = tokio::spawn(async move {
            let (mut sock, _) = listener.accept().await.unwrap();
            let mut buf = vec![0u8; 4096];
            let _ = sock.read(&mut buf).await.unwrap();
            let body = r#"[[["Xin chào ", "Hello ", null, null, 1],["thế giới.", "world.", null, null, 1]], null, "en"]"#;
            let resp = format!(
                "HTTP/1.1 200 OK\r\nContent-Type: application/json; charset=utf-8\r\nContent-Length: {}\r\n\r\n{}",
                body.len(),
                body
            );
            sock.write_all(resp.as_bytes()).await.unwrap();
        });

        let provider = google_free::GoogleFreeProvider::with_endpoint(format!(
            "http://{addr}/translate_a/single"
        ));
        let res = provider
            .translate(&TranslateRequest {
                text: "Hello world.".into(),
                source_lang: None,
                target_lang: "vi".into(),
            })
            .await
            .unwrap();
        server.await.unwrap();

        assert_eq!(res.translated_text, "Xin chào thế giới.");
        assert_eq!(res.detected_source_lang.as_deref(), Some("en"));
        assert_eq!(res.target_lang, "vi");
        assert_eq!(res.provider, "google_free");
    }
}
