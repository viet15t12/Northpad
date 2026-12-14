//! Tauri IPC commands cho phân hệ Markdown (P0 nền tảng + khung mở rộng P1–P5).

use rusqlite::params;
use serde::{Deserialize, Serialize};
use tauri::State;

use crate::markdown::{now_ms, MarkdownState};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MdFolder {
    pub id: String,
    pub name: String,
    pub parent_id: Option<String>,
    pub sort: i64,
    pub created_at: i64,
    pub updated_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MdDocument {
    pub id: String,
    pub folder_id: Option<String>,
    pub title: String,
    pub storage_mode: String,
    pub file_path: String,
    pub is_favorite: bool,
    pub word_count: i64,
    pub created_at: i64,
    pub last_opened_at: Option<i64>,
    pub updated_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MdRepo {
    pub id: String,
    pub name: String,
    pub root_path: String,
    pub is_git: bool,
    pub sort: i64,
    pub expanded: bool,
    pub show_all_files: bool,
    pub added_at: i64,
    pub last_opened_at: Option<i64>,
    pub updated_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MdWorkspaceSnapshot {
    pub folders: Vec<MdFolder>,
    pub documents: Vec<MdDocument>,
    pub repos: Vec<MdRepo>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MdOpenTab {
    pub id: String,
    pub source_kind: String,
    pub doc_id: Option<String>,
    pub repo_id: Option<String>,
    pub rel_path: Option<String>,
    pub view_mode: String,
    pub cursor_line: i64,
    pub cursor_col: i64,
    pub scroll_top: f64,
    pub sort: i64,
    pub is_active: bool,
    pub updated_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MdSetting {
    pub key: String,
    pub value: String,
    pub updated_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MdSnippet {
    pub id: String,
    pub keyword: String,
    pub kind: String,
    pub body: String,
    pub allow_in_code: bool,
    pub is_enabled: bool,
    pub is_builtin: bool,
    pub use_count: i64,
    pub created_at: i64,
    pub updated_at: i64,
}

#[tauri::command]
pub fn md_list_workspace(state: State<'_, MarkdownState>) -> Result<MdWorkspaceSnapshot, String> {
    let db = state.db.lock().map_err(|e| e.to_string())?;

    let mut folder_stmt = db
        .prepare(
            "SELECT id, name, parent_id, sort, created_at, updated_at
             FROM md_folders
             WHERE deleted_at IS NULL
             ORDER BY sort ASC, name COLLATE NOCASE ASC",
        )
        .map_err(|e| e.to_string())?;
    let folders = folder_stmt
        .query_map([], |row| {
            Ok(MdFolder {
                id: row.get(0)?,
                name: row.get(1)?,
                parent_id: row.get(2)?,
                sort: row.get(3)?,
                created_at: row.get(4)?,
                updated_at: row.get(5)?,
            })
        })
        .map_err(|e| e.to_string())?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|e| e.to_string())?;

    let mut doc_stmt = db
        .prepare(
            "SELECT id, folder_id, title, storage_mode, file_path, is_favorite, word_count,
                    created_at, last_opened_at, updated_at
             FROM md_documents
             WHERE deleted_at IS NULL
             ORDER BY updated_at DESC",
        )
        .map_err(|e| e.to_string())?;
    let documents = doc_stmt
        .query_map([], |row| {
            Ok(MdDocument {
                id: row.get(0)?,
                folder_id: row.get(1)?,
                title: row.get(2)?,
                storage_mode: row.get(3)?,
                file_path: row.get(4)?,
                is_favorite: row.get::<_, i64>(5)? != 0,
                word_count: row.get(6)?,
                created_at: row.get(7)?,
                last_opened_at: row.get(8)?,
                updated_at: row.get(9)?,
            })
        })
        .map_err(|e| e.to_string())?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|e| e.to_string())?;

    let mut repo_stmt = db
        .prepare(
            "SELECT id, name, root_path, is_git, sort, expanded, show_all_files,
                    added_at, last_opened_at, updated_at
             FROM md_repos
             WHERE deleted_at IS NULL
             ORDER BY sort ASC, name COLLATE NOCASE ASC",
        )
        .map_err(|e| e.to_string())?;
    let repos = repo_stmt
        .query_map([], |row| {
            Ok(MdRepo {
                id: row.get(0)?,
                name: row.get(1)?,
                root_path: row.get(2)?,
                is_git: row.get::<_, i64>(3)? != 0,
                sort: row.get(4)?,
                expanded: row.get::<_, i64>(5)? != 0,
                show_all_files: row.get::<_, i64>(6)? != 0,
                added_at: row.get(7)?,
                last_opened_at: row.get(8)?,
                updated_at: row.get(9)?,
            })
        })
        .map_err(|e| e.to_string())?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|e| e.to_string())?;

    Ok(MdWorkspaceSnapshot {
        folders,
        documents,
        repos,
    })
}

#[tauri::command]
pub fn md_load_open_tabs(state: State<'_, MarkdownState>) -> Result<Vec<MdOpenTab>, String> {
    let db = state.db.lock().map_err(|e| e.to_string())?;
    let mut stmt = db
        .prepare(
            "SELECT id, source_kind, doc_id, repo_id, rel_path, view_mode,
                    cursor_line, cursor_col, scroll_top, sort, is_active, updated_at
             FROM md_open_tabs
             ORDER BY sort ASC",
        )
        .map_err(|e| e.to_string())?;
    let tabs = stmt
        .query_map([], |row| {
            Ok(MdOpenTab {
                id: row.get(0)?,
                source_kind: row.get(1)?,
                doc_id: row.get(2)?,
                repo_id: row.get(3)?,
                rel_path: row.get(4)?,
                view_mode: row.get(5)?,
                cursor_line: row.get(6)?,
                cursor_col: row.get(7)?,
                scroll_top: row.get(8)?,
                sort: row.get(9)?,
                is_active: row.get::<_, i64>(10)? != 0,
                updated_at: row.get(11)?,
            })
        })
        .map_err(|e| e.to_string())?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|e| e.to_string())?;
    Ok(tabs)
}

#[tauri::command]
pub fn md_save_open_tabs(
    state: State<'_, MarkdownState>,
    tabs: Vec<MdOpenTab>,
) -> Result<(), String> {
    let mut db = state.db.lock().map_err(|e| e.to_string())?;
    let tx = db.transaction().map_err(|e| e.to_string())?;
    tx.execute("DELETE FROM md_open_tabs", [])
        .map_err(|e| e.to_string())?;

    let now = now_ms();
    for (idx, tab) in tabs.iter().enumerate() {
        tx.execute(
            "INSERT INTO md_open_tabs (
                id, source_kind, doc_id, repo_id, rel_path, view_mode,
                cursor_line, cursor_col, scroll_top, sort, is_active, updated_at
             ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12)",
            params![
                tab.id,
                tab.source_kind,
                tab.doc_id,
                tab.repo_id,
                tab.rel_path,
                tab.view_mode,
                tab.cursor_line,
                tab.cursor_col,
                tab.scroll_top,
                idx as i64,
                if tab.is_active { 1 } else { 0 },
                now,
            ],
        )
        .map_err(|e| e.to_string())?;
    }

    tx.commit().map_err(|e| e.to_string())
}

#[tauri::command]
pub fn md_get_settings(state: State<'_, MarkdownState>) -> Result<Vec<MdSetting>, String> {
    let db = state.db.lock().map_err(|e| e.to_string())?;
    let mut stmt = db
        .prepare("SELECT key, value, updated_at FROM md_settings ORDER BY key ASC")
        .map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map([], |row| {
            Ok(MdSetting {
                key: row.get(0)?,
                value: row.get(1)?,
                updated_at: row.get(2)?,
            })
        })
        .map_err(|e| e.to_string())?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|e| e.to_string())?;
    Ok(rows)
}

