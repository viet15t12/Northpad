//! File Watcher (dùng crate `notify` với debounce 200 ms) — triển khai ở P3.
//!
//! Theo dõi thay đổi trong các Repo đang mở và emit sự kiện Tauri về frontend
//! để cập nhật cây thư mục, badge Git và cảnh báo xung đột sửa ngoài.

use std::path::PathBuf;

#[derive(Debug, Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RepoFsEvent {
    pub repo_id: String,
    pub paths: Vec<PathBuf>,
}

