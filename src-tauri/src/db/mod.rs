pub mod migrations;
pub mod models;

use std::collections::{BTreeSet, HashMap};
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};

use rusqlite::{params, Connection, Row};
use uuid::Uuid;

use crate::db::models::{
    Book, Category, ColorLabel, CreateCategoryInput, CreateHighlightInput, CreateNoteInput,
    Highlight, Note, ReadingProgress, SettingEntry, Tag, UpdateCategoryInput, UpdateHighlightInput,
    UpdateNoteInput,
};
use crate::error::{AppError, AppResult};

pub struct Database {
    conn: Mutex<Connection>,
    path: PathBuf,
}

pub struct NewBook {
    pub hash: String,
    pub title: Option<String>,
    pub author: Option<String>,
    pub language: Option<String>,
    pub cover_path: Option<String>,
    pub file_path: String,
}

impl Database {
    pub fn open(path: &Path) -> AppResult<Self> {
        if let Some(parent) = path.parent() {
            std::fs::create_dir_all(parent)?;
        }
        let mut conn = Connection::open(path)?;
        conn.execute_batch(
            "PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000; PRAGMA foreign_keys = ON;",
        )?;
        migrations::run_migrations(&mut conn)?;
        ensure_device_id(&conn)?;
        Ok(Self {
            conn: Mutex::new(conn),
            path: path.to_path_buf(),
        })
    }

    #[cfg(test)]
    pub fn open_in_memory() -> AppResult<Self> {
        let mut conn = Connection::open_in_memory()?;
        conn.execute_batch("PRAGMA foreign_keys = ON;")?;
        migrations::run_migrations(&mut conn)?;
        ensure_device_id(&conn)?;
        Ok(Self {
            conn: Mutex::new(conn),
            path: PathBuf::from(":memory:"),
        })
    }

    pub fn path_string(&self) -> String {
        self.path.to_string_lossy().to_string()
    }

