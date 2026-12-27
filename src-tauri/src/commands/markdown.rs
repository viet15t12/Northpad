//! Tauri IPC commands cho phân hệ Markdown (P0 nền tảng + P1 đọc/ghi/file prefs/snippets).

use rusqlite::params;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::fs;
use std::path::{Path, PathBuf};
use tauri::{AppHandle, State};

use crate::markdown::{
    git::{
        self, GitBranchItem, GitCommitItem, GitDiffPayload, GitRepoInfo, GitStashEntry,
        GitUserConfig,
    },
    index::MdKnowledgeIndexDelta,
    now_ms,
    preview_server::{open_in_default_browser, BrowserPreviewSession},
    repo::{
        detect_git_repo, list_dir_entries, read_image_info, resolve_new_within_root,
        resolve_within_root, search_in_repo, MdImageInfo, MdRepoEntry, MdRepoSearchHit,
    },
    vault::{save_image_bytes, write_atomic},
    MarkdownState,
};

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
    pub file_exists: bool,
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
                file_path: {
                    let p: String = row.get(4)?;
                    p
                },
                file_exists: Path::new(&row.get::<_, String>(4)?).exists(),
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
        file_exists: true,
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

// ============================================================================
// P2: Kho tài liệu độc lập (Cây thư mục ảo, Vault/Link, Import, Relink, Dán ảnh)
// ============================================================================

#[tauri::command]
pub fn md_create_folder(
    state: State<'_, MarkdownState>,
    name: String,
    parent_id: Option<String>,
) -> Result<MdFolder, String> {
    let trimmed = name.trim();
    if trimmed.is_empty() {
        return Err("Tên thư mục không được để trống".to_string());
    }
    let id = uuid::Uuid::new_v4().to_string();
    let now = now_ms();
    let db = state.db.lock().map_err(|e| e.to_string())?;
    db.execute(
        "INSERT INTO md_folders (id, name, parent_id, sort, created_at, updated_at)
         VALUES (?1, ?2, ?3, 0, ?4, ?4)",
        params![id, trimmed, parent_id, now],
    )
    .map_err(|e| e.to_string())?;

    Ok(MdFolder {
        id,
        name: trimmed.to_string(),
        parent_id,
        sort: 0,
        created_at: now,
        updated_at: now,
    })
}

