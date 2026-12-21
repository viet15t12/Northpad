//! Google Drive API v3 client for `appDataFolder` with resumable uploads and quota queries.

use std::collections::HashMap;
use std::io::Read;
use std::path::Path;
use std::time::Duration;

use serde::Deserialize;
use tokio::io::AsyncWriteExt;

use crate::error::{AppError, AppResult};
use crate::sync::DriveQuotaInfo;

const DEFAULT_BASE_URL: &str = "https://www.googleapis.com";
const DEFAULT_CHUNK_SIZE: usize = 4 * 1024 * 1024; // 4 MiB (multiple of 256 KiB)
const MAX_CHUNK_RETRIES: usize = 3;

#[derive(Debug, Clone)]
pub struct DriveFileMeta {
    pub id: String,
    pub name: String,
    pub size: u64,
    pub app_properties: HashMap<String, String>,
}

pub struct DriveClient {
    http: reqwest::Client,
    base_url: String,
    chunk_size: usize,
    retry_base_delay_ms: u64,
}

impl DriveClient {
    pub fn new() -> Self {
        Self::with_base_url(DEFAULT_BASE_URL.to_string())
    }

    pub fn with_base_url(base_url: String) -> Self {
        let http = reqwest::Client::builder()
            .connect_timeout(Duration::from_secs(30))
            .build()
            .unwrap_or_else(|_| reqwest::Client::new());
        Self {
            http,
            base_url: base_url.trim_end_matches('/').to_string(),
            chunk_size: DEFAULT_CHUNK_SIZE,
            retry_base_delay_ms: 500,
        }
    }

    #[cfg(test)]
    pub fn with_chunk_size(mut self, chunk_size: usize) -> Self {
        self.chunk_size = chunk_size.max(256 * 1024);
        self
    }

    #[cfg(test)]
    pub fn with_retry_base_delay_ms(mut self, ms: u64) -> Self {
        self.retry_base_delay_ms = ms;
        self
    }

    pub async fn get_quota(&self, token: &str, northpad_bytes: u64) -> AppResult<DriveQuotaInfo> {
        let url = format!("{}/drive/v3/about?fields=storageQuota", self.base_url);
        let resp = self
            .http
            .get(&url)
            .bearer_auth(token)
            .send()
            .await
            .map_err(|e| AppError::Network(format!("Không kiểm tra được dung lượng Drive: {e}")))?;
        let status = resp.status();
        let text = resp
            .text()
            .await
            .map_err(|e| AppError::Network(format!("Đọc phản hồi dung lượng Drive lỗi: {e}")))?;
        if !status.is_success() {
            return Err(drive_api_error("Drive about.get", status, &text));
        }
        let parsed: AboutResponse = serde_json::from_str(&text)
            .map_err(|e| AppError::Network(format!("Phản hồi storageQuota không hợp lệ: {e}")))?;
        let sq = parsed.storage_quota.unwrap_or_default();
        let limit = sq.limit.as_deref().and_then(|s| s.parse::<u64>().ok());
        let usage = sq
            .usage
            .as_deref()
            .and_then(|s| s.parse::<u64>().ok())
            .unwrap_or(0);
        let usage_in_drive = sq
            .usage_in_drive
            .as_deref()
            .and_then(|s| s.parse::<u64>().ok())
            .unwrap_or(0);
        Ok(DriveQuotaInfo::from_raw(
            limit,
            usage,
            usage_in_drive,
            northpad_bytes,
        ))
    }

