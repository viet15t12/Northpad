//! Backup & Restore orchestrator with incremental blob upload, strict post-commit GC,
//! Drive quota check, and local disk space verification.

use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::{Path, PathBuf};

use crate::db::{now_millis, Database};
use crate::error::{AppError, AppResult};
use crate::sync::drive::{DriveClient, DriveFileMeta};
use crate::sync::hash_cache::{compute_sha256_streaming, HashCache};
use crate::sync::oauth::OAuthManager;
use crate::sync::snapshot::{
    apply_snapshot_restore, collect_local_snapshot, create_local_safety_backup, dir_total_bytes,
    find_local_matching_blobs, read_snapshot_gz, write_snapshot_gz,
};
use crate::sync::{
    BackupReport, DriveQuotaInfo, GdriveProgressEvent, GoogleOAuthConfig, RestoreReport,
    SnapshotEntry, SnapshotManifest, MAX_SNAPSHOTS_RETAINED,
};

pub enum TokenSource<'a> {
    Static(&'a str),
    OAuth {
        oauth: &'a OAuthManager,
        cfg: &'a GoogleOAuthConfig,
    },
}

impl<'a> TokenSource<'a> {
    pub async fn access_token(&self) -> AppResult<String> {
        match self {
            Self::Static(tok) => Ok((*tok).to_string()),
            Self::OAuth { oauth, cfg } => oauth.get_valid_access_token(cfg).await,
        }
    }
}

const DISK_SAFETY_MARGIN_BYTES: u64 = 100 * 1024 * 1024; // 100 MiB

pub fn check_disk_space(dir: &Path, required_bytes: u64) -> AppResult<()> {
    fs::create_dir_all(dir)?;
    let available = fs4::available_space(dir)?;
    check_disk_space_against(available, required_bytes)
}

pub fn check_disk_space_against(available_bytes: u64, required_bytes: u64) -> AppResult<()> {
    if available_bytes < required_bytes {
        let avail_mb = available_bytes / (1024 * 1024);
        let req_mb = (required_bytes + 1024 * 1024 - 1) / (1024 * 1024);
        return Err(AppError::DiskFull(format!(
            "Ổ đĩa không đủ dung lượng trống để tải và sao lưu an toàn (còn {avail_mb} MB, cần khoảng {req_mb} MB)."
        )));
    }
    Ok(())
}

pub async fn fetch_remote_overview(
    drive: &DriveClient,
    access_token: &str,
) -> AppResult<(DriveQuotaInfo, SnapshotManifest)> {
    let files = drive.list_app_data_files(access_token).await?;
    let northpad_bytes: u64 = files.iter().map(|f| f.size).sum();
    let quota = drive.get_quota(access_token, northpad_bytes).await?;
    let (_, manifest) = load_manifest_from_files(drive, access_token, &files).await?;
    Ok((quota, manifest))
}

pub async fn run_backup(
    db: &Database,
    app_data_dir: &Path,
    app_version: &str,
    drive: &DriveClient,
    token_source: &TokenSource<'_>,
    emit_progress: impl Fn(GdriveProgressEvent),
) -> AppResult<BackupReport> {
    emit_progress(GdriveProgressEvent {
        operation: "backup".into(),
        phase: "scanning".into(),
        current: 0,
        total: 0,
        bytes_sent: 0,
        bytes_total: 0,
        message: "Đang quét dữ liệu 4 phân hệ và tính mã băm SHA-256...".into(),
    });

    let mut hash_cache = HashCache::load(&app_data_dir.join("gdrive_hash_cache.json"));
    let (payload, local_blobs, stats) =
        collect_local_snapshot(db, app_data_dir, app_version, &mut hash_cache)?;

    let ts = chrono::Local::now().format("%Y%m%d-%H%M%S").to_string();
    let short = &uuid::Uuid::new_v4().to_string()[..6];
    let snapshot_id = format!("{ts}-{short}");

    let tmp_dir = app_data_dir.join("gdrive_tmp");
    fs::create_dir_all(&tmp_dir)?;
    let gz_path = tmp_dir.join(format!("snapshot-{snapshot_id}.json.gz"));
    let snapshot_gz_size = write_snapshot_gz(&payload, &gz_path)?;

    let res = run_backup_inner(
        drive,
        token_source,
        &snapshot_id,
        &payload,
        &local_blobs,
        &stats,
        &gz_path,
        snapshot_gz_size,
        &emit_progress,
    )
    .await;

    let _ = fs::remove_file(&gz_path);
    res
}

