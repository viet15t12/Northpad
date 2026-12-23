//! Provider-agnostic Tauri command for translating selected text.

use std::sync::Arc;

use tauri::State;

use crate::error::AppResult;
use crate::translate::{TranslateRequest, TranslateResult, TranslationRegistry};

#[tauri::command]
pub async fn translate_text(
    registry: State<'_, Arc<TranslationRegistry>>,
    text: String,
    target_lang: String,
    source_lang: Option<String>,
    provider: Option<String>,
) -> AppResult<TranslateResult> {
    registry
        .translate(
            TranslateRequest {
                text,
                source_lang,
                target_lang,
            },
            provider.as_deref(),
        )
        .await
}
