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
