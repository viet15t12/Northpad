use std::collections::HashMap;
use std::fs::File;
use std::io::{Read, Write};
use std::path::Path;

use rusqlite::params;
use serde::{Deserialize, Serialize};
use zip::write::SimpleFileOptions;
use zip::{CompressionMethod, ZipArchive, ZipWriter};

use crate::db::models::{Category, ColorLabel, SettingEntry};
use crate::db::{now_millis, Database, NewBook};
use crate::epub;
use crate::error::{AppError, AppResult};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupPayload {
    pub schema_version: u32,
    pub exported_at: i64,
    pub device_id: String,
    pub books: Vec<BackupBook>,
    pub progress: Vec<BackupProgress>,
    pub highlights: Vec<BackupHighlight>,
    pub notes: Vec<BackupNote>,
    pub categories: Vec<Category>,
    pub color_labels: Vec<ColorLabel>,
    pub settings: Vec<SettingEntry>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupBook {
    pub hash: String,
    pub title: Option<String>,
    pub author: Option<String>,
    pub language: Option<String>,
    pub added_at: i64,
    pub last_opened_at: Option<i64>,
    pub status: String,
    pub category_ids: Vec<String>,
    #[serde(default)]
    pub is_favorite: bool,
    pub has_epub: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupProgress {
    pub book_hash: String,
    pub cfi: Option<String>,
    pub percent: f64,
    pub updated_at: i64,
    pub device_id: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupHighlight {
    pub id: String,
    pub book_hash: String,
    pub cfi_range: String,
    pub quote: Option<String>,
    pub chapter: Option<String>,
    pub color: String,
    pub style: String,
    pub created_at: i64,
    pub updated_at: i64,
    pub deleted_at: Option<i64>,
    pub device_id: Option<String>,
    pub tags: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupNote {
    pub id: String,
    pub book_hash: String,
    #[serde(rename = "type")]
    pub note_type: String,
    pub highlight_id: Option<String>,
    pub cfi: Option<String>,
    pub chapter: Option<String>,
    pub title: Option<String>,
    pub body_md: String,
    pub created_at: i64,
    pub updated_at: i64,
    pub deleted_at: Option<i64>,
    pub device_id: Option<String>,
    pub tags: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupExportResult {
    pub output_path: String,
    pub books_count: usize,
    pub highlights_count: usize,
    pub notes_count: usize,
    pub epubs_included: usize,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupImportResult {
    pub books_imported: usize,
    pub books_matched: usize,
    pub highlights_merged: usize,
    pub notes_merged: usize,
    pub categories_merged: usize,
    pub progress_merged: usize,
}

pub fn export_backup_zip(
    db: &Database,
    output_path: &Path,
    include_epubs: bool,
) -> AppResult<BackupExportResult> {
    let books = db.list_books()?;
    let book_hash_by_id: HashMap<String, String> =
        books.iter().map(|b| (b.id.clone(), b.hash.clone())).collect();

    let (progress, highlights, notes, categories) = {
        let conn = db.lock_conn_pub()?;

        // Progress
        let mut prog_out = Vec::new();
        {
            let mut stmt = conn.prepare(
                "SELECT book_id, cfi, percent, updated_at, device_id FROM progress",
            )?;
            let rows = stmt.query_map([], |row| {
                Ok((
                    row.get::<_, String>(0)?,
                    row.get::<_, Option<String>>(1)?,
                    row.get::<_, f64>(2)?,
                    row.get::<_, i64>(3)?,
                    row.get::<_, Option<String>>(4)?,
                ))
            })?;
            for r in rows {
                let (book_id, cfi, percent, updated_at, device_id) = r?;
                if let Some(book_hash) = book_hash_by_id.get(&book_id) {
                    prog_out.push(BackupProgress {
                        book_hash: book_hash.clone(),
                        cfi,
                        percent,
                        updated_at,
                        device_id,
                    });
                }
            }
        }

        // Load tags maps for highlights & notes
        let mut tag_map: HashMap<(String, String), Vec<String>> = HashMap::new();
        {
            let mut stmt = conn.prepare(
                "SELECT it.item_id, it.item_type, t.name
                 FROM item_tags it JOIN tags t ON t.id = it.tag_id
                 ORDER BY t.name ASC",
            )?;
            let rows = stmt.query_map([], |row| {
                Ok((
                    row.get::<_, String>(0)?,
                    row.get::<_, String>(1)?,
                    row.get::<_, String>(2)?,
                ))
            })?;
            for r in rows {
                let (item_id, item_type, name) = r?;
                tag_map.entry((item_id, item_type)).or_default().push(name);
            }
        }

        // Highlights (include tombstones for sync/merge fidelity)
        let mut hl_out = Vec::new();
        {
            let mut stmt = conn.prepare(
                "SELECT id, book_id, cfi_range, quote, chapter, color, style,
                        created_at, updated_at, deleted_at, device_id
                 FROM highlights",
            )?;
            let rows = stmt.query_map([], |row| {
                Ok((
                    row.get::<_, String>(0)?,
                    row.get::<_, String>(1)?,
                    row.get::<_, String>(2)?,
                    row.get::<_, Option<String>>(3)?,
                    row.get::<_, Option<String>>(4)?,
                    row.get::<_, String>(5)?,
                    row.get::<_, String>(6)?,
                    row.get::<_, i64>(7)?,
                    row.get::<_, i64>(8)?,
                    row.get::<_, Option<i64>>(9)?,
                    row.get::<_, Option<String>>(10)?,
                ))
            })?;
            for r in rows {
                let (
                    id,
                    book_id,
                    cfi_range,
                    quote,
                    chapter,
                    color,
                    style,
                    created_at,
                    updated_at,
                    deleted_at,
                    device_id,
                ) = r?;
                if let Some(book_hash) = book_hash_by_id.get(&book_id) {
                    let tags = tag_map
                        .get(&(id.clone(), "highlight".to_string()))
                        .cloned()
                        .unwrap_or_default();
                    hl_out.push(BackupHighlight {
                        id,
                        book_hash: book_hash.clone(),
                        cfi_range,
                        quote,
                        chapter,
                        color,
                        style,
                        created_at,
                        updated_at,
                        deleted_at,
                        device_id,
                        tags,
                    });
                }
            }
        }

        // Notes (include tombstones)
        let mut notes_out = Vec::new();
        {
            let mut stmt = conn.prepare(
                "SELECT id, book_id, type, highlight_id, cfi, chapter, title, body_md,
                        created_at, updated_at, deleted_at, device_id
                 FROM notes",
            )?;
            let rows = stmt.query_map([], |row| {
                Ok((
                    row.get::<_, String>(0)?,
                    row.get::<_, String>(1)?,
                    row.get::<_, String>(2)?,
                    row.get::<_, Option<String>>(3)?,
                    row.get::<_, Option<String>>(4)?,
                    row.get::<_, Option<String>>(5)?,
                    row.get::<_, Option<String>>(6)?,
                    row.get::<_, String>(7)?,
                    row.get::<_, i64>(8)?,
                    row.get::<_, i64>(9)?,
                    row.get::<_, Option<i64>>(10)?,
                    row.get::<_, Option<String>>(11)?,
                ))
            })?;
            for r in rows {
                let (
                    id,
                    book_id,
                    note_type,
                    highlight_id,
                    cfi,
                    chapter,
                    title,
                    body_md,
                    created_at,
                    updated_at,
                    deleted_at,
                    device_id,
                ) = r?;
                if let Some(book_hash) = book_hash_by_id.get(&book_id) {
                    let tags = tag_map
                        .get(&(id.clone(), "note".to_string()))
                        .cloned()
                        .unwrap_or_default();
                    notes_out.push(BackupNote {
                        id,
                        book_hash: book_hash.clone(),
                        note_type,
                        highlight_id,
                        cfi,
                        chapter,
                        title,
                        body_md,
                        created_at,
                        updated_at,
                        deleted_at,
                        device_id,
                        tags,
                    });
                }
            }
        }

        // Categories (include tombstones)
        let mut cats_out = Vec::new();
        {
            let mut stmt = conn.prepare(
                "SELECT id, name, parent_id, sort, created_at, updated_at, deleted_at, device_id
                 FROM categories",
            )?;
            let rows = stmt.query_map([], |row| {
                Ok(Category {
                    id: row.get(0)?,
                    name: row.get(1)?,
                    parent_id: row.get(2)?,
                    sort: row.get(3)?,
                    created_at: row.get(4)?,
                    updated_at: row.get(5)?,
                    deleted_at: row.get(6)?,
                    device_id: row.get(7)?,
                })
            })?;
            for r in rows {
                cats_out.push(r?);
            }
        }

        (prog_out, hl_out, notes_out, cats_out)
    };

    let color_labels = db.get_color_labels()?;
    let settings = db.get_settings()?;

    let mut epub_paths_to_pack: Vec<(String, String)> = Vec::new();
    let backup_books: Vec<BackupBook> = books
        .iter()
        .map(|b| {
            let has_epub = include_epubs
                && b.file_path
                    .as_deref()
                    .map(|p| Path::new(p).exists())
                    .unwrap_or(false);
            if has_epub {
                if let Some(ref fp) = b.file_path {
                    epub_paths_to_pack.push((b.hash.clone(), fp.clone()));
                }
            }
            BackupBook {
                hash: b.hash.clone(),
                title: b.title.clone(),
                author: b.author.clone(),
                language: b.language.clone(),
                added_at: b.added_at,
                last_opened_at: b.last_opened_at,
                status: b.status.clone(),
                category_ids: b.category_ids.clone(),
                is_favorite: b.is_favorite,
                has_epub,
            }
        })
        .collect();

    let payload = BackupPayload {
        schema_version: db.get_schema_version()?,
        exported_at: now_millis(),
        device_id: db.get_device_id()?,
        books: backup_books,
        progress,
        highlights,
        notes,
        categories,
        color_labels,
        settings,
    };

    let json_bytes = serde_json::to_vec_pretty(&payload)
        .map_err(|e| AppError::InvalidInput(format!("Serialize backup failed: {e}")))?;

    let file = File::create(output_path)?;
    let mut zip = ZipWriter::new(file);
    let deflated = SimpleFileOptions::default().compression_method(CompressionMethod::Deflated);
    let stored = SimpleFileOptions::default().compression_method(CompressionMethod::Stored);

    zip.start_file("backup.json", deflated)
        .map_err(|e| AppError::Io(std::io::Error::new(std::io::ErrorKind::Other, e.to_string())))?;
    zip.write_all(&json_bytes)?;

    let mut epubs_included = 0usize;
    for (hash, fp) in &epub_paths_to_pack {
        if let Ok(bytes) = std::fs::read(fp) {
            zip.start_file(format!("epubs/{hash}.epub"), stored)
                .map_err(|e| {
                    AppError::Io(std::io::Error::new(std::io::ErrorKind::Other, e.to_string()))
                })?;
            zip.write_all(&bytes)?;
            epubs_included += 1;
        }
    }

    zip.finish()
        .map_err(|e| AppError::Io(std::io::Error::new(std::io::ErrorKind::Other, e.to_string())))?;

    Ok(BackupExportResult {
        output_path: output_path.to_string_lossy().to_string(),
        books_count: payload.books.len(),
        highlights_count: payload.highlights.iter().filter(|h| h.deleted_at.is_none()).count(),
        notes_count: payload.notes.iter().filter(|n| n.deleted_at.is_none()).count(),
        epubs_included,
    })
}

pub fn import_backup_zip(
    db: &Database,
    input_path: &Path,
    app_data_dir: &Path,
) -> AppResult<BackupImportResult> {
    let file = File::open(input_path)?;
    let mut archive = ZipArchive::new(file)
        .map_err(|e| AppError::InvalidInput(format!("Invalid backup zip: {e}")))?;

    let payload: BackupPayload = {
        let mut entry = archive
            .by_name("backup.json")
            .map_err(|_| AppError::InvalidInput("Missing backup.json inside archive".into()))?;
        let mut buf = String::new();
        entry.read_to_string(&mut buf)?;
        serde_json::from_str(&buf)
            .map_err(|e| AppError::InvalidInput(format!("Invalid backup.json: {e}")))?
    };

    let books_dir = app_data_dir.join("books");
    let covers_dir = app_data_dir.join("covers");
    std::fs::create_dir_all(&books_dir)?;
    std::fs::create_dir_all(&covers_dir)?;

    let mut result = BackupImportResult::default();

    // 1. Merge categories first (parents before children: insert all with parent_id NULL, then update parent_id)
    {
        let conn = db.lock_conn_pub()?;
        for cat in &payload.categories {
            let local_updated: Option<i64> = conn
                .query_row(
                    "SELECT updated_at FROM categories WHERE id = ?1",
                    [&cat.id],
                    |row| row.get(0),
                )
                .ok();
            match local_updated {
                None => {
                    conn.execute(
                        "INSERT INTO categories
                            (id, name, parent_id, sort, created_at, updated_at, deleted_at, device_id)
                         VALUES (?1, ?2, NULL, ?3, ?4, ?5, ?6, ?7)",
                        params![
                            cat.id,
                            cat.name,
                            cat.sort,
                            cat.created_at,
                            cat.updated_at,
                            cat.deleted_at,
                            cat.device_id,
                        ],
                    )?;
                    result.categories_merged += 1;
                }
                Some(lu) if cat.updated_at > lu => {
                    conn.execute(
                        "UPDATE categories
                         SET name = ?1, sort = ?2, updated_at = ?3, deleted_at = ?4, device_id = ?5
                         WHERE id = ?6",
                        params![
                            cat.name,
                            cat.sort,
                            cat.updated_at,
                            cat.deleted_at,
                            cat.device_id,
                            cat.id,
                        ],
                    )?;
                    result.categories_merged += 1;
                }
                _ => {}
            }
        }
        // Second pass: restore parent_id links for categories whose updated_at won
        for cat in &payload.categories {
            if cat.parent_id.is_some() {
                let local_updated: Option<i64> = conn
                    .query_row(
                        "SELECT updated_at FROM categories WHERE id = ?1",
                        [&cat.id],
                        |row| row.get(0),
                    )
                    .ok();
                if local_updated == Some(cat.updated_at) {
                    let _ = conn.execute(
                        "UPDATE categories SET parent_id = ?1 WHERE id = ?2",
                        params![cat.parent_id, cat.id],
                    );
                }
            }
        }
    }

    // 2. Match existing books by hash, or import bundled EPUBs
    let mut book_id_by_hash: HashMap<String, String> = db
        .list_books()?
        .into_iter()
        .map(|b| (b.hash, b.id))
        .collect();

    for b in &payload.books {
        if let Some(existing_id) = book_id_by_hash.get(&b.hash).cloned() {
            result.books_matched += 1;
            if b.is_favorite {
                let _ = db.set_book_favorite(&[existing_id.clone()], true);
            }
            if !b.category_ids.is_empty() {
                let mut current = db.get_book(&existing_id)?.category_ids;
                for cid in &b.category_ids {
                    if !current.contains(cid) {
                        current.push(cid.clone());
                    }
                }
                let _ = db.set_book_categories(&existing_id, &current);
            }
            continue;
        }

        // Check if EPUB file is bundled inside the backup zip
        let zip_entry_name = format!("epubs/{}.epub", b.hash);
        if let Ok(mut epub_entry) = archive.by_name(&zip_entry_name) {
            let mut epub_bytes = Vec::new();
            if epub_entry.read_to_end(&mut epub_bytes).is_ok() {
                let dest_book = books_dir.join(format!("{}.epub", b.hash));
                if std::fs::write(&dest_book, &epub_bytes).is_ok() {
                    let cover_path = epub::parse_epub(&dest_book)
                        .ok()
                        .and_then(|m| match (m.cover_bytes, m.cover_ext) {
                            (Some(bytes), Some(ext)) => {
                                let dest_cover = covers_dir.join(format!("{}.{ext}", b.hash));
                                std::fs::write(&dest_cover, bytes)
                                    .ok()
                                    .map(|_| dest_cover.to_string_lossy().to_string())
                            }
                            _ => None,
                        });
                    if let Ok(inserted) = db.insert_book(NewBook {
                        hash: b.hash.clone(),
                        title: b.title.clone(),
                        author: b.author.clone(),
                        language: b.language.clone(),
                        cover_path,
                        file_path: dest_book.to_string_lossy().to_string(),
                    }) {
                        let _ = db.update_book_status(&inserted.id, &b.status);
                        if b.is_favorite {
                            let _ = db.set_book_favorite(&[inserted.id.clone()], true);
                        }
                        if !b.category_ids.is_empty() {
                            let _ = db.set_book_categories(&inserted.id, &b.category_ids);
                        }
                        book_id_by_hash.insert(b.hash.clone(), inserted.id);
                        result.books_imported += 1;
                    }
                }
            }
        }
    }

    // 3. Merge progress (LWW by updated_at)
    {
        let conn = db.lock_conn_pub()?;
        for p in &payload.progress {
            let Some(book_id) = book_id_by_hash.get(&p.book_hash) else {
                continue;
            };
            let local_updated: Option<i64> = conn
                .query_row(
                    "SELECT updated_at FROM progress WHERE book_id = ?1",
                    [book_id],
                    |row| row.get(0),
                )
                .ok();
            if local_updated.map(|lu| p.updated_at > lu).unwrap_or(true) {
                conn.execute(
                    "INSERT INTO progress (book_id, cfi, percent, updated_at, device_id)
                     VALUES (?1, ?2, ?3, ?4, ?5)
                     ON CONFLICT(book_id) DO UPDATE SET
                       cfi = excluded.cfi,
                       percent = excluded.percent,
                       updated_at = excluded.updated_at,
                       device_id = excluded.device_id",
                    params![book_id, p.cfi, p.percent, p.updated_at, p.device_id],
                )?;
                result.progress_merged += 1;
            }
        }
    }

    // 4. Merge highlights (LWW by updated_at + tombstones + tags)
    let mut highlight_tags_to_sync: Vec<(String, Vec<String>)> = Vec::new();
    {
        let conn = db.lock_conn_pub()?;
        for h in &payload.highlights {
            let Some(book_id) = book_id_by_hash.get(&h.book_hash) else {
                continue;
            };
            let local_updated: Option<i64> = conn
                .query_row(
                    "SELECT updated_at FROM highlights WHERE id = ?1",
                    [&h.id],
                    |row| row.get(0),
                )
                .ok();
            match local_updated {
                None => {
                    conn.execute(
                        "INSERT INTO highlights
                            (id, book_id, cfi_range, quote, chapter, color, style,
                             created_at, updated_at, deleted_at, device_id)
                         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11)",
                        params![
                            h.id,
                            book_id,
                            h.cfi_range,
                            h.quote,
                            h.chapter,
                            h.color,
                            h.style,
                            h.created_at,
                            h.updated_at,
                            h.deleted_at,
                            h.device_id,
                        ],
                    )?;
                    highlight_tags_to_sync.push((h.id.clone(), h.tags.clone()));
                    result.highlights_merged += 1;
                }
                Some(lu) if h.updated_at > lu => {
                    conn.execute(
                        "UPDATE highlights
                         SET cfi_range = ?1, quote = ?2, chapter = ?3, color = ?4, style = ?5,
                             updated_at = ?6, deleted_at = ?7, device_id = ?8
                         WHERE id = ?9",
                        params![
                            h.cfi_range,
                            h.quote,
                            h.chapter,
                            h.color,
                            h.style,
                            h.updated_at,
                            h.deleted_at,
                            h.device_id,
                            h.id,
                        ],
                    )?;
                    highlight_tags_to_sync.push((h.id.clone(), h.tags.clone()));
                    result.highlights_merged += 1;
                }
                _ => {}
            }
        }
    }
    for (hid, tags) in highlight_tags_to_sync {
        if !tags.is_empty() {
            let _ = db.set_item_tags(&hid, "highlight", &tags);
        }
    }

    // 5. Merge notes (LWW by updated_at + tombstones + tags)
    let mut note_tags_to_sync: Vec<(String, Vec<String>)> = Vec::new();
    {
        let conn = db.lock_conn_pub()?;
        for n in &payload.notes {
            let Some(book_id) = book_id_by_hash.get(&n.book_hash) else {
                continue;
            };
            let local_updated: Option<i64> = conn
                .query_row(
                    "SELECT updated_at FROM notes WHERE id = ?1",
                    [&n.id],
                    |row| row.get(0),
                )
                .ok();
            match local_updated {
                None => {
                    conn.execute(
                        "INSERT INTO notes
                            (id, book_id, type, highlight_id, cfi, chapter, title, body_md,
                             created_at, updated_at, deleted_at, device_id)
                         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12)",
                        params![
                            n.id,
                            book_id,
                            n.note_type,
                            n.highlight_id,
                            n.cfi,
                            n.chapter,
                            n.title,
                            n.body_md,
                            n.created_at,
                            n.updated_at,
                            n.deleted_at,
                            n.device_id,
                        ],
                    )?;
                    note_tags_to_sync.push((n.id.clone(), n.tags.clone()));
                    result.notes_merged += 1;
                }
                Some(lu) if n.updated_at > lu => {
                    conn.execute(
                        "UPDATE notes
                         SET title = ?1, body_md = ?2, chapter = ?3,
                             updated_at = ?4, deleted_at = ?5, device_id = ?6
                         WHERE id = ?7",
                        params![
                            n.title,
                            n.body_md,
                            n.chapter,
                            n.updated_at,
                            n.deleted_at,
                            n.device_id,
                            n.id,
                        ],
                    )?;
                    note_tags_to_sync.push((n.id.clone(), n.tags.clone()));
                    result.notes_merged += 1;
                }
                _ => {}
            }
        }
    }
    for (nid, tags) in note_tags_to_sync {
        if !tags.is_empty() {
            let _ = db.set_item_tags(&nid, "note", &tags);
        }
    }

    // 6. Merge color labels & settings (LWW)
    {
        let conn = db.lock_conn_pub()?;
        for c in &payload.color_labels {
            conn.execute(
                "INSERT INTO color_labels (color, label, hex, sort) VALUES (?1, ?2, ?3, ?4)
                 ON CONFLICT(color) DO UPDATE SET label = excluded.label, hex = excluded.hex, sort = excluded.sort",
                params![c.color, c.label, c.hex, c.sort],
            )?;
        }
        for s in &payload.settings {
            let local_updated: Option<i64> = conn
                .query_row(
                    "SELECT updated_at FROM settings WHERE key = ?1",
                    [&s.key],
                    |row| row.get(0),
                )
                .ok();
            if local_updated.map(|lu| s.updated_at > lu).unwrap_or(true) {
                conn.execute(
                    "INSERT INTO settings (key, value, updated_at) VALUES (?1, ?2, ?3)
                     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at",
                    params![s.key, s.value, s.updated_at],
                )?;
            }
        }
    }

    Ok(result)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::models::{CreateCategoryInput, CreateHighlightInput, CreateNoteInput};

    #[test]
    fn backup_export_and_lww_import_work() {
        let tmp = std::env::temp_dir().join(format!("esach_bak_{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&tmp).unwrap();
        let zip_path = tmp.join("backup.zip");

        let db1 = Database::open_in_memory().unwrap();
        let cat = db1
            .create_category(CreateCategoryInput {
                name: "Kỹ thuật".into(),
                parent_id: None,
            })
            .unwrap();
        let book1 = db1
            .insert_book(NewBook {
                hash: "same_hash_123".into(),
                title: Some("PostgreSQL".into()),
                author: Some("Author".into()),
                language: Some("en".into()),
                cover_path: None,
                file_path: "/nonexistent/pg.epub".into(),
            })
            .unwrap();
        db1.set_book_categories(&book1.id, &[cat.id.clone()]).unwrap();
        db1.save_progress(&book1.id, Some("epubcfi(/6/4!/4/2:0)"), 0.55)
            .unwrap();
        let hl = db1
            .create_highlight(CreateHighlightInput {
                book_id: book1.id.clone(),
                cfi_range: "epubcfi(/6/4!/4/2,/1:0,/1:8)".into(),
                quote: Some("VACUUM".into()),
                chapter: Some("Ch 1".into()),
                color: "yellow".into(),
                style: "highlight".into(),
            })
            .unwrap();
        db1.set_item_tags(&hl.id, "highlight", &["db".into()]).unwrap();
        db1.create_note(CreateNoteInput {
            book_id: book1.id.clone(),
            note_type: "book".into(),
            highlight_id: None,
            cfi: None,
            chapter: None,
            title: Some("Tóm tắt".into()),
            body_md: "Ghi chú quan trọng".into(),
            tags: Some(vec!["sql".into()]),
        })
        .unwrap();

        let exp = export_backup_zip(&db1, &zip_path, false).unwrap();
        assert_eq!(exp.books_count, 1);
        assert_eq!(exp.highlights_count, 1);
        assert_eq!(exp.notes_count, 1);

        // Import into a second DB that already has the same book (different local UUID, same SHA-256 hash)
        let db2 = Database::open_in_memory().unwrap();
        let book2 = db2
            .insert_book(NewBook {
                hash: "same_hash_123".into(),
                title: Some("PostgreSQL".into()),
                author: None,
                language: None,
                cover_path: None,
                file_path: "/other/pg.epub".into(),
            })
            .unwrap();

        let imp = import_backup_zip(&db2, &zip_path, &tmp).unwrap();
        assert_eq!(imp.books_matched, 1);
        assert_eq!(imp.categories_merged, 1);
        assert_eq!(imp.highlights_merged, 1);
        assert_eq!(imp.notes_merged, 1);
        assert_eq!(imp.progress_merged, 1);

        let db2_hls = db2.list_highlights(Some(&book2.id)).unwrap();
        assert_eq!(db2_hls.len(), 1);
        assert_eq!(db2_hls[0].tags, vec!["db"]);

        let db2_notes = db2.list_notes(Some(&book2.id)).unwrap();
        assert_eq!(db2_notes.len(), 1);
        assert_eq!(db2_notes[0].tags, vec!["sql"]);

        let _ = std::fs::remove_dir_all(&tmp);
    }

    #[test]
    fn backup_old_zip_without_is_favorite_and_new_zip_favorite_merge_rules() {
        let tmp = std::env::temp_dir().join(format!("esach_bak_fav_{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&tmp).unwrap();

        // 1. Old ZIP (backup.json without `isFavorite`) imports cleanly and preserves local favorite
        let old_zip_path = tmp.join("old_backup.zip");
        {
            let old_json = serde_json::json!({
                "schemaVersion": 5,
                "exportedAt": 1000,
                "deviceId": "old-dev",
                "books": [{
                    "hash": "hash_old_fav",
                    "title": "Old Book",
                    "author": "Author",
                    "language": "vi",
                    "addedAt": 1000,
                    "lastOpenedAt": null,
                    "status": "unread",
                    "categoryIds": [],
                    "hasEpub": false
                }],
                "progress": [],
                "highlights": [],
                "notes": [],
                "categories": [],
                "colorLabels": [],
                "settings": []
            });
            let file = File::create(&old_zip_path).unwrap();
            let mut zip = ZipWriter::new(file);
            let opts = SimpleFileOptions::default().compression_method(CompressionMethod::Deflated);
            zip.start_file("backup.json", opts).unwrap();
            zip.write_all(serde_json::to_string(&old_json).unwrap().as_bytes())
                .unwrap();
            zip.finish().unwrap();
        }

        let db_old_target = Database::open_in_memory().unwrap();
        let local_fav = db_old_target
            .insert_book(NewBook {
                hash: "hash_old_fav".into(),
                title: Some("Old Book".into()),
                author: None,
                language: None,
                cover_path: None,
                file_path: "/tmp/old.epub".into(),
            })
            .unwrap();
        db_old_target
            .set_book_favorite(&[local_fav.id.clone()], true)
            .unwrap();

        let imp_old = import_backup_zip(&db_old_target, &old_zip_path, &tmp).unwrap();
        assert_eq!(imp_old.books_matched, 1);
        assert!(
            db_old_target.get_book(&local_fav.id).unwrap().is_favorite,
            "old ZIP without isFavorite must not turn off local favorite"
        );

        // 2. New ZIP: existing book only turns ON (never OFF); new book follows backup
        let new_zip_path = tmp.join("new_backup.zip");
        let epub_file = tmp.join("new_fav.epub");
        std::fs::write(&epub_file, b"dummy epub bytes").unwrap();

        let db_src = Database::open_in_memory().unwrap();
        let src_a = db_src
            .insert_book(NewBook {
                hash: "hash_a".into(),
                title: Some("Book A".into()),
                author: None,
                language: None,
                cover_path: None,
                file_path: "/nonexistent/a.epub".into(),
            })
            .unwrap();
        let _src_b = db_src
            .insert_book(NewBook {
                hash: "hash_b".into(),
                title: Some("Book B".into()),
                author: None,
                language: None,
                cover_path: None,
                file_path: "/nonexistent/b.epub".into(),
            })
            .unwrap();
        let src_c = db_src
            .insert_book(NewBook {
                hash: "hash_c".into(),
                title: Some("Book C (new)".into()),
                author: None,
                language: None,
                cover_path: None,
                file_path: epub_file.to_string_lossy().to_string(),
            })
            .unwrap();
        db_src
            .set_book_favorite(&[src_a.id.clone(), src_c.id.clone()], true)
            .unwrap();
        // src_b remains is_favorite = false

        let exp = export_backup_zip(&db_src, &new_zip_path, true).unwrap();
        assert_eq!(exp.epubs_included, 1);

        let db_dst = Database::open_in_memory().unwrap();
        let dst_a = db_dst
            .insert_book(NewBook {
                hash: "hash_a".into(),
                title: Some("Book A".into()),
                author: None,
                language: None,
                cover_path: None,
                file_path: "/dst/a.epub".into(),
            })
            .unwrap();
        let dst_b = db_dst
            .insert_book(NewBook {
                hash: "hash_b".into(),
                title: Some("Book B".into()),
                author: None,
                language: None,
                cover_path: None,
                file_path: "/dst/b.epub".into(),
            })
            .unwrap();
        // dst_a starts false, dst_b starts true
        db_dst.set_book_favorite(&[dst_b.id.clone()], true).unwrap();

        let imp_new = import_backup_zip(&db_dst, &new_zip_path, &tmp).unwrap();
        assert_eq!(imp_new.books_matched, 2);
        assert_eq!(imp_new.books_imported, 1);

        assert!(
            db_dst.get_book(&dst_a.id).unwrap().is_favorite,
            "existing book must be turned ON when backup has is_favorite=true"
        );
        assert!(
            db_dst.get_book(&dst_b.id).unwrap().is_favorite,
            "existing favorite book must NOT be turned OFF when backup has is_favorite=false"
        );
        let imported_c = db_dst
            .list_books()
            .unwrap()
            .into_iter()
            .find(|b| b.hash == "hash_c")
            .expect("Book C must be imported");
        assert!(
            imported_c.is_favorite,
            "newly imported book must follow backup is_favorite=true"
        );

        let _ = std::fs::remove_dir_all(&tmp);
    }
}
