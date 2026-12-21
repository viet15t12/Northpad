# Google Drive Backup & OAuth Login Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Implement Google OAuth 2.0 (PKCE + loopback + OS Keyring) and one-way snapshot backup/restore to Google Drive `appDataFolder` for 4 Northpad modules (EPUB, PDF, Calendar, Markdown — excluding Checklist) with SHA-256 incremental resumable blob uploads, 3-snapshot retention, strict post-commit GC, pre-restore local safety backups, and Drive storage quota monitoring.

**Architecture:** Rust backend under `src-tauri/src/sync/` owns OAuth/Keyring, Drive API v3 resumable HTTP client, local SHA-256 `(path, size, mtime)` cache, 4-module JSON.gz snapshot exporter/restorer, and backup/restore runner emitting `gdrive:progress` events. React frontend under `src/lib/gdriveApi.ts` and `src/features/settings/components/GoogleDriveBackupSection.tsx` replaces the deferred placeholder in `BackupSettingsTab.tsx` and refreshes all 4 Zustand stores after restore.

**Tech Stack:** Rust (Tauri 2, `reqwest` rustls, `tokio`, `flate2`, `keyring`, `sha2`, `fs4`, `open`, `rusqlite`), React 19 + TypeScript + Tailwind CSS v4 + Vitest.

