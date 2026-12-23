//! Free Google Translate (`translate.googleapis.com/translate_a/single?client=gtx`) provider.

use std::future::Future;
use std::pin::Pin;
use std::time::Duration;

use crate::error::{AppError, AppResult};
use crate::translate::{TranslateRequest, TranslateResult, TranslationProvider};

pub const PROVIDER_ID: &str = "google_free";
const DEFAULT_ENDPOINT: &str = "https://translate.googleapis.com/translate_a/single";

pub struct GoogleFreeProvider {
    http: reqwest::Client,
    endpoint: String,
}

impl GoogleFreeProvider {
    pub fn new() -> Self {
        Self::with_endpoint(DEFAULT_ENDPOINT.to_string())
    }

    pub fn with_endpoint(endpoint: String) -> Self {
        let http = reqwest::Client::builder()
            .connect_timeout(Duration::from_secs(10))
            .timeout(Duration::from_secs(20))
            .user_agent("Mozilla/5.0 (compatible; Northpad/1.6)")
            .build()
            .unwrap_or_else(|_| reqwest::Client::new());
        Self { http, endpoint }
    }
}

impl Default for GoogleFreeProvider {
    fn default() -> Self {
        Self::new()
    }
}

impl TranslationProvider for GoogleFreeProvider {
    fn id(&self) -> &'static str {
        PROVIDER_ID
    }

    fn translate<'a>(
        &'a self,
        req: &'a TranslateRequest,
    ) -> Pin<Box<dyn Future<Output = AppResult<TranslateResult>> + Send + 'a>> {
        Box::pin(async move {
            let sl = req
                .source_lang
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .unwrap_or("auto");

            let mut url = url::Url::parse(&self.endpoint)
                .map_err(|e| AppError::InvalidInput(format!("Endpoint dịch không hợp lệ: {e}")))?;
            url.query_pairs_mut()
                .append_pair("client", "gtx")
                .append_pair("sl", sl)
                .append_pair("tl", &req.target_lang)
                .append_pair("dt", "t");

            let resp = self
                .http
                .post(url)
                .form(&[("q", req.text.as_str())])
                .send()
                .await
                .map_err(|e| {
                    AppError::Network(format!("Không thể kết nối dịch vụ dịch Google: {e}"))
                })?;

            let status = resp.status();
            let body = resp
                .text()
                .await
                .map_err(|e| AppError::Network(format!("Đọc kết quả dịch lỗi: {e}")))?;

            if !status.is_success() {
                return Err(AppError::Network(format!(
                    "Dịch vụ dịch trả về lỗi ({status}). Vui lòng thử lại sau."
                )));
            }

            let parsed: serde_json::Value = serde_json::from_str(&body)
                .map_err(|e| AppError::Network(format!("Phản hồi dịch không hợp lệ: {e}")))?;

            let segments = parsed
                .get(0)
                .and_then(|v| v.as_array())
                .ok_or_else(|| AppError::Network("Phản hồi dịch thiếu nội dung bản dịch.".into()))?;

            let mut translated = String::new();
            for seg in segments {
                if let Some(piece) = seg.get(0).and_then(|v| v.as_str()) {
                    translated.push_str(piece);
                }
            }

            if translated.trim().is_empty() {
                return Err(AppError::Network("Không nhận được bản dịch từ máy chủ.".into()));
            }

            let detected_source_lang = parsed
                .get(2)
                .and_then(|v| v.as_str())
                .map(|s| s.to_string())
                .filter(|s| !s.is_empty());

            Ok(TranslateResult {
                translated_text: translated,
                detected_source_lang,
                target_lang: req.target_lang.clone(),
                provider: PROVIDER_ID.to_string(),
            })
        })
    }
}