    pub fn lock_conn_pub(&self) -> AppResult<std::sync::MutexGuard<'_, Connection>> {
        self.lock_conn()
    }

    fn lock_conn(&self) -> AppResult<std::sync::MutexGuard<'_, Connection>> {
        self.conn
            .lock()
            .map_err(|e| AppError::Lock(e.to_string()))
    }

    pub fn get_meta(&self, key: &str) -> AppResult<Option<String>> {
        let conn = self.lock_conn()?;
        let mut stmt = conn.prepare("SELECT value FROM app_meta WHERE key = ?1")?;
        let mut rows = stmt.query([key])?;
        if let Some(row) = rows.next()? {
            Ok(Some(row.get(0)?))
        } else {
            Ok(None)
        }
    }

    pub fn get_device_id(&self) -> AppResult<String> {
        self.get_meta("device_id")?
            .ok_or_else(|| AppError::NotFound("device_id".to_string()))
    }

    pub fn get_schema_version(&self) -> AppResult<u32> {
        let raw = self.get_meta("schema_version")?.unwrap_or_else(|| "0".into());
        Ok(raw.parse::<u32>().unwrap_or(0))
    }

    pub fn get_settings(&self) -> AppResult<Vec<SettingEntry>> {
        let conn = self.lock_conn()?;
        let mut stmt =
            conn.prepare("SELECT key, value, updated_at FROM settings ORDER BY key ASC")?;
        let rows = stmt.query_map([], |row| {
            Ok(SettingEntry {
                key: row.get(0)?,
                value: row.get(1)?,
                updated_at: row.get(2)?,
            })
        })?;
        let mut out = Vec::new();
        for item in rows {
            out.push(item?);
        }
        Ok(out)
    }

    pub fn set_setting(&self, key: &str, value: &str) -> AppResult<SettingEntry> {
        let now = now_millis();
        let conn = self.lock_conn()?;
        conn.execute(
            "INSERT INTO settings (key, value, updated_at) VALUES (?1, ?2, ?3)
             ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at",
            params![key, value, now],
        )?;
        Ok(SettingEntry {
            key: key.to_string(),
            value: value.to_string(),
            updated_at: now,
        })
    }

    pub fn get_color_labels(&self) -> AppResult<Vec<ColorLabel>> {
        let conn = self.lock_conn()?;
        let mut stmt = conn.prepare(
            "SELECT color, label, hex, sort FROM color_labels ORDER BY sort ASC",
        )?;
        let rows = stmt.query_map([], |row| {
            Ok(ColorLabel {
                color: row.get(0)?,
                label: row.get(1)?,
                hex: row.get(2)?,
                sort: row.get(3)?,
            })
        })?;
        let mut out = Vec::new();
        for item in rows {
            out.push(item?);
        }
        Ok(out)
    }

    pub fn update_color_label(
        &self,
        color: &str,
        label: &str,
        hex: Option<&str>,
    ) -> AppResult<ColorLabel> {
        let trimmed = label.trim();
        if trimmed.is_empty() {
            return Err(AppError::InvalidInput("Color label cannot be empty".into()));
        }
        let conn = self.lock_conn()?;
        let changed = if let Some(h) = hex {
            conn.execute(
                "UPDATE color_labels SET label = ?1, hex = ?2 WHERE color = ?3",
                params![trimmed, h, color],
            )?
        } else {
            conn.execute(
                "UPDATE color_labels SET label = ?1 WHERE color = ?2",
                params![trimmed, color],
            )?
        };
        if changed == 0 {
            return Err(AppError::NotFound(format!("Color label {color}")));
        }
        let updated = conn.query_row(
            "SELECT color, label, hex, sort FROM color_labels WHERE color = ?1",
            [color],
            |row| {
                Ok(ColorLabel {
                    color: row.get(0)?,
                    label: row.get(1)?,
                    hex: row.get(2)?,
                    sort: row.get(3)?,
                })
            },
        )?;
        Ok(updated)
    }

    pub fn list_highlights(&self, book_id: Option<&str>) -> AppResult<Vec<Highlight>> {
        let conn = self.lock_conn()?;
        let tag_map = load_tags_map(&conn, "highlight")?;
        let mut out = Vec::new();
        if let Some(bid) = book_id {
            let mut stmt = conn.prepare(
                "SELECT id, book_id, cfi_range, quote, chapter, color, style,
                        created_at, updated_at, deleted_at, device_id
                 FROM highlights
                 WHERE book_id = ?1 AND deleted_at IS NULL
                 ORDER BY created_at DESC",
            )?;
            let rows = stmt.query_map([bid], map_highlight_row)?;
            for item in rows {
                let mut h = item?;
                if let Some(tags) = tag_map.get(&h.id) {
                    h.tags = tags.clone();
                }
                out.push(h);
            }
        } else {
            let mut stmt = conn.prepare(
                "SELECT id, book_id, cfi_range, quote, chapter, color, style,
                        created_at, updated_at, deleted_at, device_id
                 FROM highlights
                 WHERE deleted_at IS NULL
                 ORDER BY created_at DESC",
            )?;
            let rows = stmt.query_map([], map_highlight_row)?;
            for item in rows {
                let mut h = item?;
                if let Some(tags) = tag_map.get(&h.id) {
                    h.tags = tags.clone();
                }
                out.push(h);
            }
        }
        Ok(out)
    }

    pub fn get_highlight(&self, id: &str) -> AppResult<Highlight> {
        let conn = self.lock_conn()?;
        let mut stmt = conn.prepare(
            "SELECT id, book_id, cfi_range, quote, chapter, color, style,
                    created_at, updated_at, deleted_at, device_id
             FROM highlights
             WHERE id = ?1 AND deleted_at IS NULL",
        )?;
        let mut rows = stmt.query([id])?;
        if let Some(row) = rows.next()? {
            let mut h = map_highlight_row(row)?;
            h.tags = load_tags_for_item(&conn, &h.id, "highlight")?;
            Ok(h)
        } else {
            Err(AppError::NotFound(format!("Highlight {id}")))
        }
    }

    pub fn create_highlight(&self, input: CreateHighlightInput) -> AppResult<Highlight> {
        validate_highlight_style(&input.style)?;
        let id = Uuid::new_v4().to_string();
        let now = now_millis();
        let device_id = self.get_device_id()?;
        {
            let conn = self.lock_conn()?;
            conn.execute(
                "INSERT INTO highlights
                    (id, book_id, cfi_range, quote, chapter, color, style,
                     created_at, updated_at, deleted_at, device_id)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, NULL, ?10)",
                params![
                    id,
                    input.book_id,
                    input.cfi_range,
                    input.quote,
                    input.chapter,
                    input.color,
                    input.style,
                    now,
                    now,
                    device_id,
                ],
            )?;
        }
        self.get_highlight(&id)
    }

    pub fn update_highlight(&self, input: UpdateHighlightInput) -> AppResult<Highlight> {
        if let Some(ref style) = input.style {
            validate_highlight_style(style)?;
        }
        let now = now_millis();
        let device_id = self.get_device_id()?;
        {
            let conn = self.lock_conn()?;
            let changed = conn.execute(
                "UPDATE highlights
                 SET color = COALESCE(?1, color),
                     style = COALESCE(?2, style),
                     updated_at = ?3,
                     device_id = ?4
                 WHERE id = ?5 AND deleted_at IS NULL",
                params![input.color, input.style, now, device_id, input.id],
            )?;
            if changed == 0 {
                return Err(AppError::NotFound(format!("Highlight {}", input.id)));
            }
        }
        self.get_highlight(&input.id)
    }

    pub fn delete_highlight(&self, id: &str) -> AppResult<()> {
        let now = now_millis();
        let device_id = self.get_device_id()?;
        let conn = self.lock_conn()?;
        let changed = conn.execute(
            "UPDATE highlights
             SET deleted_at = ?1, updated_at = ?1, device_id = ?2
             WHERE id = ?3 AND deleted_at IS NULL",
            params![now, device_id, id],
        )?;
        if changed == 0 {
            return Err(AppError::NotFound(format!("Highlight {id}")));
        }
        Ok(())
    }

    pub fn list_notes(&self, book_id: Option<&str>) -> AppResult<Vec<Note>> {
        let conn = self.lock_conn()?;
        let tag_map = load_tags_map(&conn, "note")?;
        let mut out = Vec::new();
        if let Some(bid) = book_id {
            let mut stmt = conn.prepare(
                "SELECT id, book_id, type, highlight_id, cfi, chapter, title, body_md,
                        created_at, updated_at, deleted_at, device_id
                 FROM notes
                 WHERE book_id = ?1 AND deleted_at IS NULL
                 ORDER BY updated_at DESC",
            )?;
            let rows = stmt.query_map([bid], map_note_row)?;
            for item in rows {
                let mut n = item?;
                if let Some(tags) = tag_map.get(&n.id) {
                    n.tags = tags.clone();
                }
                out.push(n);
            }
        } else {
            let mut stmt = conn.prepare(
                "SELECT id, book_id, type, highlight_id, cfi, chapter, title, body_md,
                        created_at, updated_at, deleted_at, device_id
                 FROM notes
                 WHERE deleted_at IS NULL
                 ORDER BY updated_at DESC",
            )?;
            let rows = stmt.query_map([], map_note_row)?;
            for item in rows {
                let mut n = item?;
                if let Some(tags) = tag_map.get(&n.id) {
                    n.tags = tags.clone();
                }
                out.push(n);
            }
        }
        Ok(out)
    }

    pub fn get_note(&self, id: &str) -> AppResult<Note> {
        let conn = self.lock_conn()?;
        let mut stmt = conn.prepare(
            "SELECT id, book_id, type, highlight_id, cfi, chapter, title, body_md,
                    created_at, updated_at, deleted_at, device_id
             FROM notes
             WHERE id = ?1 AND deleted_at IS NULL",
        )?;
        let mut rows = stmt.query([id])?;
        if let Some(row) = rows.next()? {
            let mut n = map_note_row(row)?;
            n.tags = load_tags_for_item(&conn, &n.id, "note")?;
            Ok(n)
        } else {
            Err(AppError::NotFound(format!("Note {id}")))
        }
    }

    pub fn create_note(&self, input: CreateNoteInput) -> AppResult<Note> {
        validate_note_type(&input.note_type)?;
        let id = Uuid::new_v4().to_string();
        let now = now_millis();
        let device_id = self.get_device_id()?;
        {
            let conn = self.lock_conn()?;
            conn.execute(
                "INSERT INTO notes
                    (id, book_id, type, highlight_id, cfi, chapter, title, body_md,
                     created_at, updated_at, deleted_at, device_id)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, NULL, ?11)",
                params![
                    id,
                    input.book_id,
                    input.note_type,
                    input.highlight_id,
                    input.cfi,
                    input.chapter,
                    input.title,
                    input.body_md,
                    now,
                    now,
                    device_id,
                ],
            )?;
        }
        if let Some(tags) = input.tags {
            self.set_item_tags(&id, "note", &tags)?;
        }
        self.get_note(&id)
    }

    pub fn update_note(&self, input: UpdateNoteInput) -> AppResult<Note> {
        let now = now_millis();
        let device_id = self.get_device_id()?;
        {
            let conn = self.lock_conn()?;
            let changed = conn.execute(
                "UPDATE notes
                 SET title = COALESCE(?1, title),
                     body_md = COALESCE(?2, body_md),
                     chapter = COALESCE(?3, chapter),
                     updated_at = ?4,
                     device_id = ?5
                 WHERE id = ?6 AND deleted_at IS NULL",
                params![
                    input.title,
                    input.body_md,
                    input.chapter,
                    now,
                    device_id,
                    input.id,
                ],
            )?;
            if changed == 0 {
                return Err(AppError::NotFound(format!("Note {}", input.id)));
            }
        }
        if let Some(tags) = input.tags {
            self.set_item_tags(&input.id, "note", &tags)?;
        }
        self.get_note(&input.id)
    }

    pub fn delete_note(&self, id: &str) -> AppResult<()> {
        let now = now_millis();
        let device_id = self.get_device_id()?;
        let conn = self.lock_conn()?;
        let changed = conn.execute(
            "UPDATE notes
             SET deleted_at = ?1, updated_at = ?1, device_id = ?2
             WHERE id = ?3 AND deleted_at IS NULL",
            params![now, device_id, id],
        )?;
        if changed == 0 {
            return Err(AppError::NotFound(format!("Note {id}")));
        }
        Ok(())
    }

    pub fn list_tags(&self) -> AppResult<Vec<Tag>> {
        let conn = self.lock_conn()?;
        let mut stmt = conn.prepare("SELECT id, name FROM tags ORDER BY name ASC")?;
        let rows = stmt.query_map([], |row| {
            Ok(Tag {
                id: row.get(0)?,
                name: row.get(1)?,
            })
        })?;
        let mut out = Vec::new();
        for item in rows {
            out.push(item?);
        }
        Ok(out)
    }

    pub fn set_item_tags(
        &self,
        item_id: &str,
        item_type: &str,
        tag_names: &[String],
    ) -> AppResult<Vec<String>> {
        if !matches!(item_type, "highlight" | "note") {
            return Err(AppError::InvalidInput(format!(
                "Invalid item_type: {item_type}"
            )));
        }
        let cleaned: BTreeSet<String> = tag_names
            .iter()
            .map(|s| s.trim().trim_start_matches('#').to_string())
            .filter(|s| !s.is_empty())
            .collect();

        let mut conn = self.lock_conn()?;
        let tx = conn.transaction()?;
        tx.execute(
            "DELETE FROM item_tags WHERE item_id = ?1 AND item_type = ?2",
            params![item_id, item_type],
        )?;

        for name in &cleaned {
            let existing_id: Option<String> = tx
                .query_row("SELECT id FROM tags WHERE name = ?1", [name], |row| {
                    row.get(0)
                })
                .ok();
            let tag_id = if let Some(id) = existing_id {
                id
            } else {
                let new_id = Uuid::new_v4().to_string();
                tx.execute(
                    "INSERT INTO tags (id, name) VALUES (?1, ?2)",
                    params![new_id, name],
                )?;
                new_id
            };
            tx.execute(
                "INSERT OR IGNORE INTO item_tags (item_id, item_type, tag_id) VALUES (?1, ?2, ?3)",
                params![item_id, item_type, tag_id],
            )?;
        }
        tx.commit()?;
        Ok(cleaned.into_iter().collect())
    }

    pub fn export_notes_content(&self, book_id: Option<&str>, format: &str) -> AppResult<String> {
        let books = if let Some(bid) = book_id {
            vec![self.get_book(bid)?]
        } else {
            self.list_books()?
        };
        let highlights = self.list_highlights(book_id)?;
        let notes = self.list_notes(book_id)?;
        let color_labels = self.get_color_labels()?;
        let color_map: HashMap<String, ColorLabel> = color_labels
            .into_iter()
            .map(|c| (c.color.clone(), c))
            .collect();

        match format {
            "markdown" | "md" => Ok(render_export_markdown(&books, &highlights, &notes, &color_map)),
            "html" => Ok(render_export_html(&books, &highlights, &notes, &color_map)),
            "json" => {
                let payload = serde_json::json!({
                    "schemaVersion": self.get_schema_version()?,
                    "exportedAt": now_millis(),
                    "books": books,
                    "highlights": highlights,
                    "notes": notes,
                });
                serde_json::to_string_pretty(&payload)
                    .map_err(|e| AppError::InvalidInput(e.to_string()))
            }
            _ => Err(AppError::InvalidInput(format!(
                "Unsupported export format: {format}"
            ))),
        }
    }

    pub fn list_categories(&self) -> AppResult<Vec<Category>> {
        let conn = self.lock_conn()?;
        let mut stmt = conn.prepare(
            "SELECT id, name, parent_id, sort, created_at, updated_at, deleted_at, device_id
             FROM categories
             WHERE deleted_at IS NULL
             ORDER BY sort ASC, LOWER(name) ASC",
        )?;
        let rows = stmt.query_map([], map_category_row)?;
        let mut out = Vec::new();
        for item in rows {
            out.push(item?);
        }
        Ok(out)
    }

    pub fn get_category(&self, id: &str) -> AppResult<Category> {
        let conn = self.lock_conn()?;
        let mut stmt = conn.prepare(
            "SELECT id, name, parent_id, sort, created_at, updated_at, deleted_at, device_id
             FROM categories
             WHERE id = ?1 AND deleted_at IS NULL",
        )?;
        let mut rows = stmt.query([id])?;
        if let Some(row) = rows.next()? {
            Ok(map_category_row(row)?)
        } else {
            Err(AppError::NotFound(format!("Category {id}")))
        }
    }

    pub fn create_category(&self, input: CreateCategoryInput) -> AppResult<Category> {
        let name = input.name.trim().to_string();
        if name.is_empty() {
            return Err(AppError::InvalidInput("Category name cannot be empty".into()));
        }
        if let Some(ref pid) = input.parent_id {
            self.get_category(pid)?;
        }
        let id = Uuid::new_v4().to_string();
        let now = now_millis();
        let device_id = self.get_device_id()?;
        {
            let conn = self.lock_conn()?;
            conn.execute(
                "INSERT INTO categories
                    (id, name, parent_id, sort, created_at, updated_at, deleted_at, device_id)
                 VALUES (?1, ?2, ?3, 0, ?4, ?5, NULL, ?6)",
                params![id, name, input.parent_id, now, now, device_id],
            )?;
        }
        self.get_category(&id)
    }

    pub fn update_category(&self, input: UpdateCategoryInput) -> AppResult<Category> {
        let existing = self.get_category(&input.id)?;
        let next_name = match input.name {
            Some(ref n) => {
                let trimmed = n.trim();
                if trimmed.is_empty() {
                    return Err(AppError::InvalidInput("Category name cannot be empty".into()));
                }
                trimmed.to_string()
            }
            None => existing.name,
        };

        let next_parent = match input.parent_id {
            Some(pid) => {
                if let Some(ref p) = pid {
                    if p == &input.id {
                        return Err(AppError::InvalidInput(
                            "Category cannot be its own parent".into(),
                        ));
                    }
                    // Verify parent exists and prevent cycles
                    let all = self.list_categories()?;
                    let parent_map: HashMap<String, Option<String>> =
                        all.into_iter().map(|c| (c.id, c.parent_id)).collect();
                    if !parent_map.contains_key(p) {
                        return Err(AppError::NotFound(format!("Category {p}")));
                    }
                    let mut cursor = Some(p.clone());
                    while let Some(curr) = cursor {
                        if curr == input.id {
                            return Err(AppError::InvalidInput(
                                "Cannot move category under its own descendant".into(),
                            ));
                        }
                        cursor = parent_map.get(&curr).cloned().flatten();
                    }
                }
                pid
            }
            None => existing.parent_id,
        };

        let now = now_millis();
        let device_id = self.get_device_id()?;
        {
            let conn = self.lock_conn()?;
            conn.execute(
                "UPDATE categories
                 SET name = ?1, parent_id = ?2, updated_at = ?3, device_id = ?4
                 WHERE id = ?5 AND deleted_at IS NULL",
                params![next_name, next_parent, now, device_id, input.id],
            )?;
        }
        self.get_category(&input.id)
    }

    pub fn delete_category(&self, id: &str) -> AppResult<()> {
        let all = self.list_categories()?;
        if !all.iter().any(|c| c.id == id) {
            return Err(AppError::NotFound(format!("Category {id}")));
        }

        // Collect the category and all its descendants
        let mut to_delete = vec![id.to_string()];
        let mut i = 0;
        while i < to_delete.len() {
            let parent = to_delete[i].clone();
            for c in &all {
                if c.parent_id.as_deref() == Some(parent.as_str()) {
                    to_delete.push(c.id.clone());
                }
            }
            i += 1;
        }

        let now = now_millis();
        let device_id = self.get_device_id()?;
        let mut conn = self.lock_conn()?;
        let tx = conn.transaction()?;
        for cid in &to_delete {
            tx.execute("DELETE FROM book_categories WHERE category_id = ?1", [cid])?;
            tx.execute(
                "UPDATE categories SET deleted_at = ?1, updated_at = ?1, device_id = ?2
                 WHERE id = ?3 AND deleted_at IS NULL",
                params![now, device_id, cid],
            )?;
        }
        tx.commit()?;
        Ok(())
    }

    pub fn set_book_categories(
        &self,
        book_id: &str,
        category_ids: &[String],
    ) -> AppResult<Vec<String>> {
        // Ensure book exists
        let _ = self.get_book(book_id)?;
        let unique: BTreeSet<String> = category_ids
            .iter()
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty())
            .collect();

        let mut conn = self.lock_conn()?;
        let tx = conn.transaction()?;
        tx.execute("DELETE FROM book_categories WHERE book_id = ?1", [book_id])?;
        for cid in &unique {
            tx.execute(
                "INSERT OR IGNORE INTO book_categories (book_id, category_id) VALUES (?1, ?2)",
                params![book_id, cid],
            )?;
        }
        tx.commit()?;
        Ok(unique.into_iter().collect())
    }

    pub fn list_books(&self) -> AppResult<Vec<Book>> {
        let conn = self.lock_conn()?;
        let cat_map = load_book_categories_map(&conn)?;
        let mut stmt = conn.prepare(
            "SELECT b.id, b.hash, b.title, b.author, b.language, b.cover_path, b.file_path,
                    b.added_at, b.last_opened_at, b.status,
                    COALESCE(p.percent, 0.0), p.cfi
             FROM books b
             LEFT JOIN progress p ON p.book_id = b.id
             ORDER BY COALESCE(b.last_opened_at, b.added_at) DESC",
        )?;
        let rows = stmt.query_map([], map_book_row)?;
        let mut out = Vec::new();
        for item in rows {
            let mut b = item?;
            if let Some(cids) = cat_map.get(&b.id) {
                b.category_ids = cids.clone();
            }
            out.push(b);
        }
        Ok(out)
    }

    pub fn get_book(&self, book_id: &str) -> AppResult<Book> {
        let conn = self.lock_conn()?;
        let mut stmt = conn.prepare(
            "SELECT b.id, b.hash, b.title, b.author, b.language, b.cover_path, b.file_path,
                    b.added_at, b.last_opened_at, b.status,
                    COALESCE(p.percent, 0.0), p.cfi
             FROM books b
             LEFT JOIN progress p ON p.book_id = b.id
             WHERE b.id = ?1",
        )?;
        let mut rows = stmt.query([book_id])?;
        if let Some(row) = rows.next()? {
            let mut b = map_book_row(row)?;
            b.category_ids = load_categories_for_book(&conn, &b.id)?;
            Ok(b)
        } else {
            Err(AppError::NotFound(format!("Book {book_id}")))
        }
    }

    pub fn book_exists_by_hash(&self, hash: &str) -> AppResult<bool> {
        let conn = self.lock_conn()?;
        let exists: i64 = conn.query_row(
            "SELECT COUNT(1) FROM books WHERE hash = ?1",
            [hash],
            |row| row.get(0),
        )?;
        Ok(exists > 0)
    }

    pub fn insert_book(&self, new_book: NewBook) -> AppResult<Book> {
        let id = Uuid::new_v4().to_string();
        let now = now_millis();
        {
            let conn = self.lock_conn()?;
            conn.execute(
                "INSERT INTO books (id, hash, title, author, language, cover_path, file_path, added_at, status)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, 'unread')",
                params![
                    id,
                    new_book.hash,
                    new_book.title,
                    new_book.author,
                    new_book.language,
                    new_book.cover_path,
                    new_book.file_path,
                    now,
                ],
            )?;
        }
        self.get_book(&id)
    }

    pub fn delete_book(&self, book_id: &str) -> AppResult<Book> {
        let book = self.get_book(book_id)?;
        let conn = self.lock_conn()?;
        conn.execute("DELETE FROM books WHERE id = ?1", [book_id])?;
        Ok(book)
    }

    pub fn update_book_status(&self, book_id: &str, status: &str) -> AppResult<()> {
        if !matches!(status, "unread" | "reading" | "finished") {
            return Err(AppError::InvalidInput(format!("Invalid status: {status}")));
        }
        let conn = self.lock_conn()?;
        let changed = conn.execute(
            "UPDATE books SET status = ?1 WHERE id = ?2",
            params![status, book_id],
        )?;
        if changed == 0 {
            return Err(AppError::NotFound(format!("Book {book_id}")));
        }
        Ok(())
    }

    pub fn mark_book_opened(&self, book_id: &str) -> AppResult<()> {
        let now = now_millis();
        let conn = self.lock_conn()?;
        conn.execute(
            "UPDATE books
             SET last_opened_at = ?1,
                 status = CASE WHEN status = 'unread' THEN 'reading' ELSE status END
             WHERE id = ?2",
            params![now, book_id],
        )?;
        Ok(())
    }

    pub fn get_progress(&self, book_id: &str) -> AppResult<Option<ReadingProgress>> {
        let conn = self.lock_conn()?;
        let mut stmt = conn.prepare(
            "SELECT book_id, cfi, percent, updated_at, device_id
             FROM progress WHERE book_id = ?1",
        )?;
        let mut rows = stmt.query([book_id])?;
        if let Some(row) = rows.next()? {
            Ok(Some(ReadingProgress {
                book_id: row.get(0)?,
                cfi: row.get(1)?,
                percent: row.get(2)?,
                updated_at: row.get(3)?,
                device_id: row.get(4)?,
            }))
        } else {
            Ok(None)
        }
    }

    pub fn save_progress(
        &self,
        book_id: &str,
        cfi: Option<&str>,
        percent: f64,
    ) -> AppResult<ReadingProgress> {
        let clamped = percent.clamp(0.0, 1.0);
        let now = now_millis();
        let device_id = self.get_device_id()?;
        let conn = self.lock_conn()?;

        conn.execute(
            "INSERT INTO progress (book_id, cfi, percent, updated_at, device_id)
             VALUES (?1, ?2, ?3, ?4, ?5)
             ON CONFLICT(book_id) DO UPDATE SET
               cfi = excluded.cfi,
               percent = excluded.percent,
               updated_at = excluded.updated_at,
               device_id = excluded.device_id",
            params![book_id, cfi, clamped, now, device_id],
        )?;

        let new_status = if clamped >= 0.99 {
            "finished"
        } else {
            "reading"
        };
        conn.execute(
            "UPDATE books
             SET last_opened_at = ?1,
                 status = CASE
                   WHEN ?2 = 'finished' THEN 'finished'
                   WHEN status = 'unread' THEN 'reading'
                   ELSE status
                 END
             WHERE id = ?3",
            params![now, new_status, book_id],
        )?;

        Ok(ReadingProgress {
            book_id: book_id.to_string(),
            cfi: cfi.map(|s| s.to_string()),
            percent: clamped,
            updated_at: now,
            device_id: Some(device_id),
        })
    }
}

