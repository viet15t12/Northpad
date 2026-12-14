//! File Watcher (crate `notify` với debounce 200 ms) cho các Repo đang gắn.
//!
//! Theo dõi thay đổi trên đĩa và emit sự kiện `md-repo-fs-change` về frontend
//! để tự động làm mới cây thư mục và phát hiện xung đột sửa ngoài.

use notify::{Config, Event, RecommendedWatcher, RecursiveMode, Watcher};
use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::mpsc;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter};

use super::repo::IGNORED_DIRS;

pub const REPO_FS_EVENT_NAME: &str = "md-repo-fs-change";

#[derive(Debug, Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RepoFsEvent {
    pub repo_id: String,
    pub rel_paths: Vec<String>,
}

struct WatchedEntry {
    _watcher: RecommendedWatcher,
    stop_tx: mpsc::Sender<()>,
}

pub struct RepoWatcherManager {
    watchers: HashMap<String, WatchedEntry>,
}

impl Default for RepoWatcherManager {
    fn default() -> Self {
        Self {
            watchers: HashMap::new(),
        }
    }
}

impl RepoWatcherManager {
    pub fn watch_repo(&mut self, app: AppHandle, repo_id: String, root_path: PathBuf) {
        if self.watchers.contains_key(&repo_id) || !root_path.is_dir() {
            return;
        }
        let canonical_root = root_path.canonicalize().unwrap_or(root_path);
        let (ev_tx, ev_rx) = mpsc::channel::<notify::Result<Event>>();
        let (stop_tx, stop_rx) = mpsc::channel::<()>();

        let Ok(mut watcher) = RecommendedWatcher::new(
            move |res| {
                let _ = ev_tx.send(res);
            },
            Config::default(),
        ) else {
            return;
        };

        if watcher
            .watch(&canonical_root, RecursiveMode::Recursive)
            .is_err()
        {
            return;
        }

        let rid = repo_id.clone();
        std::thread::spawn(move || {
            let mut pending: HashSet<String> = HashSet::new();
            let mut last_event_at: Option<Instant> = None;

            loop {
                if stop_rx.try_recv().is_ok() {
                    break;
                }
                match ev_rx.recv_timeout(Duration::from_millis(80)) {
                    Ok(Ok(event)) => {
                        for p in event.paths {
                            if should_ignore_path(&canonical_root, &p) {
                                continue;
                            }
                            let rel = p
                                .strip_prefix(&canonical_root)
                                .unwrap_or(&p)
                                .components()
                                .filter_map(|c| c.as_os_str().to_str())
                                .collect::<Vec<_>>()
                                .join("/");
                            if !rel.is_empty() {
                                pending.insert(rel);
                                last_event_at = Some(Instant::now());
                            }
                        }
                    }
                    Ok(Err(_)) => {}
                    Err(mpsc::RecvTimeoutError::Timeout) => {}
                    Err(mpsc::RecvTimeoutError::Disconnected) => break,
                }

                if let Some(ts) = last_event_at {
                    if ts.elapsed() >= Duration::from_millis(200) && !pending.is_empty() {
                        let rel_paths: Vec<String> = pending.drain().collect();
                        last_event_at = None;
                        let _ = app.emit(
                            REPO_FS_EVENT_NAME,
                            RepoFsEvent {
                                repo_id: rid.clone(),
                                rel_paths,
                            },
                        );
                    }
                }
            }
        });

        self.watchers.insert(
            repo_id,
            WatchedEntry {
                _watcher: watcher,
                stop_tx,
            },
        );
    }

    pub fn unwatch_repo(&mut self, repo_id: &str) {
        if let Some(entry) = self.watchers.remove(repo_id) {
            let _ = entry.stop_tx.send(());
        }
    }
}

fn should_ignore_path(root: &Path, path: &Path) -> bool {
    let rel = path.strip_prefix(root).unwrap_or(path);
    for comp in rel.components() {
        if let Some(s) = comp.as_os_str().to_str() {
            if IGNORED_DIRS.contains(&s) {
                return true;
            }
        }
    }
    false
}
