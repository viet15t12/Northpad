//! Tauri IPC commands quản lý Git Remote cho các dự án Markdown.

use tauri::State;

use crate::markdown::{git, MarkdownState};

use super::markdown::{get_repo_root, run_blocking};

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
