//! Tauri IPC commands cho thao tác cây thư mục & tệp thực trong Dự án Markdown (Multi-Repo).

use rusqlite::params;
use std::fs;
use tauri::State;

use crate::markdown::{
    now_ms,
    repo::{
        count_dir_hidden_entries, list_dir_entries, resolve_new_within_root, resolve_within_root,
        validate_entry_rel_path, MdRepoEntry,
    },
    vault::write_atomic,
    MarkdownState,
};

use super::markdown::get_repo_root;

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
    let clean_rel = validate_entry_rel_path(&rel_path)?;
    let target = resolve_new_within_root(&root, &clean_rel)?;
    if target.exists() {
        return Err("File đã tồn tại, không ghi đè".to_string());
    }
    if let Some(parent) = target.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("Không tạo được thư mục cha: {e}"))?;
    }
    let content = initial_content.unwrap_or_default();
    write_atomic(&target, content.as_bytes())?;
    Ok(clean_rel)
}

#[tauri::command]
pub fn md_repo_create_dir(
    state: State<'_, MarkdownState>,
    repo_id: String,
    rel_path: String,
) -> Result<String, String> {
    let root = get_repo_root(&state, &repo_id)?;
    let clean_rel = validate_entry_rel_path(&rel_path)?;
    let target = resolve_new_within_root(&root, &clean_rel)?;
    if target.exists() {
        return Err("Thư mục đã tồn tại".to_string());
    }
    fs::create_dir_all(&target).map_err(|e| format!("Không tạo được thư mục: {e}"))?;
    Ok(clean_rel)
}

#[tauri::command]
pub fn md_repo_dir_hidden_count(
    state: State<'_, MarkdownState>,
    repo_id: String,
    rel_dir: String,
) -> Result<usize, String> {
    let root = get_repo_root(&state, &repo_id)?;
    count_dir_hidden_entries(&root, &rel_dir)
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
