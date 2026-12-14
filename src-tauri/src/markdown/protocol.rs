//! Custom URI protocol `esach-md://` — phục vụ ảnh cục bộ trong Vault và Repo an toàn.
//!
//! Route:
//! - `/asset/<scope_id>/<relative_path>`
//!   - Nếu `scope_id` là `doc_id` trong `md_documents`:
//!     - `storage_mode == 'vault'`: tìm trong `md_vault/assets/<doc_id>/` (chấp nhận cả `assets/<file>` hoặc `<file>`).
//!     - `storage_mode == 'link'`: tìm tương đối so với thư mục chứa file gốc.
//!   - Nếu `scope_id` là `repo_id` trong `md_repos`: tìm tương đối trong `root_path` của repo.
//! Kiểm tra `canonicalize().starts_with(root)` để chống path traversal.
//! Riêng file `.svg` luôn trả kèm `Content-Security-Policy: sandbox; default-src 'none'`.

use std::path::{Path, PathBuf};
use tauri::{
    http::{Request, Response},
    Manager, Runtime, UriSchemeContext, UriSchemeResponder,
};

use super::{repo::resolve_within_root, MarkdownState};

pub const SCHEME: &str = "esach-md";

#[derive(Debug, PartialEq, Eq)]
pub enum MdRoute<'a> {
    Asset { scope_id: &'a str, rel_path: &'a str },
}

/// Đăng ký qua `builder.register_asynchronous_uri_scheme_protocol(SCHEME, protocol::handler)`.
pub fn handler<R: Runtime>(
    ctx: UriSchemeContext<'_, R>,
    request: Request<Vec<u8>>,
    responder: UriSchemeResponder,
) {
    let app = ctx.app_handle().clone();
    std::thread::spawn(move || {
        let response = respond(&app, &request);
        responder.respond(response);
    });
}

fn respond<R: Runtime>(app: &tauri::AppHandle<R>, request: &Request<Vec<u8>>) -> Response<Vec<u8>> {
    if request.method() == "OPTIONS" {
        return text_response(204, "");
    }

    let raw_path = request.uri().path();
    let decoded = percent_decode(raw_path);
    match parse_route(&decoded) {
        Some(MdRoute::Asset { scope_id, rel_path }) => {
            let Some(path) = resolve_asset_path(app, scope_id, rel_path) else {
                return text_response(404, "asset not found");
            };
            let Ok(bytes) = std::fs::read(&path) else {
                return text_response(404, "asset unreadable");
            };
            let (content_type, is_svg) = content_type_for_path(&path);
            let mut builder = Response::builder()
                .status(200)
                .header("Content-Type", content_type)
                .header("Content-Length", bytes.len().to_string())
                .header("Cache-Control", "public, max-age=3600")
                .header("Access-Control-Allow-Origin", "*");
            if is_svg {
                builder = builder.header("Content-Security-Policy", "sandbox; default-src 'none'");
            }
            builder.body(bytes).unwrap_or_else(|_| {
                Response::builder()
                    .status(500)
                    .body(Vec::new())
                    .expect("static")
            })
        }
        None => text_response(400, "bad esach-md path"),
    }
}

fn resolve_asset_path<R: Runtime>(
    app: &tauri::AppHandle<R>,
    scope_id: &str,
    rel_path: &str,
) -> Option<PathBuf> {
    let state = app.try_state::<MarkdownState>()?;
    let db = state.db.lock().ok()?;

    // 1. Thử tra cứu như doc_id trong md_documents
    let doc_row = db
        .query_row(
            "SELECT storage_mode, file_path FROM md_documents WHERE id = ?1 AND deleted_at IS NULL",
            [scope_id],
            |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)),
        )
        .ok();

    if let Some((storage_mode, file_path)) = doc_row {
        let cleaned = rel_path.trim_start_matches("./").trim_start_matches('/');
        if storage_mode == "vault" {
            let doc_assets_root = state.assets_dir.join(scope_id);
            let stripped = cleaned.strip_prefix("assets/").unwrap_or(cleaned);
            if let Ok(resolved) = resolve_within_root(&doc_assets_root, stripped) {
                return Some(resolved);
            }
            return resolve_within_root(&state.vault_dir, cleaned).ok();
        } else {
            let parent = Path::new(&file_path).parent()?;
            return resolve_within_root(parent, cleaned).ok();
        }
    }

    // 2. Thử tra cứu như repo_id trong md_repos
    let repo_root: Option<String> = db
        .query_row(
            "SELECT root_path FROM md_repos WHERE id = ?1 AND deleted_at IS NULL",
            [scope_id],
            |r| r.get(0),
        )
        .ok();

    if let Some(root) = repo_root {
        let cleaned = rel_path.trim_start_matches("./").trim_start_matches('/');
        return resolve_within_root(Path::new(&root), cleaned).ok();
    }

    None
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

fn is_valid_id(id: &str) -> bool {
    !id.is_empty() && id.len() <= 64 && id.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-')
}

pub fn parse_route(path: &str) -> Option<MdRoute<'_>> {
    let rest = path.strip_prefix("/asset/")?;
    let (scope_id, rel_path) = rest.split_once('/')?;
    if !is_valid_id(scope_id) || rel_path.is_empty() || rel_path.contains("..") {
        return None;
    }
    Some(MdRoute::Asset { scope_id, rel_path })
}

pub fn content_type_for_path(path: &Path) -> (&'static str, bool) {
    let ext = path
        .extension()
        .and_then(|e| e.to_str())
        .map(|s| s.to_ascii_lowercase());
    match ext.as_deref() {
        Some("png") => ("image/png", false),
        Some("jpg") | Some("jpeg") => ("image/jpeg", false),
        Some("gif") => ("image/gif", false),
        Some("webp") => ("image/webp", false),
        Some("avif") => ("image/avif", false),
        Some("bmp") => ("image/bmp", false),
        Some("svg") => ("image/svg+xml", true),
        _ => ("application/octet-stream", false),
    }
}

fn text_response(status: u16, msg: &str) -> Response<Vec<u8>> {
    Response::builder()
        .status(status)
        .header("Content-Type", "text/plain; charset=utf-8")
        .header("Access-Control-Allow-Origin", "*")
        .body(msg.as_bytes().to_vec())
        .unwrap_or_else(|_| Response::builder().status(500).body(Vec::new()).expect("static"))
}

#[cfg(test)]
mod tests {
    use super::{parse_route, percent_decode, MdRoute};

    #[test]
    fn accepts_valid_asset_route() {
        let id = "3f2b8c1e-9a4d-4e0b-8f6a-1c2d3e4f5a6b";
        assert_eq!(
            parse_route(&format!("/asset/{id}/images/diagram.svg")),
            Some(MdRoute::Asset {
                scope_id: id,
                rel_path: "images/diagram.svg"
            })
        );
    }

    #[test]
    fn rejects_traversal_and_invalid_ids() {
        assert_eq!(parse_route("/asset/../etc/passwd"), None);
        assert_eq!(parse_route("/asset/abc/../../secret.png"), None);
        assert_eq!(parse_route("/asset/abc/"), None);
        assert_eq!(parse_route("/other/abc/a.png"), None);
    }

    #[test]
    fn decodes_percent_encoded_slashes() {
        assert_eq!(
            percent_decode("/asset%2F123%2Fimg%201.png"),
            "/asset/123/img 1.png"
        );
    }
}
