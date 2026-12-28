//! 4-module snapshot exporter/restorer (EPUB, PDF, Calendar, Markdown — excluding Checklist)
//! and pre-restore local safety backups.

use std::collections::{HashMap, HashSet};
use std::fs::{self, File};
use std::io::{Read, Write};
use std::path::{Path, PathBuf};

use flate2::read::GzDecoder;
use flate2::write::GzEncoder;
use flate2::Compression;
use rusqlite::types::{Value as SqlValue, ValueRef};
use rusqlite::Connection;
use serde::{Deserialize, Serialize};

use crate::calendar;
use crate::db::{now_millis, Database};
use crate::epub;
use crate::error::{AppError, AppResult};
use crate::sync::hash_cache::HashCache;
use crate::sync::{
    LocalSafetyBackupInfo, RestoreReport, SnapshotStats, MAX_LOCAL_SAFETY_BACKUPS,
};

pub const SNAPSHOT_FORMAT_VERSION: u32 = 1;
const SAFETY_BACKUP_DIR_NAME: &str = "local_safety_backups";

/// Exact allowlist of SQLite tables belonging to the 4 backed-up modules.
/// Explicitly excludes: `checklist_tasks`, `checklist_settings`, `app_meta`,
/// `md_repos`, `md_file_prefs`, `md_open_tabs`, `cal_fire_queue`, `cal_events_fts`, `cal_sync_accounts`.
const FOUR_MODULE_TABLES: &[&str] = &[
    // EPUB & general app settings
    "books",
    "progress",
    "highlights",
    "notes",
    "tags",
    "item_tags",
    "color_labels",
    "categories",
    "book_categories",
    "settings",
    // PDF
    "pdf_folders",
    "pdf_documents",
    "pdf_progress",
    "pdf_annotations",
    "pdf_bookmarks",
    // Calendar
    "cal_calendars",
    "cal_events",
    "cal_reminders",
    "cal_attendees",
    "cal_attachments",
    "cal_tags",
    "cal_event_tags",
    "cal_links",
    "cal_shift_templates",
    "cal_shift_patterns",
    "cal_terms",
    "cal_courses",
    "cal_period_map",
    "cal_settings",
    // Markdown (standalone only, excluding md_repos / md_file_prefs / md_open_tabs)
    "md_folders",
    "md_documents",
    "md_settings",
    "md_snippets",
];

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "t", content = "v")]
pub enum SqlCell {
    N,
    I(i64),
    R(f64),
    T(String),
    B(Vec<u8>),
}

impl SqlCell {
    fn from_ref(v: ValueRef<'_>) -> Self {
        match v {
            ValueRef::Null => Self::N,
            ValueRef::Integer(i) => Self::I(i),
            ValueRef::Real(r) => Self::R(r),
            ValueRef::Text(bytes) => Self::T(String::from_utf8_lossy(bytes).to_string()),
            ValueRef::Blob(bytes) => Self::B(bytes.to_vec()),
        }
    }

    fn to_sql_value(&self) -> SqlValue {
        match self {
            Self::N => SqlValue::Null,
            Self::I(i) => SqlValue::Integer(*i),
            Self::R(r) => SqlValue::Real(*r),
            Self::T(s) => SqlValue::Text(s.clone()),
            Self::B(b) => SqlValue::Blob(b.clone()),
        }
    }

