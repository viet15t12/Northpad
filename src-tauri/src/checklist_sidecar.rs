use std::io::{BufRead, BufReader, Write};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::Arc;
use std::time::Duration;

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DaemonStatus {
    pub running: bool,
    pub pid: Option<u32>,
    pub rss_kb: Option<u64>,
    pub next_due: Option<String>,
    pub paused_until: Option<String>,
    pub binary_found: bool,
}

#[derive(Debug, Deserialize)]
struct RawIpcResponse {
    ok: bool,
    pid: Option<u32>,
    rss_kb: Option<u64>,
    next_due: Option<String>,
    paused_until: Option<String>,
}

#[derive(Debug, Deserialize)]
struct RawSidecarEvent {
    event: String,
    id: Option<i64>,
}

#[derive(Clone)]
pub struct ChecklistSidecar {
    db_path: PathBuf,
    sock_path: PathBuf,
    sidecar_bin: Option<PathBuf>,
    host_bin: Option<PathBuf>,
}

impl ChecklistSidecar {
    pub fn new(db_path: PathBuf, app_data_dir: &Path) -> Self {
        let sock_path = app_data_dir.join("checklist-reminderd.sock");
        let host_bin = std::env::current_exe().ok();
        let sidecar_bin = locate_sidecar_binary(host_bin.as_deref());
        Self {
            db_path,
            sock_path,
            sidecar_bin,
            host_bin,
        }
    }

    pub fn db_path(&self) -> &Path {
        &self.db_path
    }

    pub fn sock_path(&self) -> &Path {
        &self.sock_path
    }

    pub fn sidecar_bin(&self) -> Option<&Path> {
        self.sidecar_bin.as_deref()
    }

    pub fn host_bin(&self) -> Option<&Path> {
        self.host_bin.as_deref()
    }

    /// Query sidecar status over local IPC socket.
    pub fn status(&self) -> DaemonStatus {
        let binary_found = self.sidecar_bin.is_some();
        if let Some(raw) = self.send_ipc(r#"{"cmd":"status"}"#) {
            if raw.ok {
                return DaemonStatus {
                    running: true,
                    pid: raw.pid,
                    rss_kb: raw.rss_kb,
                    next_due: raw.next_due,
                    paused_until: raw.paused_until,
                    binary_found,
                };
            }
        }
        DaemonStatus {
            running: false,
            pid: None,
            rss_kb: None,
            next_due: None,
            paused_until: None,
            binary_found,
        }
    }

    /// Wake running sidecar; if not running and `has_work` is true, spawn it detached.
    pub fn wake_or_spawn(&self, has_work: bool) {
        if self.send_ipc(r#"{"cmd":"wake"}"#).is_some() {
            return;
        }
        if has_work {
            self.spawn_detached();
        }
    }

    pub fn pause(&self, minutes: i64) -> DaemonStatus {
        let cmd = format!(r#"{{"cmd":"pause","minutes":{minutes}}}"#);
        let _ = self.send_ipc(&cmd);
        self.status()
    }

    pub fn quit(&self) {
        let _ = self.send_ipc(r#"{"cmd":"quit"}"#);
    }

    pub fn spawn_detached(&self) -> bool {
        let Some(ref bin) = self.sidecar_bin else {
            return false;
        };
        let mut cmd = Command::new(bin);
        cmd.arg("daemon")
            .arg("--db")
            .arg(&self.db_path)
            .arg("--sock")
            .arg(&self.sock_path);
        if let Some(ref host) = self.host_bin {
            cmd.arg("--app-bin").arg(host);
        }
        cmd.stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null());
        cmd.spawn().is_ok()
    }

    /// Start one lightweight background thread subscribing to sidecar events and forwarding
    /// them to the Tauri frontend (`checklist://changed`, `checklist://reminder-fired`, `checklist://day-changed`).
    #[cfg(unix)]
    pub fn start_event_bridge(self: Arc<Self>, app_handle: AppHandle) {
        use std::os::unix::net::UnixStream;

        std::thread::spawn(move || loop {
            if let Ok(mut stream) = UnixStream::connect(&self.sock_path) {
                let _ = stream.set_write_timeout(Some(Duration::from_secs(2)));
                if stream.write_all(b"{\"cmd\":\"subscribe\"}\n").is_ok() {
                    let reader = BufReader::new(stream);
                    for line in reader.lines() {
                        let Ok(text) = line else { break };
                        if let Ok(ev) = serde_json::from_str::<RawSidecarEvent>(&text) {
                            match ev.event.as_str() {
                                "changed" => {
                                    let _ = app_handle.emit("checklist://changed", ());
                                }
                                "fired" => {
                                    let _ = app_handle.emit(
                                        "checklist://reminder-fired",
                                        serde_json::json!({ "id": ev.id.unwrap_or(0) }),
                                    );
                                }
                                "day-changed" => {
                                    let _ = app_handle.emit("checklist://day-changed", ());
                                }
                                _ => {}
                            }
                        }
                    }
                }
            }
            // Wait gently before retrying connection (no tight polling)
            std::thread::sleep(Duration::from_secs(5));
        });
    }

    #[cfg(not(unix))]
    pub fn start_event_bridge(self: Arc<Self>, _app_handle: AppHandle) {}

    #[cfg(unix)]
    fn send_ipc(&self, payload: &str) -> Option<RawIpcResponse> {
        use std::os::unix::net::UnixStream;

        let mut stream = UnixStream::connect(&self.sock_path).ok()?;
        let _ = stream.set_read_timeout(Some(Duration::from_millis(800)));
        let _ = stream.set_write_timeout(Some(Duration::from_millis(800)));
        stream.write_all(format!("{payload}\n").as_bytes()).ok()?;
        let mut line = String::new();
        let mut reader = BufReader::new(stream);
        reader.read_line(&mut line).ok()?;
        serde_json::from_str::<RawIpcResponse>(&line).ok()
    }

    #[cfg(not(unix))]
    fn send_ipc(&self, _payload: &str) -> Option<RawIpcResponse> {
        None
    }
}

fn locate_sidecar_binary(host_exe: Option<&Path>) -> Option<PathBuf> {
    let bin_name = if cfg!(windows) {
        "checklist-reminderd.exe"
    } else {
        "checklist-reminderd"
    };

    if let Some(exe) = host_exe {
        if let Some(dir) = exe.parent() {
            let sibling = dir.join(bin_name);
            if sibling.is_file() {
                return Some(sibling);
            }
            // Also check workspace target/release and target/debug during development
            for ancestor in dir.ancestors().take(4) {
                for profile in ["release", "debug"] {
                    let cand = ancestor.join("target").join(profile).join(bin_name);
                    if cand.is_file() {
                        return Some(cand);
                    }
                }
            }
        }
    }

    // Fallback: relative to current working directory in dev mode
    for rel in [
        format!("target/release/{bin_name}"),
        format!("target/debug/{bin_name}"),
        format!("../target/release/{bin_name}"),
        format!("../target/debug/{bin_name}"),
    ] {
        let p = PathBuf::from(rel);
        if p.is_file() {
            return Some(p);
        }
    }

    None
}