fn validate_highlight_style(style: &str) -> AppResult<()> {
    if matches!(style, "highlight" | "underline" | "squiggly") {
        Ok(())
    } else {
        Err(AppError::InvalidInput(format!(
            "Invalid highlight style: {style}"
        )))
    }
}

fn validate_note_type(note_type: &str) -> AppResult<()> {
    if matches!(note_type, "highlight_note" | "bookmark" | "book" | "chapter") {
        Ok(())
    } else {
        Err(AppError::InvalidInput(format!(
            "Invalid note type: {note_type}"
        )))
    }
}

fn load_tags_map(conn: &Connection, item_type: &str) -> AppResult<HashMap<String, Vec<String>>> {
    let mut stmt = conn.prepare(
        "SELECT it.item_id, t.name
         FROM item_tags it
         JOIN tags t ON t.id = it.tag_id
         WHERE it.item_type = ?1
         ORDER BY t.name ASC",
    )?;
    let rows = stmt.query_map([item_type], |row| {
        Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?))
    })?;
    let mut map: HashMap<String, Vec<String>> = HashMap::new();
    for row in rows {
        let (item_id, tag_name) = row?;
        map.entry(item_id).or_default().push(tag_name);
    }
    Ok(map)
}

fn load_tags_for_item(
    conn: &Connection,
    item_id: &str,
    item_type: &str,
) -> AppResult<Vec<String>> {
    let mut stmt = conn.prepare(
        "SELECT t.name
         FROM item_tags it
         JOIN tags t ON t.id = it.tag_id
         WHERE it.item_id = ?1 AND it.item_type = ?2
         ORDER BY t.name ASC",
    )?;
    let rows = stmt.query_map(params![item_id, item_type], |row| row.get::<_, String>(0))?;
    let mut out = Vec::new();
    for item in rows {
        out.push(item?);
    }
    Ok(out)
}