    pub async fn list_app_data_files(&self, token: &str) -> AppResult<Vec<DriveFileMeta>> {
        let mut out = Vec::new();
        let mut page_token: Option<String> = None;

        loop {
            let mut url = url::Url::parse(&format!("{}/drive/v3/files", self.base_url))
                .map_err(|e| AppError::InvalidInput(e.to_string()))?;
            {
                let mut q = url.query_pairs_mut();
                q.append_pair("spaces", "appDataFolder")
                    .append_pair("pageSize", "1000")
                    .append_pair("fields", "nextPageToken,files(id,name,size,appProperties)");
                if let Some(ref pt) = page_token {
                    q.append_pair("pageToken", pt);
                }
            }

            let resp = self
                .http
                .get(url)
                .bearer_auth(token)
                .send()
                .await
                .map_err(|e| AppError::Network(format!("Liệt kê tệp Drive lỗi: {e}")))?;
            let status = resp.status();
            let text = resp
                .text()
                .await
                .map_err(|e| AppError::Network(format!("Đọc danh sách tệp Drive lỗi: {e}")))?;
            if !status.is_success() {
                return Err(drive_api_error("Drive files.list", status, &text));
            }
            let parsed: FileListResponse = serde_json::from_str(&text)
                .map_err(|e| AppError::Network(format!("JSON files.list không hợp lệ: {e}")))?;

            for f in parsed.files.unwrap_or_default() {
                out.push(DriveFileMeta {
                    id: f.id,
                    name: f.name,
                    size: f
                        .size
                        .as_deref()
                        .and_then(|s| s.parse::<u64>().ok())
                        .unwrap_or(0),
                    app_properties: f.app_properties.unwrap_or_default(),
                });
            }

            match parsed.next_page_token {
                Some(pt) if !pt.is_empty() => page_token = Some(pt),
                _ => break,
            }
        }

        Ok(out)
    }

    pub async fn download_bytes(&self, token: &str, file_id: &str) -> AppResult<Vec<u8>> {
        let url = format!("{}/drive/v3/files/{file_id}?alt=media", self.base_url);
        let resp = self
            .http
            .get(&url)
            .bearer_auth(token)
            .send()
            .await
            .map_err(|e| AppError::Network(format!("Tải tệp Drive lỗi: {e}")))?;
        let status = resp.status();
        if !status.is_success() {
            let text = resp.text().await.unwrap_or_default();
            return Err(drive_api_error("Drive files.get", status, &text));
        }
        let bytes = resp
            .bytes()
            .await
            .map_err(|e| AppError::Network(format!("Đọc nội dung tệp Drive lỗi: {e}")))?;
        Ok(bytes.to_vec())
    }

    pub async fn download_to_path(
        &self,
        token: &str,
        file_id: &str,
        dest: &Path,
        on_progress: impl Fn(u64, u64),
    ) -> AppResult<u64> {
        if let Some(parent) = dest.parent() {
            std::fs::create_dir_all(parent)?;
        }
        let url = format!("{}/drive/v3/files/{file_id}?alt=media", self.base_url);
        let mut resp = self
            .http
            .get(&url)
            .bearer_auth(token)
            .send()
            .await
            .map_err(|e| AppError::Network(format!("Tải tệp Drive lỗi: {e}")))?;
        let status = resp.status();
        if !status.is_success() {
            let text = resp.text().await.unwrap_or_default();
            return Err(drive_api_error("Drive files.get", status, &text));
        }
        let total = resp.content_length().unwrap_or(0);
        let tmp = dest.with_extension("dl.tmp");
        let mut file = tokio::fs::File::create(&tmp).await?;
        let mut written = 0u64;
        while let Some(chunk) = tokio::time::timeout(Duration::from_secs(60), resp.chunk())
            .await
            .map_err(|_| AppError::Network("Hết thời gian chờ khi tải luồng dữ liệu Drive.".into()))?
            .map_err(|e| AppError::Network(format!("Lỗi luồng tải tệp Drive: {e}")))?
        {
            file.write_all(&chunk).await?;
            written += chunk.len() as u64;
            on_progress(written, total);
        }
        file.flush().await?;
        drop(file);
        std::fs::rename(&tmp, dest)?;
        Ok(written)
    }

    pub async fn upload_resumable_bytes(
        &self,
        token: &str,
        bytes: &[u8],
        name: &str,
        mime_type: &str,
        app_properties: HashMap<String, String>,
        existing_file_id: Option<&str>,
    ) -> AppResult<String> {
        let session_uri = self
            .initiate_resumable_session(
                token,
                name,
                mime_type,
                bytes.len() as u64,
                app_properties,
                existing_file_id,
            )
            .await?;

        self.upload_chunks_from_slice(token, &session_uri, bytes, mime_type, |_, _| {})
            .await
    }

