//! Local HTTP + SSE server cho chế độ Xem trước trên trình duyệt ngoài (P5 — mục 3.5 & E5).
//!
//! - Khởi động on-demand khi có ít nhất 1 tab bật Browser Live Preview, tự tắt khi dừng hết (0 MB RAM khi nhàn rỗi).
//! - Chỉ bind `127.0.0.1:0` và xác thực mọi request bằng `session_token` ngẫu nhiên 128-bit.
//! - Hỗ trợ `/preview/<tab_id>`, `/events/<tab_id>` (SSE `text/event-stream`) và `/assets/<tab_id>/<rel_path>`
//!   (chống path traversal qua `resolve_within_root`, SVG kèm `Content-Security-Policy: sandbox; default-src 'none'`).
//! - CSS tối ưu `@media print` (E5) để in / xuất PDF trực tiếp từ trình duyệt.

use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::io::{BufRead, BufReader, Write};
use std::net::{TcpListener, TcpStream};
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use super::protocol::content_type_for_path;
use super::repo::resolve_within_root;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BrowserPreviewSession {
    pub tab_id: String,
    pub url: String,
    pub port: u16,
    pub token: String,
}

#[derive(Debug, Clone)]
struct TabPreviewData {
    title: String,
    html: String,
    theme: String,
    asset_root: Option<PathBuf>,
    version: u64,
}

struct ServerShared {
    token: String,
    tabs: Mutex<HashMap<String, TabPreviewData>>,
    shutdown: AtomicBool,
}

pub struct BrowserPreviewManager {
    port: u16,
    shared: Option<Arc<ServerShared>>,
}

impl Default for BrowserPreviewManager {
    fn default() -> Self {
        Self {
            port: 0,
            shared: None,
        }
    }
}

impl BrowserPreviewManager {
    pub fn start_session(
        &mut self,
        tab_id: String,
        title: String,
        html: String,
        theme: String,
        asset_root: Option<PathBuf>,
    ) -> Result<BrowserPreviewSession, String> {
        if self.shared.is_none() {
            self.spawn_server()?;
        }
        let shared = self.shared.as_ref().ok_or("Server chưa khởi động")?;
        {
            let mut tabs = shared.tabs.lock().map_err(|e| e.to_string())?;
            let next_ver = tabs.get(&tab_id).map(|t| t.version + 1).unwrap_or(1);
            tabs.insert(
                tab_id.clone(),
                TabPreviewData {
                    title,
                    html,
                    theme,
                    asset_root,
                    version: next_ver,
                },
            );
        }
        let url = format!(
            "http://127.0.0.1:{}/preview/{}?token={}",
            self.port, tab_id, shared.token
        );
        Ok(BrowserPreviewSession {
            tab_id,
            url,
            port: self.port,
            token: shared.token.clone(),
        })
    }

    pub fn push_update(
        &self,
        tab_id: &str,
        title: String,
        html: String,
        theme: String,
    ) -> Result<(), String> {
        let Some(shared) = &self.shared else {
            return Ok(());
        };
        let mut tabs = shared.tabs.lock().map_err(|e| e.to_string())?;
        if let Some(entry) = tabs.get_mut(tab_id) {
            entry.title = title;
            entry.html = html;
            entry.theme = theme;
            entry.version += 1;
        }
        Ok(())
    }

    pub fn stop_session(&mut self, tab_id: &str) -> Result<(), String> {
        let should_shutdown = if let Some(shared) = &self.shared {
            let mut tabs = shared.tabs.lock().map_err(|e| e.to_string())?;
            tabs.remove(tab_id);
            tabs.is_empty()
        } else {
            false
        };

        if should_shutdown {
            self.shutdown_all();
        }
        Ok(())
    }

    pub fn shutdown_all(&mut self) {
        if let Some(shared) = self.shared.take() {
            shared.shutdown.store(true, Ordering::Relaxed);
            // Đánh thức TcpListener đang chờ accept
            let _ = TcpStream::connect(("127.0.0.1", self.port));
        }
        self.port = 0;
    }