fn map_highlight_row(row: &Row<'_>) -> rusqlite::Result<Highlight> {
    Ok(Highlight {
        id: row.get(0)?,
        book_id: row.get(1)?,
        cfi_range: row.get(2)?,
        quote: row.get(3)?,
        chapter: row.get(4)?,
        color: row.get(5)?,
        style: row.get(6)?,
        created_at: row.get(7)?,
        updated_at: row.get(8)?,
        deleted_at: row.get(9)?,
        device_id: row.get(10)?,
        tags: Vec::new(),
    })
}

fn map_note_row(row: &Row<'_>) -> rusqlite::Result<Note> {
    Ok(Note {
        id: row.get(0)?,
        book_id: row.get(1)?,
        note_type: row.get(2)?,
        highlight_id: row.get(3)?,
        cfi: row.get(4)?,
        chapter: row.get(5)?,
        title: row.get(6)?,
        body_md: row.get(7)?,
        created_at: row.get(8)?,
        updated_at: row.get(9)?,
        deleted_at: row.get(10)?,
        device_id: row.get(11)?,
        tags: Vec::new(),
    })
}

fn render_export_markdown(
    books: &[Book],
    highlights: &[Highlight],
    notes: &[Note],
    color_map: &HashMap<String, ColorLabel>,
) -> String {
    let mut out = String::new();
    for book in books {
        let book_highlights: Vec<&Highlight> =
            highlights.iter().filter(|h| h.book_id == book.id).collect();
        let book_notes: Vec<&Note> = notes.iter().filter(|n| n.book_id == book.id).collect();
        if book_highlights.is_empty() && book_notes.is_empty() && books.len() > 1 {
            continue;
        }

        let title = book.title.as_deref().unwrap_or("Không có tiêu đề");
        out.push_str(&format!("# {title}\n"));
        if let Some(ref author) = book.author {
            out.push_str(&format!("*{author}*\n"));
        }
        out.push('\n');

        let free_notes: Vec<&&Note> = book_notes
            .iter()
            .filter(|n| n.note_type == "book" || n.note_type == "chapter")
            .collect();
        if !free_notes.is_empty() {
            out.push_str("## Ghi chú\n\n");
            for n in free_notes {
                let heading = n
                    .title
                    .as_deref()
                    .or(n.chapter.as_deref())
                    .unwrap_or(if n.note_type == "chapter" {
                        "Ghi chú chương"
                    } else {
                        "Ghi chú sách"
                    });
                out.push_str(&format!("### {heading}\n\n"));
                if !n.body_md.trim().is_empty() {
                    out.push_str(n.body_md.trim());
                    out.push_str("\n\n");
                }
                if !n.tags.is_empty() {
                    let tags_str: Vec<String> = n.tags.iter().map(|t| format!("#{t}")).collect();
                    out.push_str(&format!("Tags: {}\n\n", tags_str.join(" ")));
                }
            }
        }

        if !book_highlights.is_empty() {
            out.push_str("## Highlights\n\n");
            for h in &book_highlights {
                let label = color_map
                    .get(&h.color)
                    .map(|c| c.label.as_str())
                    .unwrap_or(&h.color);
                if let Some(ref ch) = h.chapter {
                    out.push_str(&format!("**{ch}** · *{label}*\n\n"));
                } else {
                    out.push_str(&format!("*{label}*\n\n"));
                }
                if let Some(ref quote) = h.quote {
                    for line in quote.lines() {
                        out.push_str(&format!("> {line}\n"));
                    }
                    out.push('\n');
                }
                if !h.tags.is_empty() {
                    let tags_str: Vec<String> = h.tags.iter().map(|t| format!("#{t}")).collect();
                    out.push_str(&format!("Tags: {}\n\n", tags_str.join(" ")));
                }
                for hn in book_notes
                    .iter()
                    .filter(|n| n.note_type == "highlight_note" && n.highlight_id.as_deref() == Some(&h.id))
                {
                    if !hn.body_md.trim().is_empty() {
                        out.push_str(hn.body_md.trim());
                        out.push_str("\n\n");
                    }
                }
                out.push_str("---\n\n");
            }
        }

        let bookmarks: Vec<&&Note> = book_notes
            .iter()
            .filter(|n| n.note_type == "bookmark")
            .collect();
        if !bookmarks.is_empty() {
            out.push_str("## Bookmarks\n\n");
            for bm in bookmarks {
                let label = bm
                    .title
                    .as_deref()
                    .or(bm.chapter.as_deref())
                    .unwrap_or("Bookmark");
                out.push_str(&format!("- {label}\n"));
            }
            out.push('\n');
        }
    }
    out
}

