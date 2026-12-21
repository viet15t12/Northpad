//! Google Drive (`appDataFolder`) snapshot backup & OAuth 2.0 + PKCE sync module.

pub mod backup_runner;
pub mod drive;
pub mod hash_cache;
pub mod oauth;
pub mod snapshot;

use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};

use crate::error::{AppError, AppResult};

pub const GOOGLE_DRIVE_APPDATA_SCOPE: &str = "https://www.googleapis.com/auth/drive.appdata";
pub const GOOGLE_OAUTH_SCOPES: &str =
    "https://www.googleapis.com/auth/drive.appdata openid email profile";
pub const MAX_SNAPSHOTS_RETAINED: usize = 3;
pub const MAX_LOCAL_SAFETY_BACKUPS: usize = 3;
pub const CRITICAL_REMAINING_BYTES: u64 = 200 * 1024 * 1024; // 200 MiB

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SyncStatus {
    pub enabled: bool,
    pub provider: Option<String>,
    pub last_synced_at: Option<i64>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SyncReport {
    pub pulled: usize,
    pub pushed: usize,
}

#[allow(dead_code)]
pub trait SyncProvider: Send + Sync {
    fn pull(&self) -> AppResult<SyncReport>;
    fn push(&self) -> AppResult<SyncReport>;
    fn status(&self) -> AppResult<SyncStatus>;
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GoogleOAuthConfig {
    pub client_id: String,
    pub client_secret: String,
    pub auth_uri: String,
    pub token_uri: String,
}

#[derive(Debug, Deserialize)]
struct GoogleOAuthFileWrapper {
    installed: Option<GoogleOAuthRaw>,
    web: Option<GoogleOAuthRaw>,
}

#[derive(Debug, Deserialize)]
struct GoogleOAuthRaw {
    client_id: String,
    client_secret: String,
    #[serde(default = "default_auth_uri")]
    auth_uri: String,
    #[serde(default = "default_token_uri")]
    token_uri: String,
}

fn default_auth_uri() -> String {
    "https://accounts.google.com/o/oauth2/auth".to_string()
}

fn default_token_uri() -> String {
    "https://oauth2.googleapis.com/token".to_string()
}

/// Resolution order:
/// 1. `ESACH_GOOGLE_OAUTH_PATH` env var (if set and exists)
/// 2. `<app_data_dir>/google-oauth.json`
/// 3. `src-tauri/google-oauth.json` (dev workspace)
/// 4. Compile-time embedded `ESACH_GOOGLE_CLIENT_ID` & `ESACH_GOOGLE_CLIENT_SECRET`
pub fn load_oauth_config(app_data_dir: &Path) -> AppResult<GoogleOAuthConfig> {
    let env_path = std::env::var("ESACH_GOOGLE_OAUTH_PATH")
        .ok()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .map(PathBuf::from);
    let dev_path = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("google-oauth.json");
    let embedded = match (
        option_env!("ESACH_GOOGLE_CLIENT_ID"),
        option_env!("ESACH_GOOGLE_CLIENT_SECRET"),
    ) {
        (Some(id), Some(secret)) => Some((id, secret)),
        _ => None,
    };
    load_oauth_config_from_paths(env_path.as_deref(), app_data_dir, Some(&dev_path), embedded)
}

pub fn load_oauth_config_from_paths(
    env_path: Option<&Path>,
    app_data_dir: &Path,
    dev_path: Option<&Path>,
    embedded: Option<(&str, &str)>,
) -> AppResult<GoogleOAuthConfig> {
    let mut candidates: Vec<PathBuf> = Vec::new();
    if let Some(p) = env_path {
        candidates.push(p.to_path_buf());
    }
    candidates.push(app_data_dir.join("google-oauth.json"));
    if let Some(p) = dev_path {
        candidates.push(p.to_path_buf());
    }

    for path in &candidates {
        if path.is_file() {
            let raw = std::fs::read_to_string(path)?;
            let parsed: GoogleOAuthFileWrapper = serde_json::from_str(&raw).map_err(|e| {
                AppError::InvalidInput(format!(
                    "File google-oauth.json không hợp lệ ({}): {e}",
                    path.display()
                ))
            })?;
            let entry = parsed.installed.or(parsed.web).ok_or_else(|| {
                AppError::InvalidInput(
                    "File google-oauth.json thiếu mục \"installed\".".to_string(),
                )
            })?;
            if entry.client_id.trim().is_empty() || entry.client_secret.trim().is_empty() {
                return Err(AppError::InvalidInput(
                    "client_id hoặc client_secret trong google-oauth.json đang trống.".to_string(),
                ));
            }
            return Ok(GoogleOAuthConfig {
                client_id: entry.client_id,
                client_secret: entry.client_secret,
                auth_uri: entry.auth_uri,
                token_uri: entry.token_uri,
            });
        }
    }

    if let Some((cid, csec)) = embedded {
        let cid = cid.trim();
        let csec = csec.trim();
        if !cid.is_empty() && !csec.is_empty() {
            return Ok(GoogleOAuthConfig {
                client_id: cid.to_string(),
                client_secret: csec.to_string(),
                auth_uri: default_auth_uri(),
                token_uri: default_token_uri(),
            });
        }
    }

    Err(AppError::NotFound(format!(
        "Không tìm thấy cấu hình Google OAuth. Vui lòng đặt tệp google-oauth.json tại: {}",
        app_data_dir.join("google-oauth.json").display()
    )))
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct GoogleAccountInfo {
    pub email: String,
    pub name: Option<String>,
    pub picture: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GoogleAuthStatus {
    pub configured: bool,
    pub signed_in: bool,
    pub needs_reauth: bool,
    pub account: Option<GoogleAccountInfo>,
    pub config_hint_path: String,
    pub last_error: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DriveQuotaInfo {
    pub limit_bytes: Option<u64>,
    pub usage_bytes: u64,
    pub usage_in_drive_bytes: u64,
    pub northpad_bytes: u64,
    pub usage_percent: Option<f64>,
    /// `"none" | "warning" | "critical"`
    pub warning_level: String,
}

impl DriveQuotaInfo {
    pub fn from_raw(
        limit_bytes: Option<u64>,
        usage_bytes: u64,
        usage_in_drive_bytes: u64,
        northpad_bytes: u64,
    ) -> Self {
        let (usage_percent, warning_level) = match limit_bytes {
            Some(limit) if limit > 0 => {
                let pct = (usage_bytes as f64 / limit as f64) * 100.0;
                let remaining = limit.saturating_sub(usage_bytes);
                let level = if pct >= 95.0 || remaining < CRITICAL_REMAINING_BYTES {
                    "critical"
                } else if pct >= 85.0 {
                    "warning"
                } else {
                    "none"
                };
                (Some((pct * 10.0).round() / 10.0), level.to_string())
            }
            _ => (None, "none".to_string()),
        };

        Self {
            limit_bytes,
            usage_bytes,
            usage_in_drive_bytes,
            northpad_bytes,
            usage_percent,
            warning_level,
        }
    }
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SnapshotStats {
    pub epub_books: usize,
    pub epub_highlights: usize,
    pub epub_notes: usize,
    pub pdf_documents: usize,
    pub pdf_annotations: usize,
    pub calendar_calendars: usize,
    pub calendar_events: usize,
    pub markdown_docs: usize,
    pub markdown_assets: usize,
    pub total_blob_bytes: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SnapshotEntry {
    pub id: String,
    pub created_at: i64,
    pub device_id: String,
    pub app_version: String,
    pub schema_version: u32,
    pub drive_file_id: String,
    pub size_bytes: u64,
    pub blob_hashes: Vec<String>,
    pub stats: SnapshotStats,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SnapshotManifest {
    pub format_version: u32,
    pub updated_at: i64,
    pub snapshots: Vec<SnapshotEntry>,
}

impl Default for SnapshotManifest {
    fn default() -> Self {
        Self {
            format_version: 1,
            updated_at: 0,
            snapshots: Vec::new(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RemoteOverview {
    pub quota: DriveQuotaInfo,
    pub manifest: SnapshotManifest,
    pub app_schema_version: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupReport {
    pub snapshot: SnapshotEntry,
    pub blobs_uploaded: usize,
    pub blobs_skipped: usize,
    pub bytes_uploaded: u64,
    pub orphan_snapshots_deleted: usize,
    pub orphan_blobs_deleted: usize,
    pub quota: DriveQuotaInfo,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RestoreReport {
    pub snapshot_id: String,
    pub blobs_downloaded: usize,
    pub blobs_reused_local: usize,
    pub safety_backup_id: Option<String>,
    pub stats: SnapshotStats,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalSafetyBackupInfo {
    pub id: String,
    pub created_at: i64,
    pub schema_version: u32,
    pub size_bytes: u64,
    pub stats: SnapshotStats,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GdriveProgressEvent {
    pub operation: String, // "backup" | "restore"
    pub phase: String,
    pub current: usize,
    pub total: usize,
    pub bytes_sent: u64,
    pub bytes_total: u64,
    pub message: String,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn loads_installed_oauth_json_from_app_data_dir() {
        let tmp = std::env::temp_dir().join(format!("esach_oauth_cfg_{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&tmp).unwrap();
        let cfg_path = tmp.join("google-oauth.json");
        std::fs::write(
            &cfg_path,
            r#"{"installed":{"client_id":"cid","client_secret":"csec","auth_uri":"https://accounts.google.com/o/oauth2/auth","token_uri":"https://oauth2.googleapis.com/token","redirect_uris":["http://localhost"]}}"#,
        )
        .unwrap();

        let cfg = load_oauth_config_from_paths(None, &tmp, None, None).unwrap();
        assert_eq!(cfg.client_id, "cid");
        assert_eq!(cfg.client_secret, "csec");
        assert_eq!(cfg.auth_uri, "https://accounts.google.com/o/oauth2/auth");
        assert_eq!(cfg.token_uri, "https://oauth2.googleapis.com/token");
        let _ = std::fs::remove_dir_all(&tmp);
    }

    #[test]
    fn oauth_config_priority_and_compile_time_fallback() {
        let tmp = std::env::temp_dir().join(format!("esach_oauth_prio_{}", uuid::Uuid::new_v4()));
        let app_dir = tmp.join("app_data");
        let dev_dir = tmp.join("dev");
        std::fs::create_dir_all(&app_dir).unwrap();
        std::fs::create_dir_all(&dev_dir).unwrap();

        let env_file = tmp.join("env-oauth.json");
        let app_file = app_dir.join("google-oauth.json");
        let dev_file = dev_dir.join("google-oauth.json");
        let embedded = Some(("emb_id", "emb_sec"));

        // 4. Fallback to compile-time embedded when no files exist
        let c4 = load_oauth_config_from_paths(None, &app_dir, Some(&dev_file), embedded).unwrap();
        assert_eq!(c4.client_id, "emb_id");
        assert_eq!(c4.client_secret, "emb_sec");

        // 5. Neither files nor embedded -> NotFound
        let err = load_oauth_config_from_paths(None, &app_dir, Some(&dev_file), None).unwrap_err();
        assert!(matches!(err, AppError::NotFound(_)));

        // 3. dev file beats embedded
        std::fs::write(&dev_file, r#"{"installed":{"client_id":"dev_id","client_secret":"dev_sec"}}"#).unwrap();
        let c3 = load_oauth_config_from_paths(None, &app_dir, Some(&dev_file), embedded).unwrap();
        assert_eq!(c3.client_id, "dev_id");

        // 2. app_data_dir file beats dev file
        std::fs::write(&app_file, r#"{"installed":{"client_id":"app_id","client_secret":"app_sec"}}"#).unwrap();
        let c2 = load_oauth_config_from_paths(None, &app_dir, Some(&dev_file), embedded).unwrap();
        assert_eq!(c2.client_id, "app_id");

        // 1. ESACH_GOOGLE_OAUTH_PATH beats app_data_dir file
        std::fs::write(&env_file, r#"{"installed":{"client_id":"env_id","client_secret":"env_sec"}}"#).unwrap();
        let c1 = load_oauth_config_from_paths(Some(&env_file), &app_dir, Some(&dev_file), embedded).unwrap();
        assert_eq!(c1.client_id, "env_id");

        let _ = std::fs::remove_dir_all(&tmp);
    }

    #[test]
    fn quota_warning_thresholds_match_spec() {
        let ok = DriveQuotaInfo::from_raw(
            Some(15_000_000_000),
            7_500_000_000,
            7_500_000_000,
            10_000,
        );
        assert_eq!(ok.warning_level, "none");
        let warn = DriveQuotaInfo::from_raw(
            Some(15_000_000_000),
            12_900_000_000,
            12_900_000_000,
            10_000,
        );
        assert_eq!(warn.warning_level, "warning");
        let crit_pct = DriveQuotaInfo::from_raw(
            Some(15_000_000_000),
            14_400_000_000,
            14_400_000_000,
            10_000,
        );
        assert_eq!(crit_pct.warning_level, "critical");
        let crit_rem = DriveQuotaInfo::from_raw(
            Some(15_000_000_000),
            14_850_000_000,
            14_850_000_000,
            10_000,
        );
        assert_eq!(crit_rem.warning_level, "critical");
    }
}