    fn spawn_server(&mut self) -> Result<(), String> {
        let listener = TcpListener::bind("127.0.0.1:0")
            .map_err(|e| format!("Không mở được cổng localhost: {e}"))?;
        let port = listener
            .local_addr()
            .map_err(|e| format!("Không đọc được địa chỉ cổng: {e}"))?
            .port();
        let token = uuid::Uuid::new_v4().simple().to_string();

        let shared = Arc::new(ServerShared {
            token,
            tabs: Mutex::new(HashMap::new()),
            shutdown: AtomicBool::new(false),
        });
        let bg = Arc::clone(&shared);

        std::thread::spawn(move || {
            for stream in listener.incoming() {
                if bg.shutdown.load(Ordering::Relaxed) {
                    break;
                }
                if let Ok(stream) = stream {
                    let s = Arc::clone(&bg);
                    std::thread::spawn(move || handle_connection(stream, s));
                }
            }
        });

        self.port = port;
        self.shared = Some(shared);
        Ok(())
    }
}

impl Drop for BrowserPreviewManager {
    fn drop(&mut self) {
        self.shutdown_all();
    }
}

/// Mở URL bằng trình duyệt mặc định của hệ điều hành.
pub fn open_in_default_browser(url: &str) -> Result<(), String> {
    #[cfg(target_os = "linux")]
    let mut cmd = {
        let mut c = std::process::Command::new("xdg-open");
        c.arg(url);
        c
    };
    #[cfg(target_os = "macos")]
    let mut cmd = {
        let mut c = std::process::Command::new("open");
        c.arg(url);
        c
    };
    #[cfg(target_os = "windows")]
    let mut cmd = {
        let mut c = std::process::Command::new("cmd");
        c.args(["/C", "start", "", url]);
        c
    };
    cmd.spawn()
        .map_err(|e| format!("Không mở được trình duyệt mặc định: {e}"))?;
    Ok(())
}

#[derive(Debug, PartialEq, Eq)]
pub enum PreviewRoute<'a> {
    Page { tab_id: &'a str },
    Events { tab_id: &'a str },
    Asset { tab_id: &'a str, rel_path: &'a str },
}

pub fn parse_preview_request<'a>(
    target: &'a str,
    expected_token: &str,
) -> Option<PreviewRoute<'a>> {
    let (path, query) = target.split_once('?')?;
    let token = query
        .split('&')
        .find_map(|kv| kv.strip_prefix("token="))?;
    if token != expected_token {
        return None;
    }

    if let Some(tab_id) = path.strip_prefix("/preview/") {
        if !tab_id.is_empty() && !tab_id.contains('/') {
            return Some(PreviewRoute::Page { tab_id });
        }
    } else if let Some(tab_id) = path.strip_prefix("/events/") {
        if !tab_id.is_empty() && !tab_id.contains('/') {
            return Some(PreviewRoute::Events { tab_id });
        }
    } else if let Some(rest) = path.strip_prefix("/assets/") {
        let (tab_id, rel_path) = rest.split_once('/')?;
        if !tab_id.is_empty() && !rel_path.is_empty() && !rel_path.contains("..") {
            return Some(PreviewRoute::Asset { tab_id, rel_path });
        }
    }
    None
}

