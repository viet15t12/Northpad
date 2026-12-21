//! Tauri commands for Google OAuth sign-in and Google Drive (`appDataFolder`) backup/restore.

use std::path::PathBuf;
use std::sync::Arc;

use tauri::{AppHandle, Emitter, State};
use tokio::sync::Mutex as AsyncMutex;

use crate::db::Database;
use crate::error::{AppError, AppResult};
use crate::sync::backup_runner;
use crate::sync::drive::DriveClient;
use crate::sync::oauth::{KeyringTokenStore, OAuthManager};
use crate::sync::snapshot;
use crate::sync::{
    load_oauth_config, BackupReport, GoogleAccountInfo, GoogleAuthStatus, LocalSafetyBackupInfo,
    RemoteOverview, RestoreReport,
};

const APP_META_ACCOUNT_KEY: &str = "gdrive_account_json";

pub struct GoogleSyncState {
    pub app_data_dir: PathBuf,
    pub oauth: OAuthManager,
    pub drive: DriveClient,
    pub op_lock: AsyncMutex<()>,
}

impl GoogleSyncState {
    pub fn new(app_data_dir: PathBuf) -> Self {
        Self {
            app_data_dir,
            oauth: OAuthManager::new(Arc::new(KeyringTokenStore)),
            drive: DriveClient::new(),
            op_lock: AsyncMutex::new(()),
        }
    }
}

fn load_saved_account(db: &Database) -> Option<GoogleAccountInfo> {
    db.get_meta(APP_META_ACCOUNT_KEY)
        .ok()
        .flatten()
        .and_then(|s| serde_json::from_str::<GoogleAccountInfo>(&s).ok())
}

fn save_account(db: &Database, account: &GoogleAccountInfo) -> AppResult<()> {
    let raw = serde_json::to_string(account)
        .map_err(|e| AppError::InvalidInput(format!("Serialize account failed: {e}")))?;
    let conn = db.lock_conn_pub()?;
    conn.execute(
        "INSERT INTO app_meta (key, value) VALUES (?1, ?2)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value",
        rusqlite::params![APP_META_ACCOUNT_KEY, raw],
    )?;
    Ok(())
}

fn clear_account(db: &Database) -> AppResult<()> {
    let conn = db.lock_conn_pub()?;
    conn.execute(
        "DELETE FROM app_meta WHERE key = ?1",
        [APP_META_ACCOUNT_KEY],
    )?;
    Ok(())
}

fn build_auth_status(
    db: &Database,
    sync_state: &GoogleSyncState,
    last_error: Option<String>,
) -> GoogleAuthStatus {
    let configured = load_oauth_config(&sync_state.app_data_dir).is_ok();
    let config_hint_path = sync_state
        .app_data_dir
        .join("google-oauth.json")
        .to_string_lossy()
        .to_string();
    let needs_reauth = sync_state.oauth.needs_reauth();
    let (has_token, keyring_err) = match sync_state.oauth.has_refresh_token() {
        Ok(b) => (b, None),
        Err(e) => (false, Some(e.to_string())),
    };
    let account = load_saved_account(db);
    let signed_in = configured && has_token && !needs_reauth;

    GoogleAuthStatus {
        configured,
        signed_in,
        needs_reauth,
        account,
        config_hint_path,
        last_error: last_error.or(keyring_err),
    }
}

#[tauri::command]
pub fn gdrive_get_status(
    db: State<'_, Database>,
    sync_state: State<'_, Arc<GoogleSyncState>>,
) -> AppResult<GoogleAuthStatus> {
    Ok(build_auth_status(&db, &sync_state, None))
}

#[tauri::command]
pub async fn gdrive_sign_in(
    db: State<'_, Database>,
    sync_state: State<'_, Arc<GoogleSyncState>>,
) -> AppResult<GoogleAuthStatus> {
    let cfg = load_oauth_config(&sync_state.app_data_dir)?;
    let account = sync_state
        .oauth
        .sign_in(&cfg, |url| {
            open::that(url).map_err(|e| {
                AppError::Auth(format!(
                    "Không thể mở trình duyệt mặc định để đăng nhập Google: {e}"
                ))
            })
        })
        .await?;
    save_account(&db, &account)?;
    Ok(build_auth_status(&db, &sync_state, None))
}

#[tauri::command]
pub fn gdrive_cancel_sign_in(sync_state: State<'_, Arc<GoogleSyncState>>) -> AppResult<()> {
    sync_state.oauth.cancel_sign_in();
    Ok(())
}

