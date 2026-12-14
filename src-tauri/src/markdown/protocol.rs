//! Custom URI protocol `esach-md://` — phục vụ ảnh cục bộ trong Vault và Repo an toàn.
//!
//! Route dự kiến:
//! - `/asset/<scope_id>/<relative_path>`
//! Kiểm tra `canonicalize().starts_with(root)` để chống path traversal.
//! Riêng file `.svg` luôn trả kèm `Content-Security-Policy: sandbox; default-src 'none'`.

use std::path::Path;
use tauri::{
    http::{Request, Response},
    Runtime, UriSchemeContext, UriSchemeResponder,
};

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
    let _app = ctx.app_handle().clone();
    std::thread::spawn(move || {
        let response = respond(&request);
        responder.respond(response);
    });
}

fn respond(request: &Request<Vec<u8>>) -> Response<Vec<u8>> {
    if request.method() == "OPTIONS" {
        return text_response(204, "");
    }

    match parse_route(request.uri().path()) {
        Some(MdRoute::Asset { .. }) => {
            // P2/P3 sẽ resolve scope_id (doc_id/repo_id) từ MarkdownState + kiểm tra resolve_within_root.
            text_response(404, "asset resolver pending P2/P3")
        }
        None => text_response(400, "bad esach-md path"),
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
    use super::{parse_route, MdRoute};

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
}

