//! Tauri commands của phân hệ PDF (P0 + P1: import đệ quy, thư mục ảo CRUD,
//! di chuyển/đổi tên/xoá/yêu thích/định vị lại file, lưu thumbnail cache).
//!
//! Chỉ truyền metadata/CRUD qua `invoke`; nội dung PDF & thumbnail đi qua `esach-pdf://`.

use crate::pdf::{metadata, now_ms, page_ops, vault, PdfState};
use rusqlite::{params, Connection, OptionalExtension, Row};
use serde::{Deserialize, Serialize};
use std::collections::HashSet;
use std::path::{Path, PathBuf};
use tauri::{AppHandle, Emitter, State};

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct PdfDocument {
    pub id: String,
    pub hash: String,
    pub folder_id: Option<String>,
    pub title: String,
    pub author: Option<String>,
    pub page_count: i64,
    pub file_size: i64,
    pub storage_mode: String,
    pub file_path: String,
    pub file_exists: bool,
    pub thumb_path: Option<String>,
    pub is_favorite: bool,
    pub status: String,
    pub added_at: i64,
    pub last_opened_at: Option<i64>,
    pub progress_page: Option<i64>,
}

const DOC_SELECT: &str = "SELECT d.id, d.hash, d.folder_id, d.title, d.author, d.page_count, \
     d.file_size, d.storage_mode, d.file_path, d.thumb_path, d.is_favorite, d.status, \
     d.added_at, d.last_opened_at, p.page \
     FROM pdf_documents d \
     LEFT JOIN pdf_progress p ON p.doc_id = d.id";

fn row_to_doc(r: &Row) -> rusqlite::Result<PdfDocument> {
    let file_path: String = r.get(8)?;
    let file_exists = Path::new(&file_path).is_file();
    Ok(PdfDocument {
        id: r.get(0)?,
        hash: r.get(1)?,
        folder_id: r.get(2)?,
        title: r.get(3)?,
        author: r.get(4)?,
        page_count: r.get(5)?,
        file_size: r.get(6)?,
        storage_mode: r.get(7)?,
        file_path,
        file_exists,
        thumb_path: r.get(9)?,
        is_favorite: r.get::<_, i64>(10)? != 0,
        status: r.get(11)?,
        added_at: r.get(12)?,
        last_opened_at: r.get(13)?,
        progress_page: r.get(14)?,
    })
}

