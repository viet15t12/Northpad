//! Phân hệ Markdown — độc lập hoàn toàn với EPUB, PDF & Checklist.
//!
//! Có kết nối SQLite riêng (`MarkdownState`), thư mục lưu trữ riêng
//! (`md_vault/`, `md_vault/assets/`), migration riêng (`005_markdown_module.sql`)
//! và custom protocol riêng (`esach-md://`).

pub mod git;
pub mod index;
pub mod preview_server;
pub mod protocol;
pub mod repo;
pub mod vault;
pub mod watcher;

use rusqlite::Connection;
use std::{
    fs,
    path::{Path, PathBuf},
    sync::Mutex,
};

/// Migration 005 nhúng vào binary; toàn bộ câu lệnh là `IF NOT EXISTS`
/// nên chạy lại mỗi lần khởi động vẫn an toàn.
const MIGRATION_005: &str = include_str!("../db/migrations/005_markdown_module.sql");

/// Trạng thái dùng chung của phân hệ Markdown, đăng ký bằng `app.manage(...)`.
pub struct MarkdownState {
    pub db: Mutex<Connection>,
    pub vault_dir: PathBuf,
    pub assets_dir: PathBuf,
    pub watchers: Mutex<watcher::RepoWatcherManager>,
    pub preview_server: Mutex<preview_server::BrowserPreviewManager>,
    pub knowledge_index: Mutex<index::KnowledgeIndexCache>,
}

impl MarkdownState {
    /// `db_path`: file SQLite của app (dùng chung file, khác connection với EPUB/PDF).
    /// `app_data_dir`: nơi tạo `md_vault/` và `md_vault/assets/`.
    pub fn init(db_path: &Path, app_data_dir: &Path) -> Result<Self, String> {
        let vault_dir = app_data_dir.join("md_vault");
        let assets_dir = vault_dir.join("assets");
        fs::create_dir_all(&vault_dir).map_err(|e| format!("tạo md_vault: {e}"))?;
        fs::create_dir_all(&assets_dir).map_err(|e| format!("tạo md_vault/assets: {e}"))?;

        let conn = Connection::open(db_path).map_err(|e| format!("mở SQLite: {e}"))?;
        conn.execute_batch(
            "PRAGMA journal_mode = WAL;
             PRAGMA foreign_keys = ON;
             PRAGMA busy_timeout = 5000;",
        )
        .map_err(|e| format!("PRAGMA: {e}"))?;
        conn.execute_batch(MIGRATION_005)
            .map_err(|e| format!("migration 005: {e}"))?;
        seed_builtin_snippets(&conn)?;

        Ok(Self {
            db: Mutex::new(conn),
            vault_dir,
            assets_dir,
            watchers: Mutex::new(watcher::RepoWatcherManager::default()),
            preview_server: Mutex::new(preview_server::BrowserPreviewManager::default()),
            knowledge_index: Mutex::new(index::KnowledgeIndexCache::default()),
        })
    }
}

fn seed_builtin_snippets(conn: &Connection) -> Result<(), String> {
    let now = now_ms();
    let builtins: &[(&str, &str, &str, &str)] = &[
        ("builtin-date", "date", "text", "{date}"),
        ("builtin-time", "time", "text", "{time}"),
        ("builtin-datetime", "datetime", "text", "{datetime}"),
        ("builtin-todo", "todo", "text", "- [ ] {cursor}"),
        ("builtin-math", "math", "command", "open_math_editor"),
        ("builtin-table", "table", "command", "open_table_picker"),
    ];
    for (id, keyword, kind, body) in builtins {
        conn.execute(
            "INSERT OR IGNORE INTO md_snippets
                (id, keyword, kind, body, allow_in_code, is_enabled, is_builtin, use_count, created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, 0, 1, 1, 0, ?5, ?5)",
            rusqlite::params![id, keyword, kind, body, now],
        )
        .map_err(|e| format!("seed builtin snippets: {e}"))?;
    }
    Ok(())
}

/// Thời gian hiện tại theo mili-giây Unix (khớp các cột `*_at INTEGER`).
pub fn now_ms() -> i64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