#[allow(clippy::too_many_arguments)]
async fn run_backup_inner(
    drive: &DriveClient,
    token_source: &TokenSource<'_>,
    snapshot_id: &str,
    payload: &crate::sync::snapshot::CloudSnapshotPayload,
    local_blobs: &[crate::sync::snapshot::LocalBlobSource],
    stats: &crate::sync::SnapshotStats,
    gz_path: &Path,
    snapshot_gz_size: u64,
    emit_progress: &impl Fn(GdriveProgressEvent),
) -> AppResult<BackupReport> {
    // 1. List existing appDataFolder files & load manifest
    emit_progress(GdriveProgressEvent {
        operation: "backup".into(),
        phase: "listing".into(),
        current: 0,
        total: 0,
        bytes_sent: 0,
        bytes_total: 0,
        message: "Đang đối chiếu kho tệp trên Google Drive...".into(),
    });
    let tok = token_source.access_token().await?;
    let remote_files = drive.list_app_data_files(&tok).await?;
    let northpad_bytes: u64 = remote_files.iter().map(|f| f.size).sum();
    let (manifest_file_id, mut manifest) =
        load_manifest_from_files(drive, &tok, &remote_files).await?;

    let existing_blob_hashes: HashSet<String> = remote_files
        .iter()
        .filter_map(extract_blob_sha256)
        .collect();

    let missing_blobs: Vec<_> = local_blobs
        .iter()
        .filter(|b| !existing_blob_hashes.contains(&b.sha256))
        .collect();
    let blobs_skipped = local_blobs.len().saturating_sub(missing_blobs.len());
    let missing_blob_bytes: u64 = missing_blobs.iter().map(|b| b.size).sum();
    let total_bytes_to_upload = missing_blob_bytes + snapshot_gz_size;

    // 2. Check Google Drive storageQuota BEFORE uploading
    let quota_before = drive.get_quota(&tok, northpad_bytes).await?;
    if let Some(limit) = quota_before.limit_bytes {
        if limit > 0 {
            let remaining = limit.saturating_sub(quota_before.usage_bytes);
            if total_bytes_to_upload > remaining {
                let need_mb = (total_bytes_to_upload + 1024 * 1024 - 1) / (1024 * 1024);
                let rem_mb = remaining / (1024 * 1024);
                return Err(AppError::QuotaExceeded(format!(
                    "Google Drive không đủ dung lượng trống (cần tải lên ~{need_mb} MB, còn trống {rem_mb} MB)."
                )));
            }
        }
    }

    // 3. Upload missing heavy blobs incrementally using resumable upload (refresh token per blob)
    let total_items = missing_blobs.len() + 1;
    let mut cumulative_sent: u64 = 0;

    for (idx, blob) in missing_blobs.iter().enumerate() {
        let tok = token_source.access_token().await?;
        let base_sent = cumulative_sent;
        let props = HashMap::from([
            ("kind".to_string(), "blob".to_string()),
            ("sha256".to_string(), blob.sha256.clone()),
            ("category".to_string(), blob.category.clone()),
        ]);
        let name = format!("blob-{}", blob.sha256);
        drive
            .upload_resumable_file(
                &tok,
                &blob.source_path,
                &name,
                "application/octet-stream",
                props,
                None,
                |sent, _| {
                    emit_progress(GdriveProgressEvent {
                        operation: "backup".into(),
                        phase: "uploading_blobs".into(),
                        current: idx + 1,
                        total: total_items,
                        bytes_sent: (base_sent + sent).min(total_bytes_to_upload),
                        bytes_total: total_bytes_to_upload,
                        message: format!(
                            "Đang tải tệp mới ({}/{})...",
                            idx + 1,
                            missing_blobs.len()
                        ),
                    });
                },
            )
            .await?;
        cumulative_sent += blob.size;
    }

    // 4. Upload snapshot-<id>.json.gz
    let tok = token_source.access_token().await?;
    let snap_name = format!("snapshot-{snapshot_id}.json.gz");
    let snap_props = HashMap::from([
        ("kind".to_string(), "snapshot".to_string()),
        ("snapshotId".to_string(), snapshot_id.to_string()),
    ]);
    let snap_base_sent = cumulative_sent;
    let snap_drive_id = drive
        .upload_resumable_file(
            &tok,
            gz_path,
            &snap_name,
            "application/gzip",
            snap_props,
            None,
            |sent, _| {
                emit_progress(GdriveProgressEvent {
                    operation: "backup".into(),
                    phase: "uploading_snapshot".into(),
                    current: total_items,
                    total: total_items,
                    bytes_sent: (snap_base_sent + sent).min(total_bytes_to_upload),
                    bytes_total: total_bytes_to_upload,
                    message: "Đang tải gói dữ liệu snapshot...".into(),
                });
            },
        )
        .await?;

    // 5. Commit point: update manifest.json with max 3 newest snapshots
    emit_progress(GdriveProgressEvent {
        operation: "backup".into(),
        phase: "committing".into(),
        current: total_items,
        total: total_items,
        bytes_sent: total_bytes_to_upload,
        bytes_total: total_bytes_to_upload,
        message: "Đang cập nhật manifest.json...".into(),
    });

    let new_entry = SnapshotEntry {
        id: snapshot_id.to_string(),
        created_at: payload.created_at,
        device_id: payload.device_id.clone(),
        app_version: payload.app_version.clone(),
        schema_version: payload.schema_version,
        drive_file_id: snap_drive_id.clone(),
        size_bytes: snapshot_gz_size,
        blob_hashes: local_blobs.iter().map(|b| b.sha256.clone()).collect(),
        stats: stats.clone(),
    };

    manifest.format_version = 1;
    manifest.updated_at = now_millis();
    manifest.snapshots.insert(0, new_entry.clone());
    let expired_snapshots: Vec<SnapshotEntry> = if manifest.snapshots.len() > MAX_SNAPSHOTS_RETAINED {
        manifest.snapshots.drain(MAX_SNAPSHOTS_RETAINED..).collect()
    } else {
        Vec::new()
    };

    let manifest_bytes = serde_json::to_vec_pretty(&manifest)
        .map_err(|e| AppError::InvalidInput(format!("Serialize manifest failed: {e}")))?;
    let manifest_props = HashMap::from([("kind".to_string(), "manifest".to_string())]);
    let tok = token_source.access_token().await?;
    drive
        .upload_resumable_bytes(
            &tok,
            &manifest_bytes,
            "manifest.json",
            "application/json",
            manifest_props,
            manifest_file_id.as_deref(),
        )
        .await?;

    // 6. STRICT POST-COMMIT GC: ONLY runs after snapshot & manifest commit succeeded
    emit_progress(GdriveProgressEvent {
        operation: "backup".into(),
        phase: "cleanup".into(),
        current: total_items,
        total: total_items,
        bytes_sent: total_bytes_to_upload,
        bytes_total: total_bytes_to_upload,
        message: "Đang dọn bản sao lưu cũ và tệp mồ côi trên Drive...".into(),
    });

    let active_snap_ids: HashSet<String> = manifest
        .snapshots
        .iter()
        .map(|s| s.drive_file_id.clone())
        .collect();
    let referenced_blob_hashes: HashSet<String> = manifest
        .snapshots
        .iter()
        .flat_map(|s| s.blob_hashes.iter().cloned())
        .collect();

    let mut deleted_snap_ids: HashSet<String> = HashSet::new();
    let mut orphan_snapshots_deleted = 0usize;

    // 6a. Delete expired snapshots (> 3)
    for exp in &expired_snapshots {
        if deleted_snap_ids.insert(exp.drive_file_id.clone())
            && drive.delete_file(&tok, &exp.drive_file_id).await.is_ok()
        {
            orphan_snapshots_deleted += 1;
        }
    }

    // 6b. Delete orphan snapshot-* files on Drive not present in manifest
    for f in &remote_files {
        let is_snapshot = f.app_properties.get("kind").map(|s| s.as_str()) == Some("snapshot")
            || f.name.starts_with("snapshot-");
        if is_snapshot
            && !active_snap_ids.contains(&f.id)
            && deleted_snap_ids.insert(f.id.clone())
            && drive.delete_file(&tok, &f.id).await.is_ok()
        {
            orphan_snapshots_deleted += 1;
        }
    }

    // 6c. Delete orphan blob-* files not referenced by any of the 3 active snapshots
    let mut orphan_blobs_deleted = 0usize;
    for f in &remote_files {
        if let Some(sha) = extract_blob_sha256(f) {
            if !referenced_blob_hashes.contains(&sha)
                && drive.delete_file(&tok, &f.id).await.is_ok()
            {
                orphan_blobs_deleted += 1;
            }
        }
    }

    // Refresh final quota
    let updated_files = drive
        .list_app_data_files(&tok)
        .await
        .unwrap_or_default();
    let updated_northpad_bytes: u64 = updated_files.iter().map(|f| f.size).sum();
    let quota_after = drive
        .get_quota(&tok, updated_northpad_bytes)
        .await
        .unwrap_or(quota_before);

    Ok(BackupReport {
        snapshot: new_entry,
        blobs_uploaded: missing_blobs.len(),
        blobs_skipped,
        bytes_uploaded: total_bytes_to_upload,
        orphan_snapshots_deleted,
        orphan_blobs_deleted,
        quota: quota_after,
    })
}

