pub mod books;
pub mod calendar;
pub mod categories;
pub mod checklist;
pub mod gdrive;
pub mod markdown;
pub mod markdown_git_remote;
pub mod markdown_repo_fs;
pub mod pdf;
pub mod translate;

use tauri::{AppHandle, Manager, State};

use crate::backup::{self, BackupExportResult, BackupImportResult};
use crate::db::models::{
    AppInfo, ColorLabel, CreateHighlightInput, CreateNoteInput, Highlight, Note, SettingEntry, Tag,
    UpdateHighlightInput, UpdateNoteInput,
};
use crate::db::Database;
use crate::error::{AppError, AppResult};

#[tauri::command]
pub fn get_app_info(db: State<'_, Database>) -> AppResult<AppInfo> {
    Ok(AppInfo {
        app_name: "Northpad".to_string(),
        version: env!("CARGO_PKG_VERSION").to_string(),
        device_id: db.get_device_id()?,
        schema_version: db.get_schema_version()?,
        db_path: db.path_string(),
    })
}

#[tauri::command]
pub fn get_settings(db: State<'_, Database>) -> AppResult<Vec<SettingEntry>> {
    db.get_settings()
}

#[tauri::command]
pub fn set_setting(
    db: State<'_, Database>,
    key: String,
    value: String,
) -> AppResult<SettingEntry> {
    db.set_setting(&key, &value)
}

#[tauri::command]
pub fn get_color_labels(db: State<'_, Database>) -> AppResult<Vec<ColorLabel>> {
    db.get_color_labels()
}

#[tauri::command]
pub fn update_color_label(
    db: State<'_, Database>,
    color: String,
    label: String,
    hex: Option<String>,
) -> AppResult<ColorLabel> {
    db.update_color_label(&color, &label, hex.as_deref())
}

#[tauri::command]
pub fn list_highlights(
    db: State<'_, Database>,
    book_id: Option<String>,
) -> AppResult<Vec<Highlight>> {
    db.list_highlights(book_id.as_deref())
}

#[tauri::command]
pub fn create_highlight(
    db: State<'_, Database>,
    input: CreateHighlightInput,
) -> AppResult<Highlight> {
    db.create_highlight(input)
}

#[tauri::command]
pub fn update_highlight(
    db: State<'_, Database>,
    input: UpdateHighlightInput,
) -> AppResult<Highlight> {
    db.update_highlight(input)
}

#[tauri::command]
pub fn delete_highlight(db: State<'_, Database>, id: String) -> AppResult<()> {
    db.delete_highlight(&id)
}

#[tauri::command]
pub fn list_notes(db: State<'_, Database>, book_id: Option<String>) -> AppResult<Vec<Note>> {
    db.list_notes(book_id.as_deref())
}

#[tauri::command]
pub fn create_note(db: State<'_, Database>, input: CreateNoteInput) -> AppResult<Note> {
    db.create_note(input)
}

#[tauri::command]
pub fn update_note(db: State<'_, Database>, input: UpdateNoteInput) -> AppResult<Note> {
    db.update_note(input)
}

#[tauri::command]
pub fn delete_note(db: State<'_, Database>, id: String) -> AppResult<()> {
    db.delete_note(&id)
}

#[tauri::command]
pub fn list_tags(db: State<'_, Database>) -> AppResult<Vec<Tag>> {
    db.list_tags()
}

#[tauri::command]
pub fn set_item_tags(
    db: State<'_, Database>,
    item_id: String,
    item_type: String,
    tags: Vec<String>,
) -> AppResult<Vec<String>> {
    db.set_item_tags(&item_id, &item_type, &tags)
}

#[tauri::command]
pub fn export_notes(
    db: State<'_, Database>,
    book_id: Option<String>,
    format: String,
    output_path: String,
) -> AppResult<String> {
    let content = db.export_notes_content(book_id.as_deref(), &format)?;
    std::fs::write(&output_path, &content)?;
    Ok(output_path)
}

#[tauri::command]
pub fn export_backup(
    db: State<'_, Database>,
    output_path: String,
    include_epubs: bool,
) -> AppResult<BackupExportResult> {
    backup::export_backup_zip(&db, std::path::Path::new(&output_path), include_epubs)
}

#[tauri::command]
pub fn import_backup(
    app: AppHandle,
    db: State<'_, Database>,
    input_path: String,
) -> AppResult<BackupImportResult> {
    let app_data_dir = app
        .path()
        .app_data_dir()
        .map_err(|e| AppError::Io(std::io::Error::new(std::io::ErrorKind::Other, e.to_string())))?;
    backup::import_backup_zip(&db, std::path::Path::new(&input_path), &app_data_dir)
}
