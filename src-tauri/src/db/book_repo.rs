use std::collections::BTreeSet;

use rusqlite::{params, Row};
use uuid::Uuid;

use crate::db::category_repo::{load_book_categories_map, load_categories_for_book};
use crate::db::models::{Book, ReadingProgress};
use crate::db::{now_millis, Database, NewBook};
use crate::error::{AppError, AppResult};

impl Database {
    pub fn list_books(&self) -> AppResult<Vec<Book>> {
        let conn = self.lock_conn()?;
        let cat_map = load_book_categories_map(&conn)?;
        let mut stmt = conn.prepare(
            "SELECT b.id, b.hash, b.title, b.author, b.language, b.cover_path, b.file_path,
                    b.added_at, b.last_opened_at, b.status,
                    COALESCE(p.percent, 0.0), p.cfi, b.is_favorite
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
                    COALESCE(p.percent, 0.0), p.cfi, b.is_favorite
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

    pub fn set_book_favorite(&self, book_ids: &[String], is_favorite: bool) -> AppResult<()> {
        let unique: BTreeSet<String> = book_ids
            .iter()
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty())
            .collect();
        if unique.is_empty() {
            return Ok(());
        }

        let flag: i64 = if is_favorite { 1 } else { 0 };
        let mut conn = self.lock_conn()?;
        let tx = conn.transaction()?;
        for book_id in &unique {
            let changed = tx.execute(
                "UPDATE books SET is_favorite = ?1 WHERE id = ?2",
                params![flag, book_id],
            )?;
            if changed == 0 {
                return Err(AppError::NotFound(format!("Book {book_id}")));
            }
        }
        tx.commit()?;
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
        is_favorite: row.get::<_, i64>(12)? != 0,
    })
}