    pub async fn upload_resumable_file(
        &self,
        token: &str,
        path: &Path,
        name: &str,
        mime_type: &str,
        app_properties: HashMap<String, String>,
        existing_file_id: Option<&str>,
        on_progress: impl Fn(u64, u64),
    ) -> AppResult<String> {
        let total_size = std::fs::metadata(path)?.len();
        let session_uri = self
            .initiate_resumable_session(
                token,
                name,
                mime_type,
                total_size,
                app_properties,
                existing_file_id,
            )
            .await?;

        if total_size == 0 {
            return self
                .upload_chunks_from_slice(token, &session_uri, &[], mime_type, on_progress)
                .await;
        }

        let mut offset: u64 = 0;
        let mut file = std::fs::File::open(path)?;
        let mut attempt = 0usize;

        while offset < total_size {
            let chunk_len = ((total_size - offset) as usize).min(self.chunk_size);
            let mut buf = vec![0u8; chunk_len];
            use std::io::Seek;
            file.seek(std::io::SeekFrom::Start(offset))?;
            file.read_exact(&mut buf)?;

            let end = offset + (chunk_len as u64) - 1;
            let content_range = format!("bytes {offset}-{end}/{total_size}");

            let res = self
                .http
                .put(&session_uri)
                .bearer_auth(token)
                .header("Content-Type", mime_type)
                .header("Content-Range", &content_range)
                .body(buf)
                .send()
                .await;

            match res {
                Ok(resp) => {
                    let code = resp.status().as_u16();
                    if code == 200 || code == 201 {
                        on_progress(total_size, total_size);
                        let text = resp.text().await.unwrap_or_default();
                        let created: CreatedFileResponse =
                            serde_json::from_str(&text).map_err(|e| {
                                AppError::Network(format!(
                                    "Phản hồi upload Drive không hợp lệ: {e}"
                                ))
                            })?;
                        return Ok(created.id);
                    } else if code == 308 {
                        let acked = parse_range_end(
                            resp.headers().get("range").and_then(|v| v.to_str().ok()),
                        );
                        let new_offset = acked.map(|e| e + 1).unwrap_or(0);
                        if new_offset > offset {
                            offset = new_offset;
                            attempt = 0;
                            on_progress(offset.min(total_size), total_size);
                        } else if attempt < MAX_CHUNK_RETRIES {
                            attempt += 1;
                            tokio::time::sleep(Duration::from_millis(
                                self.retry_base_delay_ms * (1u64 << (attempt - 1)),
                            ))
                            .await;
                        } else {
                            return Err(AppError::Network(
                                "Drive trả về 308 nhưng không tiến triển byte nào sau nhiều lần thử."
                                    .to_string(),
                            ));
                        }
                    } else if (code >= 500 || code == 429) && attempt < MAX_CHUNK_RETRIES {
                        attempt += 1;
                        tokio::time::sleep(Duration::from_millis(
                            self.retry_base_delay_ms * (1u64 << (attempt - 1)),
                        ))
                        .await;
                        if let Ok(status) =
                            self.query_resume_status(token, &session_uri, total_size).await
                        {
                            match status {
                                ResumeStatus::Completed(id) => {
                                    on_progress(total_size, total_size);
                                    return Ok(id);
                                }
                                ResumeStatus::Offset(new_offset) if new_offset > offset => {
                                    offset = new_offset;
                                    attempt = 0;
                                    on_progress(offset.min(total_size), total_size);
                                }
                                _ => {}
                            }
                        }
                    } else {
                        let text = resp.text().await.unwrap_or_default();
                        return Err(AppError::Network(format!(
                            "Upload chunk Drive thất bại ({code}): {text}"
                        )));
                    }
                }
                Err(e) if attempt < MAX_CHUNK_RETRIES => {
                    attempt += 1;
                    tokio::time::sleep(Duration::from_millis(
                        self.retry_base_delay_ms * (1u64 << (attempt - 1)),
                    ))
                    .await;
                    if let Ok(status) =
                        self.query_resume_status(token, &session_uri, total_size).await
                    {
                        match status {
                            ResumeStatus::Completed(id) => {
                                on_progress(total_size, total_size);
                                return Ok(id);
                            }
                            ResumeStatus::Offset(new_offset) if new_offset > offset => {
                                offset = new_offset;
                                attempt = 0;
                                on_progress(offset.min(total_size), total_size);
                            }
                            _ => {}
                        }
                    } else if attempt >= MAX_CHUNK_RETRIES {
                        return Err(AppError::Network(format!("Lỗi mạng khi upload Drive: {e}")));
                    }
                }
                Err(e) => {
                    return Err(AppError::Network(format!("Lỗi mạng khi upload Drive: {e}")));
                }
            }
        }

        Err(AppError::Network(
            "Phiên upload resumable kết thúc nhưng không nhận được file ID từ Drive.".to_string(),
        ))
    }