pub async fn run_restore(
    db: &Database,
    app_data_dir: &Path,
    app_version: &str,
    drive: &DriveClient,
    token_source: &TokenSource<'_>,
    snapshot_id: &str,
    emit_progress: impl Fn(GdriveProgressEvent),
) -> AppResult<RestoreReport> {
    emit_progress(GdriveProgressEvent {
        operation: "restore".into(),
        phase: "preparing".into(),
        current: 0,
        total: 0,
        bytes_sent: 0,
        bytes_total: 0,
        message: "Đang kiểm tra bản sao lưu trên Google Drive...".into(),
    });

    let tok = token_source.access_token().await?;
    let remote_files = drive.list_app_data_files(&tok).await?;
    let (_, manifest) = load_manifest_from_files(drive, &tok, &remote_files).await?;

    let entry = manifest
        .snapshots
        .iter()
        .find(|s| s.id == snapshot_id)
        .ok_or_else(|| {
            AppError::NotFound(format!(
                "Không tìm thấy bản sao lưu '{snapshot_id}' trong manifest."
            ))
        })?
        .clone();

    // Check schema version compatibility BEFORE downloading anything
    let current_schema = db.get_schema_version()?;
    if entry.schema_version > current_schema {
        return Err(AppError::IncompatibleSchema(format!(
            "Bản sao lưu được tạo bởi phiên bản Northpad mới hơn (schema v{} > v{}). Vui lòng cập nhật ứng dụng trước khi khôi phục.",
            entry.schema_version, current_schema
        )));
    }

    // Map remote blob files by sha256
    let remote_blobs_by_sha: HashMap<String, &DriveFileMeta> = remote_files
        .iter()
        .filter_map(|f| extract_blob_sha256(f).map(|sha| (sha, f)))
        .collect();

    // Reuse existing local blobs matching SHA-256
    let mut hash_cache = HashCache::load(&app_data_dir.join("gdrive_hash_cache.json"));
    let needed_set: HashSet<String> = entry.blob_hashes.iter().cloned().collect();
    let local_matches = find_local_matching_blobs(app_data_dir, &needed_set, &mut hash_cache);

    let missing_hashes: Vec<String> = entry
        .blob_hashes
        .iter()
        .filter(|h| !local_matches.contains_key(*h))
        .cloned()
        .collect();

    let bytes_to_download: u64 = missing_hashes
        .iter()
        .filter_map(|h| remote_blobs_by_sha.get(h).map(|f| f.size))
        .sum();
    // Estimate local safety backup from actual local md_vault + esach.sqlite size,
    // and account for 2x bytes_to_download (staging + atomic copy before staging cleanup)
    let local_md_bytes = dir_total_bytes(&app_data_dir.join("md_vault"));
    let local_db_bytes = fs::metadata(app_data_dir.join("esach.sqlite"))
        .map(|m| m.len())
        .unwrap_or(0);
    let safety_estimate = local_md_bytes.saturating_add(local_db_bytes);
    let required_disk = bytes_to_download
        .saturating_mul(2)
        .saturating_add(entry.size_bytes.saturating_mul(4))
        .saturating_add(safety_estimate)
        .saturating_add(DISK_SAFETY_MARGIN_BYTES);

    // Check local disk space BEFORE staging downloads & safety backup
    check_disk_space(app_data_dir, required_disk)?;

    // Create isolated staging directory
    let staging_dir = app_data_dir
        .join("gdrive_staging")
        .join(format!("restore-{}", uuid::Uuid::new_v4()));
    fs::create_dir_all(&staging_dir)?;

    let res = run_restore_staged(
        db,
        app_data_dir,
        app_version,
        drive,
        token_source,
        &entry,
        &remote_blobs_by_sha,
        &local_matches,
        &missing_hashes,
        bytes_to_download,
        &staging_dir,
        &mut hash_cache,
        &emit_progress,
    )
    .await;

    // Always clean up staging dir whether restore succeeded or failed
    let _ = fs::remove_dir_all(&staging_dir);
    res
}