fn escape_html(input: &str) -> String {
    input
        .replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
}

fn render_export_html(
    books: &[Book],
    highlights: &[Highlight],
    notes: &[Note],
    color_map: &HashMap<String, ColorLabel>,
) -> String {
    let mut body = String::new();
    for book in books {
        let book_highlights: Vec<&Highlight> =
            highlights.iter().filter(|h| h.book_id == book.id).collect();
        let book_notes: Vec<&Note> = notes.iter().filter(|n| n.book_id == book.id).collect();
        if book_highlights.is_empty() && book_notes.is_empty() && books.len() > 1 {
            continue;
        }
        let title = escape_html(book.title.as_deref().unwrap_or("Không có tiêu đề"));
        body.push_str(&format!("<section><h1>{title}</h1>"));
        if let Some(ref author) = book.author {
            body.push_str(&format!("<p class=\"meta\">{}</p>", escape_html(author)));
        }

        for h in &book_highlights {
            let hex = color_map
                .get(&h.color)
                .map(|c| c.hex.as_str())
                .unwrap_or("#FDE047");
            let label = escape_html(
                color_map
                    .get(&h.color)
                    .map(|c| c.label.as_str())
                    .unwrap_or(&h.color),
            );
            let quote = escape_html(h.quote.as_deref().unwrap_or(""));
            body.push_str(&format!(
                "<article><blockquote style=\"border-left:4px solid {hex};padding-left:12px;\">{quote}</blockquote><p class=\"meta\">{label}</p>"
            ));
            for hn in book_notes
                .iter()
                .filter(|n| n.note_type == "highlight_note" && n.highlight_id.as_deref() == Some(&h.id))
            {
                body.push_str(&format!("<p>{}</p>", escape_html(&hn.body_md)));
            }
            body.push_str("</article>");
        }

        for n in book_notes
            .iter()
            .filter(|n| n.note_type == "book" || n.note_type == "chapter")
        {
            let heading = escape_html(n.title.as_deref().or(n.chapter.as_deref()).unwrap_or("Ghi chú"));
            body.push_str(&format!(
                "<article><h3>{heading}</h3><pre>{}</pre></article>",
                escape_html(&n.body_md)
            ));
        }
        body.push_str("</section>");
    }

    format!(
        "<!doctype html><html lang=\"vi\"><head><meta charset=\"utf-8\"/><title>E-Sách Export</title><style>body{{font-family:system-ui,sans-serif;max-width:760px;margin:40px auto;padding:0 20px;line-height:1.6;color:#1c1917}}blockquote{{margin:12px 0}}pre{{white-space:pre-wrap;font-family:inherit}}.meta{{color:#78716c;font-size:0.875rem}}article{{margin-bottom:20px;padding-bottom:12px;border-bottom:1px solid #e7e5e4}}</style></head><body>{body}</body></html>"
    )
}