    async fn upload_chunks_from_slice(
        &self,
        token: &str,
        session_uri: &str,
        data: &[u8],
        mime_type: &str,
        on_progress: impl Fn(u64, u64),
    ) -> AppResult<String> {
        let total_size = data.len() as u64;
        if total_size == 0 {
            let resp = self
                .http
                .put(session_uri)
                .bearer_auth(token)
                .header("Content-Type", mime_type)
                .header("Content-Length", "0")
                .send()
                .await
                .map_err(|e| AppError::Network(format!("Upload tệp rỗng lỗi: {e}")))?;
            let status = resp.status();
            let text = resp.text().await.unwrap_or_default();
            if !status.is_success() {
                return Err(AppError::Network(format!(
                    "Upload Drive thất bại ({status}): {text}"
                )));
            }
            let created: CreatedFileResponse = serde_json::from_str(&text)
                .map_err(|e| AppError::Network(format!("Phản hồi upload không hợp lệ: {e}")))?;
            return Ok(created.id);
        }

        let mut offset = 0usize;
        let mut attempt = 0usize;
        while offset < data.len() {
            let chunk_len = (data.len() - offset).min(self.chunk_size);
            let end = offset + chunk_len - 1;
            let content_range = format!("bytes {offset}-{end}/{total_size}");
            let chunk = data[offset..offset + chunk_len].to_vec();

            let res = self
                .http
                .put(session_uri)
                .bearer_auth(token)
                .header("Content-Type", mime_type)
                .header("Content-Range", &content_range)
                .body(chunk)
                .send()
                .await;

            match res {
                Ok(resp) => {
                    let code = resp.status().as_u16();
                    if code == 200 || code == 201 {
                        on_progress(total_size, total_size);
                        let text = resp.text().await.unwrap_or_default();
                        let created: CreatedFileResponse = serde_json::from_str(&text)
                            .map_err(|e| {
                                AppError::Network(format!("Phản hồi upload không hợp lệ: {e}"))
                            })?;
                        return Ok(created.id);
                    } else if code == 308 {
                        let acked = parse_range_end(
                            resp.headers().get("range").and_then(|v| v.to_str().ok()),
                        );
                        let new_offset = acked.map(|e| (e + 1) as usize).unwrap_or(0);
                        if new_offset > offset {
                            offset = new_offset;
                            attempt = 0;
                            on_progress(offset as u64, total_size);
                        } else if attempt < MAX_CHUNK_RETRIES {
                            attempt += 1;
                            tokio::time::sleep(Duration::from_millis(
                                self.retry_base_delay_ms * (1u64 << (attempt - 1)),
                            ))
                            .await;
                        } else {
                            return Err(AppError::Network(
                                "Drive trả về 308 nhưng không tiến triển byte nào.".to_string(),
                            ));
                        }
                    } else if (code >= 500 || code == 429) && attempt < MAX_CHUNK_RETRIES {
                        attempt += 1;
                        tokio::time::sleep(Duration::from_millis(
                            self.retry_base_delay_ms * (1u64 << (attempt - 1)),
                        ))
                        .await;
                        if let Ok(status) =
                            self.query_resume_status(token, session_uri, total_size).await
                        {
                            match status {
                                ResumeStatus::Completed(id) => {
                                    on_progress(total_size, total_size);
                                    return Ok(id);
                                }
                                ResumeStatus::Offset(new_off) if (new_off as usize) > offset => {
                                    offset = new_off as usize;
                                    attempt = 0;
                                    on_progress(offset as u64, total_size);
                                }
                                _ => {}
                            }
                        }
                    } else {
                        let text = resp.text().await.unwrap_or_default();
                        return Err(AppError::Network(format!(
                            "Upload Drive thất bại ({code}): {text}"
                        )));
                    }
                }
                Err(e) if attempt < MAX_CHUNK_RETRIES => {
                    attempt += 1;
                    tokio::time::sleep(Duration::from_millis(
                        self.retry_base_delay_ms * (1u64 << (attempt - 1)),
                    ))
                    .await;
                    if let Ok(ResumeStatus::Completed(id)) =
                        self.query_resume_status(token, session_uri, total_size).await
                    {
                        on_progress(total_size, total_size);
                        return Ok(id);
                    }
                    if attempt >= MAX_CHUNK_RETRIES {
                        return Err(AppError::Network(format!("Upload Drive lỗi: {e}")));
                    }
                }
                Err(e) => return Err(AppError::Network(format!("Upload Drive lỗi: {e}"))),
            }
        }
        Err(AppError::Network("Upload hoàn tất nhưng thiếu file ID.".to_string()))
    }

