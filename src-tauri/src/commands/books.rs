use std::path::PathBuf;

use tauri::{AppHandle, Manager, State};

use crate::db::models::{Book, ImportResult, ReadingProgress};
use crate::db::{Database, NewBook};
use crate::epub;
use crate::error::{AppError, AppResult};

#[tauri::command]
pub fn list_books(db: State<'_, Database>) -> AppResult<Vec<Book>> {
    db.list_books()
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
pub fn set_book_favorite(
    db: State<'_, Database>,
    book_ids: Vec<String>,
    is_favorite: bool,
) -> AppResult<()> {
    db.set_book_favorite(&book_ids, is_favorite)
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