**Spec:** [2026-12-21-google-drive-backup-design.md](file:///home/viet15t12/work/01_project/e-sach/docs/superpowers/specs/2026-12-21-google-drive-backup-design.md)

## Global Constraints

- Scope is strictly **4 modules**: EPUB, PDF, Calendar, Markdown. **Never** export, delete, or overwrite `checklist_tasks`, `checklist_settings`, `app_meta`, `md_repos`, `md_file_prefs`, `md_open_tabs`, `cal_sync_accounts`, or raw `esach.sqlite`.
- Google OAuth scopes: `https://www.googleapis.com/auth/drive.appdata openid email profile`. All Drive files live in `appDataFolder`.
- `client_secret` and `client_id` are loaded from a `.gitignore`d local `google-oauth.json` (resolution: `ESACH_GOOGLE_OAUTH_PATH` -> `<app_data_dir>/google-oauth.json` -> `src-tauri/google-oauth.json`). Never commit secrets to Git.
- `refresh_token` is stored exclusively in OS Keyring (`service = "com.esach.app"`, `username = "google_drive_refresh_token"`). Never fall back to plain-text storage.
- Keep at most **3 snapshots** in `manifest.json`. Strict GC order: delete expired snapshots, orphan `snapshot-*`, and unreferenced `blob-*` **only after** the new snapshot and updated `manifest.json` succeed.
- Snapshot & manifest carry `schemaVersion`; **reject restore** if `snapshot.schemaVersion > current_app_schema_version`.
- Before restore overwrites local data: require explicit user confirmation, verify available local disk space, stage & verify all downloads by SHA-256, create an automatic local safety backup (retaining max 3), and apply DB changes in a single `BEGIN IMMEDIATE` SQLite transaction.

## Review Focus

- **Interrupted upload leaves orphan `snapshot-*` on Drive:** Tested in Task 6 (`gc_deletes_orphan_snapshots_and_blobs_only_after_manifest_commit`) — verifies orphan `snapshot-*` not listed in `manifest.json` is deleted after a successful commit, and zero deletions occur if manifest update fails.
- **Restore from a newer app schema version:** Tested in Task 5 (`restore_rejects_newer_schema_version`) and Task 8 (`disables restore when snapshot schemaVersion exceeds app schemaVersion`) — rejects before touching local data with a clear upgrade prompt.
- **Revoked or 7-day-expired Testing OAuth refresh token (`invalid_grant`):** Tested in Task 3 (`refresh_token_invalid_grant_clears_keyring_and_sets_needs_reauth`) and Task 8 (`shows needsReauth banner when session expired`) — clears broken token, surfaces `needsReauth = true`, preserves email for re-login.
- **Corrupted/truncated blob download or mid-restore network failure:** Tested in Task 6 (`restore_aborts_on_hash_mismatch_without_touching_local_data`) — staging directory is cleaned up and local DB/files remain untouched.
- **Insufficient local disk space before staging/safety backup, or insufficient Drive quota before upload:** Tested in Task 6 (`backup_aborts_when_drive_quota_insufficient` and `restore_aborts_when_disk_space_insufficient`) — fails fast before network transfers or disk writes.

---

### Task 1: Dependencies, OAuth Config Loader, Error Variants & Shared Sync Types

**Files:**
- Modify: `.gitignore`
- Modify: `src-tauri/Cargo.toml`
- Modify: `src-tauri/src/error.rs`
- Create: `src-tauri/google-oauth.example.json`
- Create (local, gitignored): `src-tauri/google-oauth.json`
- Modify: `src-tauri/src/sync/mod.rs`

**Interfaces:**
- Produces in `src-tauri/src/error.rs`: `AppError::{Auth(String), NeedsReauth(String), Network(String), QuotaExceeded(String), DiskFull(String), IncompatibleSchema(String)}`
- Produces in `src-tauri/src/sync/mod.rs`:
  - `pub struct GoogleOAuthConfig { pub client_id: String, pub client_secret: String, pub auth_uri: String, pub token_uri: String }`
  - `pub fn load_oauth_config(app_data_dir: &Path) -> AppResult<GoogleOAuthConfig>`
  - `pub struct GoogleAccountInfo { pub email: String, pub name: Option<String>, pub picture: Option<String> }`
  - `pub struct GoogleAuthStatus { pub configured: bool, pub signed_in: bool, pub needs_reauth: bool, pub account: Option<GoogleAccountInfo>, pub config_hint_path: String, pub last_error: Option<String> }`
  - `pub struct DriveQuotaInfo { pub limit_bytes: Option<u64>, pub usage_bytes: u64, pub usage_in_drive_bytes: u64, pub northpad_bytes: u64, pub usage_percent: Option<f64>, pub warning_level: String }` (`"none" | "warning" | "critical"`)
  - `pub struct SnapshotManifest`, `pub struct SnapshotEntry` (with `schema_version: u32`, `blob_hashes: Vec<String>`, `stats: SnapshotStats`), `pub struct SnapshotStats`
  - `pub struct BackupReport`, `pub struct RestoreReport`, `pub struct LocalSafetyBackupInfo`, `pub struct GdriveProgressEvent`

- [ ] **Step 1: Add Rust dependencies & `.gitignore` entries**

Add `src-tauri/google-oauth.json` and `google-oauth.json` to `.gitignore`.
Add to `src-tauri/Cargo.toml`:
`reqwest = { version = "0.12", default-features = false, features = ["rustls-tls", "json", "stream"] }`,
`tokio = { version = "1", features = ["rt-multi-thread", "macros", "net", "time", "sync", "fs", "io-util"] }`,
`flate2 = "1"`, `keyring = "3"`, `base64 = "0.22"`, `rand = "0.8"`, `url = "2"`, `fs4 = "0.12"`, `open = "5"`.
Create `src-tauri/google-oauth.example.json` with placeholder values and create the local gitignored `src-tauri/google-oauth.json` with the user's provided OAuth JSON. Verify `git status` does NOT show `src-tauri/google-oauth.json`.

- [ ] **Step 2: Write failing unit tests for `load_oauth_config` and `DriveQuotaInfo::from_raw` in `src-tauri/src/sync/mod.rs`**

```rust
#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn loads_installed_oauth_json_from_app_data_dir() {
        let tmp = std::env::temp_dir().join(format!("esach_oauth_cfg_{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&tmp).unwrap();
        let cfg_path = tmp.join("google-oauth.json");
        std::fs::write(&cfg_path, r#"{"installed":{"client_id":"cid","client_secret":"csec","auth_uri":"https://accounts.google.com/o/oauth2/auth","token_uri":"https://oauth2.googleapis.com/token","redirect_uris":["http://localhost"]}}"#).unwrap();

        let cfg = load_oauth_config_from_paths(None, &tmp, None).unwrap();
        assert_eq!(cfg.client_id, "cid");
        assert_eq!(cfg.client_secret, "csec");
        let _ = std::fs::remove_dir_all(&tmp);
    }

    #[test]
    fn quota_warning_thresholds_match_spec() {
        let ok = DriveQuotaInfo::from_raw(Some(1_000_000_000), 500_000_000, 500_000_000, 10_000);
        assert_eq!(ok.warning_level, "none");
        let warn = DriveQuotaInfo::from_raw(Some(1_000_000_000), 860_000_000, 860_000_000, 10_000);
        assert_eq!(warn.warning_level, "warning");
        let crit_pct = DriveQuotaInfo::from_raw(Some(1_000_000_000), 960_000_000, 960_000_000, 10_000);
        assert_eq!(crit_pct.warning_level, "critical");
        let crit_rem = DriveQuotaInfo::from_raw(Some(10_000_000_000), 9_850_000_000, 9_850_000_000, 10_000);
        assert_eq!(crit_rem.warning_level, "critical"); // < 200 MiB remaining
    }
}
```

- [ ] **Step 3: Run test to verify it fails**

Run: `cargo test --manifest-path src-tauri/Cargo.toml sync::tests`
Expected: FAIL (types/functions not defined yet).

- [ ] **Step 4: Implement new `AppError` variants in `src-tauri/src/error.rs` and shared types + `load_oauth_config` in `src-tauri/src/sync/mod.rs`**

`DriveQuotaInfo::from_raw` sets `"critical"` when `usage_percent >= 95.0` or `remaining < 200 * 1024 * 1024`, `"warning"` when `usage_percent >= 85.0`, else `"none"`. All structs use `#[serde(rename_all = "camelCase")]`.

- [ ] **Step 5: Run tests and commit**

Run: `cargo test --manifest-path src-tauri/Cargo.toml sync::tests`
Expected: PASS.
Commit `.gitignore`, `src-tauri/Cargo.toml`, `Cargo.lock`, `src-tauri/google-oauth.example.json`, `src-tauri/src/error.rs`, `src-tauri/src/sync/mod.rs`.

---

### Task 2: Local SHA-256 Hash Cache (`src-tauri/src/sync/hash_cache.rs`)

**Files:**
- Create: `src-tauri/src/sync/hash_cache.rs`
- Modify: `src-tauri/src/sync/mod.rs` (export `pub mod hash_cache;`)

**Interfaces:**
- Produces:
  - `pub struct HashCache`
  - `pub fn HashCache::load(cache_path: &Path) -> Self`
  - `pub fn HashCache::save(&self) -> AppResult<()>` (atomic write via `.tmp` + `rename`)
  - `pub fn HashCache::hash_file(&mut self, path: &Path) -> AppResult<FileHashResult>` (`{ sha256: String, size: u64, cache_hit: bool }`)
  - `pub fn HashCache::verify_file_matches(&mut self, path: &Path, expected_sha256: &str) -> bool`
  - `pub fn compute_sha256_streaming(path: &Path) -> AppResult<(String, u64)>`

- [ ] **Step 1: Write failing unit tests in `src-tauri/src/sync/hash_cache.rs`**

Tests:
- `hash_cache_hits_on_unchanged_file_and_persists`: first call returns `cache_hit == false`; second call returns `cache_hit == true` with identical hash; reloading `HashCache::load` from disk still hits cache.
- `hash_cache_invalidates_when_file_changes`: modifying file content (changing size or mtime) returns `cache_hit == false` and the new SHA-256.

- [ ] **Step 2: Run test to verify it fails**

Run: `cargo test --manifest-path src-tauri/Cargo.toml sync::hash_cache::tests`
Expected: FAIL.

- [ ] **Step 3: Implement `HashCache` and `compute_sha256_streaming` in `src-tauri/src/sync/hash_cache.rs`**

Key by canonical/stringified path; store `{ size: u64, mtime_ms: i64, sha256: String }`. Stream in 64 KiB buffers using `sha2::Sha256`.

- [ ] **Step 4: Run tests and commit**

Run: `cargo test --manifest-path src-tauri/Cargo.toml sync::hash_cache::tests`
Expected: PASS.
Commit `src-tauri/src/sync/hash_cache.rs` and `src-tauri/src/sync/mod.rs`.

---

### Task 3: Google OAuth 2.0 + PKCE + Loopback + OS Keyring (`src-tauri/src/sync/oauth.rs`)

**Files:**
- Create: `src-tauri/src/sync/oauth.rs`
- Modify: `src-tauri/src/sync/mod.rs` (export `pub mod oauth;`)

**Interfaces:**
- Consumes: `GoogleOAuthConfig`, `GoogleAccountInfo`, `AppError::{Auth, NeedsReauth, Network}`
- Produces:
  - `pub trait TokenStore: Send + Sync { fn get_refresh_token(&self) -> AppResult<Option<String>>; fn set_refresh_token(&self, token: &str) -> AppResult<()>; fn delete_refresh_token(&self) -> AppResult<()>; }`
  - `pub struct KeyringTokenStore` (service `"com.esach.app"`, user `"google_drive_refresh_token"`; returns actionable Linux Secret Service error message on keyring failure)
  - `pub struct OAuthManager` (holds `TokenStore`, in-memory `access_token` + `expires_at`, `needs_reauth: bool`, cancellation sender for active sign-in, and overridable `userinfo_url` / `revoke_url` for tests)
  - `pub async fn OAuthManager::sign_in(&self, cfg: &GoogleOAuthConfig, open_browser: impl FnOnce(&str) -> AppResult<()>) -> AppResult<GoogleAccountInfo>`
  - `pub fn OAuthManager::cancel_sign_in(&self)`
  - `pub async fn OAuthManager::get_valid_access_token(&self, cfg: &GoogleOAuthConfig) -> AppResult<String>`
  - `pub async fn OAuthManager::sign_out(&self, cfg: &GoogleOAuthConfig) -> AppResult<()>`
  - `pub fn OAuthManager::needs_reauth(&self) -> bool`
  - `pub fn OAuthManager::has_refresh_token(&self) -> AppResult<bool>`

- [ ] **Step 1: Write failing unit tests in `src-tauri/src/sync/oauth.rs`**

Tests (using `InMemoryTokenStore` and a local `tokio::net::TcpListener` mock OAuth/userinfo server):
- `pkce_challenge_is_valid_s256_base64url`: verifies `code_verifier` length >= 43 and `code_challenge == BASE64URL_NOPAD(SHA256(code_verifier))`.
- `sign_in_loopback_exchanges_code_and_rejects_bad_state`: starts `sign_in`, sends a callback with wrong `state` (expects HTTP 400 and listener keeps waiting), then sends valid `code` + `state` (expects HTTP 200 HTML and `refresh_token` stored in `InMemoryTokenStore` + `GoogleAccountInfo` returned).
- `refresh_token_invalid_grant_clears_keyring_and_sets_needs_reauth`: mock `token_uri` returns HTTP 400 `{"error":"invalid_grant","error_description":"Token has been expired or revoked."}`; asserts `get_valid_access_token` returns `Err(AppError::NeedsReauth(_))`, `needs_reauth() == true`, and `InMemoryTokenStore` is now `None`.

- [ ] **Step 2: Run test to verify it fails**

Run: `cargo test --manifest-path src-tauri/Cargo.toml sync::oauth::tests`
Expected: FAIL.

- [ ] **Step 3: Implement `oauth.rs`**

Bind `TcpListener::bind("127.0.0.1:0")`, build auth URL with `scope=https://www.googleapis.com/auth/drive.appdata openid email profile`, `access_type=offline`, `prompt=consent`, `code_challenge_method=S256`, 3-minute timeout + `tokio::select!` with cancel channel. Parse Google OAuth error JSON on non-2xx responses; detect `"invalid_grant"` -> clear keyring + set `needs_reauth = true` + return `AppError::NeedsReauth`.

- [ ] **Step 4: Run tests and commit**

Run: `cargo test --manifest-path src-tauri/Cargo.toml sync::oauth::tests`
Expected: PASS.
Commit `src-tauri/src/sync/oauth.rs` and `src-tauri/src/sync/mod.rs`.

---

### Task 4: Google Drive API v3 Client & Resumable Upload (`src-tauri/src/sync/drive.rs`)

**Files:**
- Create: `src-tauri/src/sync/drive.rs`
- Modify: `src-tauri/src/sync/mod.rs` (export `pub mod drive;`)

**Interfaces:**
- Consumes: `DriveQuotaInfo`, `AppError::Network`
- Produces:
  - `pub struct DriveFileMeta { pub id: String, pub name: String, pub size: u64, pub app_properties: HashMap<String, String> }`
  - `pub struct DriveClient` (`DriveClient::new()` targeting `https://www.googleapis.com`, `DriveClient::with_base_url(base_url)` for tests, configurable `chunk_size` defaulting to `4 * 1024 * 1024`)
  - `pub async fn get_quota(&self, token: &str, northpad_bytes: u64) -> AppResult<DriveQuotaInfo>`
  - `pub async fn list_app_data_files(&self, token: &str) -> AppResult<Vec<DriveFileMeta>>`
  - `pub async fn download_bytes(&self, token: &str, file_id: &str) -> AppResult<Vec<u8>>`
  - `pub async fn download_to_path(&self, token: &str, file_id: &str, dest: &Path, on_progress: impl Fn(u64, u64)) -> AppResult<u64>`
  - `pub async fn upload_resumable_file(&self, token: &str, path: &Path, name: &str, mime_type: &str, app_properties: HashMap<String, String>, existing_file_id: Option<&str>, on_progress: impl Fn(u64, u64)) -> AppResult<String>`
  - `pub async fn upload_resumable_bytes(&self, token: &str, bytes: &[u8], name: &str, mime_type: &str, app_properties: HashMap<String, String>, existing_file_id: Option<&str>) -> AppResult<String>`
  - `pub async fn delete_file(&self, token: &str, file_id: &str) -> AppResult<()>`

- [ ] **Step 1: Write failing unit tests in `src-tauri/src/sync/drive.rs`**

Tests against local `tokio::net::TcpListener` mock Drive server:
- `list_app_data_files_follows_pagination`: mock serves 2 pages via `nextPageToken`; asserts all files are returned with parsed `size` and `appProperties`.
- `resumable_upload_chunks_and_recovers_from_503_via_308`: configure `chunk_size = 256 * 1024`, upload a 600 KiB temp file; mock returns HTTP 503 on chunk 2 first attempt, responds to `Content-Range: bytes */614400` probe with HTTP 308 + `Range: bytes=0-262143`, then accepts remaining chunks and returns `{"id":"file_123"}`; asserts full bytes received match source file byte-for-byte.
- `get_quota_parses_storage_quota_fields`: mock returns `{"storageQuota":{"limit":"16106127360","usage":"14000000000","usageInDrive":"13000000000"}}`; asserts `warning_level == "warning"`.

- [ ] **Step 2: Run test to verify it fails**

Run: `cargo test --manifest-path src-tauri/Cargo.toml sync::drive::tests`
Expected: FAIL.

- [ ] **Step 3: Implement `DriveClient` in `src-tauri/src/sync/drive.rs`**

Use `uploadType=resumable` (`POST /upload/drive/v3/files?uploadType=resumable` for new files with `parents: ["appDataFolder"]`, `PATCH /upload/drive/v3/files/{id}?uploadType=resumable` for updating `manifest.json`). On 5xx/429/transport error during chunk upload, query upload status with `PUT` + `Content-Range: bytes */<total>` (HTTP 308) and resume from `last_acked_byte + 1` with exponential backoff (max 3 retries per chunk).

- [ ] **Step 4: Run tests and commit**

Run: `cargo test --manifest-path src-tauri/Cargo.toml sync::drive::tests`
Expected: PASS.
Commit `src-tauri/src/sync/drive.rs` and `src-tauri/src/sync/mod.rs`.

---

### Task 5: 4-Module Snapshot Export, Pre-Restore Safety Backup & Atomic Restore (`src-tauri/src/sync/snapshot.rs`)

**Files:**
- Create: `src-tauri/src/sync/snapshot.rs`
- Modify: `src-tauri/src/sync/mod.rs` (export `pub mod snapshot;`)

**Interfaces:**
- Consumes: `Database`, `HashCache`, `SnapshotStats`, `LocalSafetyBackupInfo`, `crate::epub::parse_epub`, `crate::calendar::reminders::rebuild_fire_queue`
- Produces:
  - `pub const SNAPSHOT_FORMAT_VERSION: u32 = 1;`
  - `pub struct CloudSnapshotPayload` (contains `format_version`, `schema_version`, `created_at`, `device_id`, `app_version`, `epub`, `pdf`, `calendar`, `markdown`, `blobs: Vec<BlobRef>`)
  - `pub struct LocalBlobSource { pub sha256: String, pub category: String, pub size: u64, pub source_path: PathBuf }`
  - `pub fn collect_local_snapshot(db: &Database, app_data_dir: &Path, app_version: &str, hash_cache: &mut HashCache) -> AppResult<(CloudSnapshotPayload, Vec<LocalBlobSource>, SnapshotStats)>`
  - `pub fn write_snapshot_gz(payload: &CloudSnapshotPayload, dest: &Path) -> AppResult<u64>`
  - `pub fn read_snapshot_gz(path: &Path) -> AppResult<CloudSnapshotPayload>`
  - `pub fn create_local_safety_backup(db: &Database, app_data_dir: &Path, app_version: &str, hash_cache: &mut HashCache) -> AppResult<LocalSafetyBackupInfo>`
  - `pub fn list_local_safety_backups(app_data_dir: &Path) -> AppResult<Vec<LocalSafetyBackupInfo>>`
  - `pub fn apply_snapshot_restore(db: &Database, app_data_dir: &Path, payload: &CloudSnapshotPayload, blob_files: &HashMap<String, PathBuf>) -> AppResult<RestoreReport>`
  - `pub fn restore_local_safety_backup(db: &Database, app_data_dir: &Path, backup_id: &str) -> AppResult<RestoreReport>`

- [ ] **Step 1: Write failing unit tests in `src-tauri/src/sync/snapshot.rs`**

Tests:
- `four_module_roundtrip_preserves_checklist_and_md_repos`:
  - Populate DB1 with EPUB (book + highlight + note + category + tag + setting), PDF (folder + doc + progress + annotation + bookmark), Calendar (calendar + event + reminder + tag + link + shift_template + term + course + setting), Markdown (folder + standalone vault doc + asset image + snippet + setting), AND Checklist (`checklist_tasks` + `checklist_settings`) + external `md_repos`.
  - Export snapshot from DB1.
  - Populate DB2 with DIFFERENT Checklist task (`"Keep me"`), different `checklist_settings`, different `md_repos` entry, and different EPUB/Calendar data.
  - Apply restore of DB1's snapshot to DB2.
  - Assert DB2 now has DB1's exact EPUB, PDF, Calendar, Markdown data (and `cal_events_fts` finds restored event title; restored PDF/MD docs have `storage_mode == "vault"` and valid paths inside `app_data_dir`), while DB2's Checklist task `"Keep me"`, `checklist_settings`, `md_repos`, and `app_meta.device_id` are 100% untouched.
- `restore_rejects_newer_schema_version`:
  - Set `payload.schema_version = db.get_schema_version()? + 1`; assert `apply_snapshot_restore` returns `Err(AppError::IncompatibleSchema(_))` and DB is unchanged.
- `safety_backup_rotates_to_max_three_and_can_rollback`:
  - Create 4 safety backups; assert `list_local_safety_backups` returns 3 (newest first); modify DB; call `restore_local_safety_backup` on latest; assert original 4-module data is restored.

- [ ] **Step 2: Run test to verify it fails**

Run: `cargo test --manifest-path src-tauri/Cargo.toml sync::snapshot::tests`
Expected: FAIL.

- [ ] **Step 3: Implement `src-tauri/src/sync/snapshot.rs`**

Export all tables listed in Spec Section 4.3; map heavy files via `HashCache`. During `apply_snapshot_restore`: check `payload.schema_version <= db.get_schema_version()?` first, write staged blobs atomically into `books/<hash>.epub`, `pdf_vault/<hash>.pdf`, `md_vault/<doc_id>.md`, `md_vault/assets/<filename>`, re-extract EPUB covers into `covers/`, then run a single `BEGIN IMMEDIATE` transaction wiping & inserting the 4 modules' tables in FK-safe order (`PRAGMA defer_foreign_keys = ON` inside transaction), commit, and call `calendar::reminders::rebuild_fire_queue`.

- [ ] **Step 4: Run tests and commit**

Run: `cargo test --manifest-path src-tauri/Cargo.toml sync::snapshot::tests`
Expected: PASS.
Commit `src-tauri/src/sync/snapshot.rs` and `src-tauri/src/sync/mod.rs`.

---

### Task 6: Backup & Restore Orchestrator (`src-tauri/src/sync/backup_runner.rs`)

**Files:**
- Create: `src-tauri/src/sync/backup_runner.rs`
- Modify: `src-tauri/src/sync/mod.rs` (export `pub mod backup_runner;`)

**Interfaces:**
- Consumes: `DriveClient`, `HashCache`, `snapshot::*`, `GdriveProgressEvent`, `AppError::{QuotaExceeded, DiskFull, IncompatibleSchema}`
- Produces:
  - `pub fn check_disk_space(dir: &Path, required_bytes: u64) -> AppResult<()>` (uses `fs4::available_space`; testable via `check_disk_space_against(available, required)`)
  - `pub async fn run_backup(db: &Database, app_data_dir: &Path, app_version: &str, drive: &DriveClient, access_token: &str, emit_progress: impl Fn(GdriveProgressEvent)) -> AppResult<BackupReport>`
  - `pub async fn run_restore(db: &Database, app_data_dir: &Path, app_version: &str, drive: &DriveClient, access_token: &str, snapshot_id: &str, emit_progress: impl Fn(GdriveProgressEvent)) -> AppResult<RestoreReport>`
  - `pub async fn fetch_remote_overview(drive: &DriveClient, access_token: &str) -> AppResult<(DriveQuotaInfo, SnapshotManifest)>`

- [ ] **Step 1: Write failing unit tests in `src-tauri/src/sync/backup_runner.rs`**

Tests using local mock Drive HTTP server:
- `incremental_backup_skips_existing_blobs_on_second_run`: run `run_backup` twice with unchanged files; assert 2nd run reports `blobs_uploaded == 0` and `blobs_skipped >= 1`.
- `gc_deletes_orphan_snapshots_and_blobs_only_after_manifest_commit`:
  - Seed mock Drive with 3 snapshots + 1 orphan `snapshot-stray.json.gz` (not in manifest) + 1 unreferenced `blob-deadbeef`.
  - First test case: configure mock to fail `manifest.json` PATCH with HTTP 500 -> assert `run_backup` returns `Err` and **zero** `DELETE` requests were made.
  - Second test case: allow `manifest.json` PATCH to succeed -> assert `run_backup` succeeds, manifest now has 3 newest snapshots, and `DELETE` was called **after** manifest PATCH for: (a) expired 4th snapshot, (b) `snapshot-stray.json.gz`, and (c) `blob-deadbeef` (and any blob only referenced by expired snapshot).
- `backup_aborts_when_drive_quota_insufficient`: mock `about` returns `limit = 1000, usage = 990`; assert `run_backup` returns `Err(AppError::QuotaExceeded(_))` with zero upload requests.
- `restore_aborts_on_hash_mismatch_without_touching_local_data`: mock serves corrupted bytes for a blob; assert `run_restore` returns `Err`, staging directory is removed, and local DB is untouched.
- `restore_aborts_when_disk_space_insufficient`: assert `check_disk_space_against(50 * 1024 * 1024, 200 * 1024 * 1024)` returns `Err(AppError::DiskFull(_))`.

- [ ] **Step 2: Run test to verify it fails**

Run: `cargo test --manifest-path src-tauri/Cargo.toml sync::backup_runner::tests`
Expected: FAIL.

- [ ] **Step 3: Implement `src-tauri/src/sync/backup_runner.rs`**

Enforce exact order in `run_backup`: (1) list `appDataFolder` + load manifest, (2) collect snapshot + missing blobs via `HashCache`, (3) check Drive `storageQuota`, (4) resumable upload missing blobs, (5) resumable upload `snapshot-<id>.json.gz`, (6) update `manifest.json` (max 3), (7) strictly after step 6: delete expired snapshots, delete orphan `snapshot-*` not in manifest, delete unreferenced `blob-*`.
Enforce exact order in `run_restore`: (1) fetch manifest + check `schemaVersion <= current`, (2) compute missing local blobs via `HashCache`, (3) check local disk space (`missing_blobs_bytes + snapshot_size * 4 + safety_backup_estimate + 100 MiB`), (4) download snapshot + missing blobs to `gdrive_staging/<id>/` and verify every SHA-256, (5) create local safety backup, (6) `apply_snapshot_restore`, (7) remove staging dir.

- [ ] **Step 4: Run tests and commit**

Run: `cargo test --manifest-path src-tauri/Cargo.toml sync::backup_runner::tests`
Expected: PASS.
Commit `src-tauri/src/sync/backup_runner.rs` and `src-tauri/src/sync/mod.rs`.

---

### Task 7: Tauri Commands & App State Integration (`src-tauri/src/commands/gdrive.rs`, `src-tauri/src/lib.rs`)

**Files:**
- Create: `src-tauri/src/commands/gdrive.rs`
- Modify: `src-tauri/src/commands/mod.rs` (export `pub mod gdrive;`)
- Modify: `src-tauri/src/lib.rs` (manage `GoogleSyncState`, register commands)

**Interfaces:**
- Consumes: `GoogleSyncState`, `OAuthManager`, `DriveClient`, `backup_runner::*`, `snapshot::*`, `Database`
- Produces Tauri commands:
  - `gdrive_get_status() -> AppResult<GoogleAuthStatus>`
  - `gdrive_sign_in() -> AppResult<GoogleAuthStatus>`
  - `gdrive_cancel_sign_in() -> AppResult<()>`
  - `gdrive_sign_out() -> AppResult<GoogleAuthStatus>`
  - `gdrive_refresh_remote() -> AppResult<RemoteOverview>` (`{ quota: DriveQuotaInfo, manifest: SnapshotManifest, appSchemaVersion: u32 }`)
  - `gdrive_backup_now() -> AppResult<BackupReport>`
  - `gdrive_restore_snapshot(snapshot_id: String) -> AppResult<RestoreReport>`
  - `gdrive_list_safety_backups() -> AppResult<Vec<LocalSafetyBackupInfo>>`
  - `gdrive_restore_safety_backup(backup_id: String) -> AppResult<RestoreReport>`

- [ ] **Step 1: Implement `src-tauri/src/commands/gdrive.rs` and wire into `src-tauri/src/commands/mod.rs` & `src-tauri/src/lib.rs`**

Persist non-sensitive account info (`gdrive_account_json`) in `app_meta` on sign-in, clear on sign-out. Emit `gdrive:progress` via `app_handle.emit("gdrive:progress", &ev)`. Guard `gdrive_backup_now` and `gdrive_restore_snapshot` with an `Arc<tokio::sync::Mutex<()>>` busy lock so two backup/restore runs cannot overlap.

- [ ] **Step 2: Run full Rust test suite and check compilation**

Run: `cargo test --manifest-path src-tauri/Cargo.toml`
Expected: All existing + new Rust tests PASS, zero compile errors.

- [ ] **Step 3: Commit**

Commit `src-tauri/src/commands/gdrive.rs`, `src-tauri/src/commands/mod.rs`, `src-tauri/src/lib.rs`.

---

### Task 8: Frontend API Wrapper & Google Drive Backup UI

**Files:**
- Create: `src/lib/gdriveApi.ts`
- Create: `src/features/settings/components/GoogleDriveBackupSection.tsx`
- Create: `src/features/settings/components/GoogleDriveBackupSection.test.tsx`
- Modify: `src/features/settings/tabs/BackupSettingsTab.tsx` (replace deferred "Sắp có" card with `<GoogleDriveBackupSection />`)

**Interfaces:**
- Consumes Tauri commands from Task 7 + `gdrive:progress` event + `useAppStore.getState().bootstrap()`, `usePdfStore.getState().refresh()`, `useMarkdownStore.getState().bootstrap()`, `useCalendarStore.getState().bootstrap()`.
- Produces: `gdriveApi` in `src/lib/gdriveApi.ts` and `<GoogleDriveBackupSection />`.

- [ ] **Step 1: Create `src/lib/gdriveApi.ts` and write failing Vitest tests in `src/features/settings/components/GoogleDriveBackupSection.test.tsx`**

Tests (mocking `gdriveApi` and `isTauriRuntime`):
- `shows_needs_reauth_banner_when_session_expired`: when `status.needsReauth === true`, renders clear Vietnamese re-auth message + "Đăng nhập lại" button.
- `renders_quota_warning_and_critical_banners`: verifies yellow warning at 86% and red critical warning at 96% (or < 200 MB remaining), plus Northpad `appDataFolder` bytes display.
- `disables_restore_when_snapshot_schema_exceeds_app_schema`: when `snapshot.schemaVersion > appSchemaVersion`, restore button is disabled and upgrade message is shown.
- `requires_confirmation_modal_before_calling_restore_snapshot`: clicking "Khôi phục" opens confirmation modal mentioning 4-module overwrite, Checklist preservation, and automatic local safety backup; `gdriveApi.restoreSnapshot` is NOT called until user clicks confirm.

- [ ] **Step 2: Run Vitest to verify tests fail**

Run: `npx vitest run src/features/settings/components/GoogleDriveBackupSection.test.tsx`
Expected: FAIL.

- [ ] **Step 3: Implement `GoogleDriveBackupSection.tsx` and wire into `BackupSettingsTab.tsx`**

Include all states from Spec Section 4.7: missing config hint, signed-out login + cancel, `needsReauth` banner, signed-in header (avatar/name/email + sign out), Drive `storageQuota` bar + warnings, "Sao lưu ngay" + live `gdrive:progress` bar, 3-snapshot list + restore confirmation modal, and local safety backup rollback section. After restore (cloud or safety), refresh all 4 stores in parallel.

- [ ] **Step 4: Run full frontend typecheck + tests and Rust tests**

Run: `npm run typecheck && npm run test && cargo test --manifest-path src-tauri/Cargo.toml`
Expected: All typechecks and tests PASS.

- [ ] **Step 5: Commit**

Commit `src/lib/gdriveApi.ts`, `src/features/settings/components/GoogleDriveBackupSection.tsx`, `src/features/settings/components/GoogleDriveBackupSection.test.tsx`, `src/features/settings/tabs/BackupSettingsTab.tsx`.