    fn as_str(&self) -> Option<&str> {
        match self {
            Self::T(s) => Some(s.as_str()),
            _ => None,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TableDump {
    pub columns: Vec<String>,
    pub rows: Vec<Vec<SqlCell>>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BlobRef {
    pub sha256: String,
    /// `"epub" | "pdf" | "md_doc" | "md_asset"`
    pub category: String,
    pub size: u64,
    /// Relative destination path under `app_data_dir`, e.g. `books/<hash>.epub`, `pdf_vault/<hash>.pdf`, `md_vault/<id>.md`, `md_vault/assets/<filename>`
    pub rel_path: String,
    /// Associated record ID (`books.id`, `pdf_documents.id`, `md_documents.id`) if applicable
    pub record_id: Option<String>,
}

#[derive(Debug, Clone)]
pub struct LocalBlobSource {
    pub sha256: String,
    pub category: String,
    pub size: u64,
    pub source_path: PathBuf,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CloudSnapshotPayload {
    pub format_version: u32,
    pub schema_version: u32,
    pub created_at: i64,
    pub device_id: String,
    pub app_version: String,
    pub tables: HashMap<String, TableDump>,
    pub blobs: Vec<BlobRef>,
    pub stats: SnapshotStats,
}

pub fn collect_local_snapshot(
    db: &Database,
    app_data_dir: &Path,
    app_version: &str,
    hash_cache: &mut HashCache,
) -> AppResult<(CloudSnapshotPayload, Vec<LocalBlobSource>, SnapshotStats)> {
    let schema_version = db.get_schema_version()?;
    let device_id = db.get_device_id()?;

    let mut tables: HashMap<String, TableDump> = HashMap::new();
    {
        let conn = db.lock_conn_pub()?;
        for &table in FOUR_MODULE_TABLES {
            if table_exists(&conn, table)? {
                tables.insert(table.to_string(), dump_table(&conn, table)?);
            }
        }
    }

    let mut blobs: Vec<BlobRef> = Vec::new();
    let mut unique_sources: HashMap<String, LocalBlobSource> = HashMap::new();

    // 1. EPUB files
    if let Some(books_dump) = tables.get("books") {
        let id_idx = col_idx(books_dump, "id");
        let hash_idx = col_idx(books_dump, "hash");
        let fp_idx = col_idx(books_dump, "file_path");
        if let (Some(i_id), Some(i_hash), Some(i_fp)) = (id_idx, hash_idx, fp_idx) {
            for row in &books_dump.rows {
                let Some(id) = row.get(i_id).and_then(|c| c.as_str()) else {
                    continue;
                };
                let Some(book_hash) = row.get(i_hash).and_then(|c| c.as_str()) else {
                    continue;
                };
                if let Some(fp) = row.get(i_fp).and_then(|c| c.as_str()) {
                    let path = Path::new(fp);
                    if path.is_file() {
                        if let Ok(hr) = hash_cache.hash_file(path) {
                            blobs.push(BlobRef {
                                sha256: hr.sha256.clone(),
                                category: "epub".to_string(),
                                size: hr.size,
                                rel_path: format!("books/{book_hash}.epub"),
                                record_id: Some(id.to_string()),
                            });
                            unique_sources
                                .entry(hr.sha256.clone())
                                .or_insert_with(|| LocalBlobSource {
                                    sha256: hr.sha256,
                                    category: "epub".to_string(),
                                    size: hr.size,
                                    source_path: path.to_path_buf(),
                                });
                        }
                    }
                }
            }
        }
    }

    // 2. PDF files (both vault and link if file exists on disk)
    if let Some(pdf_dump) = tables.get("pdf_documents") {
        let id_idx = col_idx(pdf_dump, "id");
        let hash_idx = col_idx(pdf_dump, "hash");
        let fp_idx = col_idx(pdf_dump, "file_path");
        let del_idx = col_idx(pdf_dump, "deleted_at");
        if let (Some(i_id), Some(i_hash), Some(i_fp)) = (id_idx, hash_idx, fp_idx) {
            for row in &pdf_dump.rows {
                if del_idx
                    .and_then(|idx| row.get(idx))
                    .map(|c| !matches!(c, SqlCell::N))
                    .unwrap_or(false)
                {
                    continue;
                }
                let Some(id) = row.get(i_id).and_then(|c| c.as_str()) else {
                    continue;
                };
                let Some(pdf_hash) = row.get(i_hash).and_then(|c| c.as_str()) else {
                    continue;
                };
                if let Some(fp) = row.get(i_fp).and_then(|c| c.as_str()) {
                    let path = Path::new(fp);
                    if path.is_file() {
                        if let Ok(hr) = hash_cache.hash_file(path) {
                            blobs.push(BlobRef {
                                sha256: hr.sha256.clone(),
                                category: "pdf".to_string(),
                                size: hr.size,
                                rel_path: format!("pdf_vault/{pdf_hash}.pdf"),
                                record_id: Some(id.to_string()),
                            });
                            unique_sources
                                .entry(hr.sha256.clone())
                                .or_insert_with(|| LocalBlobSource {
                                    sha256: hr.sha256,
                                    category: "pdf".to_string(),
                                    size: hr.size,
                                    source_path: path.to_path_buf(),
                                });
                        }
                    }
                }
            }
        }
    }

    // 3. Markdown standalone docs
    if let Some(md_dump) = tables.get("md_documents") {
        let id_idx = col_idx(md_dump, "id");
        let fp_idx = col_idx(md_dump, "file_path");
        let del_idx = col_idx(md_dump, "deleted_at");
        if let (Some(i_id), Some(i_fp)) = (id_idx, fp_idx) {
            for row in &md_dump.rows {
                if del_idx
                    .and_then(|idx| row.get(idx))
                    .map(|c| !matches!(c, SqlCell::N))
                    .unwrap_or(false)
                {
                    continue;
                }
                let Some(id) = row.get(i_id).and_then(|c| c.as_str()) else {
                    continue;
                };
                if let Some(fp) = row.get(i_fp).and_then(|c| c.as_str()) {
                    let path = Path::new(fp);
                    if path.is_file() {
                        if let Ok(hr) = hash_cache.hash_file(path) {
                            blobs.push(BlobRef {
                                sha256: hr.sha256.clone(),
                                category: "md_doc".to_string(),
                                size: hr.size,
                                rel_path: format!("md_vault/{id}.md"),
                                record_id: Some(id.to_string()),
                            });
                            unique_sources
                                .entry(hr.sha256.clone())
                                .or_insert_with(|| LocalBlobSource {
                                    sha256: hr.sha256,
                                    category: "md_doc".to_string(),
                                    size: hr.size,
                                    source_path: path.to_path_buf(),
                                });
                        }
                    }
                }
            }
        }
    }

    // 4. Markdown assets (`md_vault/assets/**`, including per-doc subdirectories `md_vault/assets/<doc_id>/*`)
    let mut md_assets_count = 0usize;
    let assets_dir = app_data_dir.join("md_vault").join("assets");
    if assets_dir.is_dir() {
        let mut entries = Vec::new();
        collect_files_recursive(&assets_dir, &mut entries);
        entries.sort();
        for path in entries {
            let Ok(rel_under_assets) = path.strip_prefix(&assets_dir) else {
                continue;
            };
            let rel_unix = rel_under_assets
                .components()
                .filter_map(|c| match c {
                    std::path::Component::Normal(os) => os.to_str(),
                    _ => None,
                })
                .collect::<Vec<_>>()
                .join("/");
            if rel_unix.is_empty() {
                continue;
            }
            if let Ok(hr) = hash_cache.hash_file(&path) {
                md_assets_count += 1;
                blobs.push(BlobRef {
                    sha256: hr.sha256.clone(),
                    category: "md_asset".to_string(),
                    size: hr.size,
                    rel_path: format!("md_vault/assets/{rel_unix}"),
                    record_id: None,
                });
                unique_sources
                    .entry(hr.sha256.clone())
                    .or_insert_with(|| LocalBlobSource {
                        sha256: hr.sha256,
                        category: "md_asset".to_string(),
                        size: hr.size,
                        source_path: path,
                    });
            }
        }
    }

    let _ = hash_cache.save();

    let total_blob_bytes: u64 = unique_sources.values().map(|b| b.size).sum();
    let stats = SnapshotStats {
        epub_books: count_active(&tables, "books", None),
        epub_highlights: count_active(&tables, "highlights", Some("deleted_at")),
        epub_notes: count_active(&tables, "notes", Some("deleted_at")),
        pdf_documents: count_active(&tables, "pdf_documents", Some("deleted_at")),
        pdf_annotations: count_active(&tables, "pdf_annotations", Some("deleted_at")),
        calendar_calendars: count_active(&tables, "cal_calendars", None),
        calendar_events: count_active(&tables, "cal_events", Some("deleted_at")),
        markdown_docs: count_active(&tables, "md_documents", Some("deleted_at")),
        markdown_assets: md_assets_count,
        total_blob_bytes,
    };

    let payload = CloudSnapshotPayload {
        format_version: SNAPSHOT_FORMAT_VERSION,
        schema_version,
        created_at: now_millis(),
        device_id,
        app_version: app_version.to_string(),
        tables,
        blobs,
        stats: stats.clone(),
    };

    let mut sources: Vec<LocalBlobSource> = unique_sources.into_values().collect();
    sources.sort_by(|a, b| a.sha256.cmp(&b.sha256));

    Ok((payload, sources, stats))
}

pub fn write_snapshot_gz(payload: &CloudSnapshotPayload, dest: &Path) -> AppResult<u64> {
    if let Some(parent) = dest.parent() {
        fs::create_dir_all(parent)?;
    }
    let json = serde_json::to_vec(payload)
        .map_err(|e| AppError::InvalidInput(format!("Serialize snapshot failed: {e}")))?;
    let tmp = dest.with_extension("gz.tmp");
    {
        let file = File::create(&tmp)?;
        let mut encoder = GzEncoder::new(file, Compression::default());
        encoder.write_all(&json)?;
        encoder.finish()?;
    }
    fs::rename(&tmp, dest)?;
    Ok(fs::metadata(dest)?.len())
}

pub fn read_snapshot_gz(path: &Path) -> AppResult<CloudSnapshotPayload> {
    let file = File::open(path)?;
    let mut decoder = GzDecoder::new(file);
    let mut buf = Vec::new();
    decoder.read_to_end(&mut buf)?;
    let payload: CloudSnapshotPayload = serde_json::from_slice(&buf)
        .map_err(|e| AppError::InvalidInput(format!("Invalid snapshot JSON: {e}")))?;
    if payload.format_version > SNAPSHOT_FORMAT_VERSION {
        return Err(AppError::IncompatibleSchema(format!(
            "Định dạng bản sao lưu (v{}) mới hơn phiên bản ứng dụng hỗ trợ (v{}). Vui lòng cập nhật Northpad.",
            payload.format_version, SNAPSHOT_FORMAT_VERSION
        )));
    }
    Ok(payload)
}

pub fn apply_snapshot_restore(
    db: &Database,
    app_data_dir: &Path,
    payload: &CloudSnapshotPayload,
    blob_files: &HashMap<String, PathBuf>,
) -> AppResult<RestoreReport> {
    let current_schema = db.get_schema_version()?;
    if payload.schema_version > current_schema {
        return Err(AppError::IncompatibleSchema(format!(
            "Bản sao lưu được tạo bởi phiên bản Northpad mới hơn (schema v{} > v{}). Vui lòng cập nhật ứng dụng trước khi khôi phục.",
            payload.schema_version, current_schema
        )));
    }

    // 1. Validate all blob target paths & precompute destinations/covers BEFORE touching live files or DB
    let mut book_path_by_id: HashMap<String, (String, Option<String>)> = HashMap::new();
    let mut pdf_path_by_id: HashMap<String, String> = HashMap::new();
    let mut md_path_by_id: HashMap<String, String> = HashMap::new();
    let mut planned_copies: Vec<(PathBuf, PathBuf)> = Vec::new();
    let mut planned_covers: Vec<(PathBuf, Vec<u8>)> = Vec::new();

    let covers_dir = app_data_dir.join("covers");

    for bref in &payload.blobs {
        let dest = safe_join_rel_for_category(app_data_dir, &bref.rel_path, &bref.category)?;
        let Some(src) = blob_files.get(&bref.sha256) else {
            continue;
        };
        if !src.is_file() {
            continue;
        }
        let dest_str = dest.to_string_lossy().to_string();
        planned_copies.push((src.clone(), dest.clone()));

        match bref.category.as_str() {
            "epub" => {
                if let Some(ref rid) = bref.record_id {
                    let cover_path = epub::parse_epub(src).ok().and_then(|m| {
                        match (m.cover_bytes, m.cover_ext) {
                            (Some(bytes), Some(ext)) => {
                                let cpath = covers_dir.join(format!("{}.{ext}", bref.sha256));
                                let cpath_str = cpath.to_string_lossy().to_string();
                                planned_covers.push((cpath, bytes));
                                Some(cpath_str)
                            }
                            _ => None,
                        }
                    });
                    book_path_by_id.insert(rid.clone(), (dest_str, cover_path));
                }
            }
            "pdf" => {
                if let Some(ref rid) = bref.record_id {
                    pdf_path_by_id.insert(rid.clone(), dest_str);
                }
            }
            "md_doc" => {
                if let Some(ref rid) = bref.record_id {
                    md_path_by_id.insert(rid.clone(), dest_str);
                }
            }
            _ => {}
        }
    }

    // 2. Apply SQLite restore FIRST in a single atomic transaction (touching ONLY the 4 modules)
    //    so if any DB validation or constraint fails, zero live files on disk have been overwritten.
    {
        let mut conn = db.lock_conn_pub()?;
        // Ensure PDF & Markdown schemas exist if restoring into a fresh DB
        conn.execute_batch(include_str!("../db/migrations/003_pdf_module.sql"))?;
        conn.execute_batch(include_str!("../db/migrations/005_markdown_module.sql"))?;

        // Validate every column name against actual table schema before modifying anything
        for &table in FOUR_MODULE_TABLES {
            if let Some(dump) = payload.tables.get(table) {
                let allowed_cols = table_columns(&conn, table)?;
                for col in &dump.columns {
                    if !allowed_cols.contains(col) {
                        return Err(AppError::InvalidInput(format!(
                            "Cột không hợp lệ '{col}' trong bảng '{table}' của snapshot."
                        )));
                    }
                }
            }
        }

        // Disable foreign keys outside transaction, then re-enable after commit
        conn.execute_batch("PRAGMA foreign_keys = OFF;")?;
        let tx_res = (|| -> AppResult<()> {
            let tx = conn.transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)?;

            // Option A: When restoring an older snapshot whose `books` dump lacks `is_favorite`,
            // preserve local favorite flags by file hash within the same atomic transaction.
            let preserve_local_favorites = payload
                .tables
                .get("books")
                .map(|dump| !dump.columns.iter().any(|c| c == "is_favorite"))
                .unwrap_or(false);

            let mut preserved_fav_hashes: HashSet<String> = HashSet::new();
            if preserve_local_favorites && table_exists(&tx, "books")? {
                let mut stmt = tx.prepare(
                    "SELECT hash FROM books
                     WHERE is_favorite != 0 AND hash IS NOT NULL AND TRIM(hash) != ''",
                )?;
                let rows = stmt.query_map([], |row| row.get::<_, String>(0))?;
                for r in rows {
                    preserved_fav_hashes.insert(r?);
                }
            }

            // Clear only the 4 modules' tables + derived cal_fire_queue
            for &table in FOUR_MODULE_TABLES.iter().rev() {
                if table_exists(&tx, table)? {
                    tx.execute(&format!("DELETE FROM {table}"), [])?;
                }
            }
            if table_exists(&tx, "cal_fire_queue")? {
                tx.execute("DELETE FROM cal_fire_queue", [])?;
            }

            // Re-insert each table from snapshot with double-quoted validated column identifiers
            for &table in FOUR_MODULE_TABLES {
                let Some(dump) = payload.tables.get(table) else {
                    continue;
                };
                if dump.columns.is_empty() || dump.rows.is_empty() {
                    continue;
                }
                let cols_sql = dump
                    .columns
                    .iter()
                    .map(|c| format!("\"{}\"", c.replace('"', "\"\"")))
                    .collect::<Vec<_>>()
                    .join(", ");
                let placeholders: Vec<String> =
                    (1..=dump.columns.len()).map(|i| format!("?{i}")).collect();
                let sql = format!(
                    "INSERT INTO \"{table}\" ({cols_sql}) VALUES ({})",
                    placeholders.join(", ")
                );
                let mut stmt = tx.prepare(&sql)?;

                for row in &dump.rows {
                    let mut values: Vec<SqlValue> = row.iter().map(|c| c.to_sql_value()).collect();
                    remap_row_paths(
                        table,
                        &dump.columns,
                        &mut values,
                        &book_path_by_id,
                        &pdf_path_by_id,
                        &md_path_by_id,
                    );
                    stmt.execute(rusqlite::params_from_iter(values.iter()))?;
                }
            }

            if !preserved_fav_hashes.is_empty() {
                let mut upd = tx.prepare("UPDATE books SET is_favorite = 1 WHERE hash = ?1")?;
                for hash in &preserved_fav_hashes {
                    upd.execute([hash])?;
                }
            }

            tx.commit()?;
            Ok(())
        })();
        let _ = conn.execute_batch("PRAGMA foreign_keys = ON;");
        tx_res?;

        // Rebuild Calendar reminder fire queue after restore
        let _ = calendar::reminders::rebuild_fire_queue(&mut conn, calendar::db::now_unix());
    }

    // 3. Only after DB commit succeeded, write blobs and covers atomically to disk
    fs::create_dir_all(&covers_dir)?;
    for (src, dest) in planned_copies {
        copy_atomic(&src, &dest)?;
    }
    for (cpath, bytes) in planned_covers {
        let _ = write_bytes_atomic(&cpath, &bytes);
    }

    Ok(RestoreReport {
        snapshot_id: String::new(),
        blobs_downloaded: 0,
        blobs_reused_local: 0,
        safety_backup_id: None,
        stats: payload.stats.clone(),
    })
}

pub fn create_local_safety_backup(
    db: &Database,
    app_data_dir: &Path,
    app_version: &str,
    hash_cache: &mut HashCache,
) -> AppResult<LocalSafetyBackupInfo> {
    let (payload, sources, stats) = collect_local_snapshot(db, app_data_dir, app_version, hash_cache)?;
    let backups_root = app_data_dir.join(SAFETY_BACKUP_DIR_NAME);
    fs::create_dir_all(&backups_root)?;

    let ts = chrono::Local::now().format("%Y%m%d-%H%M%S").to_string();
    let short = &uuid::Uuid::new_v4().to_string()[..6];
    let backup_id = format!("pre-restore-{ts}-{short}");
    let dir = backups_root.join(&backup_id);
    fs::create_dir_all(&dir)?;

    let snap_path = dir.join("snapshot.json.gz");
    let size_bytes = write_snapshot_gz(&payload, &snap_path)?;

    // Save copies of md_doc and md_asset blobs that might be overwritten in-place
    let blobs_dir = dir.join("blobs");
    fs::create_dir_all(&blobs_dir)?;
    let mut files_manifest: HashMap<String, String> = HashMap::new();
    for src in &sources {
        if matches!(src.category.as_str(), "md_doc" | "md_asset") && src.source_path.is_file() {
            let dest = blobs_dir.join(&src.sha256);
            if !dest.exists() {
                copy_atomic(&src.source_path, &dest)?;
            }
            files_manifest.insert(src.sha256.clone(), dest.to_string_lossy().to_string());
        } else {
            files_manifest.insert(
                src.sha256.clone(),
                src.source_path.to_string_lossy().to_string(),
            );
        }
    }
    let manifest_bytes = serde_json::to_vec(&files_manifest).map_err(|e| {
        AppError::InvalidInput(format!("Serialize safety files_manifest failed: {e}"))
    })?;
    write_bytes_atomic(&dir.join("files_manifest.json"), &manifest_bytes)?;

    let info = LocalSafetyBackupInfo {
        id: backup_id,
        created_at: payload.created_at,
        schema_version: payload.schema_version,
        size_bytes,
        stats,
    };
    let meta_bytes = serde_json::to_vec_pretty(&info)
        .map_err(|e| AppError::InvalidInput(format!("Serialize safety meta failed: {e}")))?;
    write_bytes_atomic(&dir.join("meta.json"), &meta_bytes)?;

    // Rotate to keep max MAX_LOCAL_SAFETY_BACKUPS newest
    let mut all = list_local_safety_backups(app_data_dir)?;
    if all.len() > MAX_LOCAL_SAFETY_BACKUPS {
        for old in all.drain(MAX_LOCAL_SAFETY_BACKUPS..) {
            let _ = fs::remove_dir_all(backups_root.join(&old.id));
        }
    }

    Ok(info)
}

pub fn list_local_safety_backups(app_data_dir: &Path) -> AppResult<Vec<LocalSafetyBackupInfo>> {
    let backups_root = app_data_dir.join(SAFETY_BACKUP_DIR_NAME);
    if !backups_root.is_dir() {
        return Ok(Vec::new());
    }
    let mut out = Vec::new();
    for entry in fs::read_dir(&backups_root)?.flatten() {
        let p = entry.path();
        if !p.is_dir() {
            continue;
        }
        let meta_path = p.join("meta.json");
        if let Ok(raw) = fs::read_to_string(&meta_path) {
            if let Ok(info) = serde_json::from_str::<LocalSafetyBackupInfo>(&raw) {
                out.push(info);
            }
        }
    }
    out.sort_by(|a, b| b.created_at.cmp(&a.created_at));
    Ok(out)
}

pub fn restore_local_safety_backup(
    db: &Database,
    app_data_dir: &Path,
    backup_id: &str,
) -> AppResult<RestoreReport> {
    if backup_id.contains("..") || backup_id.contains('/') || backup_id.contains('\\') {
        return Err(AppError::InvalidInput("Invalid safety backup ID".to_string()));
    }
    let dir = app_data_dir.join(SAFETY_BACKUP_DIR_NAME).join(backup_id);
    let snap_path = dir.join("snapshot.json.gz");
    if !snap_path.is_file() {
        return Err(AppError::NotFound(format!(
            "Không tìm thấy bản sao lưu an toàn {backup_id}"
        )));
    }
    let payload = read_snapshot_gz(&snap_path)?;
    let mut blob_map: HashMap<String, PathBuf> = HashMap::new();
    if let Ok(raw) = fs::read_to_string(dir.join("files_manifest.json")) {
        if let Ok(parsed) = serde_json::from_str::<HashMap<String, String>>(&raw) {
            for (h, p) in parsed {
                let pb = PathBuf::from(p);
                if pb.is_file() {
                    blob_map.insert(h, pb);
                }
            }
        }
    }
    let mut report = apply_snapshot_restore(db, app_data_dir, &payload, &blob_map)?;
    report.snapshot_id = backup_id.to_string();
    Ok(report)
}

/// Find any local files in `app_data_dir` that already match the requested blob hashes.
pub fn find_local_matching_blobs(
    app_data_dir: &Path,
    needed_hashes: &HashSet<String>,
    hash_cache: &mut HashCache,
) -> HashMap<String, PathBuf> {
    let mut found = HashMap::new();
    let dirs = [
        app_data_dir.join("books"),
        app_data_dir.join("pdf_vault"),
        app_data_dir.join("md_vault"),
    ];
    let mut all_files = Vec::new();
    for dir in dirs {
        if dir.is_dir() {
            collect_files_recursive(&dir, &mut all_files);
        }
    }
    for p in all_files {
        if let Ok(hr) = hash_cache.hash_file(&p) {
            if needed_hashes.contains(&hr.sha256) {
                found.entry(hr.sha256).or_insert(p);
            }
        }
    }
    let _ = hash_cache.save();
    found
}

pub fn dir_total_bytes(dir: &Path) -> u64 {
    if !dir.is_dir() {
        return 0;
    }
    let mut files = Vec::new();
    collect_files_recursive(dir, &mut files);
    files
        .iter()
        .filter_map(|p| fs::metadata(p).ok().map(|m| m.len()))
        .sum()
}

fn collect_files_recursive(dir: &Path, out: &mut Vec<PathBuf>) {
    let Ok(rd) = fs::read_dir(dir) else {
        return;
    };
    for entry in rd.flatten() {
        let p = entry.path();
        if p.is_dir() {
            collect_files_recursive(&p, out);
        } else if p.is_file() {
            let is_tmp = p
                .file_name()
                .and_then(|n| n.to_str())
                .map(|n| n.contains(".tmp.") || n.ends_with(".tmp"))
                .unwrap_or(false);
            if !is_tmp {
                out.push(p);
            }
        }
    }
}

fn table_columns(conn: &Connection, table: &str) -> AppResult<HashSet<String>> {
    let mut stmt = conn.prepare(&format!("PRAGMA table_info(\"{table}\")"))?;
    let rows = stmt.query_map([], |row| row.get::<_, String>(1))?;
    let mut cols = HashSet::new();
    for r in rows {
        cols.insert(r?);
    }
    Ok(cols)
}

fn remap_row_paths(
    table: &str,
    columns: &[String],
    values: &mut [SqlValue],
    book_paths: &HashMap<String, (String, Option<String>)>,
    pdf_paths: &HashMap<String, String>,
    md_paths: &HashMap<String, String>,
) {
    let get_id = || -> Option<String> {
        let idx = columns.iter().position(|c| c == "id")?;
        match values.get(idx)? {
            SqlValue::Text(s) => Some(s.clone()),
            _ => None,
        }
    };

    match table {
        "books" => {
            if let Some(id) = get_id() {
                if let Some((fp, cover)) = book_paths.get(&id) {
                    if let Some(idx) = columns.iter().position(|c| c == "file_path") {
                        values[idx] = SqlValue::Text(fp.clone());
                    }
                    if let Some(idx) = columns.iter().position(|c| c == "cover_path") {
                        values[idx] = match cover {
                            Some(c) => SqlValue::Text(c.clone()),
                            None => SqlValue::Null,
                        };
                    }
                }
            }
        }
        "pdf_documents" => {
            if let Some(id) = get_id() {
                if let Some(fp) = pdf_paths.get(&id) {
                    if let Some(idx) = columns.iter().position(|c| c == "file_path") {
                        values[idx] = SqlValue::Text(fp.clone());
                    }
                    if let Some(idx) = columns.iter().position(|c| c == "storage_mode") {
                        values[idx] = SqlValue::Text("vault".to_string());
                    }
                    if let Some(idx) = columns.iter().position(|c| c == "thumb_path") {
                        values[idx] = SqlValue::Null;
                    }
                }
            }
        }
        "md_documents" => {
            if let Some(id) = get_id() {
                if let Some(fp) = md_paths.get(&id) {
                    if let Some(idx) = columns.iter().position(|c| c == "file_path") {
                        values[idx] = SqlValue::Text(fp.clone());
                    }
                    if let Some(idx) = columns.iter().position(|c| c == "storage_mode") {
                        values[idx] = SqlValue::Text("vault".to_string());
                    }
                }
            }
        }
        _ => {}
    }
}

fn table_exists(conn: &Connection, table: &str) -> AppResult<bool> {
    let count: i64 = conn.query_row(
        "SELECT COUNT(1) FROM sqlite_master WHERE type = 'table' AND name = ?1",
        [table],
        |row| row.get(0),
    )?;
    Ok(count > 0)
}

fn dump_table(conn: &Connection, table: &str) -> AppResult<TableDump> {
    let mut stmt = conn.prepare(&format!("SELECT * FROM {table}"))?;
    let col_count = stmt.column_count();
    let columns: Vec<String> = (0..col_count)
        .map(|i| stmt.column_name(i).unwrap_or("").to_string())
        .collect();
    let rows_iter = stmt.query_map([], |row| {
        let mut cells = Vec::with_capacity(col_count);
        for i in 0..col_count {
            cells.push(SqlCell::from_ref(row.get_ref(i)?));
        }
        Ok(cells)
    })?;
    let mut rows = Vec::new();
    for r in rows_iter {
        rows.push(r?);
    }
    Ok(TableDump { columns, rows })
}

fn col_idx(dump: &TableDump, name: &str) -> Option<usize> {
    dump.columns.iter().position(|c| c == name)
}

fn count_active(
    tables: &HashMap<String, TableDump>,
    table: &str,
    deleted_col: Option<&str>,
) -> usize {
    let Some(dump) = tables.get(table) else {
        return 0;
    };
    let Some(del_name) = deleted_col else {
        return dump.rows.len();
    };
    let Some(idx) = col_idx(dump, del_name) else {
        return dump.rows.len();
    };
    dump.rows
        .iter()
        .filter(|r| matches!(r.get(idx), Some(SqlCell::N) | None))
        .count()
}

fn safe_join_rel_for_category(base: &Path, rel: &str, category: &str) -> AppResult<PathBuf> {
    let expected_prefix = match category {
        "epub" => "books/",
        "pdf" => "pdf_vault/",
        "md_doc" => "md_vault/",
        "md_asset" => "md_vault/assets/",
        _ => {
            return Err(AppError::InvalidInput(format!(
                "Loại blob không hợp lệ trong snapshot: {category}"
            )));
        }
    };
    if !rel.starts_with(expected_prefix) || rel.len() <= expected_prefix.len() {
        return Err(AppError::InvalidInput(format!(
            "Đường dẫn blob '{rel}' không khớp thư mục cho phép '{expected_prefix}'."
        )));
    }
    let rel_path = Path::new(rel);
    if rel_path.is_absolute()
        || !rel_path
            .components()
            .all(|c| matches!(c, std::path::Component::Normal(_)))
    {
        return Err(AppError::InvalidInput(format!(
            "Đường dẫn tương đối không an toàn trong snapshot: {rel}"
        )));
    }
    Ok(base.join(rel_path))
}

fn copy_atomic(src: &Path, dest: &Path) -> AppResult<()> {
    if src == dest {
        return Ok(());
    }
    if let Some(parent) = dest.parent() {
        fs::create_dir_all(parent)?;
    }
    let tmp = dest.with_extension(format!("tmp.{}", uuid::Uuid::new_v4()));
    fs::copy(src, &tmp)?;
    if let Err(e) = fs::rename(&tmp, dest) {
        let _ = fs::remove_file(&tmp);
        return Err(e.into());
    }
    Ok(())
}

fn write_bytes_atomic(dest: &Path, bytes: &[u8]) -> AppResult<()> {
    if let Some(parent) = dest.parent() {
        fs::create_dir_all(parent)?;
    }
    let tmp = dest.with_extension(format!("tmp.{}", uuid::Uuid::new_v4()));
    fs::write(&tmp, bytes)?;
    if let Err(e) = fs::rename(&tmp, dest) {
        let _ = fs::remove_file(&tmp);
        return Err(e.into());
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::{Database, NewBook};
    use crate::sync::hash_cache::HashCache;
    use std::collections::HashMap;

    fn setup_full_db(dir: &std::path::Path) -> Database {
        let db_path = dir.join("esach.sqlite");
        let db = Database::open(&db_path).unwrap();
        {
            let conn = db.lock_conn_pub().unwrap();
            conn.execute_batch(include_str!("../db/migrations/003_pdf_module.sql"))
                .unwrap();
            conn.execute_batch(include_str!("../db/migrations/005_markdown_module.sql"))
                .unwrap();
        }
        db
    }

    #[test]
    fn four_module_roundtrip_preserves_checklist_and_md_repos() {
        let dir1 = std::env::temp_dir().join(format!("esach_snap1_{}", uuid::Uuid::new_v4()));
        let dir2 = std::env::temp_dir().join(format!("esach_snap2_{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(dir1.join("books")).unwrap();
        std::fs::create_dir_all(dir1.join("pdf_vault")).unwrap();
        std::fs::create_dir_all(dir1.join("md_vault/assets")).unwrap();
        std::fs::create_dir_all(&dir2).unwrap();

        let db1 = setup_full_db(&dir1);
        let epub_path = dir1.join("books/h_epub_1.epub");
        std::fs::write(&epub_path, b"fake epub bytes").unwrap();
        let book = db1
            .insert_book(NewBook {
                hash: "h_epub_1".into(),
                title: Some("Rust Book".into()),
                author: Some("Steve".into()),
                language: Some("en".into()),
                cover_path: None,
                file_path: epub_path.to_string_lossy().to_string(),
            })
            .unwrap();
        db1.save_progress(&book.id, Some("cfi1"), 0.42).unwrap();

        let pdf_path = dir1.join("pdf_vault/h_pdf_1.pdf");
        std::fs::write(&pdf_path, b"%PDF-1.4 sample").unwrap();
        let md_path = dir1.join("md_vault/doc1.md");
        std::fs::write(&md_path, b"# Hello Markdown\n![img](assets/pic.png)").unwrap();
        let asset_path = dir1.join("md_vault/assets/pic.png");
        std::fs::write(&asset_path, b"\x89PNG fake image").unwrap();

        {
            let conn = db1.lock_conn_pub().unwrap();
            conn.execute(
                "INSERT INTO pdf_folders (id, name, parent_id, sort, created_at, updated_at) VALUES ('pf1','Papers',NULL,0,100,100)",
                [],
            )
            .unwrap();
            conn.execute(
                "INSERT INTO pdf_documents (id, hash, folder_id, title, page_count, file_size, storage_mode, file_path, is_favorite, status, added_at, updated_at)
                 VALUES ('pd1','h_pdf_1','pf1','Paper 1',10,15,'vault',?1,1,'reading',100,100)",
                [pdf_path.to_string_lossy().to_string()],
            )
            .unwrap();
            conn.execute(
                "INSERT INTO cal_calendars (id, name, type, color, tzid, visible, read_only, sort_order, created_at, updated_at)
                 VALUES (10,'Work','personal','#0284c7','Asia/Ho_Chi_Minh',1,0,0,100,100)",
                [],
            )
            .unwrap();
            conn.execute(
                "INSERT INTO cal_events (id, calendar_id, uid, kind, title, all_day, start_utc, end_utc, status, busy, visibility, sequence, created_at, updated_at)
                 VALUES (20,10,'uid-1','event','Design Review',0,1700000000,1700003600,'confirmed',1,'default',0,100,100)",
                [],
            )
            .unwrap();
            conn.execute(
                "INSERT INTO md_folders (id, name, parent_id, sort, created_at, updated_at) VALUES ('mf1','Notes',NULL,0,100,100)",
                [],
            )
            .unwrap();
            conn.execute(
                "INSERT INTO md_documents (id, folder_id, title, storage_mode, file_path, is_favorite, word_count, created_at, updated_at)
                 VALUES ('md1','mf1','Hello','vault',?1,0,2,100,100)",
                [md_path.to_string_lossy().to_string()],
            )
            .unwrap();
            conn.execute(
                "INSERT INTO checklist_tasks (title, status) VALUES ('DB1 checklist ignored', 'todo')",
                [],
            )
            .unwrap();
        }

        let mut hc1 = HashCache::load(&dir1.join("gdrive_hash_cache.json"));
        let (payload, blobs, stats) =
            collect_local_snapshot(&db1, &dir1, "1.5.1", &mut hc1).unwrap();
        assert_eq!(stats.epub_books, 1);
        assert_eq!(stats.pdf_documents, 1);
        assert_eq!(stats.calendar_events, 1);
        assert_eq!(stats.markdown_docs, 1);
        assert_eq!(stats.markdown_assets, 1);
        assert_eq!(blobs.len(), 4);

        let gz_path = dir1.join("snap.json.gz");
        write_snapshot_gz(&payload, &gz_path).unwrap();
        let decoded = read_snapshot_gz(&gz_path).unwrap();

        let db2 = setup_full_db(&dir2);
        let db2_device_id = db2.get_device_id().unwrap();
        {
            let conn = db2.lock_conn_pub().unwrap();
            conn.execute(
                "INSERT INTO checklist_tasks (title, status) VALUES ('Keep me', 'todo')",
                [],
            )
            .unwrap();
            conn.execute(
                "INSERT INTO md_repos (id, name, root_path, is_git, sort, expanded, show_all_files, added_at, updated_at)
                 VALUES ('r1','MyRepo','/tmp/myrepo',1,0,1,0,100,100)",
                [],
            )
            .unwrap();
        }

        let blob_map: HashMap<String, std::path::PathBuf> =
            blobs.into_iter().map(|b| (b.sha256, b.source_path)).collect();
        apply_snapshot_restore(&db2, &dir2, &decoded, &blob_map).unwrap();

        assert_eq!(db2.get_device_id().unwrap(), db2_device_id);
        assert_eq!(db2.list_books().unwrap().len(), 1);
        assert_eq!(
            db2.list_books().unwrap()[0].title.as_deref(),
            Some("Rust Book")
        );
        assert!(dir2.join("md_vault/assets/pic.png").is_file());

        {
            let conn = db2.lock_conn_pub().unwrap();
            let cl_titles: Vec<String> = conn
                .prepare("SELECT title FROM checklist_tasks")
                .unwrap()
                .query_map([], |r| r.get(0))
                .unwrap()
                .map(|r| r.unwrap())
                .collect();
            assert_eq!(cl_titles, vec!["Keep me".to_string()]);

            let repo_count: i64 = conn
                .query_row("SELECT COUNT(1) FROM md_repos WHERE id = 'r1'", [], |r| {
                    r.get(0)
                })
                .unwrap();
            assert_eq!(repo_count, 1);

            let fts_hits: i64 = conn
                .query_row(
                    "SELECT COUNT(1) FROM cal_events_fts WHERE cal_events_fts MATCH 'Design'",
                    [],
                    |r| r.get(0),
                )
                .unwrap();
            assert_eq!(fts_hits, 1);
        }

        let _ = std::fs::remove_dir_all(&dir1);
        let _ = std::fs::remove_dir_all(&dir2);
    }

    #[test]
    fn restore_rejects_newer_schema_version() {
        let dir = std::env::temp_dir().join(format!("esach_schema_{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&dir).unwrap();
        let db = setup_full_db(&dir);
        let mut hc = HashCache::load(&dir.join("gdrive_hash_cache.json"));
        let (mut payload, _, _) = collect_local_snapshot(&db, &dir, "1.5.1", &mut hc).unwrap();
        payload.schema_version = db.get_schema_version().unwrap() + 1;

        let err = apply_snapshot_restore(&db, &dir, &payload, &HashMap::new()).unwrap_err();
        assert!(matches!(err, AppError::IncompatibleSchema(_)));
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn safety_backup_rotates_to_max_three_and_can_rollback() {
        let dir = std::env::temp_dir().join(format!("esach_safe_{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&dir).unwrap();
        let db = setup_full_db(&dir);
        db.set_setting("theme", "dark").unwrap();

        let mut hc = HashCache::load(&dir.join("gdrive_hash_cache.json"));
        for _ in 0..4 {
            create_local_safety_backup(&db, &dir, "1.5.1", &mut hc).unwrap();
            std::thread::sleep(std::time::Duration::from_millis(15));
        }

        let list = list_local_safety_backups(&dir).unwrap();
        assert_eq!(list.len(), 3);

        db.set_setting("theme", "light").unwrap();
        restore_local_safety_backup(&db, &dir, &list[0].id).unwrap();
        let settings = db.get_settings().unwrap();
        let theme = settings.iter().find(|s| s.key == "theme").unwrap();
        assert_eq!(theme.value, "dark");

        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn nested_markdown_assets_are_backed_up_and_filename_stays_stable() {
        let dir1 = std::env::temp_dir().join(format!("esach_mdnest1_{}", uuid::Uuid::new_v4()));
        let dir2 = std::env::temp_dir().join(format!("esach_mdnest2_{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(dir1.join("md_vault/assets/md1")).unwrap();
        std::fs::create_dir_all(&dir2).unwrap();

        let db1 = setup_full_db(&dir1);
        let md_path = dir1.join("md_vault/md1.md");
        std::fs::write(&md_path, b"# Note").unwrap();
        let nested_img = dir1.join("md_vault/assets/md1/pic.png");
        std::fs::write(&nested_img, b"\x89PNG nested").unwrap();
        {
            let conn = db1.lock_conn_pub().unwrap();
            conn.execute(
                "INSERT INTO md_documents (id, folder_id, title, storage_mode, file_path, is_favorite, word_count, created_at, updated_at)
                 VALUES ('md1',NULL,'Note','vault',?1,0,1,100,100)",
                [md_path.to_string_lossy().to_string()],
            )
            .unwrap();
        }

        let mut hc1 = HashCache::load(&dir1.join("gdrive_hash_cache.json"));
        let (p1, blobs1, stats1) = collect_local_snapshot(&db1, &dir1, "1.5.1", &mut hc1).unwrap();
        assert_eq!(stats1.markdown_assets, 1);
        assert!(p1
            .blobs
            .iter()
            .any(|b| b.rel_path == "md_vault/assets/md1/pic.png"));
        assert!(p1.blobs.iter().any(|b| b.rel_path == "md_vault/md1.md"));

        let db2 = setup_full_db(&dir2);
        let blob_map: HashMap<String, PathBuf> = blobs1
            .into_iter()
            .map(|b| (b.sha256, b.source_path))
            .collect();
        apply_snapshot_restore(&db2, &dir2, &p1, &blob_map).unwrap();
        assert!(dir2.join("md_vault/assets/md1/pic.png").is_file());
        assert!(dir2.join("md_vault/md1.md").is_file());

        // Second backup from restored dir must keep exact rel_path without prefix growth
        let mut hc2 = HashCache::load(&dir2.join("gdrive_hash_cache.json"));
        let (p2, _, _) = collect_local_snapshot(&db2, &dir2, "1.5.1", &mut hc2).unwrap();
        assert!(p2.blobs.iter().any(|b| b.rel_path == "md_vault/md1.md"));

        // Local matching blobs must find nested asset too
        let asset_sha = p2
            .blobs
            .iter()
            .find(|b| b.rel_path == "md_vault/assets/md1/pic.png")
            .unwrap()
            .sha256
            .clone();
        let needed = HashSet::from([asset_sha.clone()]);
        let found = find_local_matching_blobs(&dir2, &needed, &mut hc2);
        assert!(found.contains_key(&asset_sha));

        let _ = std::fs::remove_dir_all(&dir1);
        let _ = std::fs::remove_dir_all(&dir2);
    }

    #[test]
    fn restore_rejects_disallowed_rel_path_and_unknown_sql_columns() {
        let dir = std::env::temp_dir().join(format!("esach_sec_{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&dir).unwrap();
        let db = setup_full_db(&dir);
        let evil_blob = dir.join("evil.bin");
        std::fs::write(&evil_blob, b"evil").unwrap();

        let mut hc = HashCache::load(&dir.join("gdrive_hash_cache.json"));
        let (mut payload, _, _) = collect_local_snapshot(&db, &dir, "1.5.1", &mut hc).unwrap();
        payload.blobs.push(BlobRef {
            sha256: "abc".into(),
            category: "md_asset".into(),
            size: 4,
            rel_path: "google-oauth.json".into(),
            record_id: None,
        });
        let err = apply_snapshot_restore(
            &db,
            &dir,
            &payload,
            &HashMap::from([("abc".into(), evil_blob.clone())]),
        )
        .unwrap_err();
        assert!(matches!(err, AppError::InvalidInput(_)));
        assert!(!dir.join("google-oauth.json").exists());

        // Unknown / injected SQL column name must be rejected before touching disk
        payload.blobs.clear();
        payload.tables.insert(
            "settings".into(),
            TableDump {
                columns: vec!["key".into(), "value, (SELECT 1)".into(), "updated_at".into()],
                rows: vec![vec![
                    SqlCell::T("k".into()),
                    SqlCell::T("v".into()),
                    SqlCell::I(1),
                ]],
            },
        );
        let err2 = apply_snapshot_restore(&db, &dir, &payload, &HashMap::new()).unwrap_err();
        assert!(matches!(err2, AppError::InvalidInput(_)));

        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn restore_old_snapshot_preserves_local_favorites_and_new_snapshot_applies_exact_values() {
        let dir1 = std::env::temp_dir().join(format!("esach_fav_snap1_{}", uuid::Uuid::new_v4()));
        let dir2 = std::env::temp_dir().join(format!("esach_fav_snap2_{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&dir1).unwrap();
        std::fs::create_dir_all(&dir2).unwrap();

        let db1 = setup_full_db(&dir1);
        let b_fav = db1
            .insert_book(crate::db::NewBook {
                hash: "hash_fav_keep".into(),
                title: Some("Fav Book".into()),
                author: None,
                language: None,
                cover_path: None,
                file_path: dir1.join("books/hash_fav_keep.epub").to_string_lossy().to_string(),
            })
            .unwrap();
        let b_plain = db1
            .insert_book(crate::db::NewBook {
                hash: "hash_plain".into(),
                title: Some("Plain Book".into()),
                author: None,
                language: None,
                cover_path: None,
                file_path: dir1.join("books/hash_plain.epub").to_string_lossy().to_string(),
            })
            .unwrap();

        let mut hc = HashCache::load(&dir1.join("gdrive_hash_cache.json"));
        let (new_payload, _, _) = collect_local_snapshot(&db1, &dir1, "1.7.0", &mut hc).unwrap();

        // Simulate an older v5 snapshot by stripping the `is_favorite` column from `books`
        let mut old_payload = new_payload.clone();
        old_payload.schema_version = 5;
        if let Some(books_dump) = old_payload.tables.get_mut("books") {
            if let Some(fav_idx) = books_dump.columns.iter().position(|c| c == "is_favorite") {
                books_dump.columns.remove(fav_idx);
                for row in &mut books_dump.rows {
                    row.remove(fav_idx);
                }
            }
        }

        // Local db2 has `hash_fav_keep` marked favorite = true
        let db2 = setup_full_db(&dir2);
        let local_b = db2
            .insert_book(crate::db::NewBook {
                hash: "hash_fav_keep".into(),
                title: Some("Fav Book".into()),
                author: None,
                language: None,
                cover_path: None,
                file_path: dir2.join("books/hash_fav_keep.epub").to_string_lossy().to_string(),
            })
            .unwrap();
        db2.set_book_favorite(&[local_b.id.clone()], true).unwrap();

        // 1. Restoring old snapshot (no is_favorite column) must preserve local favorite by hash
        apply_snapshot_restore(&db2, &dir2, &old_payload, &HashMap::new()).unwrap();
        let restored_fav = db2.get_book(&b_fav.id).unwrap();
        let restored_plain = db2.get_book(&b_plain.id).unwrap();
        assert!(restored_fav.is_favorite, "old snapshot must preserve local favorite");
        assert!(!restored_plain.is_favorite);

        // 2. Restoring new snapshot (has is_favorite = 0 for b_fav) must apply snapshot's exact value
        apply_snapshot_restore(&db2, &dir2, &new_payload, &HashMap::new()).unwrap();
        assert!(
            !db2.get_book(&b_fav.id).unwrap().is_favorite,
            "new snapshot must apply exact is_favorite from snapshot"
        );

        let _ = std::fs::remove_dir_all(&dir1);
        let _ = std::fs::remove_dir_all(&dir2);
    }

    #[test]
    fn restore_mid_transaction_error_rolls_back_database_unchanged() {
        let dir = std::env::temp_dir().join(format!("esach_rb_{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&dir).unwrap();
        let db = setup_full_db(&dir);

        let orig = db
            .insert_book(crate::db::NewBook {
                hash: "orig_hash".into(),
                title: Some("Original Book".into()),
                author: None,
                language: None,
                cover_path: None,
                file_path: dir.join("books/orig_hash.epub").to_string_lossy().to_string(),
            })
            .unwrap();
        db.set_book_favorite(&[orig.id.clone()], true).unwrap();

        let mut hc = HashCache::load(&dir.join("gdrive_hash_cache.json"));
        let (mut bad_payload, _, _) = collect_local_snapshot(&db, &dir, "1.7.0", &mut hc).unwrap();

        // Inject a CHECK constraint violation (`status = 'invalid_status'`) inside `books`
        // so the transaction fails mid-INSERT after DELETE FROM books has already executed.
        if let Some(books_dump) = bad_payload.tables.get_mut("books") {
            let status_idx = books_dump
                .columns
                .iter()
                .position(|c| c == "status")
                .unwrap();
            if let Some(first_row) = books_dump.rows.first_mut() {
                first_row[status_idx] = SqlCell::T("invalid_status".into());
            }
        }

        let err = apply_snapshot_restore(&db, &dir, &bad_payload, &HashMap::new());
        assert!(err.is_err(), "restore must fail on constraint violation");

        // Database must be completely unchanged after rollback
        let after = db.get_book(&orig.id).unwrap();
        assert_eq!(after.title.as_deref(), Some("Original Book"));
        assert!(after.is_favorite, "favorite flag must remain intact after rollback");

        let _ = std::fs::remove_dir_all(&dir);
    }
}
