use tauri::State;

use crate::db::models::{Category, CreateCategoryInput, UpdateCategoryInput};
use crate::db::Database;
use crate::error::AppResult;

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
pub fn add_books_to_category(
    db: State<'_, Database>,
    book_ids: Vec<String>,
    category_id: String,
) -> AppResult<()> {
    db.add_books_to_category(&book_ids, &category_id)
}

#[tauri::command]
pub fn remove_books_from_all_categories(
    db: State<'_, Database>,
    book_ids: Vec<String>,
) -> AppResult<()> {
    db.remove_books_from_all_categories(&book_ids)
}