#[tauri::command]
pub fn md_rename_folder(
    state: State<'_, MarkdownState>,
    id: String,
    name: String,
) -> Result<(), String> {
    let trimmed = name.trim();
    if trimmed.is_empty() {
        return Err("Tên thư mục không được để trống".to_string());
    }
    let db = state.db.lock().map_err(|e| e.to_string())?;
    db.execute(
        "UPDATE md_folders SET name = ?1, updated_at = ?2 WHERE id = ?3 AND deleted_at IS NULL",
        params![trimmed, now_ms(), id],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
pub fn md_move_folder(
    state: State<'_, MarkdownState>,
    id: String,
    parent_id: Option<String>,
) -> Result<(), String> {
    if parent_id.as_deref() == Some(id.as_str()) {
        return Err("Không thể di chuyển thư mục vào chính nó".to_string());
    }
    let db = state.db.lock().map_err(|e| e.to_string())?;

    // Chặn vòng lặp: kiểm tra parent_id không phải con cháu của id
    let mut cursor = parent_id.clone();
    while let Some(curr_id) = cursor {
        if curr_id == id {
            return Err("Không thể di chuyển thư mục vào thư mục con của chính nó".to_string());
        }
        cursor = db
            .query_row(
                "SELECT parent_id FROM md_folders WHERE id = ?1",
                [&curr_id],
                |r| r.get::<_, Option<String>>(0),
            )
            .ok()
            .flatten();
    }

    db.execute(
        "UPDATE md_folders SET parent_id = ?1, updated_at = ?2 WHERE id = ?3 AND deleted_at IS NULL",
        params![parent_id, now_ms(), id],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
pub fn md_delete_folder(state: State<'_, MarkdownState>, id: String) -> Result<(), String> {
    let db = state.db.lock().map_err(|e| e.to_string())?;
    // Đưa các tài liệu bên trong về Chưa phân loại trước khi xoá thư mục
    db.execute(
        "UPDATE md_documents SET folder_id = NULL, updated_at = ?1 WHERE folder_id = ?2",
        params![now_ms(), id],
    )
    .map_err(|e| e.to_string())?;
    db.execute("DELETE FROM md_folders WHERE id = ?1", [&id])
        .map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
pub fn md_rename_doc(
    state: State<'_, MarkdownState>,
    id: String,
    title: String,
) -> Result<(), String> {
    let trimmed = title.trim();
    if trimmed.is_empty() {
        return Err("Tên tài liệu không được để trống".to_string());
    }
    let db = state.db.lock().map_err(|e| e.to_string())?;
    db.execute(
        "UPDATE md_documents SET title = ?1, updated_at = ?2 WHERE id = ?3 AND deleted_at IS NULL",
        params![trimmed, now_ms(), id],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
pub fn md_move_doc(
    state: State<'_, MarkdownState>,
    id: String,
    folder_id: Option<String>,
) -> Result<(), String> {
    let db = state.db.lock().map_err(|e| e.to_string())?;
    db.execute(
        "UPDATE md_documents SET folder_id = ?1, updated_at = ?2 WHERE id = ?3 AND deleted_at IS NULL",
        params![folder_id, now_ms(), id],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
pub fn md_toggle_favorite(
    state: State<'_, MarkdownState>,
    id: String,
    is_favorite: bool,
) -> Result<(), String> {
    let db = state.db.lock().map_err(|e| e.to_string())?;
    db.execute(
        "UPDATE md_documents SET is_favorite = ?1, updated_at = ?2 WHERE id = ?3 AND deleted_at IS NULL",
        params![if is_favorite { 1 } else { 0 }, now_ms(), id],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
pub fn md_delete_doc(
    state: State<'_, MarkdownState>,
    id: String,
    delete_file: Option<bool>,
) -> Result<(), String> {
    let remove_from_disk = delete_file.unwrap_or(false);
    let (storage_mode, file_path): (String, String) = {
        let db = state.db.lock().map_err(|e| e.to_string())?;
        db.query_row(
            "SELECT storage_mode, file_path FROM md_documents WHERE id = ?1",
            [&id],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .map_err(|e| format!("Không tìm thấy tài liệu: {e}"))?
    };

    if remove_from_disk {
        if let Err(e) = fs::remove_file(&file_path) {
            if e.kind() != std::io::ErrorKind::NotFound {
                return Err(format!("Không xoá được file trên đĩa: {e}"));
            }
        }
        if storage_mode == "vault" {
            let doc_assets = state.assets_dir.join(&id);
            if doc_assets.exists() {
                let _ = fs::remove_dir_all(doc_assets);
            }
        }
    }

    let db = state.db.lock().map_err(|e| e.to_string())?;
    db.execute("DELETE FROM md_open_tabs WHERE doc_id = ?1", [&id])
        .map_err(|e| e.to_string())?;
    db.execute("DELETE FROM md_documents WHERE id = ?1", [&id])
        .map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
pub fn md_relink_doc(
    state: State<'_, MarkdownState>,
    id: String,
    new_path: String,
) -> Result<MdDocument, String> {
    let path = Path::new(&new_path);
    if !path.is_file() {
        return Err("Đường dẫn mới không phải file hợp lệ".to_string());
    }
    let content = fs::read_to_string(path).unwrap_or_default();
    let wc = count_words(&content);
    let now = now_ms();
    let db = state.db.lock().map_err(|e| e.to_string())?;
    db.execute(
        "UPDATE md_documents SET file_path = ?1, word_count = ?2, updated_at = ?3 WHERE id = ?4",
        params![new_path, wc, now, id],
    )
    .map_err(|e| e.to_string())?;

    db.query_row(
        "SELECT id, folder_id, title, storage_mode, file_path, is_favorite, word_count,
                created_at, last_opened_at, updated_at
         FROM md_documents WHERE id = ?1",
        [&id],
        |row| {
            let fp: String = row.get(4)?;
            let exists = Path::new(&fp).exists();
            Ok(MdDocument {
                id: row.get(0)?,
                folder_id: row.get(1)?,
                title: row.get(2)?,
                storage_mode: row.get(3)?,
                file_path: fp,
                file_exists: exists,
                is_favorite: row.get::<_, i64>(5)? != 0,
                word_count: row.get(6)?,
                created_at: row.get(7)?,
                last_opened_at: row.get(8)?,
                updated_at: row.get(9)?,
            })
        },
    )
    .map_err(|e| e.to_string())
}

fn collect_md_files(path: &Path, out: &mut Vec<PathBuf>) {
    if path.is_file() {
        let ext = path
            .extension()
            .and_then(|e| e.to_str())
            .map(|s| s.to_ascii_lowercase());
        if matches!(ext.as_deref(), Some("md") | Some("mdx") | Some("txt")) {
            out.push(path.to_path_buf());
        }
    } else if path.is_dir() {
        if let Ok(entries) = fs::read_dir(path) {
            for entry in entries.flatten() {
                let p = entry.path();
                if let Some(name) = p.file_name().and_then(|n| n.to_str()) {
                    if name.starts_with('.') || name == "node_modules" {
                        continue;
                    }
                }
                collect_md_files(&p, out);
            }
        }
    }
}

#[tauri::command]
pub fn md_import_docs(
    state: State<'_, MarkdownState>,
    paths: Vec<String>,
    folder_id: Option<String>,
    storage_mode: String,
) -> Result<Vec<MdDocument>, String> {
    let mode = if storage_mode == "link" {
        "link"
    } else {
        "vault"
    };
    let mut files = Vec::new();
    for raw in &paths {
        collect_md_files(Path::new(raw), &mut files);
    }
    if files.is_empty() {
        return Err("Không tìm thấy file Markdown (.md/.mdx/.txt) nào để nhập".to_string());
    }

    let mut imported = Vec::new();
    let now = now_ms();
    let db = state.db.lock().map_err(|e| e.to_string())?;

    for src in files {
        let Ok(content) = fs::read_to_string(&src) else {
            continue;
        };
        let title = src
            .file_stem()
            .and_then(|s| s.to_str())
            .unwrap_or("Tài liệu")
            .to_string();
        let id = uuid::Uuid::new_v4().to_string();
        let wc = count_words(&content);

        let final_path = if mode == "vault" {
            let dest = state.vault_dir.join(format!("{id}.md"));
            write_atomic(&dest, content.as_bytes())?;
            dest.to_string_lossy().to_string()
        } else {
            src.to_string_lossy().to_string()
        };

        db.execute(
            "INSERT INTO md_documents (
                id, folder_id, title, storage_mode, file_path, is_favorite,
                word_count, created_at, last_opened_at, updated_at
             ) VALUES (?1, ?2, ?3, ?4, ?5, 0, ?6, ?7, NULL, ?7)",
            params![id, folder_id, title, mode, final_path, wc, now],
        )
        .map_err(|e| e.to_string())?;

        imported.push(MdDocument {
            id,
            folder_id: folder_id.clone(),
            title,
            storage_mode: mode.to_string(),
            file_path: final_path,
            file_exists: true,
            is_favorite: false,
            word_count: wc,
            created_at: now,
            last_opened_at: None,
            updated_at: now,
        });
    }

    Ok(imported)
}

#[tauri::command]
pub fn md_save_pasted_image(
    state: State<'_, MarkdownState>,
    source_kind: String,
    doc_id: Option<String>,
    repo_id: Option<String>,
    rel_path: Option<String>,
    bytes: Vec<u8>,
    ext: String,
) -> Result<String, String> {
    match source_kind.as_str() {
        "standalone" => {
            let id = doc_id.ok_or_else(|| "Thiếu docId".to_string())?;
            let (storage_mode, file_path): (String, String) = {
                let db = state.db.lock().map_err(|e| e.to_string())?;
                db.query_row(
                    "SELECT storage_mode, file_path FROM md_documents WHERE id = ?1 AND deleted_at IS NULL",
                    [&id],
                    |r| Ok((r.get(0)?, r.get(1)?)),
                )
                .map_err(|e| format!("Không tìm thấy tài liệu: {e}"))?
            };

            let target_dir = if storage_mode == "vault" {
                state.assets_dir.join(&id)
            } else {
                Path::new(&file_path)
                    .parent()
                    .ok_or_else(|| "Không xác định được thư mục chứa file liên kết".to_string())?
                    .join("assets")
            };
            let (_full, filename) = save_image_bytes(&target_dir, &bytes, &ext)?;
            Ok(format!("./assets/{filename}"))
        }
        "repo" => {
            let rid = repo_id.ok_or_else(|| "Thiếu repoId".to_string())?;
            let rel = rel_path.ok_or_else(|| "Thiếu relPath".to_string())?;
            let root: String = {
                let db = state.db.lock().map_err(|e| e.to_string())?;
                db.query_row(
                    "SELECT root_path FROM md_repos WHERE id = ?1 AND deleted_at IS NULL",
                    [&rid],
                    |r| r.get(0),
                )
                .map_err(|e| format!("Không tìm thấy repo: {e}"))?
            };
            let doc_full = resolve_within_root(Path::new(&root), &rel)?;
            let parent = doc_full
                .parent()
                .ok_or_else(|| "Không xác định được thư mục cha".to_string())?;
            let target_dir = parent.join("assets");
            let (_full, filename) = save_image_bytes(&target_dir, &bytes, &ext)?;
            Ok(format!("./assets/{filename}"))
        }
        _ => Err(format!("Loại nguồn không hợp lệ: {source_kind}")),
    }
}

// ============================================================================
// P3: Kho Loại 2 (Multi-Repo, cây thư mục thực lazy-load, CRUD FS, ảnh, search, watcher)
// ============================================================================

fn get_repo_root(state: &MarkdownState, repo_id: &str) -> Result<PathBuf, String> {
    let db = state.db.lock().map_err(|e| e.to_string())?;
    let root: String = db
        .query_row(
            "SELECT root_path FROM md_repos WHERE id = ?1 AND deleted_at IS NULL",
            [repo_id],
            |r| r.get(0),
        )
        .map_err(|e| format!("Không tìm thấy repo: {e}"))?;
    Ok(PathBuf::from(root))
}

#[tauri::command]
pub fn md_start_repo_watchers(
    app: AppHandle,
    state: State<'_, MarkdownState>,
) -> Result<(), String> {
    let repos: Vec<(String, String)> = {
        let db = state.db.lock().map_err(|e| e.to_string())?;
        let mut stmt = db
            .prepare("SELECT id, root_path FROM md_repos WHERE deleted_at IS NULL")
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)))
            .map_err(|e| e.to_string())?
            .collect::<Result<Vec<_>, _>>()
            .map_err(|e| e.to_string())?;
        rows
    };

    let mut watchers = state.watchers.lock().map_err(|e| e.to_string())?;
    for (id, root_path) in repos {
        watchers.watch_repo(app.clone(), id, PathBuf::from(root_path));
    }
    Ok(())
}

#[tauri::command]
pub fn md_add_repo(
    app: AppHandle,
    state: State<'_, MarkdownState>,
    root_path: String,
    name: Option<String>,
) -> Result<MdRepo, String> {
    let canonical = Path::new(&root_path)
        .canonicalize()
        .map_err(|e| format!("Thư mục không hợp lệ: {e}"))?;
    if !canonical.is_dir() {
        return Err("Đường dẫn phải là một thư mục".to_string());
    }
    let root_str = canonical.to_string_lossy().to_string();
    let display_name = name
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| {
            canonical
                .file_name()
                .and_then(|n| n.to_str())
                .unwrap_or("Repo")
                .to_string()
        });
    let is_git = detect_git_repo(&canonical);
    let now = now_ms();
    let id = uuid::Uuid::new_v4().to_string();

    let repo = {
        let db = state.db.lock().map_err(|e| e.to_string())?;
        // Nếu đã gắn sẵn đường dẫn này -> trả về bản ghi hiện có
        if let Ok(existing) = db.query_row(
            "SELECT id, name, root_path, is_git, sort, expanded, show_all_files,
                    added_at, last_opened_at, updated_at
             FROM md_repos WHERE root_path = ?1 AND deleted_at IS NULL",
            [&root_str],
            |row| {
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
            },
        ) {
            return Ok(existing);
        }

        db.execute(
            "INSERT INTO md_repos (
                id, name, root_path, is_git, sort, expanded, show_all_files,
                added_at, last_opened_at, updated_at
             ) VALUES (?1, ?2, ?3, ?4, 0, 1, 0, ?5, ?5, ?5)",
            params![id, display_name, root_str, if is_git { 1 } else { 0 }, now],
        )
        .map_err(|e| e.to_string())?;

        MdRepo {
            id: id.clone(),
            name: display_name,
            root_path: root_str,
            is_git,
            sort: 0,
            expanded: true,
            show_all_files: false,
            added_at: now,
            last_opened_at: Some(now),
            updated_at: now,
        }
    };

    if let Ok(mut watchers) = state.watchers.lock() {
        watchers.watch_repo(app, repo.id.clone(), canonical);
    }

    Ok(repo)
}

#[tauri::command]
pub fn md_create_new_repo(
    app: AppHandle,
    state: State<'_, MarkdownState>,
    parent_path: String,
    name: String,
    init_git: bool,
) -> Result<MdRepo, String> {
    let trimmed = name.trim();
    if trimmed.is_empty()
        || trimmed == "."
        || trimmed == ".."
        || trimmed.contains('/')
        || trimmed.contains('\\')
    {
        return Err("Tên thư mục dự án không hợp lệ".to_string());
    }
    let parent = Path::new(&parent_path)
        .canonicalize()
        .map_err(|e| format!("Thư mục lưu không hợp lệ: {e}"))?;
    if !parent.is_dir() {
        return Err("Đường dẫn lưu phải là một thư mục".to_string());
    }
    let target = parent.join(trimmed);
    let newly_created = !target.exists();
    if newly_created {
        fs::create_dir_all(&target).map_err(|e| format!("Không tạo được thư mục: {e}"))?;
        let readme = target.join("README.md");
        if !readme.exists() {
            let _ = fs::write(&readme, format!("# {trimmed}\n\n"));
        }
    }
    if init_git && !target.join(".git").exists() {
        let out = std::process::Command::new("git")
            .arg("init")
            .current_dir(&target)
            .output()
            .map_err(|e| format!("Không chạy được git init: {e}"))?;
        if !out.status.success() {
            let stderr = String::from_utf8_lossy(&out.stderr);
            return Err(format!("git init thất bại: {stderr}"));
        }
    }
    md_add_repo(
        app,
        state,
        target.to_string_lossy().to_string(),
        Some(trimmed.to_string()),
    )
}

#[tauri::command]
pub fn md_remove_repo(state: State<'_, MarkdownState>, id: String) -> Result<(), String> {
    if let Ok(mut watchers) = state.watchers.lock() {
        watchers.unwatch_repo(&id);
    }
    let db = state.db.lock().map_err(|e| e.to_string())?;
    db.execute("DELETE FROM md_open_tabs WHERE repo_id = ?1", [&id])
        .map_err(|e| e.to_string())?;
    db.execute("DELETE FROM md_repos WHERE id = ?1", [&id])
        .map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
pub fn md_set_repo_show_all(
    state: State<'_, MarkdownState>,
    id: String,
    show_all_files: bool,
) -> Result<(), String> {
    let db = state.db.lock().map_err(|e| e.to_string())?;
    db.execute(
        "UPDATE md_repos SET show_all_files = ?1, updated_at = ?2 WHERE id = ?3",
        params![if show_all_files { 1 } else { 0 }, now_ms(), id],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
pub fn md_set_repo_expanded(
    state: State<'_, MarkdownState>,
    id: String,
    expanded: bool,
) -> Result<(), String> {
    let db = state.db.lock().map_err(|e| e.to_string())?;
    db.execute(
        "UPDATE md_repos SET expanded = ?1, updated_at = ?2 WHERE id = ?3",
        params![if expanded { 1 } else { 0 }, now_ms(), id],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
pub fn md_list_repo_tree(
    state: State<'_, MarkdownState>,
    repo_id: String,
    rel_dir: String,
    show_all_files: bool,
) -> Result<Vec<MdRepoEntry>, String> {
    let root = get_repo_root(&state, &repo_id)?;
    list_dir_entries(&root, &rel_dir, show_all_files)
}

#[tauri::command]
pub fn md_repo_create_file(
    state: State<'_, MarkdownState>,
    repo_id: String,
    rel_path: String,
    initial_content: Option<String>,
) -> Result<String, String> {
    let root = get_repo_root(&state, &repo_id)?;
    let target = resolve_new_within_root(&root, &rel_path)?;
    if target.exists() {
        return Err("File đã tồn tại".to_string());
    }
    let content = initial_content.unwrap_or_default();
    write_atomic(&target, content.as_bytes())?;
    Ok(rel_path.trim_start_matches('/').to_string())
}

#[tauri::command]
pub fn md_repo_create_dir(
    state: State<'_, MarkdownState>,
    repo_id: String,
    rel_path: String,
) -> Result<String, String> {
    let root = get_repo_root(&state, &repo_id)?;
    let target = resolve_new_within_root(&root, &rel_path)?;
    if target.exists() {
        return Err("Thư mục đã tồn tại".to_string());
    }
    fs::create_dir_all(&target).map_err(|e| format!("Không tạo được thư mục: {e}"))?;
    Ok(rel_path.trim_start_matches('/').to_string())
}

#[tauri::command]
pub fn md_repo_rename_entry(
    state: State<'_, MarkdownState>,
    repo_id: String,
    old_rel_path: String,
    new_rel_path: String,
) -> Result<String, String> {
    let root = get_repo_root(&state, &repo_id)?;
    let src = resolve_within_root(&root, &old_rel_path)?;
    let dst = resolve_new_within_root(&root, &new_rel_path)?;
    if dst.exists() {
        return Err("Đường dẫn đích đã tồn tại".to_string());
    }
    fs::rename(&src, &dst).map_err(|e| format!("Không đổi tên được: {e}"))?;

    let clean_old = old_rel_path.trim_start_matches('/').to_string();
    let clean_new = new_rel_path.trim_start_matches('/').to_string();
    if let Ok(db) = state.db.lock() {
        let now = now_ms();
        let _ = db.execute(
            "UPDATE md_file_prefs SET rel_path = ?1, updated_at = ?2
             WHERE repo_id = ?3 AND rel_path = ?4",
            params![clean_new, now, repo_id, clean_old],
        );
        let _ = db.execute(
            "UPDATE md_open_tabs SET rel_path = ?1, updated_at = ?2
             WHERE repo_id = ?3 AND rel_path = ?4",
            params![clean_new, now, repo_id, clean_old],
        );
    }
    Ok(clean_new)
}

#[tauri::command]
pub fn md_repo_delete_entry(
    state: State<'_, MarkdownState>,
    repo_id: String,
    rel_path: String,
) -> Result<(), String> {
    let root = get_repo_root(&state, &repo_id)?;
    let target = resolve_within_root(&root, &rel_path)?;
    if target == root.canonicalize().unwrap_or(root) {
        return Err("Không thể xoá thư mục gốc của repo".to_string());
    }
    if target.is_dir() {
        fs::remove_dir_all(&target).map_err(|e| format!("Không xoá được thư mục: {e}"))?;
    } else {
        fs::remove_file(&target).map_err(|e| format!("Không xoá được file: {e}"))?;
    }
    if let Ok(db) = state.db.lock() {
        let clean = rel_path.trim_start_matches('/');
        let _ = db.execute(
            "DELETE FROM md_file_prefs WHERE repo_id = ?1 AND rel_path = ?2",
            params![repo_id, clean],
        );
        let _ = db.execute(
            "DELETE FROM md_open_tabs WHERE repo_id = ?1 AND rel_path = ?2",
            params![repo_id, clean],
        );
    }
    Ok(())
}

#[tauri::command]
pub fn md_search_in_repo(
    state: State<'_, MarkdownState>,
    repo_id: String,
    query: String,
    case_sensitive: bool,
) -> Result<Vec<MdRepoSearchHit>, String> {
    let root = get_repo_root(&state, &repo_id)?;
    search_in_repo(&repo_id, &root, &query, case_sensitive, 200)
}

#[tauri::command]
pub fn md_image_info(
    state: State<'_, MarkdownState>,
    repo_id: String,
    rel_path: String,
) -> Result<MdImageInfo, String> {
    let root = get_repo_root(&state, &repo_id)?;
    let target = resolve_within_root(&root, &rel_path)?;
    read_image_info(&target)
}

// ============================================================================
// P4: Tích hợp Git (chạy async trên worker thread qua spawn_blocking)
// ============================================================================

async fn run_blocking<T, F>(f: F) -> Result<T, String>
where
    T: Send + 'static,
    F: FnOnce() -> Result<T, String> + Send + 'static,
{
    tauri::async_runtime::spawn_blocking(f)
        .await
        .map_err(|e| format!("Lỗi worker thread Git: {e}"))?
}

#[tauri::command]
pub async fn md_git_info(
    state: State<'_, MarkdownState>,
    repo_id: String,
) -> Result<GitRepoInfo, String> {
    let root = get_repo_root(&state, &repo_id)?;
    run_blocking(move || Ok(git::git_info(&root))).await
}

#[tauri::command]
pub async fn md_git_diff(
    state: State<'_, MarkdownState>,
    repo_id: String,
    rel_path: String,
    staged: bool,
) -> Result<GitDiffPayload, String> {
    let root = get_repo_root(&state, &repo_id)?;
    run_blocking(move || git::git_diff_contents(&root, &rel_path, staged)).await
}

#[tauri::command]
pub async fn md_git_stage(
    state: State<'_, MarkdownState>,
    repo_id: String,
    paths: Vec<String>,
) -> Result<(), String> {
    let root = get_repo_root(&state, &repo_id)?;
    run_blocking(move || git::git_stage(&root, &paths)).await
}

#[tauri::command]
pub async fn md_git_unstage(
    state: State<'_, MarkdownState>,
    repo_id: String,
    paths: Vec<String>,
) -> Result<(), String> {
    let root = get_repo_root(&state, &repo_id)?;
    run_blocking(move || git::git_unstage(&root, &paths)).await
}

#[tauri::command]
pub async fn md_git_discard(
    state: State<'_, MarkdownState>,
    repo_id: String,
    rel_path: String,
    untracked: bool,
) -> Result<(), String> {
    let root = get_repo_root(&state, &repo_id)?;
    run_blocking(move || git::git_discard(&root, &rel_path, untracked)).await
}

#[tauri::command]
pub async fn md_git_commit(
    state: State<'_, MarkdownState>,
    repo_id: String,
    message: String,
    amend: bool,
) -> Result<String, String> {
    let root = get_repo_root(&state, &repo_id)?;
    run_blocking(move || git::git_commit(&root, &message, amend)).await
}

#[tauri::command]
pub async fn md_git_undo_last_commit(
    state: State<'_, MarkdownState>,
    repo_id: String,
) -> Result<(), String> {
    let root = get_repo_root(&state, &repo_id)?;
    run_blocking(move || git::git_undo_last_commit(&root)).await
}

#[tauri::command]
pub async fn md_git_fetch(
    state: State<'_, MarkdownState>,
    repo_id: String,
) -> Result<String, String> {
    let root = get_repo_root(&state, &repo_id)?;
    run_blocking(move || git::git_fetch(&root)).await
}

#[tauri::command]
pub async fn md_git_pull(
    state: State<'_, MarkdownState>,
    repo_id: String,
) -> Result<String, String> {
    let root = get_repo_root(&state, &repo_id)?;
    run_blocking(move || git::git_pull(&root)).await
}

#[tauri::command]
pub async fn md_git_push(
    state: State<'_, MarkdownState>,
    repo_id: String,
    set_upstream: bool,
) -> Result<String, String> {
    let root = get_repo_root(&state, &repo_id)?;
    run_blocking(move || git::git_push(&root, set_upstream)).await
}

#[tauri::command]
pub async fn md_git_branches(
    state: State<'_, MarkdownState>,
    repo_id: String,
) -> Result<Vec<GitBranchItem>, String> {
    let root = get_repo_root(&state, &repo_id)?;
    run_blocking(move || git::git_branches(&root)).await
}

#[tauri::command]
pub async fn md_git_checkout(
    state: State<'_, MarkdownState>,
    repo_id: String,
    branch: String,
) -> Result<String, String> {
    let root = get_repo_root(&state, &repo_id)?;
    run_blocking(move || git::git_checkout(&root, &branch)).await
}

#[tauri::command]
pub async fn md_git_create_branch(
    state: State<'_, MarkdownState>,
    repo_id: String,
    name: String,
    checkout: bool,
) -> Result<String, String> {
    let root = get_repo_root(&state, &repo_id)?;
    run_blocking(move || git::git_create_branch(&root, &name, checkout)).await
}

#[tauri::command]
pub async fn md_git_log(
    state: State<'_, MarkdownState>,
    repo_id: String,
    limit: Option<usize>,
    rel_path: Option<String>,
) -> Result<Vec<GitCommitItem>, String> {
    let root = get_repo_root(&state, &repo_id)?;
    let lim = limit.unwrap_or(50);
    run_blocking(move || git::git_log(&root, lim, rel_path.as_deref())).await
}

#[tauri::command]
pub async fn md_git_show_file_at(
    state: State<'_, MarkdownState>,
    repo_id: String,
    commit: String,
    rel_path: String,
) -> Result<String, String> {
    let root = get_repo_root(&state, &repo_id)?;
    run_blocking(move || git::git_show_file_at(&root, &commit, &rel_path)).await
}

#[tauri::command]
pub async fn md_git_init(
    state: State<'_, MarkdownState>,
    repo_id: String,
) -> Result<String, String> {
    let root = get_repo_root(&state, &repo_id)?;
    let out = run_blocking(move || git::git_init(&root)).await?;
    if let Ok(db) = state.db.lock() {
        let _ = db.execute(
            "UPDATE md_repos SET is_git = 1, updated_at = ?1 WHERE id = ?2",
            params![now_ms(), repo_id],
        );
    }
    Ok(out)
}

#[tauri::command]
pub async fn md_git_stash(
    state: State<'_, MarkdownState>,
    repo_id: String,
    message: Option<String>,
    include_untracked: bool,
) -> Result<String, String> {
    let root = get_repo_root(&state, &repo_id)?;
    run_blocking(move || git::git_stash(&root, message.as_deref(), include_untracked)).await
}

#[tauri::command]
pub async fn md_git_stash_list(
    state: State<'_, MarkdownState>,
    repo_id: String,
) -> Result<Vec<GitStashEntry>, String> {
    let root = get_repo_root(&state, &repo_id)?;
    run_blocking(move || git::git_stash_list(&root)).await
}

#[tauri::command]
pub async fn md_git_stash_pop(
    state: State<'_, MarkdownState>,
    repo_id: String,
    index: Option<usize>,
) -> Result<String, String> {
    let root = get_repo_root(&state, &repo_id)?;
    run_blocking(move || git::git_stash_pop(&root, index)).await
}

#[tauri::command]
pub async fn md_git_stash_drop(
    state: State<'_, MarkdownState>,
    repo_id: String,
    index: usize,
) -> Result<String, String> {
    let root = get_repo_root(&state, &repo_id)?;
    run_blocking(move || git::git_stash_drop(&root, index)).await
}

#[tauri::command]
pub async fn md_git_remote_get(
    state: State<'_, MarkdownState>,
    repo_id: String,
) -> Result<Option<String>, String> {
    let root = get_repo_root(&state, &repo_id)?;
    run_blocking(move || git::git_remote_get(&root)).await
}

#[tauri::command]
pub async fn md_git_remote_set(
    state: State<'_, MarkdownState>,
    repo_id: String,
    url: String,
) -> Result<(), String> {
    let root = get_repo_root(&state, &repo_id)?;
    run_blocking(move || git::git_remote_set(&root, &url)).await
}

#[tauri::command]
pub async fn md_git_config_user_get(
    state: State<'_, MarkdownState>,
    repo_id: String,
) -> Result<GitUserConfig, String> {
    let root = get_repo_root(&state, &repo_id)?;
    run_blocking(move || Ok(git::git_config_user_get(&root))).await
}

#[tauri::command]
pub async fn md_git_config_user_set(
    state: State<'_, MarkdownState>,
    repo_id: String,
    name: String,
    email: String,
    global: bool,
) -> Result<(), String> {
    let root = get_repo_root(&state, &repo_id)?;
    run_blocking(move || git::git_config_user_set(&root, &name, &email, global)).await
}

#[tauri::command]
pub async fn md_git_resolve_conflict(
    state: State<'_, MarkdownState>,
    repo_id: String,
    rel_path: String,
    strategy: String,
) -> Result<(), String> {
    let root = get_repo_root(&state, &repo_id)?;
    run_blocking(move || git::git_resolve_conflict(&root, &rel_path, &strategy)).await
}

#[tauri::command]
pub async fn md_git_abort_operation(
    state: State<'_, MarkdownState>,
    repo_id: String,
) -> Result<String, String> {
    let root = get_repo_root(&state, &repo_id)?;
    run_blocking(move || git::git_abort_operation(&root)).await
}

// ============================================================================
// P5: Browser Live Preview (Local HTTP + SSE on-demand)
// ============================================================================

#[tauri::command]
pub fn md_browser_preview_start(
    state: State<'_, MarkdownState>,
    tab_id: String,
    source_kind: String,
    doc_id: Option<String>,
    repo_id: Option<String>,
    title: String,
    html: String,
    theme: String,
) -> Result<BrowserPreviewSession, String> {
    let asset_root: Option<PathBuf> = match source_kind.as_str() {
        "standalone" => {
            if let Some(id) = doc_id.as_deref() {
                let db = state.db.lock().map_err(|e| e.to_string())?;
                let row = db
                    .query_row(
                        "SELECT storage_mode, file_path FROM md_documents WHERE id = ?1",
                        [id],
                        |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)),
                    )
                    .ok();
                row.and_then(|(mode, fp)| {
                    if mode == "vault" {
                        Some(state.assets_dir.join(id))
                    } else {
                        Path::new(&fp).parent().map(Path::to_path_buf)
                    }
                })
            } else {
                None
            }
        }
        "repo" => repo_id
            .as_deref()
            .and_then(|rid| get_repo_root(&state, rid).ok()),
        _ => None,
    };

    let mut srv = state.preview_server.lock().map_err(|e| e.to_string())?;
    let session = srv.start_session(tab_id, title, html, theme, asset_root)?;
    let _ = open_in_default_browser(&session.url);
    Ok(session)
}

#[tauri::command]
pub fn md_browser_preview_push(
    state: State<'_, MarkdownState>,
    tab_id: String,
    title: String,
    html: String,
    theme: String,
) -> Result<(), String> {
    let srv = state.preview_server.lock().map_err(|e| e.to_string())?;
    srv.push_update(&tab_id, title, html, theme)
}

#[tauri::command]
pub fn md_browser_preview_stop(
    state: State<'_, MarkdownState>,
    tab_id: String,
) -> Result<(), String> {
    let mut srv = state.preview_server.lock().map_err(|e| e.to_string())?;
    srv.stop_session(&tab_id)
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MdStandaloneSearchHit {
    pub doc_id: String,
    pub title: String,
    pub line_number: usize,
    pub line_text: String,
}

#[tauri::command]
pub fn md_search_standalone(
    state: State<'_, MarkdownState>,
    query: String,
    case_sensitive: bool,
) -> Result<Vec<MdStandaloneSearchHit>, String> {
    let q = query.trim();
    if q.is_empty() {
        return Ok(Vec::new());
    }
    let needle = if case_sensitive {
        q.to_string()
    } else {
        q.to_lowercase()
    };

    let docs: Vec<(String, String, String)> = {
        let db = state.db.lock().map_err(|e| e.to_string())?;
        let mut stmt = db
            .prepare(
                "SELECT id, title, file_path FROM md_documents
                 WHERE deleted_at IS NULL ORDER BY updated_at DESC",
            )
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map([], |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    r.get::<_, String>(1)?,
                    r.get::<_, String>(2)?,
                ))
            })
            .map_err(|e| e.to_string())?
            .collect::<Result<Vec<_>, _>>()
            .map_err(|e| e.to_string())?;
        rows
    };

    let mut hits = Vec::new();
    for (doc_id, title, file_path) in docs {
        if hits.len() >= 200 {
            break;
        }
        let Ok(content) = fs::read_to_string(&file_path) else {
            continue;
        };
        for (idx, line) in content.lines().enumerate() {
            let matched = if case_sensitive {
                line.contains(&needle)
            } else {
                line.to_lowercase().contains(&needle)
            };
            if matched {
                hits.push(MdStandaloneSearchHit {
                    doc_id: doc_id.clone(),
                    title: title.clone(),
                    line_number: idx + 1,
                    line_text: line.chars().take(240).collect(),
                });
                if hits.len() >= 200 {
                    break;
                }
            }
        }
    }
    Ok(hits)
}

#[tauri::command]
pub fn md_scan_knowledge_index(
    state: State<'_, MarkdownState>,
    full: bool,
    changed_repo_id: Option<String>,
    changed_rel_paths: Option<Vec<String>>,
    changed_doc_id: Option<String>,
) -> Result<MdKnowledgeIndexDelta, String> {
    let conn = state.db.lock().map_err(|_| "lock db".to_string())?;
    let mut cache = state
        .knowledge_index
        .lock()
        .map_err(|_| "lock knowledge_index".to_string())?;
    cache.scan(
        &conn,
        full,
        changed_repo_id.as_deref(),
        changed_rel_paths.as_deref(),
        changed_doc_id.as_deref(),
    )
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MdFetchedUrl {
    pub final_url: String,
    pub content: String,
    pub content_type: String,
}

fn is_blocked_host(host: &str) -> bool {
    let h = host.trim().trim_start_matches('[').trim_end_matches(']').to_ascii_lowercase();
    if h.is_empty()
        || h == "localhost"
        || h == "0.0.0.0"
        || h == "::"
        || h == "::1"
        || h.ends_with(".localhost")
        || h.ends_with(".local")
        || h.ends_with(".internal")
    {
        return true;
    }
    if let Ok(ip) = h.parse::<std::net::IpAddr>() {
        return match ip {
            std::net::IpAddr::V4(v4) => {
                v4.is_loopback()
                    || v4.is_private()
                    || v4.is_link_local()
                    || v4.is_unspecified()
                    || v4.is_broadcast()
                    || v4.is_multicast()
                    || (v4.octets()[0] == 100 && (v4.octets()[1] & 0b1100_0000) == 64)
            }
            std::net::IpAddr::V6(v6) => {
                v6.is_loopback()
                    || v6.is_unspecified()
                    || v6.is_multicast()
                    || ((v6.segments()[0] & 0xfe00) == 0xfc00)
                    || ((v6.segments()[0] & 0xffc0) == 0xfe80)
                    || v6.to_ipv4_mapped().map_or(false, |v4| {
                        v4.is_loopback() || v4.is_private() || v4.is_link_local() || v4.is_unspecified()
                    })
            }
        };
    }
    false
}

fn validate_public_http_url(parsed: &url::Url) -> Result<(), String> {
    if parsed.scheme() != "http" && parsed.scheme() != "https" {
        return Err("Chỉ hỗ trợ đường dẫn http:// hoặc https://".to_string());
    }
    let host = parsed
        .host_str()
        .ok_or_else(|| "URL thiếu tên miền hợp lệ".to_string())?;
    if is_blocked_host(host) {
        return Err("Không cho phép tải từ địa chỉ nội bộ hoặc localhost".to_string());
    }
    Ok(())
}

#[tauri::command]
pub fn md_write_export_file(output_path: String, content: String) -> Result<(), String> {
    let path = Path::new(&output_path);
    let ext = path
        .extension()
        .and_then(|e| e.to_str())
        .map(|s| s.to_ascii_lowercase())
        .unwrap_or_default();
    if ext != "md" && ext != "html" {
        return Err("Chỉ hỗ trợ xuất tệp định dạng .md hoặc .html".to_string());
    }
    write_atomic(path, content.as_bytes())
}

#[tauri::command]
pub async fn md_fetch_markdown_url(url: String) -> Result<MdFetchedUrl, String> {
    const MAX_BYTES: usize = 2 * 1024 * 1024;
    let parsed = url::Url::parse(url.trim()).map_err(|_| "Đường dẫn URL không hợp lệ".to_string())?;
    validate_public_http_url(&parsed)?;

    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(15))
        .redirect(reqwest::redirect::Policy::limited(5))
        .user_agent("Northpad/1.6")
        .build()
        .map_err(|e| format!("Khởi tạo HTTP client thất bại: {e}"))?;

    let mut resp = client
        .get(parsed)
        .send()
        .await
        .map_err(|e| format!("Không thể tải URL: {e}"))?;

    // Kiểm tra lại host sau khi redirect (chống SSRF qua redirect)
    validate_public_http_url(resp.url())?;

    if !resp.status().is_success() {
        return Err(format!("Máy chủ trả về mã lỗi HTTP {}", resp.status().as_u16()));
    }

    let content_type = resp
        .headers()
        .get(reqwest::header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .unwrap_or("")
        .to_ascii_lowercase();

    if content_type.starts_with("image/")
        || content_type.starts_with("video/")
        || content_type.starts_with("audio/")
        || content_type.starts_with("application/pdf")
        || content_type.starts_with("application/zip")
    {
        return Err("URL trỏ tới tệp nhị phân, không phải tài liệu văn bản/Markdown".to_string());
    }

    if let Some(len) = resp.content_length() {
        if len as usize > MAX_BYTES {
            return Err("Nội dung từ URL vượt quá giới hạn 2 MB".to_string());
        }
    }

    let final_url = resp.url().to_string();
    let mut buf: Vec<u8> = Vec::new();
    while let Some(chunk) = resp
        .chunk()
        .await
        .map_err(|e| format!("Lỗi đọc dữ liệu từ URL: {e}"))?
    {
        if buf.len() + chunk.len() > MAX_BYTES {
            return Err("Nội dung từ URL vượt quá giới hạn 2 MB".to_string());
        }
        buf.extend_from_slice(&chunk);
    }

    let content = String::from_utf8_lossy(&buf).into_owned();
    Ok(MdFetchedUrl {
        final_url,
        content,
        content_type,
    })
}