fn load_book_categories_map(conn: &Connection) -> AppResult<HashMap<String, Vec<String>>> {
    let mut stmt = conn.prepare(
        "SELECT bc.book_id, bc.category_id
         FROM book_categories bc
         JOIN categories c ON c.id = bc.category_id
         WHERE c.deleted_at IS NULL",
    )?;
    let rows = stmt.query_map([], |row| {
        Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?))
    })?;
    let mut map: HashMap<String, Vec<String>> = HashMap::new();
    for row in rows {
        let (book_id, category_id) = row?;
        map.entry(book_id).or_default().push(category_id);
    }
    Ok(map)
}

fn load_categories_for_book(conn: &Connection, book_id: &str) -> AppResult<Vec<String>> {
    let mut stmt = conn.prepare(
        "SELECT bc.category_id
         FROM book_categories bc
         JOIN categories c ON c.id = bc.category_id
         WHERE bc.book_id = ?1 AND c.deleted_at IS NULL",
    )?;
    let rows = stmt.query_map([book_id], |row| row.get::<_, String>(0))?;
    let mut out = Vec::new();
    for item in rows {
        out.push(item?);
    }
    Ok(out)
}

fn map_category_row(row: &Row<'_>) -> rusqlite::Result<Category> {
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
}

fn map_book_row(row: &Row<'_>) -> rusqlite::Result<Book> {
    Ok(Book {
        id: row.get(0)?,
        hash: row.get(1)?,
        title: row.get(2)?,
        author: row.get(3)?,
        language: row.get(4)?,
        cover_path: row.get(5)?,
        file_path: row.get(6)?,
        added_at: row.get(7)?,
        last_opened_at: row.get(8)?,
        status: row.get(9)?,
        progress_percent: row.get(10)?,
        last_cfi: row.get(11)?,
        category_ids: Vec::new(),
    })
}