#[tauri::command]
pub fn md_set_setting(
    state: State<'_, MarkdownState>,
    key: String,
    value: String,
) -> Result<MdSetting, String> {
    let db = state.db.lock().map_err(|e| e.to_string())?;
    let now = now_ms();
    db.execute(
        "INSERT INTO md_settings (key, value, updated_at) VALUES (?1, ?2, ?3)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at",
        params![key, value, now],
    )
    .map_err(|e| e.to_string())?;
    Ok(MdSetting {
        key,
        value,
        updated_at: now,
    })
}

#[tauri::command]
pub fn md_list_snippets(state: State<'_, MarkdownState>) -> Result<Vec<MdSnippet>, String> {
    let db = state.db.lock().map_err(|e| e.to_string())?;
    let mut stmt = db
        .prepare(
            "SELECT id, keyword, kind, body, allow_in_code, is_enabled, is_builtin,
                    use_count, created_at, updated_at
             FROM md_snippets
             ORDER BY use_count DESC, keyword COLLATE NOCASE ASC",
        )
        .map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map([], |row| {
            Ok(MdSnippet {
                id: row.get(0)?,
                keyword: row.get(1)?,
                kind: row.get(2)?,
                body: row.get(3)?,
                allow_in_code: row.get::<_, i64>(4)? != 0,
                is_enabled: row.get::<_, i64>(5)? != 0,
                is_builtin: row.get::<_, i64>(6)? != 0,
                use_count: row.get(7)?,
                created_at: row.get(8)?,
                updated_at: row.get(9)?,
            })
        })
        .map_err(|e| e.to_string())?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|e| e.to_string())?;
    Ok(rows)
}

