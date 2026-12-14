//! Local HTTP + SSE server cho chế độ Xem trước trên trình duyệt ngoài — triển khai ở P5.
//!
//! Bind `127.0.0.1:0` on-demand, xác thực bằng `session_token` ngẫu nhiên 128-bit,
//! tự tắt khi không còn phiên preview nào đang mở.

#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BrowserPreviewSession {
    pub tab_id: String,
    pub url: String,
    pub port: u16,
}