fn handle_connection(mut stream: TcpStream, shared: Arc<ServerShared>) {
    let _ = stream.set_read_timeout(Some(Duration::from_secs(5)));
    let mut reader = BufReader::new(match stream.try_clone() {
        Ok(s) => s,
        Err(_) => return,
    });
    let mut req_line = String::new();
    if reader.read_line(&mut req_line).is_err() {
        return;
    }
    // Bỏ qua các header còn lại
    let mut header_line = String::new();
    loop {
        header_line.clear();
        match reader.read_line(&mut header_line) {
            Ok(0) | Err(_) => break,
            Ok(_) if header_line == "\r\n" || header_line == "\n" => break,
            Ok(_) => {}
        }
    }

    let mut parts = req_line.split_whitespace();
    let method = parts.next().unwrap_or("");
    let target = parts.next().unwrap_or("");
    if method != "GET" {
        write_response(&mut stream, "405 Method Not Allowed", "text/plain", b"Method Not Allowed", None);
        return;
    }

    match parse_preview_request(target, &shared.token) {
        Some(PreviewRoute::Page { tab_id }) => {
            let data = shared
                .tabs
                .lock()
                .ok()
                .and_then(|m| m.get(tab_id).cloned());
            let Some(data) = data else {
                write_response(&mut stream, "404 Not Found", "text/plain", b"Session not found", None);
                return;
            };
            let page = build_preview_shell_html(tab_id, &shared.token, &data);
            write_response(
                &mut stream,
                "200 OK",
                "text/html; charset=utf-8",
                page.as_bytes(),
                None,
            );
        }
        Some(PreviewRoute::Events { tab_id }) => {
            serve_sse(&mut stream, &shared, tab_id);
        }
        Some(PreviewRoute::Asset { tab_id, rel_path }) => {
            let root = shared
                .tabs
                .lock()
                .ok()
                .and_then(|m| m.get(tab_id).and_then(|t| t.asset_root.clone()));
            let Some(root) = root else {
                write_response(&mut stream, "404 Not Found", "text/plain", b"Asset root missing", None);
                return;
            };
            let decoded = percent_decode(rel_path);
            let cleaned = decoded.trim_start_matches("./").trim_start_matches('/');
            let resolved = resolve_within_root(&root, cleaned).or_else(|_| {
                let stripped = cleaned.strip_prefix("assets/").unwrap_or(cleaned);
                resolve_within_root(&root, stripped)
            });
            let Ok(resolved) = resolved else {
                write_response(&mut stream, "404 Not Found", "text/plain", b"Asset not found", None);
                return;
            };
            let Ok(bytes) = std::fs::read(&resolved) else {
                write_response(&mut stream, "404 Not Found", "text/plain", b"Unreadable", None);
                return;
            };
            let (ct, is_svg) = content_type_for_path(&resolved);
            let extra = if is_svg {
                Some("Content-Security-Policy: sandbox; default-src 'none'\r\n")
            } else {
                None
            };
            write_response(&mut stream, "200 OK", ct, &bytes, extra);
        }
        None => {
            write_response(&mut stream, "403 Forbidden", "text/plain", b"Forbidden", None);
        }
    }
}

fn serve_sse(stream: &mut TcpStream, shared: &Arc<ServerShared>, tab_id: &str) {
    let headers = "HTTP/1.1 200 OK\r\n\
Content-Type: text/event-stream\r\n\
Cache-Control: no-cache\r\n\
Connection: keep-alive\r\n\
Access-Control-Allow-Origin: *\r\n\r\n";
    if stream.write_all(headers.as_bytes()).is_err() {
        return;
    }

    let mut last_ver: u64 = 0;
    let mut heartbeat = 0u32;

    loop {
        if shared.shutdown.load(Ordering::Relaxed) {
            break;
        }
        let snapshot = shared
            .tabs
            .lock()
            .ok()
            .and_then(|m| m.get(tab_id).cloned());
        let Some(data) = snapshot else {
            let _ = stream.write_all(b"event: closed\ndata: {}\n\n");
            let _ = stream.flush();
            break;
        };

        if data.version != last_ver {
            last_ver = data.version;
            let payload = serde_json::json!({
                "title": data.title,
                "html": data.html,
                "theme": data.theme,
            });
            let msg = format!("event: update\ndata: {}\n\n", payload);
            if stream.write_all(msg.as_bytes()).is_err() || stream.flush().is_err() {
                break;
            }
            heartbeat = 0;
        } else {
            heartbeat += 1;
            if heartbeat >= 100 {
                heartbeat = 0;
                if stream.write_all(b": ping\n\n").is_err() || stream.flush().is_err() {
                    break;
                }
            }
        }
        std::thread::sleep(Duration::from_millis(80));
    }
}

