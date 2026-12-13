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

    /// Enable or disable OS autostart pointing directly to `checklist-reminderd` (spec 6.6).
    #[cfg(target_os = "linux")]
    pub fn set_autostart(&self, enabled: bool) -> Result<(), String> {
        let autostart_dir = linux_autostart_dir()
            .ok_or_else(|| "Không xác định được thư mục ~/.config/autostart".to_string())?;
        if enabled {
            let bin = self
                .sidecar_bin
                .as_deref()
                .ok_or_else(|| "Không tìm thấy binary checklist-reminderd".to_string())?;
            write_autostart_desktop_file(
                &autostart_dir,
                bin,
                &self.db_path,
                &self.sock_path,
                self.host_bin.as_deref(),
            )
        } else {
            remove_autostart_desktop_file(&autostart_dir)
        }
    }

    #[cfg(not(target_os = "linux"))]
    pub fn set_autostart(&self, _enabled: bool) -> Result<(), String> {
        Ok(())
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

#[cfg(target_os = "linux")]
const AUTOSTART_FILENAME: &str = "e-sach-checklist-reminderd.desktop";

#[cfg(target_os = "linux")]
fn linux_autostart_dir() -> Option<PathBuf> {
    if let Ok(xdg) = std::env::var("XDG_CONFIG_HOME") {
        if !xdg.trim().is_empty() {
            return Some(PathBuf::from(xdg).join("autostart"));
        }
    }
    std::env::var("HOME")
        .ok()
        .map(|h| PathBuf::from(h).join(".config").join("autostart"))
}

#[cfg(target_os = "linux")]
pub fn write_autostart_desktop_file(
    autostart_dir: &Path,
    sidecar_bin: &Path,
    db_path: &Path,
    sock_path: &Path,
    host_bin: Option<&Path>,
) -> Result<(), String> {
    std::fs::create_dir_all(autostart_dir).map_err(|e| e.to_string())?;
    let mut exec = format!(
        "\"{}\" daemon --db \"{}\" --sock \"{}\"",
        sidecar_bin.display(),
        db_path.display(),
        sock_path.display()
    );
    if let Some(host) = host_bin {
        exec.push_str(&format!(" --app-bin \"{}\"", host.display()));
    }
    let content = format!(
        "[Desktop Entry]\n\
         Type=Application\n\
         Name=Northpad Checklist Reminder\n\
         Comment=Low-RAM background reminder daemon for Northpad Checklist\n\
         Exec={exec}\n\
         Terminal=false\n\
         X-GNOME-Autostart-enabled=true\n"
    );
    let path = autostart_dir.join(AUTOSTART_FILENAME);
    std::fs::write(&path, content).map_err(|e| e.to_string())
}

#[cfg(target_os = "linux")]
pub fn remove_autostart_desktop_file(autostart_dir: &Path) -> Result<(), String> {
    let path = autostart_dir.join(AUTOSTART_FILENAME);
    if path.exists() {
        std::fs::remove_file(&path).map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[cfg(all(test, target_os = "linux"))]
mod tests {
    use super::*;

    #[test]
    fn autostart_desktop_file_write_and_remove() {
        let dir = std::env::temp_dir().join(format!("esach-autostart-test-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);

        write_autostart_desktop_file(
            &dir,
            Path::new("/usr/bin/checklist-reminderd"),
            Path::new("/tmp/esach.sqlite"),
            Path::new("/tmp/checklist.sock"),
            Some(Path::new("/usr/bin/e-sach")),
        )
        .unwrap();

        let file = dir.join(AUTOSTART_FILENAME);
        let text = std::fs::read_to_string(&file).unwrap();
        assert!(text.contains("Exec=\"/usr/bin/checklist-reminderd\" daemon --db \"/tmp/esach.sqlite\" --sock \"/tmp/checklist.sock\" --app-bin \"/usr/bin/e-sach\""));
        assert!(text.contains("X-GNOME-Autostart-enabled=true"));

        remove_autostart_desktop_file(&dir).unwrap();
        assert!(!file.exists());
        let _ = std::fs::remove_dir_all(&dir);
    }
}
