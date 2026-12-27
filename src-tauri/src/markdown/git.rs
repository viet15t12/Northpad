//! Wrapper CLI `git` hệ thống (P4 — mục 3.2 & 3.2b).
//!
//! Mọi lệnh chạy với `GIT_TERMINAL_PROMPT=0` để không treo UI khi thiếu credential/SSH agent.
//! Không dùng force push, `reset --hard`, hay `clean -fd` hàng loạt (quy tắc an toàn v1).

use serde::{Deserialize, Serialize};
use std::fs;
use std::path::Path;
use std::process::Command;

use super::repo::{is_image_file, resolve_within_root};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GitFileStatus {
    pub rel_path: String,
    pub index_status: String,
    pub worktree_status: String,
    pub staged: bool,
    pub unstaged: bool,
    pub untracked: bool,
    pub is_conflict: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GitRepoInfo {
    pub git_available: bool,
    pub is_repo: bool,
    pub branch: Option<String>,
    pub ahead: u32,
    pub behind: u32,
    pub detached: bool,
    pub in_merge_or_rebase: bool,
    pub files: Vec<GitFileStatus>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GitDiffPayload {
    pub original: String,
    pub modified: String,
    pub is_binary: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GitBranchItem {
    pub name: String,
    pub is_current: bool,
    pub is_remote: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GitCommitItem {
    pub hash: String,
    pub short_hash: String,
    pub subject: String,
    pub author: String,
    pub relative_date: String,
    pub files: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GitStashEntry {
    pub index: usize,
    pub reference: String,
    pub message: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GitUserConfig {
    pub name: String,
    pub email: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GitRemoteItem {
    pub name: String,
    pub fetch_url: String,
    pub push_url: String,
}

fn run_git(root: &Path, args: &[&str]) -> Result<String, String> {
    let output = Command::new("git")
        .current_dir(root)
        .env("GIT_TERMINAL_PROMPT", "0")
        .env("LC_ALL", "C")
        .args(args)
        .output()
        .map_err(|e| {
            if e.kind() == std::io::ErrorKind::NotFound {
                "GIT_NOT_FOUND: Máy chưa cài đặt git CLI".to_string()
            } else {
                format!("Lỗi chạy git: {e}")
            }
        })?;

    if output.status.success() {
        Ok(String::from_utf8_lossy(&output.stdout).into_owned())
    } else {
        let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
        let stdout = String::from_utf8_lossy(&output.stdout).trim().to_string();
        Err(if !stderr.is_empty() { stderr } else { stdout })
    }
}

pub fn is_git_available() -> bool {
    Command::new("git")
        .arg("--version")
        .output()
        .map(|o| o.status.success())
        .unwrap_or(false)
}

pub fn parse_porcelain_v2(raw: &str) -> (Option<String>, u32, u32, bool, Vec<GitFileStatus>) {
    let mut branch: Option<String> = None;
    let mut ahead: u32 = 0;
    let mut behind: u32 = 0;
    let mut detached = false;
    let mut files = Vec::new();

    for line in raw.lines() {
        if let Some(rest) = line.strip_prefix("# branch.head ") {
            if rest == "(detached)" {
                detached = true;
                branch = None;
            } else {
                branch = Some(rest.to_string());
            }
        } else if let Some(rest) = line.strip_prefix("# branch.ab ") {
            for part in rest.split_whitespace() {
                if let Some(a) = part.strip_prefix('+') {
                    ahead = a.parse().unwrap_or(0);
                } else if let Some(b) = part.strip_prefix('-') {
                    behind = b.parse().unwrap_or(0);
                }
            }
        } else if line.starts_with("1 ") || line.starts_with("2 ") {
            // 1 XY sub mH mI mW hH hI path
            // 2 XY sub mH mI mW hH hI Xscore path\torigPath
            let mut parts = line.splitn(if line.starts_with("2 ") { 10 } else { 9 }, ' ');
            let kind = parts.next().unwrap_or("");
            let xy = parts.next().unwrap_or("..");
            let mut xy_chars = xy.chars();
            let x = xy_chars.next().unwrap_or('.');
            let y = xy_chars.next().unwrap_or('.');
            let last = parts.last().unwrap_or("");
            let rel_path = if kind == "2" {
                last.split('\t').next().unwrap_or(last).to_string()
            } else {
                last.to_string()
            };
            if !rel_path.is_empty() {
                files.push(GitFileStatus {
                    rel_path,
                    index_status: x.to_string(),
                    worktree_status: y.to_string(),
                    staged: x != '.',
                    unstaged: y != '.',
                    untracked: false,
                    is_conflict: false,
                });
            }
        } else if let Some(rest) = line.strip_prefix("u ") {
            // u XY sub m1 m2 m3 mW h1 h2 h3 path
            let parts: Vec<&str> = rest.splitn(10, ' ').collect();
            if let Some(path) = parts.last() {
                files.push(GitFileStatus {
                    rel_path: (*path).to_string(),
                    index_status: "!".to_string(),
                    worktree_status: "!".to_string(),
                    staged: false,
                    unstaged: true,
                    untracked: false,
                    is_conflict: true,
                });
            }
        } else if let Some(path) = line.strip_prefix("? ") {
            files.push(GitFileStatus {
                rel_path: path.to_string(),
                index_status: "?".to_string(),
                worktree_status: "?".to_string(),
                staged: false,
                unstaged: true,
                untracked: true,
                is_conflict: false,
            });
        }
    }

    (branch, ahead, behind, detached, files)
}

pub fn git_info(root: &Path) -> GitRepoInfo {
    if !is_git_available() {
        return GitRepoInfo {
            git_available: false,
            is_repo: false,
            branch: None,
            ahead: 0,
            behind: 0,
            detached: false,
            in_merge_or_rebase: false,
            files: Vec::new(),
        };
    }

    let Ok(out) = run_git(root, &["status", "--porcelain=v2", "--branch", "-uall"]) else {
        return GitRepoInfo {
            git_available: true,
            is_repo: false,
            branch: None,
            ahead: 0,
            behind: 0,
            detached: false,
            in_merge_or_rebase: false,
            files: Vec::new(),
        };
    };

    let (mut branch, ahead, behind, detached, files) = parse_porcelain_v2(&out);
    if detached {
        if let Ok(hash) = run_git(root, &["rev-parse", "--short", "HEAD"]) {
            branch = Some(hash.trim().to_string());
        }
    }

    let git_dir = root.join(".git");
    let in_merge_or_rebase = git_dir.join("MERGE_HEAD").exists()
        || git_dir.join("rebase-merge").exists()
        || git_dir.join("rebase-apply").exists();

    GitRepoInfo {
        git_available: true,
        is_repo: true,
        branch,
        ahead,
        behind,
        detached,
        in_merge_or_rebase,
        files,
    }
}

pub fn git_diff_contents(root: &Path, rel_path: &str, staged: bool) -> Result<GitDiffPayload, String> {
    let clean = rel_path.trim_start_matches('/');
    let full = root.join(clean);
    if is_image_file(&full) && !clean.to_ascii_lowercase().ends_with(".svg") {
        return Ok(GitDiffPayload {
            original: String::new(),
            modified: String::new(),
            is_binary: true,
        });
    }

    let original = run_git(root, &["show", &format!("HEAD:{clean}")]).unwrap_or_default();
    let modified = if staged {
        run_git(root, &["show", &format!(":{clean}")]).unwrap_or_default()
    } else if full.exists() {
        match fs::read(&full) {
            Ok(bytes) => {
                if bytes.iter().take(4096).any(|&b| b == 0) {
                    return Ok(GitDiffPayload {
                        original: String::new(),
                        modified: String::new(),
                        is_binary: true,
                    });
                }
                String::from_utf8_lossy(&bytes).into_owned()
            }
            Err(_) => String::new(),
        }
    } else {
        String::new()
    };

    Ok(GitDiffPayload {
        original,
        modified,
        is_binary: false,
    })
}

pub fn git_stage(root: &Path, paths: &[String]) -> Result<(), String> {
    if paths.is_empty() {
        run_git(root, &["add", "-A"])?;
    } else {
        let mut args: Vec<&str> = vec!["add", "--"];
        for p in paths {
            args.push(p.as_str());
        }
        run_git(root, &args)?;
    }
    Ok(())
}

pub fn git_unstage(root: &Path, paths: &[String]) -> Result<(), String> {
    let has_head = run_git(root, &["rev-parse", "--verify", "HEAD"]).is_ok();
    if paths.is_empty() {
        if has_head {
            run_git(root, &["reset", "HEAD"])?;
        } else {
            run_git(root, &["rm", "-r", "--cached", "."])?;
        }
    } else if has_head {
        let mut args: Vec<&str> = vec!["reset", "HEAD", "--"];
        for p in paths {
            args.push(p.as_str());
        }
        run_git(root, &args)?;
    } else {
        let mut args: Vec<&str> = vec!["rm", "--cached", "--"];
        for p in paths {
            args.push(p.as_str());
        }
        run_git(root, &args)?;
    }
    Ok(())
}

pub fn git_discard(root: &Path, rel_path: &str, untracked: bool) -> Result<(), String> {
    if untracked {
        let target = resolve_within_root(root, rel_path)?;
        if target.is_dir() {
            fs::remove_dir_all(&target).map_err(|e| e.to_string())?;
        } else if target.exists() {
            fs::remove_file(&target).map_err(|e| e.to_string())?;
        }
    } else {
        run_git(root, &["checkout", "--", rel_path])?;
    }
    Ok(())
}

pub fn git_commit(root: &Path, message: &str, amend: bool) -> Result<String, String> {
    let trimmed = message.trim();
    if trimmed.is_empty() {
        return Err("Commit message không được để trống".to_string());
    }
    if amend {
        run_git(root, &["commit", "--amend", "-m", trimmed])?;
    } else {
        run_git(root, &["commit", "-m", trimmed])?;
    }
    let hash = run_git(root, &["rev-parse", "--short", "HEAD"])
        .unwrap_or_default()
        .trim()
        .to_string();
    Ok(hash)
}

pub fn git_undo_last_commit(root: &Path) -> Result<(), String> {
    let info = git_info(root);
    if info.ahead == 0 && run_git(root, &["rev-parse", "--abbrev-ref", "@{u}"]).is_ok() {
        return Err("Commit gần nhất đã được push lên remote, không thể hoàn tác an toàn".to_string());
    }
    run_git(root, &["reset", "--soft", "HEAD~1"])?;
    Ok(())
}

pub fn git_fetch(root: &Path) -> Result<String, String> {
    run_git(root, &["fetch", "--all", "--prune"])
}

pub fn git_pull(root: &Path) -> Result<String, String> {
    run_git(root, &["pull"])
}

pub fn git_push(root: &Path, set_upstream: bool) -> Result<String, String> {
    if set_upstream {
        let branch = run_git(root, &["rev-parse", "--abbrev-ref", "HEAD"])?
            .trim()
            .to_string();
        run_git(root, &["push", "-u", "origin", &branch])
    } else {
        run_git(root, &["push"])
    }
}

pub fn git_branches(root: &Path) -> Result<Vec<GitBranchItem>, String> {
    let out = run_git(
        root,
        &[
            "branch",
            "-a",
            "--format=%(HEAD)|%(refname:short)|%(refname)",
        ],
    )?;
    let mut items = Vec::new();
    for line in out.lines() {
        let parts: Vec<&str> = line.splitn(3, '|').collect();
        if parts.len() < 3 {
            continue;
        }
        let name = parts[1].trim().to_string();
        if name.is_empty() || name.ends_with("/HEAD") {
            continue;
        }
        items.push(GitBranchItem {
            name,
            is_current: parts[0].trim() == "*",
            is_remote: parts[2].starts_with("refs/remotes/"),
        });
    }
    Ok(items)
}

pub fn git_checkout(root: &Path, branch: &str) -> Result<String, String> {
    run_git(root, &["checkout", branch])
}

pub fn git_create_branch(root: &Path, name: &str, checkout: bool) -> Result<String, String> {
    let clean = name.trim();
    if clean.is_empty() {
        return Err("Tên nhánh không được để trống".to_string());
    }
    if checkout {
        run_git(root, &["checkout", "-b", clean])
    } else {
        run_git(root, &["branch", clean])
    }
}

pub fn git_log(root: &Path, limit: usize, rel_path: Option<&str>) -> Result<Vec<GitCommitItem>, String> {
    let limit_str = format!("-n{}", limit.clamp(1, 100));
    let mut args = vec![
        "log",
        &limit_str,
        "--name-only",
        "--pretty=format:===COMMIT===%n%H|%h|%s|%an|%ar",
    ];
    if let Some(p) = rel_path {
        args.push("--");
        args.push(p);
    }
    let Ok(out) = run_git(root, &args) else {
        return Ok(Vec::new());
    };
    let mut commits = Vec::new();
    for chunk in out.split("===COMMIT===") {
        let trimmed = chunk.trim();
        if trimmed.is_empty() {
            continue;
        }
        let mut lines = trimmed.lines();
        let Some(header) = lines.next() else {
            continue;
        };
        let parts: Vec<&str> = header.splitn(5, '|').collect();
        if parts.len() < 5 {
            continue;
        }
        let files: Vec<String> = lines
            .map(str::trim)
            .filter(|l| !l.is_empty())
            .map(str::to_string)
            .collect();
        commits.push(GitCommitItem {
            hash: parts[0].to_string(),
            short_hash: parts[1].to_string(),
            subject: parts[2].to_string(),
            author: parts[3].to_string(),
            relative_date: parts[4].to_string(),
            files,
        });
    }
    Ok(commits)
}

pub fn git_show_file_at(root: &Path, commit: &str, rel_path: &str) -> Result<String, String> {
    let clean = rel_path.trim_start_matches('/');
    run_git(root, &["show", &format!("{commit}:{clean}")])
}

pub fn git_init(root: &Path) -> Result<String, String> {
    run_git(root, &["init"])
}

pub fn git_stash(root: &Path, message: Option<&str>, include_untracked: bool) -> Result<String, String> {
    let mut args = vec!["stash", "push"];
    if include_untracked {
        args.push("-u");
    }
    if let Some(msg) = message.filter(|m| !m.trim().is_empty()) {
        args.push("-m");
        args.push(msg);
    }
    run_git(root, &args)
}

pub fn git_stash_list(root: &Path) -> Result<Vec<GitStashEntry>, String> {
    let Ok(out) = run_git(root, &["stash", "list", "--pretty=format:%gd|%s"]) else {
        return Ok(Vec::new());
    };
    let mut list = Vec::new();
    for (idx, line) in out.lines().enumerate() {
        let mut parts = line.splitn(2, '|');
        let reference = parts.next().unwrap_or("").to_string();
        let message = parts.next().unwrap_or("").to_string();
        if !reference.is_empty() {
            list.push(GitStashEntry {
                index: idx,
                reference,
                message,
            });
        }
    }
    Ok(list)
}

pub fn git_stash_pop(root: &Path, index: Option<usize>) -> Result<String, String> {
    if let Some(i) = index {
        let target = format!("stash@{{{i}}}");
        run_git(root, &["stash", "pop", &target])
    } else {
        run_git(root, &["stash", "pop"])
    }
}

pub fn git_stash_drop(root: &Path, index: usize) -> Result<String, String> {
    let target = format!("stash@{{{index}}}");
    run_git(root, &["stash", "drop", &target])
}

pub fn validate_remote_name(raw: &str) -> Result<String, String> {
    let name = raw.trim();
    if name.is_empty() {
        return Err("Tên remote không được để trống".to_string());
    }
    if name.starts_with('-') || name.starts_with('.') || name.ends_with('.') || name.ends_with('/') {
        return Err("Tên remote không được bắt đầu bằng '-' hoặc '.', hay kết thúc bằng '.'/'/'".to_string());
    }
    if name.contains("..") || name.contains("@{") {
        return Err("Tên remote không hợp lệ (chứa '..' hoặc '@{')".to_string());
    }
    if name.chars().any(|c| {
        c.is_whitespace()
            || c.is_control()
            || matches!(c, '~' | '^' | ':' | '?' | '*' | '[' | '\\' | '/')
    }) {
        return Err("Tên remote chứa ký tự không hợp lệ (không được chứa khoảng trắng, '/', ':', '~', '^', '?', '*', '[', '\\')".to_string());
    }
    Ok(name.to_string())
}

/// Che mật khẩu / token trong URL khi hiển thị ra UI (giữ nguyên SCP SSH `git@host:path` và `ssh://git@host/...`).
pub fn sanitize_remote_url_for_display(raw: &str) -> String {
    let trimmed = raw.trim();
    if let Ok(mut parsed) = url::Url::parse(trimmed) {
        let scheme = parsed.scheme().to_ascii_lowercase();
        if scheme == "https" || scheme == "http" {
            let has_user = !parsed.username().is_empty();
            let has_pass = parsed.password().is_some();
            if has_user || has_pass {
                let _ = parsed.set_username("***");
                let _ = parsed.set_password(None);
            }
            if parsed.query().is_some() {
                parsed.set_query(None);
            }
            return parsed.to_string();
        }
        if scheme == "ssh" {
            if parsed.password().is_some() {
                let _ = parsed.set_password(Some("***"));
            }
            if parsed.query().is_some() {
                parsed.set_query(None);
            }
            return parsed.to_string();
        }
    }
    // SCP-like SSH với mật khẩu dạng `user:pass@host:path`
    if let Some((left, right)) = trimmed.split_once('@') {
        if left.contains(':') && !trimmed.contains("://") {
            let user = left.split(':').next().unwrap_or("git");
            return format!("{user}:***@{right}");
        }
    }
    trimmed.to_string()
}

/// Che token / mật khẩu có thể xuất hiện trong thông báo lỗi từ git CLI.
pub fn sanitize_error_message(msg: &str) -> String {
    let mut out = Vec::new();
    for token in msg.split_whitespace() {
        let trimmed = token.trim_matches(|c| matches!(c, '\'' | '"' | '`' | ',' | ';'));
        if trimmed.contains("://") && trimmed.contains('@') {
            out.push(sanitize_remote_url_for_display(trimmed));
        } else if trimmed.starts_with("ghp_")
            || trimmed.starts_with("github_pat_")
            || trimmed.starts_with("glpat-")
        {
            out.push("***".to_string());
        } else {
            out.push(token.to_string());
        }
    }
    out.join(" ")
}

/// Validate URL remote (chỉ cho phép HTTPS hoặc SSH `git@host:path` / `ssh://git@host/...`).
/// Từ chối mọi mật khẩu/token trong URL và từ chối URL đã bị che (`***@`).
pub fn validate_remote_url(raw: &str) -> Result<String, String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Err("URL remote không được để trống".to_string());
    }
    if trimmed.chars().any(|c| c.is_whitespace() || c.is_control()) {
        return Err("URL remote không được chứa khoảng trắng hoặc ký tự điều khiển".to_string());
    }
    if trimmed.contains("***@") || trimmed.contains(":***@") {
        return Err("Không được lưu URL đã bị che thông tin đăng nhập (***@). Hãy nhập URL sạch không chứa mật khẩu/token.".to_string());
    }

    // 1. HTTPS hoặc ssh://
    if trimmed.contains("://") {
        let parsed = url::Url::parse(trimmed)
            .map_err(|_| "URL remote không đúng định dạng HTTPS hoặc SSH".to_string())?;
        let scheme = parsed.scheme().to_ascii_lowercase();
        let host = parsed
            .host_str()
            .filter(|h| !h.is_empty())
            .ok_or_else(|| "URL remote thiếu tên máy chủ (host)".to_string())?;
        let path = parsed.path().trim_matches('/');
        if path.is_empty() {
            return Err("URL remote thiếu đường dẫn kho lưu trữ (ví dụ /user/repo.git)".to_string());
        }

        match scheme.as_str() {
            "https" => {
                if !parsed.username().is_empty() || parsed.password().is_some() {
                    return Err("Không cho phép nhúng tên đăng nhập, mật khẩu hoặc token vào URL HTTPS. Hãy dùng Credential Manager hoặc SSH key.".to_string());
                }
                if let Some(q) = parsed.query() {
                    let ql = q.to_ascii_lowercase();
                    if ql.contains("token") || ql.contains("password") || ql.contains("secret") || ql.contains("key=") {
                        return Err("Không cho phép truyền token hoặc mật khẩu trong query string của URL.".to_string());
                    }
                }
                let _ = host;
                return Ok(trimmed.to_string());
            }
            "ssh" => {
                if parsed.password().is_some() {
                    return Err("Không cho phép nhúng mật khẩu vào URL SSH. Hãy dùng SSH key.".to_string());
                }
                if parsed.query().is_some() {
                    return Err("URL SSH không được chứa query string.".to_string());
                }
                return Ok(trimmed.to_string());
            }
            _ => {
                return Err("Chỉ hỗ trợ URL giao thức HTTPS (https://...) hoặc SSH (git@host:path, ssh://...)".to_string());
            }
        }
    }

    // 2. SCP-like SSH: `git@github.com:owner/repo.git`
    if let Some((user_part, rest)) = trimmed.split_once('@') {
        if user_part.is_empty() {
            return Err("URL SSH thiếu tên người dùng trước ký tự '@' (ví dụ git@github.com:user/repo.git)".to_string());
        }
        if user_part.contains(':') {
            return Err("Không cho phép nhúng mật khẩu trong URL SSH (dạng user:pass@host:path).".to_string());
        }
        if !user_part
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '_' | '-'))
        {
            return Err("Tên người dùng trong URL SSH không hợp lệ".to_string());
        }
        let Some((host, repo_path)) = rest.split_once(':') else {
            return Err("URL SSH phải có dạng git@host:owner/repo.git".to_string());
        };
        if host.is_empty()
            || !host
                .chars()
                .all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '-'))
        {
            return Err("Tên máy chủ (host) trong URL SSH không hợp lệ".to_string());
        }
        let clean_path = repo_path.trim_matches('/');
        if clean_path.is_empty() || clean_path.contains("..") {
            return Err("Đường dẫn kho lưu trữ trong URL SSH không hợp lệ".to_string());
        }
        return Ok(trimmed.to_string());
    }

    Err("URL remote không hợp lệ. Chỉ hỗ trợ HTTPS (https://...) hoặc SSH (git@host:owner/repo.git, ssh://...)".to_string())
}

pub fn git_remote_list(root: &Path) -> Result<Vec<GitRemoteItem>, String> {
    let raw = run_git(root, &["remote", "-v"]).map_err(|e| sanitize_error_message(&e))?;
    let mut order: Vec<String> = Vec::new();
    let mut map: std::collections::HashMap<String, (String, String)> =
        std::collections::HashMap::new();

    for line in raw.lines() {
        let trimmed = line.trim();
        if trimmed.is_empty() {
            continue;
        }
        let parts: Vec<&str> = trimmed.split_whitespace().collect();
        if parts.len() < 2 {
            continue;
        }
        let name = parts[0].to_string();
        let url = sanitize_remote_url_for_display(parts[1]);
        let kind = parts.get(2).copied().unwrap_or("");

        if !map.contains_key(&name) {
            order.push(name.clone());
        }
        let entry = map.entry(name).or_insert_with(|| (url.clone(), url.clone()));
        if kind == "(fetch)" {
            entry.0 = url;
        } else if kind == "(push)" {
            entry.1 = url;
        }
    }

    Ok(order
        .into_iter()
        .filter_map(|name| {
            map.remove(&name).map(|(fetch_url, push_url)| GitRemoteItem {
                name,
                fetch_url,
                push_url,
            })
        })
        .collect())
}

pub fn git_remote_add(root: &Path, name: &str, url: &str) -> Result<GitRemoteItem, String> {
    let clean_name = validate_remote_name(name)?;
    let clean_url = validate_remote_url(url)?;

    let existing = git_remote_list(root)?;
    if existing.iter().any(|r| r.name == clean_name) {
        return Err(format!("Remote '{clean_name}' đã tồn tại"));
    }

    run_git(root, &["remote", "add", "--", &clean_name, &clean_url])
        .map_err(|e| sanitize_error_message(&e))?;

    let display_url = sanitize_remote_url_for_display(&clean_url);
    Ok(GitRemoteItem {
        name: clean_name,
        fetch_url: display_url.clone(),
        push_url: display_url,
    })
}

pub fn git_remote_get(root: &Path) -> Result<Option<String>, String> {
    match run_git(root, &["remote", "get-url", "origin"]) {
        Ok(url) => Ok(Some(sanitize_remote_url_for_display(&url))),
        Err(_) => Ok(None),
    }
}

pub fn git_remote_set(root: &Path, url: &str) -> Result<(), String> {
    let clean_url = validate_remote_url(url)?;
    if git_remote_get(root)?.is_some() {
        run_git(root, &["remote", "set-url", "origin", &clean_url])
            .map_err(|e| sanitize_error_message(&e))?;
    } else {
        run_git(root, &["remote", "add", "--", "origin", &clean_url])
            .map_err(|e| sanitize_error_message(&e))?;
    }
    Ok(())
}

pub fn git_config_user_get(root: &Path) -> GitUserConfig {
    let name = run_git(root, &["config", "user.name"])
        .unwrap_or_default()
        .trim()
        .to_string();
    let email = run_git(root, &["config", "user.email"])
        .unwrap_or_default()
        .trim()
        .to_string();
    GitUserConfig { name, email }
}

pub fn git_config_user_set(root: &Path, name: &str, email: &str, global: bool) -> Result<(), String> {
    let scope = if global { "--global" } else { "--local" };
    run_git(root, &["config", scope, "user.name", name.trim()])?;
    run_git(root, &["config", scope, "user.email", email.trim()])?;
    Ok(())
}

pub fn git_resolve_conflict(root: &Path, rel_path: &str, strategy: &str) -> Result<(), String> {
    match strategy {
        "ours" => {
            run_git(root, &["checkout", "--ours", "--", rel_path])?;
            run_git(root, &["add", "--", rel_path])?;
        }
        "theirs" => {
            run_git(root, &["checkout", "--theirs", "--", rel_path])?;
            run_git(root, &["add", "--", rel_path])?;
        }
        "both" => {
            let target = resolve_within_root(root, rel_path)?;
            let raw = fs::read_to_string(&target).map_err(|e| e.to_string())?;
            let mut out = String::with_capacity(raw.len());
            for line in raw.lines() {
                if line.starts_with("<<<<<<<")
                    || line.starts_with("=======")
                    || line.starts_with(">>>>>>>")
                {
                    continue;
                }
                out.push_str(line);
                out.push('\n');
            }
            fs::write(&target, out).map_err(|e| e.to_string())?;
            run_git(root, &["add", "--", rel_path])?;
        }
        _ => return Err(format!("Chiến lược xung đột không hợp lệ: {strategy}")),
    }
    Ok(())
}

pub fn git_abort_operation(root: &Path) -> Result<String, String> {
    let git_dir = root.join(".git");
    if git_dir.join("MERGE_HEAD").exists() {
        run_git(root, &["merge", "--abort"])
    } else if git_dir.join("rebase-merge").exists() || git_dir.join("rebase-apply").exists() {
        run_git(root, &["rebase", "--abort"])
    } else {
        Err("Không có thao tác merge/rebase nào đang chạy".to_string())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_porcelain_v2_branch_and_statuses() {
        let sample = "\
# branch.oid 1234567890
# branch.head main
# branch.upstream origin/main
# branch.ab +2 -1
1 M. N... 100644 100644 100644 aaa bbb README.md
1 .M N... 100644 100644 100644 aaa bbb docs/guide.md
? assets/new.svg
u UU N... 100644 100644 100644 100644 a b c notes/conflict.md
";
        let (branch, ahead, behind, detached, files) = parse_porcelain_v2(sample);
        assert_eq!(branch.as_deref(), Some("main"));
        assert_eq!(ahead, 2);
        assert_eq!(behind, 1);
        assert!(!detached);
        assert_eq!(files.len(), 4);
        assert!(files[0].staged && !files[0].unstaged);
        assert!(!files[1].staged && files[1].unstaged);
        assert!(files[2].untracked);
        assert!(files[3].is_conflict);
    }

    #[test]
    fn validates_remote_names_and_urls_and_blocks_credentials() {
        assert_eq!(validate_remote_name("origin").unwrap(), "origin");
        assert_eq!(validate_remote_name("upstream-1").unwrap(), "upstream-1");
        assert!(validate_remote_name("").is_err());
        assert!(validate_remote_name("-origin").is_err());
        assert!(validate_remote_name("bad name").is_err());
        assert!(validate_remote_name("a/b").is_err());
        assert!(validate_remote_name("a..b").is_err());

        // Valid HTTPS & SSH
        assert!(validate_remote_url("https://github.com/user/repo.git").is_ok());
        assert!(validate_remote_url("git@github.com:user/repo.git").is_ok());
        assert!(validate_remote_url("ssh://git@github.com/user/repo.git").is_ok());
        assert!(validate_remote_url("ssh://git@gitlab.example.com:2222/team/repo.git").is_ok());

        // Reject credentials, tokens, masked URLs, and unsupported schemes
        assert!(validate_remote_url("https://user:secret@github.com/user/repo.git").is_err());
        assert!(validate_remote_url("https://ghp_1234567890@github.com/user/repo.git").is_err());
        assert!(validate_remote_url("https://github.com/user/repo.git?token=abc").is_err());
        assert!(validate_remote_url("ssh://git:secret@github.com/user/repo.git").is_err());
        assert!(validate_remote_url("git:secret@github.com:user/repo.git").is_err());
        assert!(validate_remote_url("https://***@github.com/user/repo.git").is_err());
        assert!(validate_remote_url("http://github.com/user/repo.git").is_err());
        assert!(validate_remote_url("not-a-url").is_err());

        // Sanitize display & error messages
        assert_eq!(
            sanitize_remote_url_for_display("https://ghp_secret@github.com/u/r.git"),
            "https://***@github.com/u/r.git"
        );
        assert_eq!(
            sanitize_remote_url_for_display("git@github.com:u/r.git"),
            "git@github.com:u/r.git"
        );
        let err = sanitize_error_message(
            "fatal: could not read https://user:secret@github.com/u/r.git token ghp_abc123",
        );
        assert!(!err.contains("secret"));
        assert!(!err.contains("ghp_abc123"));
        assert!(err.contains("https://***@github.com/u/r.git"));
    }

    #[test]
    fn adds_and_lists_remotes_and_masks_preexisting_credentials_on_disk() {
        if !is_git_available() {
            return;
        }
        let dir = std::env::temp_dir().join(format!(
            "northpad-git-remote-test-{}",
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        fs::create_dir_all(&dir).unwrap();
        run_git(&dir, &["init"]).unwrap();

        let added = git_remote_add(&dir, "origin", "https://github.com/user/repo.git").unwrap();
        assert_eq!(added.name, "origin");
        assert_eq!(added.fetch_url, "https://github.com/user/repo.git");

        // Duplicate name must fail
        assert!(git_remote_add(&dir, "origin", "git@github.com:user/other.git").is_err());

        // Second SSH remote succeeds
        let upstream = git_remote_add(&dir, "upstream", "git@github.com:org/repo.git").unwrap();
        assert_eq!(upstream.name, "upstream");

        let list = git_remote_list(&dir).unwrap();
        assert_eq!(list.len(), 2);
        assert_eq!(list[0].name, "origin");
        assert_eq!(list[1].name, "upstream");

        // Simulate legacy credential URL already in .git/config -> get & list mask it, set rejects masked URL
        run_git(
            &dir,
            &[
                "remote",
                "set-url",
                "origin",
                "https://ghp_supersecret@github.com/user/repo.git",
            ],
        )
        .unwrap();
        let masked = git_remote_get(&dir).unwrap().unwrap();
        assert_eq!(masked, "https://***@github.com/user/repo.git");
        assert!(!masked.contains("ghp_supersecret"));
        assert!(git_remote_set(&dir, &masked).is_err());

        let _ = fs::remove_dir_all(&dir);
    }
}
