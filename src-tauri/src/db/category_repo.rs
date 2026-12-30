use std::collections::{BTreeSet, HashMap};

use rusqlite::{params, Connection, Row};
use uuid::Uuid;

use crate::db::models::{Category, CreateCategoryInput, UpdateCategoryInput};
use crate::db::{now_millis, Database};
use crate::error::{AppError, AppResult};

impl Database {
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

    pub fn add_books_to_category(&self, book_ids: &[String], category_id: &str) -> AppResult<()> {
        let cat_id = category_id.trim();
        if cat_id.is_empty() {
            return Err(AppError::InvalidInput("Category id cannot be empty".into()));
        }
        let unique: BTreeSet<String> = book_ids
            .iter()
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty())
            .collect();

        let mut conn = self.lock_conn()?;
        let tx = conn.transaction()?;

        let cat_exists: i64 = tx.query_row(
            "SELECT COUNT(1) FROM categories WHERE id = ?1 AND deleted_at IS NULL",
            [cat_id],
            |row| row.get(0),
        )?;
        if cat_exists == 0 {
            return Err(AppError::NotFound(format!("Category {cat_id}")));
        }

        for book_id in &unique {
            let book_exists: i64 = tx.query_row(
                "SELECT COUNT(1) FROM books WHERE id = ?1",
                [book_id],
                |row| row.get(0),
            )?;
            if book_exists == 0 {
                return Err(AppError::NotFound(format!("Book {book_id}")));
            }
            tx.execute(
                "INSERT OR IGNORE INTO book_categories (book_id, category_id) VALUES (?1, ?2)",
                params![book_id, cat_id],
            )?;
        }

        tx.commit()?;
        Ok(())
    }

    pub fn remove_books_from_all_categories(&self, book_ids: &[String]) -> AppResult<()> {
        let unique: BTreeSet<String> = book_ids
            .iter()
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty())
            .collect();
        if unique.is_empty() {
            return Ok(());
        }

        let mut conn = self.lock_conn()?;
        let tx = conn.transaction()?;

        for book_id in &unique {
            let book_exists: i64 = tx.query_row(
                "SELECT COUNT(1) FROM books WHERE id = ?1",
                [book_id],
                |row| row.get(0),
            )?;
            if book_exists == 0 {
                return Err(AppError::NotFound(format!("Book {book_id}")));
            }
            tx.execute("DELETE FROM book_categories WHERE book_id = ?1", [book_id])?;
        }

        tx.commit()?;
        Ok(())
    }
}

pub(super) fn load_book_categories_map(conn: &Connection) -> AppResult<HashMap<String, Vec<String>>> {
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

pub(super) fn load_categories_for_book(conn: &Connection, book_id: &str) -> AppResult<Vec<String>> {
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
