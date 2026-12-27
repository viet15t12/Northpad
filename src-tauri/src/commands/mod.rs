pub mod calendar;
pub mod checklist;
pub mod gdrive;
pub mod markdown;
pub mod markdown_git_remote;
pub mod markdown_repo_fs;
pub mod pdf;
pub mod translate;

use std::path::PathBuf;

use tauri::{AppHandle, Manager, State};

use crate::backup::{self, BackupExportResult, BackupImportResult};
use crate::db::models::{
    AppInfo, Book, Category, ColorLabel, CreateCategoryInput, CreateHighlightInput,
    CreateNoteInput, Highlight, ImportResult, Note, ReadingProgress, SettingEntry, Tag,
    UpdateCategoryInput, UpdateHighlightInput, UpdateNoteInput,
};
use crate::db::{Database, NewBook};
use crate::epub;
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

#[tauri::command]
pub fn list_books(db: State<'_, Database>) -> AppResult<Vec<Book>> {
    db.list_books()
}

#[tauri::command]
pub fn list_categories(db: State<'_, Database>) -> AppResult<Vec<Category>> {
    db.list_categories()
}

#[tauri::command]
pub fn create_category(
    db: State<'_, Database>,
    input: CreateCategoryInput,
) -> AppResult<Category> {
    db.create_category(input)
}

#[tauri::command]
pub fn update_category(
    db: State<'_, Database>,
    input: UpdateCategoryInput,
) -> AppResult<Category> {
    db.update_category(input)
}

#[tauri::command]
pub fn delete_category(db: State<'_, Database>, id: String) -> AppResult<()> {
    db.delete_category(&id)
}

#[tauri::command]
pub fn set_book_categories(
    db: State<'_, Database>,
    book_id: String,
    category_ids: Vec<String>,
) -> AppResult<Vec<String>> {
    db.set_book_categories(&book_id, &category_ids)
}

#[tauri::command]
pub fn get_book(db: State<'_, Database>, book_id: String) -> AppResult<Book> {
    db.get_book(&book_id)
}

#[tauri::command]
pub fn import_books(
    app: AppHandle,
    db: State<'_, Database>,
    paths: Vec<String>,
) -> AppResult<ImportResult> {
    let app_data_dir = app
        .path()
        .app_data_dir()
        .map_err(|e| AppError::Io(std::io::Error::new(std::io::ErrorKind::Other, e.to_string())))?;
    let books_dir = app_data_dir.join("books");
    let covers_dir = app_data_dir.join("covers");
    std::fs::create_dir_all(&books_dir)?;
    std::fs::create_dir_all(&covers_dir)?;

    let input_paths: Vec<PathBuf> = paths.into_iter().map(PathBuf::from).collect();
    let epub_files = epub::collect_epub_files(&input_paths);

    let mut added = Vec::new();
    let mut skipped = 0usize;
    let mut errors = Vec::new();

    for src_path in epub_files {
        let hash = match epub::compute_sha256(&src_path) {
            Ok(h) => h,
            Err(e) => {
                errors.push(format!("{}: {e}", src_path.display()));
                continue;
            }
        };

        if db.book_exists_by_hash(&hash)? {
            skipped += 1;
            continue;
        }

        let meta = match epub::parse_epub(&src_path) {
            Ok(m) => m,
            Err(e) => {
                errors.push(format!("{}: {e}", src_path.display()));
                continue;
            }
        };

        let dest_book = books_dir.join(format!("{hash}.epub"));
        if let Err(e) = std::fs::copy(&src_path, &dest_book) {
            errors.push(format!("{}: {e}", src_path.display()));
            continue;
        }

        let cover_path = if let (Some(bytes), Some(ext)) = (meta.cover_bytes, meta.cover_ext) {
            let dest_cover = covers_dir.join(format!("{hash}.{ext}"));
            match std::fs::write(&dest_cover, bytes) {
                Ok(_) => Some(dest_cover.to_string_lossy().to_string()),
                Err(_) => None,
            }
        } else {
            None
        };

        match db.insert_book(NewBook {
            hash,
            title: meta.title,
            author: meta.author,
            language: meta.language,
            cover_path,
            file_path: dest_book.to_string_lossy().to_string(),
        }) {
            Ok(book) => added.push(book),
            Err(e) => errors.push(format!("{}: {e}", src_path.display())),
        }
    }

    Ok(ImportResult {
        added,
        skipped,
        errors,
    })
}

#[tauri::command]
pub fn delete_book(
    db: State<'_, Database>,
    book_id: String,
    delete_file: Option<bool>,
) -> AppResult<()> {
    let remove_from_disk = delete_file.unwrap_or(false);
    let book = db.delete_book(&book_id)?;
    if remove_from_disk {
        if let Some(file_path) = book.file_path {
            if let Err(e) = std::fs::remove_file(&file_path) {
                if e.kind() != std::io::ErrorKind::NotFound {
                    return Err(AppError::Io(e));
                }
            }
        }
    }
    if let Some(cover_path) = book.cover_path {
        let _ = std::fs::remove_file(cover_path);
    }
    Ok(())
}

#[tauri::command]
pub fn update_book_status(
    db: State<'_, Database>,
    book_id: String,
    status: String,
) -> AppResult<()> {
    db.update_book_status(&book_id, &status)
}

#[tauri::command]
pub fn mark_book_opened(db: State<'_, Database>, book_id: String) -> AppResult<()> {
    db.mark_book_opened(&book_id)
}

#[tauri::command]
pub fn get_progress(db: State<'_, Database>, book_id: String) -> AppResult<Option<ReadingProgress>> {
    db.get_progress(&book_id)
}

#[tauri::command]
pub fn save_progress(
    db: State<'_, Database>,
    book_id: String,
    cfi: Option<String>,
    percent: f64,
) -> AppResult<ReadingProgress> {
    db.save_progress(&book_id, cfi.as_deref(), percent)
}

#[tauri::command]
pub fn read_book_file(db: State<'_, Database>, book_id: String) -> AppResult<tauri::ipc::Response> {
    let book = db.get_book(&book_id)?;
    let path = book
        .file_path
        .ok_or_else(|| AppError::NotFound("Book file path missing".into()))?;
    let bytes = std::fs::read(&path)?;
    Ok(tauri::ipc::Response::new(bytes))
}