fn fetch_doc_by_id(db: &Connection, id: &str) -> Result<PdfDocument, String> {
    db.query_row(
        &format!("{DOC_SELECT} WHERE d.id = ?1 AND d.deleted_at IS NULL"),
        [id],
        row_to_doc,
    )
    .map_err(|_| "không tìm thấy tài liệu".to_string())
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct PdfProgress {
    pub doc_id: String,
    pub page: i64,
    pub scroll_ratio: f64,
    pub zoom: f64,
    pub view_mode: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PdfDocumentDetail {
    pub doc: PdfDocument,
    pub progress: PdfProgress,
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct PdfFolder {
    pub id: String,
    pub name: String,
    pub parent_id: Option<String>,
    pub sort: i64,
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct PdfAnnotation {
    pub id: String,
    pub doc_id: String,
    pub page: i64,
    #[serde(rename = "type")]
    pub ann_type: String,
    pub color: String,
    pub opacity: f64,
    pub payload_json: String,
    pub quote: Option<String>,
    pub body_md: String,
    pub created_at: i64,
    pub updated_at: i64,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreatePdfAnnotationInput {
    pub doc_id: String,
    pub page: i64,
    #[serde(rename = "type")]
    pub ann_type: String,
    pub color: Option<String>,
    pub opacity: Option<f64>,
    pub payload_json: String,
    pub quote: Option<String>,
    pub body_md: Option<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdatePdfAnnotationInput {
    pub id: String,
    pub color: Option<String>,
    pub opacity: Option<f64>,
    pub payload_json: Option<String>,
    pub body_md: Option<String>,
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct PdfBookmark {
    pub id: String,
    pub doc_id: String,
    pub page: i64,
    pub title: String,
    pub created_at: i64,
    pub updated_at: i64,
}

#[derive(Serialize)]
pub struct ImportFailure {
    pub path: String,
    pub error: String,
}

#[derive(Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct ImportReport {
    pub added: Vec<PdfDocument>,
    pub duplicates: u32,
    pub failed: Vec<ImportFailure>,
}

#[derive(Serialize, Clone)]
struct ImportProgress {
    done: usize,
    total: usize,
}

fn lock<'a>(state: &'a State<PdfState>) -> Result<std::sync::MutexGuard<'a, Connection>, String> {
    state.db.lock().map_err(|_| "khoá CSDL PDF bị hỏng".to_string())
}

fn default_title(path: &Path) -> String {
    path.file_stem().and_then(|s| s.to_str()).unwrap_or("Không tên").to_string()
}

/// Import danh sách file/thư mục PDF. `mode`: `"vault"` (mặc định) hoặc `"link"`.
///
/// Duyệt đệ quy thư mục tìm `.pdf`, tính SHA-256 + đọc metadata trên blocking thread
/// và phát sự kiện `pdf://import-progress` về UI.
#[tauri::command]
pub async fn pdf_import_files(
    app: AppHandle,
    state: State<'_, PdfState>,
    paths: Vec<String>,
    folder_id: Option<String>,
    mode: Option<String>,
) -> Result<ImportReport, String> {
    let link = matches!(mode.as_deref(), Some("link"));
    let input_paths: Vec<PathBuf> = paths.into_iter().map(PathBuf::from).collect();
    let pdf_files = vault::collect_pdf_files(&input_paths);
    let total = pdf_files.len();
    let mut report = ImportReport::default();

    for (i, src) in pdf_files.iter().enumerate() {
        let src_clone = src.clone();
        let meta_res = tauri::async_runtime::spawn_blocking(move || metadata::read_pdf_meta(&src_clone))
            .await
            .map_err(|e| format!("luồng đọc file lỗi: {e}"))?;

        match meta_res {
            Ok(meta) => match import_with_meta(&state, src, meta, folder_id.as_deref(), link) {
                Ok(Some(doc)) => report.added.push(doc),
                Ok(None) => report.duplicates += 1,
                Err(e) => report.failed.push(ImportFailure {
                    path: src.to_string_lossy().to_string(),
                    error: e,
                }),
            },
            Err(e) => report.failed.push(ImportFailure {
                path: src.to_string_lossy().to_string(),
                error: format!("đọc file: {e}"),
            }),
        }
        let _ = app.emit("pdf://import-progress", ImportProgress { done: i + 1, total });
    }
    Ok(report)
}

/// `Ok(None)` = đã có tài liệu đang hoạt động cùng SHA-256.
fn import_with_meta(
    state: &PdfState,
    src: &Path,
    meta: metadata::PdfMeta,
    folder_id: Option<&str>,
    link: bool,
) -> Result<Option<PdfDocument>, String> {
    let existing: Option<(String, Option<i64>)> = {
        let db = state.db.lock().map_err(|_| "khoá CSDL PDF bị hỏng".to_string())?;
        db.query_row(
            "SELECT id, deleted_at FROM pdf_documents WHERE hash = ?1",
            [&meta.hash],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .optional()
        .map_err(|e| e.to_string())?
    };

    if let Some((_, None)) = existing {
        return Ok(None);
    }

    let (mode, stored_path) = if link {
        ("link", src.to_path_buf())
    } else {
        let dest = vault::import_to_vault(src, &state.vault_dir, &meta.hash)
            .map_err(|e| format!("copy vào kho: {e}"))?;
        ("vault", dest)
    };

    let now = now_ms();
    let title = meta.title.clone().unwrap_or_else(|| default_title(src));
    let db = state.db.lock().map_err(|_| "khoá CSDL PDF bị hỏng".to_string())?;

    // Nếu trước đó tài liệu cùng hash đã bị xoá mềm, khôi phục bản ghi cũ để không vi phạm UNIQUE(hash).
    let id = if let Some((old_id, Some(_))) = existing {
        db.execute(
            "UPDATE pdf_documents
             SET folder_id = ?2, title = ?3, author = ?4, page_count = ?5, file_size = ?6,
                 storage_mode = ?7, file_path = ?8, deleted_at = NULL, added_at = ?9, updated_at = ?9
             WHERE id = ?1",
            params![
                old_id,
                folder_id,
                title,
                meta.author,
                meta.page_count,
                meta.file_size as i64,
                mode,
                stored_path.to_string_lossy(),
                now
            ],
        )
        .map_err(|e| e.to_string())?;
        old_id
    } else {
        let new_id = uuid::Uuid::new_v4().to_string();
        db.execute(
            "INSERT INTO pdf_documents
               (id, hash, folder_id, title, author, page_count, file_size, storage_mode,
                file_path, added_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?10)",
            params![
                new_id,
                meta.hash,
                folder_id,
                title,
                meta.author,
                meta.page_count,
                meta.file_size as i64,
                mode,
                stored_path.to_string_lossy(),
                now
            ],
        )
        .map_err(|e| e.to_string())?;
        new_id
    };

    fetch_doc_by_id(&db, &id).map(Some)
}

/// Danh sách tài liệu. `folder_id` rỗng/None = tất cả; `query` lọc theo tên/tác giả.
#[tauri::command]
pub fn pdf_list_documents(
    state: State<'_, PdfState>,
    folder_id: Option<String>,
    query: Option<String>,
) -> Result<Vec<PdfDocument>, String> {
    let db = lock(&state)?;
    let like = format!("%{}%", query.unwrap_or_default().replace('%', "\\%").replace('_', "\\_"));
    let sql = format!(
        "{DOC_SELECT}
         WHERE d.deleted_at IS NULL
           AND (?1 IS NULL OR d.folder_id = ?1)
           AND (d.title LIKE ?2 ESCAPE '\\' OR IFNULL(d.author, '') LIKE ?2 ESCAPE '\\')
         ORDER BY COALESCE(d.last_opened_at, d.added_at) DESC"
    );
    let mut stmt = db.prepare(&sql).map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map(params![folder_id, like], row_to_doc)
        .map_err(|e| e.to_string())?;
    rows.collect::<Result<Vec<_>, _>>().map_err(|e| e.to_string())
}

/// Metadata + tiến độ đọc (vài KB); cũng cập nhật `last_opened_at`.
#[tauri::command]
pub fn pdf_get_document(state: State<'_, PdfState>, id: String) -> Result<PdfDocumentDetail, String> {
    let db = lock(&state)?;
    let now = now_ms();
    db.execute(
        "UPDATE pdf_documents SET last_opened_at = ?2 WHERE id = ?1 AND deleted_at IS NULL",
        params![id, now],
    )
    .map_err(|e| e.to_string())?;

    let doc = fetch_doc_by_id(&db, &id)?;

    let progress = db
        .query_row(
            "SELECT page, scroll_ratio, zoom, view_mode FROM pdf_progress WHERE doc_id = ?1",
            [&id],
            |r| {
                Ok(PdfProgress {
                    doc_id: id.clone(),
                    page: r.get(0)?,
                    scroll_ratio: r.get(1)?,
                    zoom: r.get(2)?,
                    view_mode: r.get(3)?,
                })
            },
        )
        .optional()
        .map_err(|e| e.to_string())?
        .unwrap_or(PdfProgress {
            doc_id: id.clone(),
            page: 1,
            scroll_ratio: 0.0,
            zoom: 1.0,
            view_mode: "continuous".into(),
        });

    Ok(PdfDocumentDetail { doc, progress })
}

#[tauri::command]
pub fn pdf_save_progress(state: State<'_, PdfState>, progress: PdfProgress) -> Result<(), String> {
    let db = lock(&state)?;
    db.execute(
        "INSERT INTO pdf_progress (doc_id, page, scroll_ratio, zoom, view_mode, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6)
         ON CONFLICT(doc_id) DO UPDATE SET
           page = excluded.page, scroll_ratio = excluded.scroll_ratio,
           zoom = excluded.zoom, view_mode = excluded.view_mode,
           updated_at = excluded.updated_at",
        params![
            progress.doc_id,
            progress.page,
            progress.scroll_ratio,
            progress.zoom,
            progress.view_mode,
            now_ms()
        ],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
pub fn pdf_rename_document(
    state: State<'_, PdfState>,
    id: String,
    title: String,
) -> Result<PdfDocument, String> {
    let db = lock(&state)?;
    rename_document_inner(&db, &id, &title)
}

fn rename_document_inner(db: &Connection, id: &str, title: &str) -> Result<PdfDocument, String> {
    let title = title.trim();
    if title.is_empty() {
        return Err("tên tài liệu trống".into());
    }
    let changed = db
        .execute(
            "UPDATE pdf_documents SET title = ?2, updated_at = ?3 WHERE id = ?1 AND deleted_at IS NULL",
            params![id, title, now_ms()],
        )
        .map_err(|e| e.to_string())?;
    if changed == 0 {
        return Err("không tìm thấy tài liệu".into());
    }
    fetch_doc_by_id(db, id)
}

#[tauri::command]
pub fn pdf_move_document(
    state: State<'_, PdfState>,
    id: String,
    folder_id: Option<String>,
) -> Result<PdfDocument, String> {
    let db = lock(&state)?;
    move_document_inner(&db, &id, folder_id.as_deref())
}

fn move_document_inner(
    db: &Connection,
    id: &str,
    folder_id: Option<&str>,
) -> Result<PdfDocument, String> {
    let changed = db
        .execute(
            "UPDATE pdf_documents SET folder_id = ?2, updated_at = ?3 WHERE id = ?1 AND deleted_at IS NULL",
            params![id, folder_id, now_ms()],
        )
        .map_err(|e| e.to_string())?;
    if changed == 0 {
        return Err("không tìm thấy tài liệu".into());
    }
    fetch_doc_by_id(db, id)
}

#[tauri::command]
pub fn pdf_toggle_favorite(state: State<'_, PdfState>, id: String) -> Result<bool, String> {
    let db = lock(&state)?;
    toggle_favorite_inner(&db, &id)
}

fn toggle_favorite_inner(db: &Connection, id: &str) -> Result<bool, String> {
    let current: i64 = db
        .query_row(
            "SELECT is_favorite FROM pdf_documents WHERE id = ?1 AND deleted_at IS NULL",
            [id],
            |r| r.get(0),
        )
        .map_err(|_| "không tìm thấy tài liệu".to_string())?;
    let next = if current == 0 { 1 } else { 0 };
    db.execute(
        "UPDATE pdf_documents SET is_favorite = ?2, updated_at = ?3 WHERE id = ?1",
        params![id, next, now_ms()],
    )
    .map_err(|e| e.to_string())?;
    Ok(next != 0)
}

#[tauri::command]
pub fn pdf_delete_document(
    state: State<'_, PdfState>,
    id: String,
    delete_file: Option<bool>,
) -> Result<(), String> {
    let db = lock(&state)?;
    delete_document_inner(&db, &id, delete_file.unwrap_or(false))
}

fn delete_document_inner(db: &Connection, id: &str, delete_file: bool) -> Result<(), String> {
    let info: Option<(String, Option<String>)> = db
        .query_row(
            "SELECT file_path, thumb_path FROM pdf_documents WHERE id = ?1 AND deleted_at IS NULL",
            [id],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .optional()
        .map_err(|e| e.to_string())?;

    let Some((file_path, thumb_path)) = info else {
        return Err("không tìm thấy tài liệu".into());
    };

    if delete_file {
        if let Err(e) = std::fs::remove_file(&file_path) {
            if e.kind() != std::io::ErrorKind::NotFound {
                return Err(format!("không xoá được file trên đĩa: {e}"));
            }
        }
    }

    let now = now_ms();
    db.execute(
        "UPDATE pdf_documents SET deleted_at = ?2, updated_at = ?2 WHERE id = ?1",
        params![id, now],
    )
    .map_err(|e| e.to_string())?;

    if let Some(tp) = thumb_path {
        let _ = std::fs::remove_file(tp);
    }
    Ok(())
}

/// Định vị lại file gốc cho tài liệu chế độ `link` bị di chuyển ngoài OS.
#[tauri::command]
pub fn pdf_relink_document(
    state: State<'_, PdfState>,
    id: String,
    new_path: String,
) -> Result<PdfDocument, String> {
    let path = Path::new(&new_path);
    if !path.is_file() {
        return Err("đường dẫn mới không phải file hợp lệ".into());
    }
    let meta = metadata::read_pdf_meta(path).map_err(|e| format!("đọc file: {e}"))?;
    let db = lock(&state)?;
    let changed = db
        .execute(
            "UPDATE pdf_documents
             SET file_path = ?2, file_size = ?3, page_count = CASE WHEN ?4 > 0 THEN ?4 ELSE page_count END,
                 updated_at = ?5
             WHERE id = ?1 AND deleted_at IS NULL",
            params![id, new_path, meta.file_size as i64, meta.page_count, now_ms()],
        )
        .map_err(|e| e.to_string())?;
    if changed == 0 {
        return Err("không tìm thấy tài liệu".into());
    }
    fetch_doc_by_id(&db, &id)
}

/// Lưu ảnh thumbnail trang 1 (WebP/PNG) vào `pdf_thumbs/<sha256>.webp` và cập nhật `thumb_path`.
#[tauri::command]
pub fn pdf_save_thumbnail(
    state: State<'_, PdfState>,
    id: String,
    bytes: Vec<u8>,
) -> Result<String, String> {
    if bytes.is_empty() {
        return Err("dữ liệu thumbnail trống".into());
    }
    let hash: String = {
        let db = lock(&state)?;
        db.query_row(
            "SELECT hash FROM pdf_documents WHERE id = ?1 AND deleted_at IS NULL",
            [&id],
            |r| r.get(0),
        )
        .map_err(|_| "không tìm thấy tài liệu".to_string())?
    };

    let dest = vault::save_thumbnail(&state.thumbs_dir, &hash, &bytes)
        .map_err(|e| format!("lưu thumbnail: {e}"))?;
    let dest_str = dest.to_string_lossy().to_string();

    let db = lock(&state)?;
    db.execute(
        "UPDATE pdf_documents SET thumb_path = ?2, updated_at = ?3 WHERE id = ?1",
        params![id, dest_str, now_ms()],
    )
    .map_err(|e| e.to_string())?;
    Ok(dest_str)
}

#[tauri::command]
pub fn pdf_list_folders(state: State<'_, PdfState>) -> Result<Vec<PdfFolder>, String> {
    let db = lock(&state)?;
    let mut stmt = db
        .prepare("SELECT id, name, parent_id, sort FROM pdf_folders WHERE deleted_at IS NULL ORDER BY sort, name")
        .map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map([], |r| {
            Ok(PdfFolder { id: r.get(0)?, name: r.get(1)?, parent_id: r.get(2)?, sort: r.get(3)? })
        })
        .map_err(|e| e.to_string())?;
    rows.collect::<Result<Vec<_>, _>>().map_err(|e| e.to_string())
}

#[tauri::command]
pub fn pdf_create_folder(
    state: State<'_, PdfState>,
    name: String,
    parent_id: Option<String>,
) -> Result<PdfFolder, String> {
    let db = lock(&state)?;
    create_folder_inner(&db, &name, parent_id)
}

fn ensure_unique_folder_name(
    db: &Connection,
    name: &str,
    parent_id: Option<&str>,
    exclude_id: Option<&str>,
) -> Result<(), String> {
    let exists: bool = match (parent_id, exclude_id) {
        (Some(pid), Some(ex)) => db
            .query_row(
                "SELECT EXISTS(
                    SELECT 1 FROM pdf_folders
                    WHERE deleted_at IS NULL AND parent_id = ?1
                      AND LOWER(name) = LOWER(?2) AND id != ?3
                )",
                params![pid, name, ex],
                |r| r.get::<_, i64>(0),
            )
            .map(|v| v != 0),
        (Some(pid), None) => db
            .query_row(
                "SELECT EXISTS(
                    SELECT 1 FROM pdf_folders
                    WHERE deleted_at IS NULL AND parent_id = ?1
                      AND LOWER(name) = LOWER(?2)
                )",
                params![pid, name],
                |r| r.get::<_, i64>(0),
            )
            .map(|v| v != 0),
        (None, Some(ex)) => db
            .query_row(
                "SELECT EXISTS(
                    SELECT 1 FROM pdf_folders
                    WHERE deleted_at IS NULL AND parent_id IS NULL
                      AND LOWER(name) = LOWER(?1) AND id != ?2
                )",
                params![name, ex],
                |r| r.get::<_, i64>(0),
            )
            .map(|v| v != 0),
        (None, None) => db
            .query_row(
                "SELECT EXISTS(
                    SELECT 1 FROM pdf_folders
                    WHERE deleted_at IS NULL AND parent_id IS NULL
                      AND LOWER(name) = LOWER(?1)
                )",
                params![name],
                |r| r.get::<_, i64>(0),
            )
            .map(|v| v != 0),
    }
    .map_err(|e| e.to_string())?;

    if exists {
        return Err(format!("thư mục \"{name}\" đã tồn tại ở cùng cấp"));
    }
    Ok(())
}

fn create_folder_inner(
    db: &Connection,
    name: &str,
    parent_id: Option<String>,
) -> Result<PdfFolder, String> {
    let name = name.trim().to_string();
    if name.is_empty() {
        return Err("tên thư mục trống".into());
    }
    ensure_unique_folder_name(db, &name, parent_id.as_deref(), None)?;
    let id = uuid::Uuid::new_v4().to_string();
    let now = now_ms();
    db.execute(
        "INSERT INTO pdf_folders (id, name, parent_id, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?4)",
        params![id, name, parent_id, now],
    )
    .map_err(|e| e.to_string())?;
    Ok(PdfFolder { id, name, parent_id, sort: 0 })
}

#[tauri::command]
pub fn pdf_rename_folder(
    state: State<'_, PdfState>,
    id: String,
    name: String,
) -> Result<PdfFolder, String> {
    let db = lock(&state)?;
    rename_folder_inner(&db, &id, &name)
}

fn rename_folder_inner(db: &Connection, id: &str, name: &str) -> Result<PdfFolder, String> {
    let name = name.trim().to_string();
    if name.is_empty() {
        return Err("tên thư mục trống".into());
    }
    let parent_id: Option<String> = db
        .query_row(
            "SELECT parent_id FROM pdf_folders WHERE id = ?1 AND deleted_at IS NULL",
            [id],
            |r| r.get(0),
        )
        .optional()
        .map_err(|e| e.to_string())?
        .ok_or_else(|| "không tìm thấy thư mục".to_string())?;

    ensure_unique_folder_name(db, &name, parent_id.as_deref(), Some(id))?;

    let changed = db
        .execute(
            "UPDATE pdf_folders SET name = ?2, updated_at = ?3 WHERE id = ?1 AND deleted_at IS NULL",
            params![id, name, now_ms()],
        )
        .map_err(|e| e.to_string())?;
    if changed == 0 {
        return Err("không tìm thấy thư mục".into());
    }
    db.query_row(
        "SELECT id, name, parent_id, sort FROM pdf_folders WHERE id = ?1",
        [id],
        |r| Ok(PdfFolder { id: r.get(0)?, name: r.get(1)?, parent_id: r.get(2)?, sort: r.get(3)? }),
    )
    .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn pdf_move_folder(
    state: State<'_, PdfState>,
    id: String,
    parent_id: Option<String>,
) -> Result<PdfFolder, String> {
    let db = lock(&state)?;
    move_folder_inner(&db, &id, parent_id.as_deref())
}

fn move_folder_inner(
    db: &Connection,
    id: &str,
    parent_id: Option<&str>,
) -> Result<PdfFolder, String> {
    let folder_name: String = db
        .query_row(
            "SELECT name FROM pdf_folders WHERE id = ?1 AND deleted_at IS NULL",
            [id],
            |r| r.get(0),
        )
        .optional()
        .map_err(|e| e.to_string())?
        .ok_or_else(|| "không tìm thấy thư mục".to_string())?;

    if let Some(target_parent) = parent_id {
        if target_parent == id {
            return Err("không thể di chuyển thư mục vào chính nó".into());
        }
        let target_exists: bool = db
            .query_row(
                "SELECT 1 FROM pdf_folders WHERE id = ?1 AND deleted_at IS NULL",
                [target_parent],
                |_| Ok(true),
            )
            .optional()
            .map_err(|e| e.to_string())?
            .unwrap_or(false);
        if !target_exists {
            return Err("thư mục đích không tồn tại hoặc đã bị xoá".into());
        }
        // Chống vòng lặp: kiểm tra target_parent không phải hậu duệ của id.
        let mut cursor = Some(target_parent.to_string());
        let mut visited = HashSet::new();
        while let Some(curr) = cursor {
            if !visited.insert(curr.clone()) {
                break;
            }
            if curr == id {
                return Err("không thể di chuyển thư mục vào thư mục con của nó".into());
            }
            cursor = db
                .query_row(
                    "SELECT parent_id FROM pdf_folders WHERE id = ?1 AND deleted_at IS NULL",
                    [&curr],
                    |r| r.get::<_, Option<String>>(0),
                )
                .optional()
                .map_err(|e| e.to_string())?
                .flatten();
        }
    }

    ensure_unique_folder_name(db, &folder_name, parent_id, Some(id))?;

    let changed = db
        .execute(
            "UPDATE pdf_folders SET parent_id = ?2, updated_at = ?3 WHERE id = ?1 AND deleted_at IS NULL",
            params![id, parent_id, now_ms()],
        )
        .map_err(|e| e.to_string())?;
    if changed == 0 {
        return Err("không tìm thấy thư mục".into());
    }
    db.query_row(
        "SELECT id, name, parent_id, sort FROM pdf_folders WHERE id = ?1",
        [id],
        |r| Ok(PdfFolder { id: r.get(0)?, name: r.get(1)?, parent_id: r.get(2)?, sort: r.get(3)? }),
    )
    .map_err(|e| e.to_string())
}

/// Xoá mềm thư mục và toàn bộ thư mục con.
/// - `delete_documents = false` (mặc định): chuyển tài liệu bên trong về Chưa phân loại (`folder_id = NULL`).
/// - `delete_documents = true`: gỡ liên kết tài liệu bên trong khỏi app (soft-delete trong DB, tuyệt đối không xoá file gốc trên ổ đĩa).
#[tauri::command]
pub fn pdf_delete_folder(
    state: State<'_, PdfState>,
    id: String,
    delete_documents: Option<bool>,
) -> Result<(), String> {
    let db = lock(&state)?;
    delete_folder_inner(&db, &id, delete_documents.unwrap_or(false))
}

fn delete_folder_inner(
    db: &Connection,
    id: &str,
    delete_documents: bool,
) -> Result<(), String> {
    let mut to_delete = vec![id.to_string()];
    let mut idx = 0;
    while idx < to_delete.len() {
        let cur = to_delete[idx].clone();
        idx += 1;
        let mut stmt = db
            .prepare("SELECT id FROM pdf_folders WHERE parent_id = ?1 AND deleted_at IS NULL")
            .map_err(|e| e.to_string())?;
        let children: Vec<String> = stmt
            .query_map([&cur], |r| r.get(0))
            .map_err(|e| e.to_string())?
            .collect::<Result<Vec<_>, _>>()
            .map_err(|e| e.to_string())?;
        to_delete.extend(children);
    }

    let now = now_ms();
    for fid in &to_delete {
        if delete_documents {
            let mut thumb_stmt = db
                .prepare("SELECT thumb_path FROM pdf_documents WHERE folder_id = ?1 AND deleted_at IS NULL")
                .map_err(|e| e.to_string())?;
            let thumbs: Vec<Option<String>> = thumb_stmt
                .query_map([fid], |r| r.get(0))
                .map_err(|e| e.to_string())?
                .collect::<Result<Vec<_>, _>>()
                .map_err(|e| e.to_string())?;
            for tp in thumbs.into_iter().flatten() {
                let _ = std::fs::remove_file(tp);
            }
            db.execute(
                "UPDATE pdf_documents SET deleted_at = ?2, folder_id = NULL, updated_at = ?2 WHERE folder_id = ?1 AND deleted_at IS NULL",
                params![fid, now],
            )
            .map_err(|e| e.to_string())?;
        } else {
            db.execute(
                "UPDATE pdf_documents SET folder_id = NULL, updated_at = ?2 WHERE folder_id = ?1 AND deleted_at IS NULL",
                params![fid, now],
            )
            .map_err(|e| e.to_string())?;
        }
        db.execute(
            "UPDATE pdf_folders SET deleted_at = ?2, updated_at = ?2 WHERE id = ?1 AND deleted_at IS NULL",
            params![fid, now],
        )
        .map_err(|e| e.to_string())?;
    }
    Ok(())
}

// ============================================================================
// P3: Chú thích không phá huỷ (pdf_annotations) & Bookmark trang (pdf_bookmarks)
// ============================================================================

fn row_to_annotation(r: &Row) -> rusqlite::Result<PdfAnnotation> {
    Ok(PdfAnnotation {
        id: r.get(0)?,
        doc_id: r.get(1)?,
        page: r.get(2)?,
        ann_type: r.get(3)?,
        color: r.get(4)?,
        opacity: r.get(5)?,
        payload_json: r.get(6)?,
        quote: r.get(7)?,
        body_md: r.get(8)?,
        created_at: r.get(9)?,
        updated_at: r.get(10)?,
    })
}

const ANN_COLS: &str =
    "id, doc_id, page, type, color, opacity, payload_json, quote, body_md, created_at, updated_at";

#[tauri::command]
pub fn pdf_list_annotations(
    state: State<'_, PdfState>,
    doc_id: String,
) -> Result<Vec<PdfAnnotation>, String> {
    let db = lock(&state)?;
    list_annotations_inner(&db, &doc_id)
}

fn list_annotations_inner(db: &Connection, doc_id: &str) -> Result<Vec<PdfAnnotation>, String> {
    let mut stmt = db
        .prepare(&format!(
            "SELECT {ANN_COLS} FROM pdf_annotations
             WHERE doc_id = ?1 AND deleted_at IS NULL
             ORDER BY page ASC, created_at ASC"
        ))
        .map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map([doc_id], row_to_annotation)
        .map_err(|e| e.to_string())?;
    rows.collect::<Result<Vec<_>, _>>().map_err(|e| e.to_string())
}

#[tauri::command]
pub fn pdf_create_annotation(
    state: State<'_, PdfState>,
    input: CreatePdfAnnotationInput,
) -> Result<PdfAnnotation, String> {
    let db = lock(&state)?;
    create_annotation_inner(&db, input)
}

fn create_annotation_inner(
    db: &Connection,
    input: CreatePdfAnnotationInput,
) -> Result<PdfAnnotation, String> {
    let valid_types = [
        "highlight",
        "underline",
        "strikeout",
        "note",
        "textbox",
        "ink",
        "shape",
        "image",
    ];
    if !valid_types.contains(&input.ann_type.as_str()) {
        return Err(format!("loại chú thích không hợp lệ: {}", input.ann_type));
    }
    let id = uuid::Uuid::new_v4().to_string();
    let now = now_ms();
    let color = input.color.unwrap_or_else(|| "#FDE047".to_string());
    let opacity = input.opacity.unwrap_or(0.4);
    let body_md = input.body_md.unwrap_or_default();

    db.execute(
        "INSERT INTO pdf_annotations
           (id, doc_id, page, type, color, opacity, payload_json, quote, body_md, created_at, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?10)",
        params![
            id,
            input.doc_id,
            input.page,
            input.ann_type,
            color,
            opacity,
            input.payload_json,
            input.quote,
            body_md,
            now
        ],
    )
    .map_err(|e| e.to_string())?;

    db.query_row(
        &format!("SELECT {ANN_COLS} FROM pdf_annotations WHERE id = ?1"),
        [&id],
        row_to_annotation,
    )
    .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn pdf_update_annotation(
    state: State<'_, PdfState>,
    input: UpdatePdfAnnotationInput,
) -> Result<PdfAnnotation, String> {
    let db = lock(&state)?;
    update_annotation_inner(&db, input)
}

fn update_annotation_inner(
    db: &Connection,
    input: UpdatePdfAnnotationInput,
) -> Result<PdfAnnotation, String> {
    let changed = db
        .execute(
            "UPDATE pdf_annotations
             SET color = COALESCE(?2, color),
                 opacity = COALESCE(?3, opacity),
                 payload_json = COALESCE(?4, payload_json),
                 body_md = COALESCE(?5, body_md),
                 updated_at = ?6
             WHERE id = ?1 AND deleted_at IS NULL",
            params![
                input.id,
                input.color,
                input.opacity,
                input.payload_json,
                input.body_md,
                now_ms()
            ],
        )
        .map_err(|e| e.to_string())?;
    if changed == 0 {
        return Err("không tìm thấy chú thích".into());
    }
    db.query_row(
        &format!("SELECT {ANN_COLS} FROM pdf_annotations WHERE id = ?1"),
        [&input.id],
        row_to_annotation,
    )
    .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn pdf_delete_annotation(state: State<'_, PdfState>, id: String) -> Result<(), String> {
    let db = lock(&state)?;
    delete_annotation_inner(&db, &id)
}

fn delete_annotation_inner(db: &Connection, id: &str) -> Result<(), String> {
    let now = now_ms();
    db.execute(
        "UPDATE pdf_annotations SET deleted_at = ?2, updated_at = ?2 WHERE id = ?1 AND deleted_at IS NULL",
        params![id, now],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}

fn row_to_bookmark(r: &Row) -> rusqlite::Result<PdfBookmark> {
    Ok(PdfBookmark {
        id: r.get(0)?,
        doc_id: r.get(1)?,
        page: r.get(2)?,
        title: r.get(3)?,
        created_at: r.get(4)?,
        updated_at: r.get(5)?,
    })
}

#[tauri::command]
pub fn pdf_list_bookmarks(
    state: State<'_, PdfState>,
    doc_id: String,
) -> Result<Vec<PdfBookmark>, String> {
    let db = lock(&state)?;
    list_bookmarks_inner(&db, &doc_id)
}

fn list_bookmarks_inner(db: &Connection, doc_id: &str) -> Result<Vec<PdfBookmark>, String> {
    let mut stmt = db
        .prepare(
            "SELECT id, doc_id, page, title, created_at, updated_at FROM pdf_bookmarks
             WHERE doc_id = ?1 AND deleted_at IS NULL
             ORDER BY page ASC, created_at ASC",
        )
        .map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map([doc_id], row_to_bookmark)
        .map_err(|e| e.to_string())?;
    rows.collect::<Result<Vec<_>, _>>().map_err(|e| e.to_string())
}

#[tauri::command]
pub fn pdf_create_bookmark(
    state: State<'_, PdfState>,
    doc_id: String,
    page: i64,
    title: Option<String>,
) -> Result<PdfBookmark, String> {
    let db = lock(&state)?;
    create_bookmark_inner(&db, &doc_id, page, title.as_deref().unwrap_or(""))
}

fn create_bookmark_inner(
    db: &Connection,
    doc_id: &str,
    page: i64,
    title: &str,
) -> Result<PdfBookmark, String> {
    let id = uuid::Uuid::new_v4().to_string();
    let now = now_ms();
    let title = title.trim();
    db.execute(
        "INSERT INTO pdf_bookmarks (id, doc_id, page, title, created_at, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?5)",
        params![id, doc_id, page, title, now],
    )
    .map_err(|e| e.to_string())?;
    db.query_row(
        "SELECT id, doc_id, page, title, created_at, updated_at FROM pdf_bookmarks WHERE id = ?1",
        [&id],
        row_to_bookmark,
    )
    .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn pdf_update_bookmark(
    state: State<'_, PdfState>,
    id: String,
    title: String,
) -> Result<PdfBookmark, String> {
    let db = lock(&state)?;
    let changed = db
        .execute(
            "UPDATE pdf_bookmarks SET title = ?2, updated_at = ?3 WHERE id = ?1 AND deleted_at IS NULL",
            params![id, title.trim(), now_ms()],
        )
        .map_err(|e| e.to_string())?;
    if changed == 0 {
        return Err("không tìm thấy bookmark".into());
    }
    db.query_row(
        "SELECT id, doc_id, page, title, created_at, updated_at FROM pdf_bookmarks WHERE id = ?1",
        [&id],
        row_to_bookmark,
    )
    .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn pdf_delete_bookmark(state: State<'_, PdfState>, id: String) -> Result<(), String> {
    let db = lock(&state)?;
    delete_bookmark_inner(&db, &id)
}

fn delete_bookmark_inner(db: &Connection, id: &str) -> Result<(), String> {
    let now = now_ms();
    db.execute(
        "UPDATE pdf_bookmarks SET deleted_at = ?2, updated_at = ?2 WHERE id = ?1 AND deleted_at IS NULL",
        params![id, now],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}

// ============================================================================
// P4: Thao tác trang (lopdf), Xuất file nguyên tử & Sao lưu độc lập phân hệ PDF
// ============================================================================

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PdfEditOutput {
    pub output_path: String,
    pub page_count: u32,
    pub imported_doc: Option<PdfDocument>,
}

/// Xoay / xoá / sắp xếp / chèn trang trắng bằng `lopdf`.
/// - `overwrite = true`: ghi đè file hiện tại (tạo backup `.bak` tạm), cập nhật `hash`/`page_count`
///   và ánh xạ lại cột `page` trong `pdf_annotations` & `pdf_bookmarks`.
/// - `overwrite = false`: lưu thành bản mới ở `output_path` và tuỳ chọn nhập vào thư mục ảo.
#[tauri::command]
pub fn pdf_apply_page_ops(
    state: State<'_, PdfState>,
    doc_id: String,
    ops: Vec<page_ops::PageSpec>,
    overwrite: bool,
    output_path: Option<String>,
    add_to_folder_id: Option<String>,
) -> Result<PdfEditOutput, String> {
    let doc = {
        let db = lock(&state)?;
        fetch_doc_by_id(&db, &doc_id)?
    };
    let src_path = PathBuf::from(&doc.file_path);
    if !src_path.is_file() {
        return Err("không tìm thấy file PDF gốc".into());
    }

    if overwrite {
        let bak_path = src_path.with_extension("pdf.bak");
        let _ = std::fs::copy(&src_path, &bak_path);

        let res = match page_ops::apply_page_ops(&src_path, &src_path, &ops) {
            Ok(r) => r,
            Err(e) => {
                if bak_path.is_file() {
                    let _ = std::fs::rename(&bak_path, &src_path);
                }
                return Err(e);
            }
        };
        let _ = std::fs::remove_file(&bak_path);

        let new_meta = metadata::read_pdf_meta(&src_path).map_err(|e| format!("đọc lại PDF: {e}"))?;
        let now = now_ms();
        let db = lock(&state)?;

        // Cập nhật lại page_count, file_size, hash (nếu không đụng hash doc khác)
        let hash_taken: bool = db
            .query_row(
                "SELECT EXISTS(SELECT 1 FROM pdf_documents WHERE hash = ?1 AND id != ?2)",
                params![new_meta.hash, doc_id],
                |r| r.get(0),
            )
            .unwrap_or(false);

        if !hash_taken {
            db.execute(
                "UPDATE pdf_documents SET hash = ?2, page_count = ?3, file_size = ?4, updated_at = ?5 WHERE id = ?1",
                params![doc_id, new_meta.hash, res.page_count as i64, new_meta.file_size as i64, now],
            )
            .map_err(|e| e.to_string())?;
        } else {
            db.execute(
                "UPDATE pdf_documents SET page_count = ?2, file_size = ?3, updated_at = ?4 WHERE id = ?1",
                params![doc_id, res.page_count as i64, new_meta.file_size as i64, now],
            )
            .map_err(|e| e.to_string())?;
        }

        // Ánh xạ lại số trang trong pdf_annotations & pdf_bookmarks theo page_map (spec mục 9)
        let anns = list_annotations_inner(&db, &doc_id)?;
        for ann in anns {
            if let Some(&new_p) = res.page_map.get(&(ann.page as u32)) {
                if new_p as i64 != ann.page {
                    let _ = db.execute(
                        "UPDATE pdf_annotations SET page = ?2, updated_at = ?3 WHERE id = ?1",
                        params![ann.id, new_p as i64, now],
                    );
                }
            } else {
                let _ = db.execute(
                    "UPDATE pdf_annotations SET deleted_at = ?2, updated_at = ?2 WHERE id = ?1",
                    params![ann.id, now],
                );
            }
        }
        let bms = list_bookmarks_inner(&db, &doc_id)?;
        for bm in bms {
            if let Some(&new_p) = res.page_map.get(&(bm.page as u32)) {
                if new_p as i64 != bm.page {
                    let _ = db.execute(
                        "UPDATE pdf_bookmarks SET page = ?2, updated_at = ?3 WHERE id = ?1",
                        params![bm.id, new_p as i64, now],
                    );
                }
            } else {
                let _ = db.execute(
                    "UPDATE pdf_bookmarks SET deleted_at = ?2, updated_at = ?2 WHERE id = ?1",
                    params![bm.id, now],
                );
            }
        }

        let updated_doc = fetch_doc_by_id(&db, &doc_id).ok();
        return Ok(PdfEditOutput {
            output_path: doc.file_path,
            page_count: res.page_count,
            imported_doc: updated_doc,
        });
    }

    let out_str = output_path.ok_or_else(|| "thiếu đường dẫn lưu file mới".to_string())?;
    let out_path = PathBuf::from(&out_str);
    let res = page_ops::apply_page_ops(&src_path, &out_path, &ops)?;

    let imported_doc = if add_to_folder_id.is_some() || true {
        if let Some(folder_opt) = add_to_folder_id {
            let folder_ref = if folder_opt.is_empty() {
                None
            } else {
                Some(folder_opt.as_str())
            };
            let meta = metadata::read_pdf_meta(&out_path).map_err(|e| format!("đọc PDF mới: {e}"))?;
            import_with_meta(&state, &out_path, meta, folder_ref, false)?
        } else {
            None
        }
    } else {
        None
    };

    Ok(PdfEditOutput {
        output_path: out_str,
        page_count: res.page_count,
        imported_doc,
    })
}

/// Tách / trích xuất khoảng trang PDF (vd: `"1-5, 8, 12-15"`) thành file PDF mới.
#[tauri::command]
pub fn pdf_split_document(
    state: State<'_, PdfState>,
    doc_id: String,
    range_spec: String,
    output_path: String,
    add_to_folder_id: Option<String>,
) -> Result<PdfEditOutput, String> {
    let doc = {
        let db = lock(&state)?;
        fetch_doc_by_id(&db, &doc_id)?
    };
    let src_path = PathBuf::from(&doc.file_path);
    let out_path = PathBuf::from(&output_path);
    let page_count = page_ops::split_pdf(&src_path, &out_path, &range_spec)?;

    let imported_doc = if let Some(folder_opt) = add_to_folder_id {
        let folder_ref = if folder_opt.is_empty() {
            None
        } else {
            Some(folder_opt.as_str())
        };
        let meta = metadata::read_pdf_meta(&out_path).map_err(|e| format!("đọc PDF tách: {e}"))?;
        import_with_meta(&state, &out_path, meta, folder_ref, false)?
    } else {
        None
    };

    Ok(PdfEditOutput {
        output_path,
        page_count,
        imported_doc,
    })
}

/// Ghi file PDF do frontend sinh (Flatten Export / Ghép đa định dạng) theo kiểu nguyên tử `.tmp` -> `rename`.
#[tauri::command]
pub fn pdf_write_exported_file(
    state: State<'_, PdfState>,
    output_path: String,
    bytes: Vec<u8>,
    add_to_folder_id: Option<String>,
) -> Result<PdfEditOutput, String> {
    if bytes.is_empty() {
        return Err("dữ liệu PDF xuất rỗng".into());
    }
    let out_path = PathBuf::from(&output_path);
    if let Some(parent) = out_path.parent() {
        std::fs::create_dir_all(parent).map_err(|e| format!("tạo thư mục đích: {e}"))?;
    }
    let tmp = out_path.with_extension("pdf.tmp");
    std::fs::write(&tmp, &bytes).map_err(|e| format!("ghi file tạm: {e}"))?;
    if let Err(e) = std::fs::rename(&tmp, &out_path) {
        let _ = std::fs::remove_file(&tmp);
        return Err(format!("lưu file đích: {e}"));
    }

    let meta = metadata::read_pdf_meta(&out_path).map_err(|e| format!("đọc PDF xuất: {e}"))?;
    let page_count = meta.page_count;

    let imported_doc = if let Some(folder_opt) = add_to_folder_id {
        let folder_ref = if folder_opt.is_empty() {
            None
        } else {
            Some(folder_opt.as_str())
        };
        import_with_meta(&state, &out_path, meta, folder_ref, false)?
    } else {
        None
    };

    Ok(PdfEditOutput {
        output_path,
        page_count,
        imported_doc,
    })
}

/// Đọc byte thô của file cục bộ (hỗ trợ ghép đa định dạng: PDF, PNG, JPG, WebP, TXT, MD).
#[tauri::command]
pub fn pdf_read_raw_file(path: String) -> Result<tauri::ipc::Response, String> {
    let bytes = std::fs::read(&path).map_err(|e| format!("đọc file {path}: {e}"))?;
    Ok(tauri::ipc::Response::new(bytes))
}

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct BackupFolder {
    id: String,
    name: String,
    parent_id: Option<String>,
    sort: i64,
    created_at: i64,
    updated_at: i64,
    deleted_at: Option<i64>,
}

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct BackupDoc {
    id: String,
    hash: String,
    folder_id: Option<String>,
    title: String,
    author: Option<String>,
    is_favorite: i64,
    status: String,
    updated_at: i64,
    deleted_at: Option<i64>,
}

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct BackupProgress {
    doc_hash: String,
    page: i64,
    scroll_ratio: f64,
    zoom: f64,
    view_mode: String,
    updated_at: i64,
}

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct BackupAnnotation {
    id: String,
    doc_hash: String,
    page: i64,
    #[serde(rename = "type")]
    ann_type: String,
    color: String,
    opacity: f64,
    payload_json: String,
    quote: Option<String>,
    body_md: String,
    created_at: i64,
    updated_at: i64,
    deleted_at: Option<i64>,
}

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct BackupBookmark {
    id: String,
    doc_hash: String,
    page: i64,
    title: String,
    created_at: i64,
    updated_at: i64,
    deleted_at: Option<i64>,
}

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct PdfBackupBundle {
    format: String,
    version: u32,
    exported_at: i64,
    folders: Vec<BackupFolder>,
    documents: Vec<BackupDoc>,
    progress: Vec<BackupProgress>,
    annotations: Vec<BackupAnnotation>,
    bookmarks: Vec<BackupBookmark>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PdfBackupReport {
    pub folders: usize,
    pub documents: usize,
    pub progress: usize,
    pub annotations: usize,
    pub bookmarks: usize,
}

/// Xuất gói sao lưu JSON độc lập cho phân hệ PDF (không đính kèm file PDF gốc, nhẹ vài trăm KB).
#[tauri::command]
pub fn pdf_export_backup(
    state: State<'_, PdfState>,
    output_path: String,
) -> Result<PdfBackupReport, String> {
    let db = lock(&state)?;
    export_backup_inner(&db, Path::new(&output_path))
}

fn export_backup_inner(db: &Connection, output_path: &Path) -> Result<PdfBackupReport, String> {
    let folders: Vec<BackupFolder> = db
        .prepare("SELECT id, name, parent_id, sort, created_at, updated_at, deleted_at FROM pdf_folders")
        .map_err(|e| e.to_string())?
        .query_map([], |r| {
            Ok(BackupFolder {
                id: r.get(0)?,
                name: r.get(1)?,
                parent_id: r.get(2)?,
                sort: r.get(3)?,
                created_at: r.get(4)?,
                updated_at: r.get(5)?,
                deleted_at: r.get(6)?,
            })
        })
        .map_err(|e| e.to_string())?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|e| e.to_string())?;

    let documents: Vec<BackupDoc> = db
        .prepare("SELECT id, hash, folder_id, title, author, is_favorite, status, updated_at, deleted_at FROM pdf_documents")
        .map_err(|e| e.to_string())?
        .query_map([], |r| {
            Ok(BackupDoc {
                id: r.get(0)?,
                hash: r.get(1)?,
                folder_id: r.get(2)?,
                title: r.get(3)?,
                author: r.get(4)?,
                is_favorite: r.get(5)?,
                status: r.get(6)?,
                updated_at: r.get(7)?,
                deleted_at: r.get(8)?,
            })
        })
        .map_err(|e| e.to_string())?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|e| e.to_string())?;

    let progress: Vec<BackupProgress> = db
        .prepare(
            "SELECT d.hash, p.page, p.scroll_ratio, p.zoom, p.view_mode, p.updated_at
             FROM pdf_progress p JOIN pdf_documents d ON d.id = p.doc_id",
        )
        .map_err(|e| e.to_string())?
        .query_map([], |r| {
            Ok(BackupProgress {
                doc_hash: r.get(0)?,
                page: r.get(1)?,
                scroll_ratio: r.get(2)?,
                zoom: r.get(3)?,
                view_mode: r.get(4)?,
                updated_at: r.get(5)?,
            })
        })
        .map_err(|e| e.to_string())?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|e| e.to_string())?;

    let annotations: Vec<BackupAnnotation> = db
        .prepare(
            "SELECT a.id, d.hash, a.page, a.type, a.color, a.opacity, a.payload_json, a.quote, a.body_md, a.created_at, a.updated_at, a.deleted_at
             FROM pdf_annotations a JOIN pdf_documents d ON d.id = a.doc_id",
        )
        .map_err(|e| e.to_string())?
        .query_map([], |r| {
            Ok(BackupAnnotation {
                id: r.get(0)?,
                doc_hash: r.get(1)?,
                page: r.get(2)?,
                ann_type: r.get(3)?,
                color: r.get(4)?,
                opacity: r.get(5)?,
                payload_json: r.get(6)?,
                quote: r.get(7)?,
                body_md: r.get(8)?,
                created_at: r.get(9)?,
                updated_at: r.get(10)?,
                deleted_at: r.get(11)?,
            })
        })
        .map_err(|e| e.to_string())?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|e| e.to_string())?;

    let bookmarks: Vec<BackupBookmark> = db
        .prepare(
            "SELECT b.id, d.hash, b.page, b.title, b.created_at, b.updated_at, b.deleted_at
             FROM pdf_bookmarks b JOIN pdf_documents d ON d.id = b.doc_id",
        )
        .map_err(|e| e.to_string())?
        .query_map([], |r| {
            Ok(BackupBookmark {
                id: r.get(0)?,
                doc_hash: r.get(1)?,
                page: r.get(2)?,
                title: r.get(3)?,
                created_at: r.get(4)?,
                updated_at: r.get(5)?,
                deleted_at: r.get(6)?,
            })
        })
        .map_err(|e| e.to_string())?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|e| e.to_string())?;

    let report = PdfBackupReport {
        folders: folders.len(),
        documents: documents.len(),
        progress: progress.len(),
        annotations: annotations.len(),
        bookmarks: bookmarks.len(),
    };

    let bundle = PdfBackupBundle {
        format: "esach-pdf-backup".into(),
        version: 1,
        exported_at: now_ms(),
        folders,
        documents,
        progress,
        annotations,
        bookmarks,
    };

    let json = serde_json::to_string_pretty(&bundle).map_err(|e| e.to_string())?;
    std::fs::write(output_path, json).map_err(|e| format!("ghi file sao lưu: {e}"))?;
    Ok(report)
}

/// Nhập gói sao lưu JSON phân hệ PDF theo quy tắc gộp Last-Writer-Wins (`updated_at`), khớp tài liệu theo `hash`.
#[tauri::command]
pub fn pdf_import_backup(
    state: State<'_, PdfState>,
    input_path: String,
) -> Result<PdfBackupReport, String> {
    let db = lock(&state)?;
    import_backup_inner(&db, Path::new(&input_path))
}

fn import_backup_inner(db: &Connection, input_path: &Path) -> Result<PdfBackupReport, String> {
    let raw = std::fs::read_to_string(input_path).map_err(|e| format!("đọc file sao lưu: {e}"))?;
    let bundle: PdfBackupBundle =
        serde_json::from_str(&raw).map_err(|e| format!("file sao lưu không hợp lệ: {e}"))?;
    if bundle.format != "esach-pdf-backup" {
        return Err("không phải gói sao lưu của phân hệ PDF E-Sách".into());
    }

    let mut merged_folders = 0usize;
    // Chèn thư mục gốc trước, thư mục con sau để không vi phạm FK parent_id
    let mut pending_folders = bundle.folders;
    for _pass in 0..8 {
        if pending_folders.is_empty() {
            break;
        }
        let mut next_pending = Vec::new();
        for f in pending_folders {
            let parent_ok = match &f.parent_id {
                None => true,
                Some(pid) => db
                    .query_row("SELECT EXISTS(SELECT 1 FROM pdf_folders WHERE id = ?1)", [pid], |r| {
                        r.get::<_, bool>(0)
                    })
                    .unwrap_or(false),
            };
            if !parent_ok {
                next_pending.push(f);
                continue;
            }
            let existing_ts: Option<i64> = db
                .query_row("SELECT updated_at FROM pdf_folders WHERE id = ?1", [&f.id], |r| r.get(0))
                .optional()
                .map_err(|e| e.to_string())?;
            if existing_ts.map(|ts| f.updated_at > ts).unwrap_or(true) {
                db.execute(
                    "INSERT INTO pdf_folders (id, name, parent_id, sort, created_at, updated_at, deleted_at)
                     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
                     ON CONFLICT(id) DO UPDATE SET
                       name = excluded.name, parent_id = excluded.parent_id, sort = excluded.sort,
                       updated_at = excluded.updated_at, deleted_at = excluded.deleted_at",
                    params![f.id, f.name, f.parent_id, f.sort, f.created_at, f.updated_at, f.deleted_at],
                )
                .map_err(|e| e.to_string())?;
                merged_folders += 1;
            }
        }
        pending_folders = next_pending;
    }

    // Khớp tài liệu hiện có theo SHA-256 hash
    let mut merged_docs = 0usize;
    for d in &bundle.documents {
        let local: Option<(String, i64)> = db
            .query_row(
                "SELECT id, updated_at FROM pdf_documents WHERE hash = ?1",
                [&d.hash],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .optional()
            .map_err(|e| e.to_string())?;
        if let Some((local_id, local_ts)) = local {
            if d.updated_at > local_ts {
                let _ = db.execute(
                    "UPDATE pdf_documents SET folder_id = ?2, title = ?3, author = ?4, is_favorite = ?5, status = ?6, updated_at = ?7 WHERE id = ?1",
                    params![local_id, d.folder_id, d.title, d.author, d.is_favorite, d.status, d.updated_at],
                );
                merged_docs += 1;
            }
        }
    }

    let lookup_doc_id = |hash: &str| -> Option<String> {
        db.query_row("SELECT id FROM pdf_documents WHERE hash = ?1", [hash], |r| r.get(0))
            .ok()
    };

    let mut merged_progress = 0usize;
    for p in &bundle.progress {
        if let Some(doc_id) = lookup_doc_id(&p.doc_hash) {
            let local_ts: Option<i64> = db
                .query_row("SELECT updated_at FROM pdf_progress WHERE doc_id = ?1", [&doc_id], |r| r.get(0))
                .optional()
                .map_err(|e| e.to_string())?;
            if local_ts.map(|ts| p.updated_at > ts).unwrap_or(true) {
                db.execute(
                    "INSERT INTO pdf_progress (doc_id, page, scroll_ratio, zoom, view_mode, updated_at)
                     VALUES (?1, ?2, ?3, ?4, ?5, ?6)
                     ON CONFLICT(doc_id) DO UPDATE SET
                       page = excluded.page, scroll_ratio = excluded.scroll_ratio,
                       zoom = excluded.zoom, view_mode = excluded.view_mode, updated_at = excluded.updated_at",
                    params![doc_id, p.page, p.scroll_ratio, p.zoom, p.view_mode, p.updated_at],
                )
                .map_err(|e| e.to_string())?;
                merged_progress += 1;
            }
        }
    }

    let mut merged_anns = 0usize;
    for a in &bundle.annotations {
        if let Some(doc_id) = lookup_doc_id(&a.doc_hash) {
            let local_ts: Option<i64> = db
                .query_row("SELECT updated_at FROM pdf_annotations WHERE id = ?1", [&a.id], |r| r.get(0))
                .optional()
                .map_err(|e| e.to_string())?;
            if local_ts.map(|ts| a.updated_at > ts).unwrap_or(true) {
                db.execute(
                    "INSERT INTO pdf_annotations (id, doc_id, page, type, color, opacity, payload_json, quote, body_md, created_at, updated_at, deleted_at)
                     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12)
                     ON CONFLICT(id) DO UPDATE SET
                       page = excluded.page, color = excluded.color, opacity = excluded.opacity,
                       payload_json = excluded.payload_json, quote = excluded.quote, body_md = excluded.body_md,
                       updated_at = excluded.updated_at, deleted_at = excluded.deleted_at",
                    params![a.id, doc_id, a.page, a.ann_type, a.color, a.opacity, a.payload_json, a.quote, a.body_md, a.created_at, a.updated_at, a.deleted_at],
                )
                .map_err(|e| e.to_string())?;
                merged_anns += 1;
            }
        }
    }

    let mut merged_bms = 0usize;
    for b in &bundle.bookmarks {
        if let Some(doc_id) = lookup_doc_id(&b.doc_hash) {
            let local_ts: Option<i64> = db
                .query_row("SELECT updated_at FROM pdf_bookmarks WHERE id = ?1", [&b.id], |r| r.get(0))
                .optional()
                .map_err(|e| e.to_string())?;
            if local_ts.map(|ts| b.updated_at > ts).unwrap_or(true) {
                db.execute(
                    "INSERT INTO pdf_bookmarks (id, doc_id, page, title, created_at, updated_at, deleted_at)
                     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
                     ON CONFLICT(id) DO UPDATE SET
                       page = excluded.page, title = excluded.title,
                       updated_at = excluded.updated_at, deleted_at = excluded.deleted_at",
                    params![b.id, doc_id, b.page, b.title, b.created_at, b.updated_at, b.deleted_at],
                )
                .map_err(|e| e.to_string())?;
                merged_bms += 1;
            }
        }
    }

    Ok(PdfBackupReport {
        folders: merged_folders,
        documents: merged_docs,
        progress: merged_progress,
        annotations: merged_anns,
        bookmarks: merged_bms,
    })
}

fn resolve_real_pdf_path(state: &PdfState, id: &str) -> Result<PathBuf, String> {
    let db = state.db.lock().map_err(|e| format!("DB lock: {e}"))?;
    let raw: String = db
        .query_row(
            "SELECT file_path FROM pdf_documents WHERE id = ?1",
            [id],
            |r| r.get(0),
        )
        .map_err(|_| "Không tìm thấy tài liệu PDF".to_string())?;
    let p = PathBuf::from(&raw);
    Ok(std::fs::canonicalize(&p).unwrap_or(p))
}

#[cfg(target_os = "linux")]
fn path_to_file_uri(path: &Path) -> String {
    use std::os::unix::ffi::OsStrExt;
    let bytes = path.as_os_str().as_bytes();
    let mut out = String::from("file://");
    for &b in bytes {
        let keep = b.is_ascii_alphanumeric() || matches!(b, b'/' | b'-' | b'_' | b'.' | b'~');
        if keep {
            out.push(b as char);
        } else {
            out.push_str(&format!("%{b:02X}"));
        }
    }
    out
}

#[cfg(target_os = "linux")]
fn run_clipboard_cmd(cmd: &str, args: &[&str], input: &[u8]) -> Result<(), String> {
    use std::io::Write;
    use std::process::{Command, Stdio};

    let mut child = Command::new(cmd)
        .args(args)
        .stdin(Stdio::piped())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn()
        .map_err(|e| format!("{cmd}: {e}"))?;
    if let Some(mut stdin) = child.stdin.take() {
        stdin
            .write_all(input)
            .map_err(|e| format!("{cmd} stdin: {e}"))?;
    }
    let status = child.wait().map_err(|e| format!("{cmd} wait: {e}"))?;
    if status.success() {
        Ok(())
    } else {
        Err(format!("{cmd} exited with {status}"))
    }
}

#[cfg(target_os = "linux")]
fn copy_text_os(text: &str) -> Result<(), String> {
    let is_wayland = std::env::var_os("WAYLAND_DISPLAY").is_some();
    if is_wayland && run_clipboard_cmd("wl-copy", &[], text.as_bytes()).is_ok() {
        return Ok(());
    }
    if run_clipboard_cmd("xclip", &["-selection", "clipboard"], text.as_bytes()).is_ok() {
        return Ok(());
    }
    if run_clipboard_cmd("xsel", &["--clipboard", "--input"], text.as_bytes()).is_ok() {
        return Ok(());
    }
    if run_clipboard_cmd("wl-copy", &[], text.as_bytes()).is_ok() {
        return Ok(());
    }
    Err("Không tìm thấy công cụ clipboard (wl-copy / xclip / xsel)".into())
}

#[cfg(target_os = "linux")]
fn copy_file_os(path: &Path) -> Result<(), String> {
    let uri = path_to_file_uri(path);
    let uri_list = format!("{uri}\r\n");
    let gnome_payload = format!("copy\n{uri}\n");
    let is_wayland = std::env::var_os("WAYLAND_DISPLAY").is_some();

    if is_wayland
        && run_clipboard_cmd("wl-copy", &["--type", "text/uri-list"], uri_list.as_bytes()).is_ok()
    {
        return Ok(());
    }
    if run_clipboard_cmd(
        "xclip",
        &["-selection", "clipboard", "-t", "x-special/gnome-copied-files"],
        gnome_payload.as_bytes(),
    )
    .is_ok()
    {
        return Ok(());
    }
    if run_clipboard_cmd("wl-copy", &["--type", "text/uri-list"], uri_list.as_bytes()).is_ok() {
        return Ok(());
    }
    Err("Không thể sao chép tệp vào clipboard (cần wl-copy hoặc xclip)".into())
}

#[cfg(target_os = "windows")]
fn copy_text_os(text: &str) -> Result<(), String> {
    use std::process::Command;
    let escaped = text.replace('\'', "''");
    let status = Command::new("powershell")
        .args([
            "-NoProfile",
            "-NonInteractive",
            "-Command",
            &format!("Set-Clipboard -Value '{escaped}'"),
        ])
        .status()
        .map_err(|e| e.to_string())?;
    if status.success() {
        Ok(())
    } else {
        Err("Set-Clipboard thất bại".into())
    }
}

#[cfg(target_os = "windows")]
fn copy_file_os(path: &Path) -> Result<(), String> {
    use std::process::Command;
    let escaped = path.to_string_lossy().replace('\'', "''");
    let status = Command::new("powershell")
        .args([
            "-NoProfile",
            "-NonInteractive",
            "-Command",
            &format!("Set-Clipboard -Path '{escaped}'"),
        ])
        .status()
        .map_err(|e| e.to_string())?;
    if status.success() {
        Ok(())
    } else {
        Err("Set-Clipboard -Path thất bại".into())
    }
}

#[cfg(target_os = "macos")]
fn copy_text_os(text: &str) -> Result<(), String> {
    use std::io::Write;
    use std::process::{Command, Stdio};
    let mut child = Command::new("pbcopy")
        .stdin(Stdio::piped())
        .spawn()
        .map_err(|e| e.to_string())?;
    if let Some(mut stdin) = child.stdin.take() {
        let _ = stdin.write_all(text.as_bytes());
    }
    let _ = child.wait();
    Ok(())
}

#[cfg(target_os = "macos")]
fn copy_file_os(path: &Path) -> Result<(), String> {
    use std::process::Command;
    let escaped = path.to_string_lossy().replace('"', "\\\"");
    let status = Command::new("osascript")
        .args(["-e", &format!("set the clipboard to (POSIX file \"{escaped}\")")])
        .status()
        .map_err(|e| e.to_string())?;
    if status.success() {
        Ok(())
    } else {
        Err("osascript copy file thất bại".into())
    }
}

/// Lấy đường dẫn thật (canonical path) của tệp PDF và sao chép vào clipboard hệ thống.
#[tauri::command]
pub fn pdf_copy_file_path(state: State<'_, PdfState>, id: String) -> Result<String, String> {
    let real_path = resolve_real_pdf_path(&state, &id)?;
    let text = real_path.to_string_lossy().to_string();
    let _ = copy_text_os(&text);
    Ok(text)
}

/// Sao chép trực tiếp tệp PDF vào clipboard hệ thống để dán (`Ctrl+V`) trong trình quản lý tệp.
#[tauri::command]
pub fn pdf_copy_file(state: State<'_, PdfState>, id: String) -> Result<String, String> {
    let real_path = resolve_real_pdf_path(&state, &id)?;
    if !real_path.is_file() {
        return Err(format!("Tệp không tồn tại trên đĩa: {}", real_path.display()));
    }
    copy_file_os(&real_path)?;
    Ok(real_path.to_string_lossy().to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn test_state(tag: &str) -> (PdfState, PathBuf) {
        let root = std::env::temp_dir().join(format!("esach_pdf_cmd_{tag}_{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&root);
        std::fs::create_dir_all(&root).unwrap();
        let state = PdfState::init(&root.join("test.sqlite"), &root).unwrap();
        (state, root)
    }

    #[test]
    fn folder_crud_and_cycle_prevention() {
        let (state, root) = test_state("folder_crud");
        let db = state.db.lock().unwrap();

        let parent = create_folder_inner(&db, "Học tập", None).unwrap();
        // Không cho trùng tên ở cùng cấp (không phân biệt hoa thường)
        assert!(create_folder_inner(&db, "học tập", None).is_err());
        let child = create_folder_inner(&db, "KTMT", Some(parent.id.clone())).unwrap();

        let renamed = rename_folder_inner(&db, &child.id, "Kiến trúc máy tính").unwrap();
        assert_eq!(renamed.name, "Kiến trúc máy tính");

        // Không cho di chuyển thư mục vào chính nó hoặc vào con của nó
        assert!(move_folder_inner(&db, &parent.id, Some(&parent.id)).is_err());
        assert!(move_folder_inner(&db, &parent.id, Some(&child.id)).is_err());

        // Di chuyển child ra gốc hợp lệ
        let moved = move_folder_inner(&db, &child.id, None).unwrap();
        assert_eq!(moved.parent_id, None);

        // Xoá parent không làm mất doc bên trong
        delete_folder_inner(&db, &parent.id, false).unwrap();
        let remaining: i64 = db
            .query_row("SELECT COUNT(*) FROM pdf_folders WHERE deleted_at IS NULL", [], |r| r.get(0))
            .unwrap();
        assert_eq!(remaining, 1);

        drop(db);
        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn document_lifecycle_and_reimport_after_delete() {
        let (state, root) = test_state("doc_lifecycle");
        let sample_pdf = root.join("sample.pdf");
        std::fs::write(&sample_pdf, b"%PDF-1.4\n%%EOF\n").unwrap();

        let meta = metadata::read_pdf_meta(&sample_pdf).unwrap();
        let doc = import_with_meta(&state, &sample_pdf, meta.clone(), None, false)
            .unwrap()
            .expect("should insert");
        assert_eq!(doc.title, "sample");
        assert!(doc.file_exists);

        // Trùng SHA-256 bị bỏ qua
        assert!(import_with_meta(&state, &sample_pdf, meta.clone(), None, false).unwrap().is_none());

        {
            let db = state.db.lock().unwrap();
            let folder = create_folder_inner(&db, "Sách", None).unwrap();
            let renamed = rename_document_inner(&db, &doc.id, "Giáo trình mẫu").unwrap();
            assert_eq!(renamed.title, "Giáo trình mẫu");

            let moved = move_document_inner(&db, &doc.id, Some(&folder.id)).unwrap();
            assert_eq!(moved.folder_id.as_deref(), Some(folder.id.as_str()));

            assert!(toggle_favorite_inner(&db, &doc.id).unwrap());
            assert!(!toggle_favorite_inner(&db, &doc.id).unwrap());

            delete_document_inner(&db, &doc.id, false).unwrap();
            assert!(std::path::Path::new(&doc.file_path).exists());
        }

        // Import lại cùng file sau khi đã xoá phải khôi phục được
        let restored = import_with_meta(&state, &sample_pdf, meta, None, false)
            .unwrap()
            .expect("should restore soft-deleted doc");
        assert_eq!(restored.id, doc.id);

        {
            let db = state.db.lock().unwrap();
            delete_document_inner(&db, &restored.id, true).unwrap();
            assert!(!std::path::Path::new(&restored.file_path).exists());
        }

        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn annotations_and_bookmarks_crud() {
        let (state, root) = test_state("ann_bm_crud");
        let sample_pdf = root.join("study.pdf");
        std::fs::write(&sample_pdf, b"%PDF-1.4\n%%EOF\n").unwrap();
        let meta = metadata::read_pdf_meta(&sample_pdf).unwrap();
        let doc = import_with_meta(&state, &sample_pdf, meta, None, false)
            .unwrap()
            .unwrap();

        let db = state.db.lock().unwrap();
        let ann = create_annotation_inner(
            &db,
            CreatePdfAnnotationInput {
                doc_id: doc.id.clone(),
                page: 2,
                ann_type: "highlight".into(),
                color: Some("#FDE047".into()),
                opacity: Some(0.45),
                payload_json: r#"{"rects":[{"x":0.1,"y":0.2,"w":0.5,"h":0.03}]}"#.into(),
                quote: Some("Kiến trúc đường ống".into()),
                body_md: Some("Cần nhớ phần này".into()),
            },
        )
        .unwrap();
        assert_eq!(list_annotations_inner(&db, &doc.id).unwrap().len(), 1);

        let updated = update_annotation_inner(
            &db,
            UpdatePdfAnnotationInput {
                id: ann.id.clone(),
                color: Some("#86EFAC".into()),
                opacity: None,
                payload_json: None,
                body_md: Some("Đã cập nhật ghi chú".into()),
            },
        )
        .unwrap();
        assert_eq!(updated.color, "#86EFAC");
        assert_eq!(updated.body_md, "Đã cập nhật ghi chú");

        delete_annotation_inner(&db, &ann.id).unwrap();
        assert!(list_annotations_inner(&db, &doc.id).unwrap().is_empty());

        let bm = create_bookmark_inner(&db, &doc.id, 5, "Chương 2").unwrap();
        assert_eq!(list_bookmarks_inner(&db, &doc.id).unwrap().len(), 1);

        // Kiểm tra xuất & nhập sao lưu LWW độc lập cho phân hệ PDF
        let backup_path = root.join("pdf-backup.json");
        let exp = export_backup_inner(&db, &backup_path).unwrap();
        assert_eq!(exp.documents, 1);
        assert_eq!(exp.bookmarks, 1);

        delete_bookmark_inner(&db, &bm.id).unwrap();
        assert!(list_bookmarks_inner(&db, &doc.id).unwrap().is_empty());

        // Nhập lại backup cũ (updated_at nhỏ hơn thời điểm xoá -> LWW giữ trạng thái đã xoá)
        let _imp = import_backup_inner(&db, &backup_path).unwrap();

        drop(db);
        let _ = std::fs::remove_dir_all(&root);
    }
}