fn ensure_device_id(conn: &Connection) -> AppResult<()> {
    let existing: Option<String> = conn
        .query_row(
            "SELECT value FROM app_meta WHERE key = 'device_id'",
            [],
            |row| row.get(0),
        )
        .ok();
    if existing.is_none() {
        let id = Uuid::new_v4().to_string();
        conn.execute(
            "INSERT INTO app_meta (key, value) VALUES ('device_id', ?1)",
            [id],
        )?;
    }
    Ok(())
}

pub fn now_millis() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn migrations_and_seed_data_work() {
        let db = Database::open_in_memory().expect("open in-memory db");
        assert_eq!(db.get_schema_version().unwrap(), migrations::LATEST_SCHEMA_VERSION);
        assert!(!db.get_device_id().unwrap().is_empty());

        let colors = db.get_color_labels().unwrap();
        assert_eq!(colors.len(), 6);
        assert_eq!(colors[0].color, "yellow");

        let books = db.list_books().unwrap();
        assert!(books.is_empty());
    }

    #[test]
    fn settings_roundtrip_works() {
        let db = Database::open_in_memory().expect("open in-memory db");
        let entry = db.set_setting("theme", "dark").unwrap();
        assert_eq!(entry.key, "theme");
        assert_eq!(entry.value, "dark");

        let all = db.get_settings().unwrap();
        assert_eq!(all.len(), 1);
        assert_eq!(all[0].value, "dark");

        db.set_setting("theme", "light").unwrap();
        let all = db.get_settings().unwrap();
        assert_eq!(all.len(), 1);
        assert_eq!(all[0].value, "light");
    }

    #[test]
    fn book_and_progress_lifecycle_works() {
        let db = Database::open_in_memory().expect("open in-memory db");
        let book = db
            .insert_book(NewBook {
                hash: "abc123".into(),
                title: Some("Test Book".into()),
                author: Some("Author".into()),
                language: Some("vi".into()),
                cover_path: None,
                file_path: "/tmp/test.epub".into(),
            })
            .unwrap();

        assert_eq!(book.status, "unread");
        assert_eq!(book.progress_percent, 0.0);
        assert!(db.book_exists_by_hash("abc123").unwrap());

        let saved = db
            .save_progress(&book.id, Some("epubcfi(/6/4!/4/2:0)"), 0.42)
            .unwrap();
        assert_eq!(saved.cfi.as_deref(), Some("epubcfi(/6/4!/4/2:0)"));
        assert!((saved.percent - 0.42).abs() < 1e-6);

        let reloaded = db.get_book(&book.id).unwrap();
        assert_eq!(reloaded.status, "reading");
        assert!((reloaded.progress_percent - 0.42).abs() < 1e-6);
        assert_eq!(reloaded.last_cfi.as_deref(), Some("epubcfi(/6/4!/4/2:0)"));

        db.save_progress(&book.id, Some("epubcfi(/6/10!/4/2:0)"), 0.995)
            .unwrap();
        assert_eq!(db.get_book(&book.id).unwrap().status, "finished");

        db.delete_book(&book.id).unwrap();
        assert!(db.list_books().unwrap().is_empty());
    }

    #[test]
    fn highlights_and_color_labels_crud_works() {
        let db = Database::open_in_memory().expect("open in-memory db");
        let book = db
            .insert_book(NewBook {
                hash: "hl_book_hash".into(),
                title: Some("Highlight Book".into()),
                author: None,
                language: None,
                cover_path: None,
                file_path: "/tmp/hl.epub".into(),
            })
            .unwrap();

        let created = db
            .create_highlight(CreateHighlightInput {
                book_id: book.id.clone(),
                cfi_range: "epubcfi(/6/4!/4/2,/1:0,/1:12)".into(),
                quote: Some("Hello world".into()),
                chapter: Some("Chương 1".into()),
                color: "yellow".into(),
                style: "highlight".into(),
            })
            .unwrap();

        assert_eq!(created.color, "yellow");
        assert_eq!(created.style, "highlight");
        assert!(created.deleted_at.is_none());

        let by_book = db.list_highlights(Some(&book.id)).unwrap();
        assert_eq!(by_book.len(), 1);

        let updated = db
            .update_highlight(UpdateHighlightInput {
                id: created.id.clone(),
                color: Some("pink".into()),
                style: Some("squiggly".into()),
            })
            .unwrap();
        assert_eq!(updated.color, "pink");
        assert_eq!(updated.style, "squiggly");

        db.delete_highlight(&created.id).unwrap();
        assert!(db.list_highlights(Some(&book.id)).unwrap().is_empty());
        assert!(db.list_highlights(None).unwrap().is_empty());

        let updated_label = db
            .update_color_label("yellow", "Định nghĩa", None)
            .unwrap();
        assert_eq!(updated_label.label, "Định nghĩa");
    }

    #[test]
    fn notes_bookmarks_tags_and_export_work() {
        let db = Database::open_in_memory().expect("open in-memory db");
        let book = db
            .insert_book(NewBook {
                hash: "m3_book_hash".into(),
                title: Some("Sách Học Rust".into()),
                author: Some("Tác giả A".into()),
                language: Some("vi".into()),
                cover_path: None,
                file_path: "/tmp/rust.epub".into(),
            })
            .unwrap();

        let hl = db
            .create_highlight(CreateHighlightInput {
                book_id: book.id.clone(),
                cfi_range: "epubcfi(/6/2!/4/2,/1:0,/1:10)".into(),
                quote: Some("Ownership prevents data races.".into()),
                chapter: Some("Chương 4".into()),
                color: "yellow".into(),
                style: "highlight".into(),
            })
            .unwrap();

        let hl_tags = db
            .set_item_tags(&hl.id, "highlight", &["rust".into(), "#memory".into(), "rust".into()])
            .unwrap();
        assert_eq!(hl_tags, vec!["memory", "rust"]);

        let hn = db
            .create_note(CreateNoteInput {
                book_id: book.id.clone(),
                note_type: "highlight_note".into(),
                highlight_id: Some(hl.id.clone()),
                cfi: Some(hl.cfi_range.clone()),
                chapter: Some("Chương 4".into()),
                title: None,
                body_md: "**Rất quan trọng** khi viết code đa luồng.".into(),
                tags: Some(vec!["concurrency".into()]),
            })
            .unwrap();
        assert_eq!(hn.tags, vec!["concurrency"]);

        let bm = db
            .create_note(CreateNoteInput {
                book_id: book.id.clone(),
                note_type: "bookmark".into(),
                highlight_id: None,
                cfi: Some("epubcfi(/6/6!/4/2:0)".into()),
                chapter: Some("Chương 5".into()),
                title: Some("Trang cần đọc lại".into()),
                body_md: String::new(),
                tags: None,
            })
            .unwrap();
        assert_eq!(bm.note_type, "bookmark");

        let updated = db
            .update_note(UpdateNoteInput {
                id: hn.id.clone(),
                title: Some("Ghi chú ownership".into()),
                body_md: Some("Updated markdown".into()),
                chapter: None,
                tags: Some(vec!["rust".into(), "concurrency".into()]),
            })
            .unwrap();
        assert_eq!(updated.body_md, "Updated markdown");
        assert_eq!(updated.tags, vec!["concurrency", "rust"]);

        assert_eq!(db.list_notes(Some(&book.id)).unwrap().len(), 2);
        assert_eq!(db.list_tags().unwrap().len(), 3);

        let md = db.export_notes_content(Some(&book.id), "markdown").unwrap();
        assert!(md.contains("# Sách Học Rust"));
        assert!(md.contains("Ownership prevents data races."));
        assert!(md.contains("Updated markdown"));
        assert!(md.contains("Trang cần đọc lại"));

        let html = db.export_notes_content(Some(&book.id), "html").unwrap();
        assert!(html.contains("<!doctype html>"));
        assert!(html.contains("Sách Học Rust"));

        let json = db.export_notes_content(Some(&book.id), "json").unwrap();
        assert!(json.contains("\"schemaVersion\""));

        db.delete_note(&bm.id).unwrap();
        assert_eq!(db.list_notes(Some(&book.id)).unwrap().len(), 1);
    }

    #[test]
    fn multi_level_categories_and_book_assignment_work() {
        let db = Database::open_in_memory().expect("open in-memory db");
        let root = db
            .create_category(CreateCategoryInput {
                name: "Kỹ thuật".into(),
                parent_id: None,
            })
            .unwrap();
        let child = db
            .create_category(CreateCategoryInput {
                name: "Hệ thống".into(),
                parent_id: Some(root.id.clone()),
            })
            .unwrap();
        let grandchild = db
            .create_category(CreateCategoryInput {
                name: "Linux Networking".into(),
                parent_id: Some(child.id.clone()),
            })
            .unwrap();

        // Cycle prevention: root cannot be moved under grandchild
        let cycle_res = db.update_category(UpdateCategoryInput {
            id: root.id.clone(),
            name: None,
            parent_id: Some(Some(grandchild.id.clone())),
        });
        assert!(cycle_res.is_err());

        let book = db
            .insert_book(NewBook {
                hash: "cat_book_hash".into(),
                title: Some("Linux Networking".into()),
                author: None,
                language: None,
                cover_path: None,
                file_path: "/tmp/linux.epub".into(),
            })
            .unwrap();

        let assigned = db
            .set_book_categories(&book.id, &[grandchild.id.clone(), root.id.clone()])
            .unwrap();
        assert_eq!(assigned.len(), 2);
        assert_eq!(db.get_book(&book.id).unwrap().category_ids.len(), 2);

        // Deleting child soft-deletes child & grandchild and unlinks them
        db.delete_category(&child.id).unwrap();
        let remaining = db.list_categories().unwrap();
        assert_eq!(remaining.len(), 1);
        assert_eq!(remaining[0].id, root.id);
        assert_eq!(db.get_book(&book.id).unwrap().category_ids, vec![root.id]);
    }
}
