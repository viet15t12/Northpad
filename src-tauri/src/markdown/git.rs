//! Wrapper CLI `git` hệ thống — triển khai ở P4.
//!
//! Mọi lệnh chạy bất đồng bộ trên worker thread với `GIT_TERMINAL_PROMPT=0`
//! để không treo UI khi thiếu credential/SSH agent.

#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GitFileStatus {
    pub rel_path: String,
    pub index_status: String,
    pub worktree_status: String,
    pub is_conflict: bool,
}

#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GitRepoInfo {
    pub git_available: bool,
    pub is_repo: bool,
    pub branch: Option<String>,
    pub ahead: u32,
    pub behind: u32,
    pub detached: bool,
    pub files: Vec<GitFileStatus>,
}