fn write_response(
    stream: &mut TcpStream,
    status: &str,
    content_type: &str,
    body: &[u8],
    extra_headers: Option<&str>,
) {
    let header = format!(
        "HTTP/1.1 {status}\r\nContent-Type: {content_type}\r\nContent-Length: {}\r\nConnection: close\r\n{}\r\n",
        body.len(),
        extra_headers.unwrap_or("")
    );
    let _ = stream.write_all(header.as_bytes());
    let _ = stream.write_all(body);
    let _ = stream.flush();
}

fn percent_decode(input: &str) -> String {
    let bytes = input.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 2 < bytes.len() {
            if let (Some(hi), Some(lo)) = (hex_val(bytes[i + 1]), hex_val(bytes[i + 2])) {
                out.push((hi << 4) | lo);
                i += 3;
                continue;
            }
        }
        out.push(bytes[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

fn hex_val(b: u8) -> Option<u8> {
    match b {
        b'0'..=b'9' => Some(b - b'0'),
        b'a'..=b'f' => Some(b - b'a' + 10),
        b'A'..=b'F' => Some(b - b'A' + 10),
        _ => None,
    }
}

fn escape_html(s: &str) -> String {
    s.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
}

fn build_preview_shell_html(tab_id: &str, token: &str, data: &TabPreviewData) -> String {
    let dark_class = if data.theme == "dark" { "dark" } else { "" };
    let safe_title = escape_html(&data.title);
    format!(
        r#"<!DOCTYPE html>
<html lang="vi" class="{dark_class}">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>{safe_title} — Northpad Live Preview</title>
  <style>
    :root {{
      --bg: #ffffff;
      --fg: #111827;
      --muted: #6b7280;
      --surface: #f3f4f6;
      --border: #e5e7eb;
      --primary: #2563eb;
    }}
    html.dark {{
      --bg: #0f172a;
      --fg: #f1f5f9;
      --muted: #94a3b8;
      --surface: #1e293b;
      --border: #334155;
      --primary: #60a5fa;
    }}
    * {{ box-sizing: border-box; }}
    body {{
      margin: 0;
      background: var(--bg);
      color: var(--fg);
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      line-height: 1.7;
    }}
    .np-bar {{
      position: sticky; top: 0; z-index: 10;
      display: flex; align-items: center; justify-content: space-between;
      padding: 10px 20px; border-bottom: 1px solid var(--border);
      background: var(--bg); font-size: 13px;
    }}
    .np-status {{ display: inline-flex; align-items: center; gap: 8px; color: var(--muted); }}
    .np-dot {{ width: 8px; height: 8px; border-radius: 50%; background: #22c55e; }}
    .np-btn {{
      padding: 6px 12px; border-radius: 6px; border: 1px solid var(--border);
      background: var(--surface); color: var(--fg); cursor: pointer; font-size: 12px;
    }}
    .np-btn:hover {{ border-color: var(--primary); }}
    main {{ max-width: 820px; margin: 0 auto; padding: 32px 24px 80px; }}
    h1, h2, h3, h4 {{ line-height: 1.3; margin-top: 1.5em; }}
    h1, h2 {{ padding-bottom: 0.3em; border-bottom: 1px solid var(--border); }}
    a {{ color: var(--primary); }}
    code {{
      font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
      font-size: 0.88em; padding: 0.15em 0.35em; border-radius: 4px; background: var(--surface);
    }}
    pre {{
      padding: 14px 16px; border-radius: 8px; overflow-x: auto;
      background: var(--surface); border: 1px solid var(--border);
    }}
    pre code {{ padding: 0; background: transparent; }}
    table {{ width: 100%; border-collapse: collapse; margin: 1.2em 0; }}
    th, td {{ border: 1px solid var(--border); padding: 8px 12px; text-align: left; }}
    th {{ background: var(--surface); }}
    blockquote {{
      margin: 1em 0; padding: 0.6em 1em; border-left: 4px solid var(--primary);
      background: var(--surface); border-radius: 0 6px 6px 0;
    }}
    blockquote.md-callout-note {{ border-left-color: #2563eb; }}
    blockquote.md-callout-tip {{ border-left-color: #16a34a; }}
    blockquote.md-callout-important {{ border-left-color: #7c3aed; }}
    blockquote.md-callout-warning {{ border-left-color: #d97706; }}
    blockquote.md-callout-caution {{ border-left-color: #dc2626; }}
    .md-callout-title {{ font-weight: 600; margin-bottom: 4px; }}
    img, svg {{ max-width: 100%; height: auto; }}
    .md-mermaid-diagram {{ text-align: center; margin: 1.2em 0; overflow-x: auto; }}
    /* Hiển thị công thức KaTeX bằng MathML gốc của trình duyệt (100% offline, không bị trùng 2 bản) */
    .katex-html {{ display: none !important; }}
    .katex-mathml {{ display: inline; font-size: 1.05em; }}
    .katex-display .katex-mathml {{ display: block; text-align: center; margin: 1em 0; font-size: 1.15em; }}
    @media print {{
      .np-bar {{ display: none !important; }}
      body {{ background: #ffffff !important; color: #111827 !important; }}
      main {{ max-width: none; padding: 0; }}
      h1, h2, h3 {{ page-break-after: avoid; break-after: avoid; }}
      pre, blockquote, table, .md-mermaid-diagram {{ page-break-inside: avoid; break-inside: avoid; }}
      @page {{ margin: 18mm; }}
    }}
  </style>
</head>
<body>
  <header class="np-bar">
    <div class="np-status">
      <span class="np-dot" id="np-dot"></span>
      <strong id="np-title">{safe_title}</strong>
      <span id="np-state">Đang đồng bộ trực tiếp</span>
    </div>
    <button class="np-btn" onclick="window.print()">In / Xuất PDF</button>
  </header>
  <main id="np-content">{}</main>
  <script>
    const es = new EventSource('/events/{tab_id}?token={token}');
    const contentEl = document.getElementById('np-content');
    const titleEl = document.getElementById('np-title');
    const stateEl = document.getElementById('np-state');
    const dotEl = document.getElementById('np-dot');
    es.addEventListener('update', (ev) => {{
      const payload = JSON.parse(ev.data);
      contentEl.innerHTML = payload.html;
      titleEl.textContent = payload.title;
      document.title = payload.title + ' — Northpad Live Preview';
      document.documentElement.classList.toggle('dark', payload.theme === 'dark');
    }});
    es.addEventListener('closed', () => {{
      stateEl.textContent = 'Đã dừng phát từ Northpad';
      dotEl.style.background = '#9ca3af';
      es.close();
    }});
    es.onerror = () => {{
      stateEl.textContent = 'Mất kết nối — đang thử lại…';
      dotEl.style.background = '#f59e0b';
    }};
  </script>
</body>
</html>"#,
        data.html
    )
}

#[cfg(test)]
mod tests {
    use super::{parse_preview_request, PreviewRoute};

    #[test]
    fn validates_token_and_routes() {
        let tok = "abc123token";
        assert_eq!(
            parse_preview_request("/preview/tab-1?token=abc123token", tok),
            Some(PreviewRoute::Page { tab_id: "tab-1" })
        );
        assert_eq!(
            parse_preview_request("/events/tab-1?token=abc123token", tok),
            Some(PreviewRoute::Events { tab_id: "tab-1" })
        );
        assert_eq!(
            parse_preview_request("/assets/tab-1/img/a.png?token=abc123token", tok),
            Some(PreviewRoute::Asset {
                tab_id: "tab-1",
                rel_path: "img/a.png"
            })
        );
        assert_eq!(
            parse_preview_request("/preview/tab-1?token=wrong", tok),
            None
        );
        assert_eq!(
            parse_preview_request("/assets/tab-1/../../etc/passwd?token=abc123token", tok),
            None
        );
    }
}