#[allow(clippy::too_many_arguments)]
async fn run_restore_staged(
    db: &Database,
    app_data_dir: &Path,
    app_version: &str,
    drive: &DriveClient,
    token_source: &TokenSource<'_>,
    entry: &SnapshotEntry,
    remote_blobs_by_sha: &HashMap<String, &DriveFileMeta>,
    local_matches: &HashMap<String, PathBuf>,
    missing_hashes: &[String],
    total_download_bytes: u64,
    staging_dir: &Path,
    hash_cache: &mut HashCache,
    emit_progress: &impl Fn(GdriveProgressEvent),
) -> AppResult<RestoreReport> {
    // 1. Download snapshot-<id>.json.gz into staging
    emit_progress(GdriveProgressEvent {
        operation: "restore".into(),
        phase: "downloading_snapshot".into(),
        current: 0,
        total: missing_hashes.len() + 1,
        bytes_sent: 0,
        bytes_total: total_download_bytes + entry.size_bytes,
        message: "Đang tải gói dữ liệu snapshot...".into(),
    });
    let tok = token_source.access_token().await?;
    let snap_gz_path = staging_dir.join("snapshot.json.gz");
    drive
        .download_to_path(&tok, &entry.drive_file_id, &snap_gz_path, |_, _| {})
        .await?;
    let payload = read_snapshot_gz(&snap_gz_path)?;

    // Re-verify schemaVersion from actual snapshot payload
    let current_schema = db.get_schema_version()?;
    if payload.schema_version > current_schema {
        return Err(AppError::IncompatibleSchema(format!(
            "Bản sao lưu được tạo bởi phiên bản Northpad mới hơn (schema v{} > v{}). Vui lòng cập nhật ứng dụng trước khi khôi phục.",
            payload.schema_version, current_schema
        )));
    }

    // 2. Download missing blobs into staging and verify SHA-256 of EVERY file (refresh token per blob)
    let mut blob_files = local_matches.clone();
    let mut cumulative_dl: u64 = entry.size_bytes;
    let total_dl_all = total_download_bytes + entry.size_bytes;

    for (idx, sha) in missing_hashes.iter().enumerate() {
        let tok = token_source.access_token().await?;
        let Some(meta) = remote_blobs_by_sha.get(sha) else {
            return Err(AppError::Network(format!(
                "Thiếu tệp blob {sha} trên Google Drive."
            )));
        };
        let dest = staging_dir.join(format!("blob-{sha}"));
        let base_dl = cumulative_dl;
        drive
            .download_to_path(&tok, &meta.id, &dest, |got, _| {
                emit_progress(GdriveProgressEvent {
                    operation: "restore".into(),
                    phase: "downloading_blobs".into(),
                    current: idx + 1,
                    total: missing_hashes.len() + 1,
                    bytes_sent: (base_dl + got).min(total_dl_all),
                    bytes_total: total_dl_all,
                    message: format!(
                        "Đang tải tệp dữ liệu ({}/{})...",
                        idx + 1,
                        missing_hashes.len()
                    ),
                });
            })
            .await?;

        let (actual_sha, _) = compute_sha256_streaming(&dest)?;
        if !actual_sha.eq_ignore_ascii_case(sha) {
            return Err(AppError::Network(format!(
                "Tệp tải về bị hỏng (mã băm SHA-256 không khớp cho {sha}). Đã huỷ khôi phục, dữ liệu máy không thay đổi."
            )));
        }
        cumulative_dl += meta.size;
        blob_files.insert(sha.clone(), dest);
    }

    // 3. Create automatic pre-restore local safety backup
    emit_progress(GdriveProgressEvent {
        operation: "restore".into(),
        phase: "safety_backup".into(),
        current: missing_hashes.len() + 1,
        total: missing_hashes.len() + 1,
        bytes_sent: total_dl_all,
        bytes_total: total_dl_all,
        message: "Đang tạo bản sao lưu cục bộ an toàn trước khi ghi đè...".into(),
    });
    let safety = create_local_safety_backup(db, app_data_dir, app_version, hash_cache)?;

    // 4. Apply atomic restore
    emit_progress(GdriveProgressEvent {
        operation: "restore".into(),
        phase: "applying".into(),
        current: missing_hashes.len() + 1,
        total: missing_hashes.len() + 1,
        bytes_sent: total_dl_all,
        bytes_total: total_dl_all,
        message: "Đang áp dụng dữ liệu khôi phục...".into(),
    });
    let mut report = apply_snapshot_restore(db, app_data_dir, &payload, &blob_files)?;
    report.snapshot_id = entry.id.clone();
    report.blobs_downloaded = missing_hashes.len();
    report.blobs_reused_local = local_matches.len();
    report.safety_backup_id = Some(safety.id);
    Ok(report)
}