    async fn initiate_resumable_session(
        &self,
        token: &str,
        name: &str,
        mime_type: &str,
        total_size: u64,
        app_properties: HashMap<String, String>,
        existing_file_id: Option<&str>,
    ) -> AppResult<String> {
        let (req, meta_json) = if let Some(fid) = existing_file_id {
            let url = format!(
                "{}/upload/drive/v3/files/{fid}?uploadType=resumable",
                self.base_url
            );
            let body = serde_json::json!({
                "name": name,
                "appProperties": app_properties,
            });
            (self.http.patch(url), body)
        } else {
            let url = format!(
                "{}/upload/drive/v3/files?uploadType=resumable",
                self.base_url
            );
            let body = serde_json::json!({
                "name": name,
                "parents": ["appDataFolder"],
                "appProperties": app_properties,
            });
            (self.http.post(url), body)
        };

        let resp = req
            .bearer_auth(token)
            .header("X-Upload-Content-Type", mime_type)
            .header("X-Upload-Content-Length", total_size.to_string())
            .json(&meta_json)
            .send()
            .await
            .map_err(|e| AppError::Network(format!("Khởi tạo phiên resumable Drive lỗi: {e}")))?;

        let status = resp.status();
        if !status.is_success() {
            let text = resp.text().await.unwrap_or_default();
            return Err(drive_api_error("Khởi tạo resumable upload", status, &text));
        }

        resp.headers()
            .get("location")
            .and_then(|v| v.to_str().ok())
            .map(|s| s.to_string())
            .ok_or_else(|| {
                AppError::Network("Google Drive không trả về header Location cho resumable upload.".to_string())
            })
    }

    async fn query_resume_status(
        &self,
        token: &str,
        session_uri: &str,
        total_size: u64,
    ) -> AppResult<ResumeStatus> {
        let resp = self
            .http
            .put(session_uri)
            .bearer_auth(token)
            .header("Content-Length", "0")
            .header("Content-Range", format!("bytes */{total_size}"))
            .send()
            .await
            .map_err(|e| AppError::Network(format!("Kiểm tra tiến trình resumable lỗi: {e}")))?;

        let code = resp.status().as_u16();
        if code == 200 || code == 201 {
            let text = resp.text().await.unwrap_or_default();
            if let Ok(created) = serde_json::from_str::<CreatedFileResponse>(&text) {
                return Ok(ResumeStatus::Completed(created.id));
            }
            Ok(ResumeStatus::Unknown)
        } else if code == 308 {
            let acked = parse_range_end(
                resp.headers()
                    .get("range")
                    .and_then(|v| v.to_str().ok()),
            );
            Ok(ResumeStatus::Offset(acked.map(|e| e + 1).unwrap_or(0)))
        } else {
            Ok(ResumeStatus::Unknown)
        }
    }

    pub async fn delete_file(&self, token: &str, file_id: &str) -> AppResult<()> {
        let url = format!("{}/drive/v3/files/{file_id}", self.base_url);
        let resp = self
            .http
            .delete(&url)
            .bearer_auth(token)
            .send()
            .await
            .map_err(|e| AppError::Network(format!("Xoá tệp Drive lỗi: {e}")))?;
        let status = resp.status();
        if status.is_success() || status.as_u16() == 404 {
            Ok(())
        } else {
            let text = resp.text().await.unwrap_or_default();
            Err(drive_api_error("Drive files.delete", status, &text))
        }
    }
}