#[tauri::command]
pub async fn gdrive_sign_out(
    db: State<'_, Database>,
    sync_state: State<'_, Arc<GoogleSyncState>>,
) -> AppResult<GoogleAuthStatus> {
    if let Ok(cfg) = load_oauth_config(&sync_state.app_data_dir) {
        let _ = sync_state.oauth.sign_out(&cfg).await;
    } else {
        sync_state.oauth.cancel_sign_in();
    }
    let _ = clear_account(&db);
    Ok(build_auth_status(&db, &sync_state, None))
}

#[tauri::command]
pub async fn gdrive_refresh_remote(
    db: State<'_, Database>,
    sync_state: State<'_, Arc<GoogleSyncState>>,
) -> AppResult<RemoteOverview> {
    let cfg = load_oauth_config(&sync_state.app_data_dir)?;
    let token = sync_state.oauth.get_valid_access_token(&cfg).await?;
    let (quota, manifest) = match backup_runner::fetch_remote_overview(&sync_state.drive, &token).await {
        Ok(v) => v,
        Err(e @ AppError::NeedsReauth(_)) => {
            sync_state.oauth.mark_needs_reauth();
            return Err(e);
        }
        Err(e) => return Err(e),
    };
    let app_schema_version = db.get_schema_version()?;
    Ok(RemoteOverview {
        quota,
        manifest,
        app_schema_version,
    })
}

#[tauri::command]
pub async fn gdrive_backup_now(
    app: AppHandle,
    db: State<'_, Database>,
    sync_state: State<'_, Arc<GoogleSyncState>>,
) -> AppResult<BackupReport> {
    let _guard = sync_state.op_lock.try_lock().map_err(|_| {
        AppError::Lock("Đang có một tiến trình sao lưu hoặc khôi phục khác chạy.".to_string())
    })?;
    let cfg = load_oauth_config(&sync_state.app_data_dir)?;
    let token_source = backup_runner::TokenSource::OAuth {
        oauth: &sync_state.oauth,
        cfg: &cfg,
    };
    let app_version = env!("CARGO_PKG_VERSION");

    let res = backup_runner::run_backup(
        &db,
        &sync_state.app_data_dir,
        app_version,
        &sync_state.drive,
        &token_source,
        |ev| {
            let _ = app.emit("gdrive:progress", &ev);
        },
    )
    .await;
    if matches!(res, Err(AppError::NeedsReauth(_))) {
        sync_state.oauth.mark_needs_reauth();
    }
    res
}

#[tauri::command]
pub async fn gdrive_restore_snapshot(
    app: AppHandle,
    db: State<'_, Database>,
    sync_state: State<'_, Arc<GoogleSyncState>>,
    snapshot_id: String,
) -> AppResult<RestoreReport> {
    let _guard = sync_state.op_lock.try_lock().map_err(|_| {
        AppError::Lock("Đang có một tiến trình sao lưu hoặc khôi phục khác chạy.".to_string())
    })?;
    let cfg = load_oauth_config(&sync_state.app_data_dir)?;
    let token_source = backup_runner::TokenSource::OAuth {
        oauth: &sync_state.oauth,
        cfg: &cfg,
    };
    let app_version = env!("CARGO_PKG_VERSION");

    let res = backup_runner::run_restore(
        &db,
        &sync_state.app_data_dir,
        app_version,
        &sync_state.drive,
        &token_source,
        &snapshot_id,
        |ev| {
            let _ = app.emit("gdrive:progress", &ev);
        },
    )
    .await;
    if matches!(res, Err(AppError::NeedsReauth(_))) {
        sync_state.oauth.mark_needs_reauth();
    }
    res
}

#[tauri::command]
pub fn gdrive_list_safety_backups(
    sync_state: State<'_, Arc<GoogleSyncState>>,
) -> AppResult<Vec<LocalSafetyBackupInfo>> {
    snapshot::list_local_safety_backups(&sync_state.app_data_dir)
}

#[tauri::command]
pub async fn gdrive_restore_safety_backup(
    db: State<'_, Database>,
    sync_state: State<'_, Arc<GoogleSyncState>>,
    backup_id: String,
) -> AppResult<RestoreReport> {
    let _guard = sync_state.op_lock.try_lock().map_err(|_| {
        AppError::Lock("Đang có một tiến trình sao lưu hoặc khôi phục khác chạy.".to_string())
    })?;
    snapshot::restore_local_safety_backup(&db, &sync_state.app_data_dir, &backup_id)
}
