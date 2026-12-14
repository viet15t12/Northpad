//! Tauri IPC commands cho phân hệ Markdown (P0 nền tảng + P1 đọc/ghi/file prefs/snippets).

use rusqlite::params;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::fs;
use std::path::{Path, PathBuf};
use tauri::State;

use crate::markdown::{now_ms, repo::resolve_within_root, vault::write_atomic, MarkdownState};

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

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MdFileContent {
    pub content: String,
    pub mtime_ms: i64,
    pub sha256: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MdWriteResult {
    pub mtime_ms: i64,
    pub sha256: String,
    pub word_count: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MdFilePref {
    pub repo_id: String,
    pub rel_path: String,
    pub autosave: bool,
    pub updated_at: i64,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MdUpsertSnippetInput {
    pub id: Option<String>,
    pub keyword: String,
    pub kind: String,
    pub body: String,
    pub allow_in_code: bool,
    pub is_enabled: bool,
}

fn file_mtime_ms(path: &Path) -> i64 {
    fs::metadata(path)
        .and_then(|m| m.modified())
        .ok()
        .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

fn sha256_hex(bytes: &[u8]) -> String {
    let mut hasher = Sha256::new();
    hasher.update(bytes);
    format!("{:x}", hasher.finalize())
}

fn count_words(text: &str) -> i64 {
    text.split_whitespace().count() as i64
}

fn resolve_target_path(
    state: &MarkdownState,
    source_kind: &str,
    doc_id: Option<&str>,
    repo_id: Option<&str>,
    rel_path: Option<&str>,
) -> Result<PathBuf, String> {
    let db = state.db.lock().map_err(|e| e.to_string())?;
    match source_kind {
        "standalone" => {
            let id = doc_id.ok_or_else(|| "Thiếu docId".to_string())?;
            let path: String = db
                .query_row(
                    "SELECT file_path FROM md_documents WHERE id = ?1 AND deleted_at IS NULL",
                    [id],
                    |row| row.get(0),
                )
                .map_err(|e| format!("Không tìm thấy tài liệu: {e}"))?;
            Ok(PathBuf::from(path))
        }
        "repo" => {
            let rid = repo_id.ok_or_else(|| "Thiếu repoId".to_string())?;
            let rel = rel_path.ok_or_else(|| "Thiếu relPath".to_string())?;
            let root: String = db
                .query_row(
                    "SELECT root_path FROM md_repos WHERE id = ?1 AND deleted_at IS NULL",
                    [rid],
                    |row| row.get(0),
                )
                .map_err(|e| format!("Không tìm thấy repo: {e}"))?;
            resolve_within_root(Path::new(&root), rel)
        }
        _ => Err(format!("Loại nguồn không hợp lệ: {source_kind}")),
    }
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
pub fn md_create_doc(
    state: State<'_, MarkdownState>,
    title: String,
    folder_id: Option<String>,
    initial_content: Option<String>,
) -> Result<MdDocument, String> {
    let trimmed = title.trim();
    let final_title = if trimmed.is_empty() {
        "Tài liệu mới".to_string()
    } else {
        trimmed.to_string()
    };
    let id = uuid::Uuid::new_v4().to_string();
    let file_path = state.vault_dir.join(format!("{id}.md"));
    let content = initial_content.unwrap_or_else(|| format!("# {final_title}\n\n"));
    write_atomic(&file_path, content.as_bytes())?;

    let now = now_ms();
    let wc = count_words(&content);
    let path_str = file_path.to_string_lossy().to_string();

    let db = state.db.lock().map_err(|e| e.to_string())?;
    db.execute(
        "INSERT INTO md_documents (
            id, folder_id, title, storage_mode, file_path, is_favorite,
            word_count, created_at, last_opened_at, updated_at
         ) VALUES (?1, ?2, ?3, 'vault', ?4, 0, ?5, ?6, ?6, ?6)",
        params![id, folder_id, final_title, path_str, wc, now],
    )
    .map_err(|e| e.to_string())?;

    Ok(MdDocument {
        id,
        folder_id,
        title: final_title,
        storage_mode: "vault".to_string(),
        file_path: path_str,
        is_favorite: false,
        word_count: wc,
        created_at: now,
        last_opened_at: Some(now),
        updated_at: now,
    })
}

#[tauri::command]
pub fn md_read_file(
    state: State<'_, MarkdownState>,
    source_kind: String,
    doc_id: Option<String>,
    repo_id: Option<String>,
    rel_path: Option<String>,
) -> Result<MdFileContent, String> {
    let path = resolve_target_path(
        &state,
        &source_kind,
        doc_id.as_deref(),
        repo_id.as_deref(),
        rel_path.as_deref(),
    )?;
    let bytes = fs::read(&path).map_err(|e| format!("Không đọc được file: {e}"))?;
    let content = String::from_utf8(bytes.clone())
        .map_err(|_| "File không phải văn bản UTF-8 hợp lệ".to_string())?;
    let mtime_ms = file_mtime_ms(&path);
    let sha256 = sha256_hex(&bytes);

    if source_kind == "standalone" {
        if let Some(id) = doc_id.as_deref() {
            if let Ok(db) = state.db.lock() {
                let _ = db.execute(
                    "UPDATE md_documents SET last_opened_at = ?1 WHERE id = ?2",
                    params![now_ms(), id],
                );
            }
        }
    }

    Ok(MdFileContent {
        content,
        mtime_ms,
        sha256,
    })
}

#[tauri::command]
pub fn md_write_file(
    state: State<'_, MarkdownState>,
    source_kind: String,
    doc_id: Option<String>,
    repo_id: Option<String>,
    rel_path: Option<String>,
    content: String,
    expected_mtime_ms: Option<i64>,
) -> Result<MdWriteResult, String> {
    let path = resolve_target_path(
        &state,
        &source_kind,
        doc_id.as_deref(),
        repo_id.as_deref(),
        rel_path.as_deref(),
    )?;

    if let Some(expected) = expected_mtime_ms {
        let current = file_mtime_ms(&path);
        if current != 0 && expected != 0 && current != expected {
            return Err("CONFLICT: File đã bị thay đổi từ bên ngoài".to_string());
        }
    }

    let bytes = content.as_bytes();
    write_atomic(&path, bytes)?;
    let mtime_ms = file_mtime_ms(&path);
    let sha256 = sha256_hex(bytes);
    let word_count = count_words(&content);

    if source_kind == "standalone" {
        if let Some(id) = doc_id.as_deref() {
            if let Ok(db) = state.db.lock() {
                let _ = db.execute(
                    "UPDATE md_documents SET word_count = ?1, updated_at = ?2 WHERE id = ?3",
                    params![word_count, now_ms(), id],
                );
            }
        }
    }

    Ok(MdWriteResult {
        mtime_ms,
        sha256,
        word_count,
    })
}

#[tauri::command]
pub fn md_get_file_pref(
    state: State<'_, MarkdownState>,
    repo_id: String,
    rel_path: String,
) -> Result<MdFilePref, String> {
    let db = state.db.lock().map_err(|e| e.to_string())?;
    let row = db
        .query_row(
            "SELECT autosave, updated_at FROM md_file_prefs WHERE repo_id = ?1 AND rel_path = ?2",
            params![repo_id, rel_path],
            |r| Ok((r.get::<_, i64>(0)? != 0, r.get::<_, i64>(1)?)),
        )
        .ok();
    let (autosave, updated_at) = row.unwrap_or((false, 0));
    Ok(MdFilePref {
        repo_id,
        rel_path,
        autosave,
        updated_at,
    })
}

#[tauri::command]
pub fn md_set_file_autosave(
    state: State<'_, MarkdownState>,
    repo_id: String,
    rel_path: String,
    autosave: bool,
) -> Result<MdFilePref, String> {
    let db = state.db.lock().map_err(|e| e.to_string())?;
    let now = now_ms();
    db.execute(
        "INSERT INTO md_file_prefs (repo_id, rel_path, autosave, updated_at)
         VALUES (?1, ?2, ?3, ?4)
         ON CONFLICT(repo_id, rel_path) DO UPDATE SET autosave = excluded.autosave, updated_at = excluded.updated_at",
        params![repo_id, rel_path, if autosave { 1 } else { 0 }, now],
    )
    .map_err(|e| e.to_string())?;
    Ok(MdFilePref {
        repo_id,
        rel_path,
        autosave,
        updated_at: now,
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

fn validate_snippet_keyword(keyword: &str) -> Result<String, String> {
    let trimmed = keyword.trim().to_ascii_lowercase();
    if trimmed.is_empty() {
        return Err("Từ khoá không được để trống".to_string());
    }
    if !trimmed
        .chars()
        .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
    {
        return Err("Từ khoá chỉ được gồm chữ cái, số, '-' và '_'".to_string());
    }
    Ok(trimmed)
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

#[tauri::command]
pub fn md_upsert_snippet(
    state: State<'_, MarkdownState>,
    input: MdUpsertSnippetInput,
) -> Result<MdSnippet, String> {
    let keyword = validate_snippet_keyword(&input.keyword)?;
    let kind = if input.kind == "command" {
        "command"
    } else {
        "text"
    };
    let db = state.db.lock().map_err(|e| e.to_string())?;
    let now = now_ms();
    let id = input
        .id
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| uuid::Uuid::new_v4().to_string());

    let existing = db
        .query_row(
            "SELECT is_builtin, use_count, created_at FROM md_snippets WHERE id = ?1",
            [&id],
            |r| Ok((r.get::<_, i64>(0)? != 0, r.get::<_, i64>(1)?, r.get::<_, i64>(2)?)),
        )
        .ok();

    let (is_builtin, use_count, created_at) = existing.unwrap_or((false, 0, now));

    db.execute(
        "INSERT INTO md_snippets (
            id, keyword, kind, body, allow_in_code, is_enabled, is_builtin,
            use_count, created_at, updated_at
         ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)
         ON CONFLICT(id) DO UPDATE SET
            keyword = excluded.keyword,
            kind = excluded.kind,
            body = excluded.body,
            allow_in_code = excluded.allow_in_code,
            is_enabled = excluded.is_enabled,
            updated_at = excluded.updated_at",
        params![
            id,
            keyword,
            kind,
            input.body,
            if input.allow_in_code { 1 } else { 0 },
            if input.is_enabled { 1 } else { 0 },
            if is_builtin { 1 } else { 0 },
            use_count,
            created_at,
            now,
        ],
    )
    .map_err(|e| format!("Không thể lưu viết tắt (có thể trùng từ khoá): {e}"))?;

    Ok(MdSnippet {
        id,
        keyword,
        kind: kind.to_string(),
        body: input.body,
        allow_in_code: input.allow_in_code,
        is_enabled: input.is_enabled,
        is_builtin,
        use_count,
        created_at,
        updated_at: now,
    })
}

#[tauri::command]
pub fn md_delete_snippet(state: State<'_, MarkdownState>, id: String) -> Result<(), String> {
    let db = state.db.lock().map_err(|e| e.to_string())?;
    let is_builtin: i64 = db
        .query_row(
            "SELECT is_builtin FROM md_snippets WHERE id = ?1",
            [&id],
            |r| r.get(0),
        )
        .unwrap_or(0);
    if is_builtin != 0 {
        return Err("Không thể xoá mục mặc định (chỉ có thể tắt)".to_string());
    }
    db.execute("DELETE FROM md_snippets WHERE id = ?1", [&id])
        .map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
pub fn md_toggle_snippet(
    state: State<'_, MarkdownState>,
    id: String,
    is_enabled: bool,
) -> Result<(), String> {
    let db = state.db.lock().map_err(|e| e.to_string())?;
    db.execute(
        "UPDATE md_snippets SET is_enabled = ?1, updated_at = ?2 WHERE id = ?3",
        params![if is_enabled { 1 } else { 0 }, now_ms(), id],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
pub fn md_bump_snippet_use(state: State<'_, MarkdownState>, id: String) -> Result<(), String> {
    let db = state.db.lock().map_err(|e| e.to_string())?;
    db.execute(
        "UPDATE md_snippets SET use_count = use_count + 1, updated_at = ?1 WHERE id = ?2",
        params![now_ms(), id],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
pub fn md_export_snippets(state: State<'_, MarkdownState>) -> Result<String, String> {
    let snippets = md_list_snippets(state)?;
    serde_json::to_string_pretty(&snippets).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn md_import_snippets(
    state: State<'_, MarkdownState>,
    json: String,
) -> Result<usize, String> {
    let items: Vec<MdUpsertSnippetInput> =
        serde_json::from_str(&json).map_err(|e| format!("JSON không hợp lệ: {e}"))?;
    let mut imported = 0usize;
    let db = state.db.lock().map_err(|e| e.to_string())?;
    let now = now_ms();
    for item in items {
        let Ok(keyword) = validate_snippet_keyword(&item.keyword) else {
            continue;
        };
        let kind = if item.kind == "command" {
            "command"
        } else {
            "text"
        };
        let id = uuid::Uuid::new_v4().to_string();
        let res = db.execute(
            "INSERT INTO md_snippets (
                id, keyword, kind, body, allow_in_code, is_enabled, is_builtin,
                use_count, created_at, updated_at
             ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, 0, 0, ?7, ?7)
             ON CONFLICT(keyword) DO UPDATE SET
                body = excluded.body,
                allow_in_code = excluded.allow_in_code,
                is_enabled = excluded.is_enabled,
                updated_at = excluded.updated_at",
            params![
                id,
                keyword,
                kind,
                item.body,
                if item.allow_in_code { 1 } else { 0 },
                if item.is_enabled { 1 } else { 0 },
                now,
            ],
        );
        if res.is_ok() {
            imported += 1;
        }
    }
    Ok(imported)
}