fn drive_api_error(action: &str, status: reqwest::StatusCode, text: &str) -> AppError {
    if status.as_u16() == 403
        && (text.contains("ACCESS_TOKEN_SCOPE_INSUFFICIENT")
            || text.contains("insufficientPermissions"))
    {
        return AppError::NeedsReauth(
            "Tài khoản Google chưa được cấp quyền truy cập Google Drive (drive.appdata). Vui lòng bấm \"Đăng nhập lại\" và tick chọn ô quyền Google Drive trên màn hình xác nhận của Google."
                .to_string(),
        );
    }
    AppError::Network(format!("{action} thất bại ({status}): {text}"))
}

impl Default for DriveClient {
    fn default() -> Self {
        Self::new()
    }
}

fn parse_range_end(range_hdr: Option<&str>) -> Option<u64> {
    let raw = range_hdr?.trim().strip_prefix("bytes=")?;
    let (_, end_s) = raw.split_once('-')?;
    end_s.trim().parse::<u64>().ok()
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct AboutResponse {
    storage_quota: Option<RawStorageQuota>,
}

#[derive(Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
struct RawStorageQuota {
    limit: Option<String>,
    usage: Option<String>,
    usage_in_drive: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct FileListResponse {
    next_page_token: Option<String>,
    files: Option<Vec<RawDriveFile>>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct RawDriveFile {
    id: String,
    name: String,
    size: Option<String>,
    app_properties: Option<HashMap<String, String>>,
}

enum ResumeStatus {
    Offset(u64),
    Completed(String),
    Unknown,
}

#[derive(Debug, Deserialize)]
struct CreatedFileResponse {
    id: String,
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::HashMap;
    use std::sync::{Arc, Mutex};
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    use tokio::net::TcpListener;

    async fn read_http_request(
        sock: &mut tokio::net::TcpStream,
    ) -> (String, HashMap<String, String>, Vec<u8>) {
        let mut buf = Vec::new();
        let mut tmp = [0u8; 8192];
        let header_end;
        loop {
            let n = sock.read(&mut tmp).await.unwrap();
            assert!(n > 0);
            buf.extend_from_slice(&tmp[..n]);
            if let Some(pos) = buf.windows(4).position(|w| w == b"\r\n\r\n") {
                header_end = pos + 4;
                break;
            }
        }
        let header_str = String::from_utf8_lossy(&buf[..header_end]).to_string();
        let mut lines = header_str.lines();
        let request_line = lines.next().unwrap().to_string();
        let mut headers = HashMap::new();
        for line in lines {
            if let Some((k, v)) = line.split_once(':') {
                headers.insert(k.trim().to_ascii_lowercase(), v.trim().to_string());
            }
        }
        let content_len: usize = headers
            .get("content-length")
            .and_then(|v| v.parse().ok())
            .unwrap_or(0);
        while buf.len() < header_end + content_len {
            let n = sock.read(&mut tmp).await.unwrap();
            if n == 0 {
                break;
            }
            buf.extend_from_slice(&tmp[..n]);
        }
        let body = buf[header_end..header_end + content_len].to_vec();
        (request_line, headers, body)
    }

    #[tokio::test]
    async fn list_app_data_files_follows_pagination() {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();

        let server = tokio::spawn(async move {
            for i in 0..2 {
                let (mut sock, _) = listener.accept().await.unwrap();
                let (req_line, _, _) = read_http_request(&mut sock).await;
                let body = if i == 0 {
                    assert!(!req_line.contains("pageToken="));
                    r#"{"nextPageToken":"p2","files":[{"id":"f1","name":"blob-aaa","size":"123","appProperties":{"kind":"blob","sha256":"aaa"}}]}"#
                } else {
                    assert!(req_line.contains("pageToken=p2"));
                    r#"{"files":[{"id":"f2","name":"manifest.json","size":"55","appProperties":{"kind":"manifest"}}]}"#
                };
                let resp = format!(
                    "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\n\r\n{}",
                    body.len(),
                    body
                );
                sock.write_all(resp.as_bytes()).await.unwrap();
            }
        });

        let client = DriveClient::with_base_url(format!("http://{addr}"));
        let files = client.list_app_data_files("tok").await.unwrap();
        server.await.unwrap();
        assert_eq!(files.len(), 2);
        assert_eq!(files[0].id, "f1");
        assert_eq!(files[0].size, 123);
        assert_eq!(
            files[0].app_properties.get("sha256").map(|s| s.as_str()),
            Some("aaa")
        );
        assert_eq!(files[1].id, "f2");
    }

    #[tokio::test]
    async fn resumable_upload_chunks_and_recovers_from_503_via_308() {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();

        let tmp =
            std::env::temp_dir().join(format!("esach_resumable_{}.bin", uuid::Uuid::new_v4()));
        let total_len = 600 * 1024usize;
        let payload: Vec<u8> = (0..total_len).map(|i| (i % 251) as u8).collect();
        std::fs::write(&tmp, &payload).unwrap();

        let received = Arc::new(Mutex::new(Vec::<u8>::new()));
        let received_srv = received.clone();

        let server = tokio::spawn(async move {
            let mut failed_chunk2_once = false;
            loop {
                let (mut sock, _) = listener.accept().await.unwrap();
                let (req_line, headers, body) = read_http_request(&mut sock).await;
                if req_line.starts_with("POST /upload/drive/v3/files") {
                    let loc = format!("http://{addr}/upload/session/1");
                    let resp = format!(
                        "HTTP/1.1 200 OK\r\nLocation: {loc}\r\nContent-Length: 0\r\n\r\n"
                    );
                    sock.write_all(resp.as_bytes()).await.unwrap();
                } else if req_line.starts_with("PUT /upload/session/1") {
                    let cr = headers.get("content-range").cloned().unwrap_or_default();
                    if cr.starts_with("bytes */") {
                        let have = received_srv.lock().unwrap().len();
                        let range_hdr = if have > 0 {
                            format!("Range: bytes=0-{}\r\n", have - 1)
                        } else {
                            String::new()
                        };
                        let resp = format!(
                            "HTTP/1.1 308 Resume Incomplete\r\n{range_hdr}Content-Length: 0\r\n\r\n"
                        );
                        sock.write_all(resp.as_bytes()).await.unwrap();
                    } else {
                        let range_part = cr.trim_start_matches("bytes ").split('/').next().unwrap();
                        let (start_s, end_s) = range_part.split_once('-').unwrap();
                        let start: usize = start_s.parse().unwrap();
                        let end: usize = end_s.parse().unwrap();
                        if start == 256 * 1024 && !failed_chunk2_once {
                            failed_chunk2_once = true;
                            let resp =
                                "HTTP/1.1 503 Service Unavailable\r\nContent-Length: 0\r\n\r\n";
                            sock.write_all(resp.as_bytes()).await.unwrap();
                            continue;
                        }
                        {
                            let mut acc = received_srv.lock().unwrap();
                            assert_eq!(acc.len(), start);
                            acc.extend_from_slice(&body);
                        }
                        if end + 1 >= total_len {
                            let ok_body = r#"{"id":"file_123"}"#;
                            let resp = format!(
                                "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\n\r\n{}",
                                ok_body.len(),
                                ok_body
                            );
                            sock.write_all(resp.as_bytes()).await.unwrap();
                            break;
                        } else {
                            let resp = format!(
                                "HTTP/1.1 308 Resume Incomplete\r\nRange: bytes=0-{end}\r\nContent-Length: 0\r\n\r\n"
                            );
                            sock.write_all(resp.as_bytes()).await.unwrap();
                        }
                    }
                }
            }
        });

        let client = DriveClient::with_base_url(format!("http://{addr}"))
            .with_chunk_size(256 * 1024)
            .with_retry_base_delay_ms(10);
        let file_id = client
            .upload_resumable_file(
                "tok",
                &tmp,
                "blob-test",
                "application/octet-stream",
                HashMap::new(),
                None,
                |_, _| {},
            )
            .await
            .unwrap();

        server.await.unwrap();
        assert_eq!(file_id, "file_123");
        assert_eq!(*received.lock().unwrap(), payload);
        let _ = std::fs::remove_file(&tmp);
    }

    #[tokio::test]
    async fn get_quota_parses_storage_quota_fields() {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();

        let server = tokio::spawn(async move {
            let (mut sock, _) = listener.accept().await.unwrap();
            let _ = read_http_request(&mut sock).await;
            let body = r#"{"storageQuota":{"limit":"16106127360","usage":"14000000000","usageInDrive":"13000000000"}}"#;
            let resp = format!(
                "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\n\r\n{}",
                body.len(),
                body
            );
            sock.write_all(resp.as_bytes()).await.unwrap();
        });

        let client = DriveClient::with_base_url(format!("http://{addr}"));
        let quota = client.get_quota("tok", 50_000_000).await.unwrap();
        server.await.unwrap();
        assert_eq!(quota.limit_bytes, Some(16_106_127_360));
        assert_eq!(quota.usage_bytes, 14_000_000_000);
        assert_eq!(quota.northpad_bytes, 50_000_000);
        assert_eq!(quota.warning_level, "warning");
    }

    #[tokio::test]
    async fn resumable_upload_does_not_infinite_loop_on_persistent_503_with_same_offset() {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();

        let tmp =
            std::env::temp_dir().join(format!("esach_loop_{}.bin", uuid::Uuid::new_v4()));
        std::fs::write(&tmp, vec![1u8; 300 * 1024]).unwrap();

        let server = tokio::spawn(async move {
            loop {
                let Ok((mut sock, _)) = listener.accept().await else {
                    break;
                };
                let (req_line, headers, _) = read_http_request(&mut sock).await;
                if req_line.starts_with("POST /upload/drive/v3/files") {
                    let loc = format!("http://{addr}/upload/session/loop");
                    let resp = format!(
                        "HTTP/1.1 200 OK\r\nLocation: {loc}\r\nContent-Length: 0\r\n\r\n"
                    );
                    let _ = sock.write_all(resp.as_bytes()).await;
                } else if headers
                    .get("content-range")
                    .map(|v| v.starts_with("bytes */"))
                    .unwrap_or(false)
                {
                    let resp = "HTTP/1.1 308 Resume Incomplete\r\nContent-Length: 0\r\n\r\n";
                    let _ = sock.write_all(resp.as_bytes()).await;
                } else {
                    let resp = "HTTP/1.1 503 Service Unavailable\r\nContent-Length: 0\r\n\r\n";
                    let _ = sock.write_all(resp.as_bytes()).await;
                }
            }
        });

        let client = DriveClient::with_base_url(format!("http://{addr}"))
            .with_chunk_size(256 * 1024)
            .with_retry_base_delay_ms(5);

        let res = tokio::time::timeout(
            Duration::from_secs(3),
            client.upload_resumable_file(
                "tok",
                &tmp,
                "blob-loop",
                "application/octet-stream",
                HashMap::new(),
                None,
                |_, _| {},
            ),
        )
        .await
        .expect("upload_resumable_file must not infinite-loop");
        assert!(res.is_err());
        server.abort();
        let _ = std::fs::remove_file(&tmp);
    }

    #[tokio::test]
    async fn list_app_data_files_returns_needs_reauth_on_insufficient_scope_403() {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();

        let server = tokio::spawn(async move {
            let (mut sock, _) = listener.accept().await.unwrap();
            let _ = read_http_request(&mut sock).await;
            let body = r#"{"error":{"code":403,"message":"Request had insufficient authentication scopes.","status":"PERMISSION_DENIED","details":[{"reason":"ACCESS_TOKEN_SCOPE_INSUFFICIENT"}]}}"#;
            let resp = format!(
                "HTTP/1.1 403 Forbidden\r\nContent-Type: application/json\r\nContent-Length: {}\r\n\r\n{}",
                body.len(),
                body
            );
            sock.write_all(resp.as_bytes()).await.unwrap();
        });

        let client = DriveClient::with_base_url(format!("http://{addr}"));
        let err = client.list_app_data_files("tok").await.unwrap_err();
        server.await.unwrap();
        assert!(matches!(err, AppError::NeedsReauth(_)));
    }
}