async fn load_manifest_from_files(
    drive: &DriveClient,
    access_token: &str,
    files: &[DriveFileMeta],
) -> AppResult<(Option<String>, SnapshotManifest)> {
    let manifest_meta = files.iter().find(|f| {
        f.app_properties.get("kind").map(|s| s.as_str()) == Some("manifest")
            || f.name == "manifest.json"
    });
    let Some(meta) = manifest_meta else {
        return Ok((None, SnapshotManifest::default()));
    };
    let bytes = drive.download_bytes(access_token, &meta.id).await?;
    let parsed: SnapshotManifest = serde_json::from_slice(&bytes)
        .map_err(|e| AppError::Network(format!("manifest.json trên Drive bị lỗi: {e}")))?;
    Ok((Some(meta.id.clone()), parsed))
}

fn extract_blob_sha256(file: &DriveFileMeta) -> Option<String> {
    if file.app_properties.get("kind").map(|s| s.as_str()) == Some("blob") {
        if let Some(sha) = file.app_properties.get("sha256") {
            return Some(sha.clone());
        }
    }
    file.name.strip_prefix("blob-").map(|s| s.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::{Database, NewBook};
    use crate::sync::drive::DriveClient;
    use std::collections::HashMap;
    use std::sync::{Arc, Mutex};
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    use tokio::net::TcpListener;

    #[derive(Clone)]
    struct MockFile {
        id: String,
        name: String,
        app_properties: HashMap<String, String>,
        bytes: Vec<u8>,
    }

    #[derive(Default)]
    struct MockDriveState {
        files: HashMap<String, MockFile>,
        next_id: usize,
        quota_limit: Option<u64>,
        quota_usage: u64,
        fail_manifest_patch: bool,
        corrupt_blob_downloads: bool,
        events: Vec<String>,
        pending_sessions: HashMap<String, (Option<String>, String, HashMap<String, String>, Vec<u8>)>,
    }

    async fn read_req(
        sock: &mut tokio::net::TcpStream,
    ) -> (String, HashMap<String, String>, Vec<u8>) {
        let mut buf = Vec::new();
        let mut tmp = [0u8; 8192];
        let header_end;
        loop {
            let n = sock.read(&mut tmp).await.unwrap();
            if n == 0 {
                return (String::new(), HashMap::new(), Vec::new());
            }
            buf.extend_from_slice(&tmp[..n]);
            if let Some(pos) = buf.windows(4).position(|w| w == b"\r\n\r\n") {
                header_end = pos + 4;
                break;
            }
        }
        let header_str = String::from_utf8_lossy(&buf[..header_end]).to_string();
        let mut lines = header_str.lines();
        let request_line = lines.next().unwrap_or("").to_string();
        let mut headers = HashMap::new();
        for line in lines {
            if let Some((k, v)) = line.split_once(':') {
                headers.insert(k.trim().to_ascii_lowercase(), v.trim().to_string());
            }
        }
        let content_len: usize = headers
            .get("content-length")
            .and_then(|v| v.parse().ok())
            .unwrap_or(0);
        while buf.len() < header_end + content_len {
            let n = sock.read(&mut tmp).await.unwrap();
            if n == 0 {
                break;
            }
            buf.extend_from_slice(&tmp[..n]);
        }
        let body = buf[header_end..header_end + content_len].to_vec();
        (request_line, headers, body)
    }

    async fn start_mock_drive(state: Arc<Mutex<MockDriveState>>) -> String {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        tokio::spawn(async move {
            loop {
                let Ok((mut sock, _)) = listener.accept().await else {
                    break;
                };
                let state = state.clone();
                let addr_str = addr.to_string();
                tokio::spawn(async move {
                    let (req_line, headers, body) = read_req(&mut sock).await;
                    if req_line.is_empty() {
                        return;
                    }
                    let mut parts = req_line.split_whitespace();
                    let method = parts.next().unwrap_or("");
                    let path = parts.next().unwrap_or("");

                    let (status, ctype, extra_hdrs, resp_body): (u16, &str, String, Vec<u8>) =
                        if method == "GET" && path.starts_with("/drive/v3/about") {
                            let st = state.lock().unwrap();
                            let sq = match st.quota_limit {
                                Some(lim) => serde_json::json!({
                                    "storageQuota": {
                                        "limit": lim.to_string(),
                                        "usage": st.quota_usage.to_string(),
                                        "usageInDrive": st.quota_usage.to_string()
                                    }
                                }),
                                None => serde_json::json!({
                                    "storageQuota": {
                                        "usage": st.quota_usage.to_string(),
                                        "usageInDrive": st.quota_usage.to_string()
                                    }
                                }),
                            };
                            (200, "application/json", String::new(), sq.to_string().into_bytes())
                        } else if method == "GET" && path.starts_with("/drive/v3/files?") {
                            let st = state.lock().unwrap();
                            let files: Vec<_> = st
                                .files
                                .values()
                                .map(|f| {
                                    serde_json::json!({
                                        "id": f.id,
                                        "name": f.name,
                                        "size": f.bytes.len().to_string(),
                                        "appProperties": f.app_properties,
                                    })
                                })
                                .collect();
                            let j = serde_json::json!({ "files": files });
                            (200, "application/json", String::new(), j.to_string().into_bytes())
                        } else if method == "GET" && path.starts_with("/drive/v3/files/") {
                            let fid = path
                                .trim_start_matches("/drive/v3/files/")
                                .split('?')
                                .next()
                                .unwrap();
                            let st = state.lock().unwrap();
                            if let Some(f) = st.files.get(fid) {
                                let mut out = f.bytes.clone();
                                if st.corrupt_blob_downloads && f.name.starts_with("blob-") {
                                    out = b"CORRUPTED".to_vec();
                                }
                                (200, "application/octet-stream", String::new(), out)
                            } else {
                                (404, "text/plain", String::new(), b"not found".to_vec())
                            }
                        } else if (method == "POST" || method == "PATCH")
                            && path.starts_with("/upload/drive/v3/files")
                        {
                            let meta: serde_json::Value = serde_json::from_slice(&body).unwrap();
                            let name = meta["name"].as_str().unwrap_or("").to_string();
                            let app_props: HashMap<String, String> = meta
                                .get("appProperties")
                                .and_then(|v| serde_json::from_value(v.clone()).ok())
                                .unwrap_or_default();
                            let existing_id = if method == "PATCH" {
                                Some(
                                    path.trim_start_matches("/upload/drive/v3/files/")
                                        .split('?')
                                        .next()
                                        .unwrap()
                                        .to_string(),
                                )
                            } else {
                                None
                            };
                            let mut st = state.lock().unwrap();
                            if name == "manifest.json" && st.fail_manifest_patch {
                                (500, "text/plain", String::new(), b"manifest fail".to_vec())
                            } else {
                                st.next_id += 1;
                                let sid = format!("s{}", st.next_id);
                                st.pending_sessions
                                    .insert(sid.clone(), (existing_id, name, app_props, Vec::new()));
                                let loc = format!("http://{addr_str}/upload/session/{sid}");
                                (200, "text/plain", format!("Location: {loc}\r\n"), Vec::new())
                            }
                        } else if method == "PUT" && path.starts_with("/upload/session/") {
                            let sid = path.trim_start_matches("/upload/session/").to_string();
                            let mut st = state.lock().unwrap();
                            let (existing_id, name, app_props, mut acc) =
                                st.pending_sessions.remove(&sid).unwrap();
                            acc.extend_from_slice(&body);
                            let total = headers
                                .get("content-range")
                                .and_then(|cr| cr.split('/').nth(1))
                                .and_then(|t| t.parse::<usize>().ok())
                                .unwrap_or(acc.len());
                            if acc.len() < total {
                                let end = acc.len() - 1;
                                st.pending_sessions
                                    .insert(sid, (existing_id, name, app_props, acc));
                                (
                                    308,
                                    "text/plain",
                                    format!("Range: bytes=0-{end}\r\n"),
                                    Vec::new(),
                                )
                            } else {
                                let fid = existing_id.unwrap_or_else(|| {
                                    st.next_id += 1;
                                    format!("f{}", st.next_id)
                                });
                                st.events.push(format!("UPLOAD:{name}"));
                                st.files.insert(
                                    fid.clone(),
                                    MockFile {
                                        id: fid.clone(),
                                        name,
                                        app_properties: app_props,
                                        bytes: acc,
                                    },
                                );
                                let j = serde_json::json!({ "id": fid });
                                (200, "application/json", String::new(), j.to_string().into_bytes())
                            }
                        } else if method == "DELETE" && path.starts_with("/drive/v3/files/") {
                            let fid = path.trim_start_matches("/drive/v3/files/").to_string();
                            let mut st = state.lock().unwrap();
                            let name = st
                                .files
                                .remove(&fid)
                                .map(|f| f.name)
                                .unwrap_or_else(|| fid.clone());
                            st.events.push(format!("DELETE:{name}"));
                            (204, "text/plain", String::new(), Vec::new())
                        } else {
                            (404, "text/plain", String::new(), b"unknown".to_vec())
                        };

                    let header = format!(
                        "HTTP/1.1 {status} OK\r\nContent-Type: {ctype}\r\n{extra_hdrs}Content-Length: {}\r\nConnection: close\r\n\r\n",
                        resp_body.len()
                    );
                    let _ = sock.write_all(header.as_bytes()).await;
                    let _ = sock.write_all(&resp_body).await;
                });
            }
        });
        format!("http://{addr}")
    }

    fn setup_dir_with_book() -> (std::path::PathBuf, Database) {
        let dir = std::env::temp_dir().join(format!("esach_runner_{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(dir.join("books")).unwrap();
        let db = Database::open(&dir.join("esach.sqlite")).unwrap();
        let epub = dir.join("books/book1.epub");
        std::fs::write(&epub, b"epub content 12345").unwrap();
        db.insert_book(NewBook {
            hash: "book1".into(),
            title: Some("Book One".into()),
            author: None,
            language: None,
            cover_path: None,
            file_path: epub.to_string_lossy().to_string(),
        })
        .unwrap();
        (dir, db)
    }

    #[tokio::test]
    async fn incremental_backup_skips_existing_blobs_on_second_run() {
        let (dir, db) = setup_dir_with_book();
        let state = Arc::new(Mutex::new(MockDriveState {
            quota_limit: Some(10_000_000_000),
            quota_usage: 0,
            ..Default::default()
        }));
        let base_url = start_mock_drive(state).await;
        let drive = DriveClient::with_base_url(base_url);

        let r1 = run_backup(&db, &dir, "1.5.1", &drive, &TokenSource::Static("tok"), |_| {})
            .await
            .unwrap();
        assert_eq!(r1.blobs_uploaded, 1);
        assert_eq!(r1.blobs_skipped, 0);

        let r2 = run_backup(&db, &dir, "1.5.1", &drive, &TokenSource::Static("tok"), |_| {})
            .await
            .unwrap();
        assert_eq!(r2.blobs_uploaded, 0);
        assert_eq!(r2.blobs_skipped, 1);

        let _ = std::fs::remove_dir_all(&dir);
    }

    #[tokio::test]
    async fn gc_deletes_orphan_snapshots_and_blobs_only_after_manifest_commit() {
        let (dir, db) = setup_dir_with_book();
        let state = Arc::new(Mutex::new(MockDriveState {
            quota_limit: Some(10_000_000_000),
            quota_usage: 0,
            ..Default::default()
        }));
        let base_url = start_mock_drive(state.clone()).await;
        let drive = DriveClient::with_base_url(base_url);

        for _ in 0..3 {
            run_backup(&db, &dir, "1.5.1", &drive, &TokenSource::Static("tok"), |_| {})
                .await
                .unwrap();
        }
        {
            let mut st = state.lock().unwrap();
            st.files.insert(
                "orphan_snap".into(),
                MockFile {
                    id: "orphan_snap".into(),
                    name: "snapshot-stray.json.gz".into(),
                    app_properties: HashMap::from([("kind".into(), "snapshot".into())]),
                    bytes: b"stray".to_vec(),
                },
            );
            st.files.insert(
                "orphan_blob".into(),
                MockFile {
                    id: "orphan_blob".into(),
                    name: "blob-deadbeef".into(),
                    app_properties: HashMap::from([
                        ("kind".into(), "blob".into()),
                        ("sha256".into(), "deadbeef".into()),
                    ]),
                    bytes: b"orphan".to_vec(),
                },
            );
            st.events.clear();
            st.fail_manifest_patch = true;
        }

        let err = run_backup(&db, &dir, "1.5.1", &drive, &TokenSource::Static("tok"), |_| {})
            .await
            .unwrap_err();
        assert!(matches!(err, AppError::Network(_)));
        {
            let st = state.lock().unwrap();
            assert!(!st.events.iter().any(|e| e.starts_with("DELETE:")));
        }

        {
            let mut st = state.lock().unwrap();
            st.fail_manifest_patch = false;
            st.events.clear();
        }
        let r4 = run_backup(&db, &dir, "1.5.1", &drive, &TokenSource::Static("tok"), |_| {})
            .await
            .unwrap();
        assert!(r4.orphan_snapshots_deleted >= 2);
        assert_eq!(r4.orphan_blobs_deleted, 1);

        let events = state.lock().unwrap().events.clone();
        let manifest_pos = events
            .iter()
            .position(|e| e == "UPLOAD:manifest.json")
            .unwrap();
        for (idx, ev) in events.iter().enumerate() {
            if ev.starts_with("DELETE:") {
                assert!(
                    idx > manifest_pos,
                    "DELETE happened before manifest commit: {events:?}"
                );
            }
        }
        assert!(events.iter().any(|e| e == "DELETE:snapshot-stray.json.gz"));
        assert!(events.iter().any(|e| e == "DELETE:blob-deadbeef"));

        let _ = std::fs::remove_dir_all(&dir);
    }

    #[tokio::test]
    async fn backup_aborts_when_drive_quota_insufficient() {
        let (dir, db) = setup_dir_with_book();
        let state = Arc::new(Mutex::new(MockDriveState {
            quota_limit: Some(100),
            quota_usage: 95,
            ..Default::default()
        }));
        let base_url = start_mock_drive(state.clone()).await;
        let drive = DriveClient::with_base_url(base_url);

        let err = run_backup(&db, &dir, "1.5.1", &drive, &TokenSource::Static("tok"), |_| {})
            .await
            .unwrap_err();
        assert!(matches!(err, AppError::QuotaExceeded(_)));
        assert!(state.lock().unwrap().events.is_empty());

        let _ = std::fs::remove_dir_all(&dir);
    }

    #[tokio::test]
    async fn restore_aborts_on_hash_mismatch_without_touching_local_data() {
        let (dir1, db1) = setup_dir_with_book();
        let dir2 = std::env::temp_dir().join(format!("esach_restore2_{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&dir2).unwrap();
        let db2 = Database::open(&dir2.join("esach.sqlite")).unwrap();

        let state = Arc::new(Mutex::new(MockDriveState {
            quota_limit: Some(10_000_000_000),
            quota_usage: 0,
            ..Default::default()
        }));
        let base_url = start_mock_drive(state.clone()).await;
        let drive = DriveClient::with_base_url(base_url);

        let b = run_backup(&db1, &dir1, "1.5.1", &drive, &TokenSource::Static("tok"), |_| {})
            .await
            .unwrap();
        state.lock().unwrap().corrupt_blob_downloads = true;

        let err = run_restore(
            &db2,
            &dir2,
            "1.5.1",
            &drive,
            &TokenSource::Static("tok"),
            &b.snapshot.id,
            |_| {},
        )
        .await
        .unwrap_err();
        assert!(matches!(err, AppError::Network(_)));
        assert_eq!(db2.list_books().unwrap().len(), 0);
        assert!(
            !dir2.join("gdrive_staging").exists()
                || std::fs::read_dir(dir2.join("gdrive_staging"))
                    .unwrap()
                    .count()
                    == 0
        );

        let _ = std::fs::remove_dir_all(&dir1);
        let _ = std::fs::remove_dir_all(&dir2);
    }

    #[test]
    fn restore_aborts_when_disk_space_insufficient() {
        let err = check_disk_space_against(50 * 1024 * 1024, 200 * 1024 * 1024).unwrap_err();
        assert!(matches!(err, AppError::DiskFull(_)));
        assert!(check_disk_space_against(500 * 1024 * 1024, 200 * 1024 * 1024).is_ok());
    }
}
