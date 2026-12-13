pub mod backup;
pub mod checklist_sidecar;
pub mod commands;
pub mod db;
pub mod epub;
pub mod error;
pub mod pdf;
pub mod sync;

use std::sync::Arc;

use tauri::Manager;

use crate::checklist_sidecar::ChecklistSidecar;
use crate::db::Database;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .register_asynchronous_uri_scheme_protocol(pdf::protocol::SCHEME, pdf::protocol::handler)
        .setup(|app| {
            let app_data_dir = app
                .path()
                .app_data_dir()
                .map_err(|e| std::io::Error::new(std::io::ErrorKind::Other, e.to_string()))?;
            std::fs::create_dir_all(&app_data_dir)?;
            let db_path = app_data_dir.join("esach.sqlite");
            let database = Database::open(&db_path)?;
            let has_bg_work = database
                .lock_conn_pub()
                .ok()
                .and_then(|c| checklist_core::db::has_pending_background_work(&c).ok())
                .unwrap_or(false);
            app.manage(database);

            let sidecar = Arc::new(ChecklistSidecar::new(db_path.clone(), &app_data_dir));
            if has_bg_work {
                sidecar.wake_or_spawn(true);
            }
            sidecar.clone().start_event_bridge(app.handle().clone());
            app.manage(sidecar);

            let pdf_state = pdf::PdfState::init(&db_path, &app_data_dir)
                .map_err(|e| std::io::Error::new(std::io::ErrorKind::Other, e))?;
            pdf::vault::cleanup_tmp(&pdf_state.vault_dir);
            pdf::vault::cleanup_tmp(&pdf_state.thumbs_dir);
            app.manage(pdf_state);
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::get_app_info,
            commands::get_settings,
            commands::set_setting,
            commands::get_color_labels,
            commands::update_color_label,
            commands::list_highlights,
            commands::create_highlight,
            commands::update_highlight,
            commands::delete_highlight,
            commands::list_notes,
            commands::create_note,
            commands::update_note,
            commands::delete_note,
            commands::list_tags,
            commands::set_item_tags,
            commands::export_notes,
            commands::export_backup,
            commands::import_backup,
            commands::list_books,
            commands::list_categories,
            commands::create_category,
            commands::update_category,
            commands::delete_category,
            commands::set_book_categories,
            commands::get_book,
            commands::import_books,
            commands::delete_book,
            commands::update_book_status,
            commands::mark_book_opened,
            commands::get_progress,
            commands::save_progress,
            commands::read_book_file,
            commands::pdf::pdf_import_files,
            commands::pdf::pdf_list_documents,
            commands::pdf::pdf_get_document,
            commands::pdf::pdf_save_progress,
            commands::pdf::pdf_rename_document,
            commands::pdf::pdf_move_document,
            commands::pdf::pdf_toggle_favorite,
            commands::pdf::pdf_delete_document,
            commands::pdf::pdf_relink_document,
            commands::pdf::pdf_save_thumbnail,
            commands::pdf::pdf_list_folders,
            commands::pdf::pdf_create_folder,
            commands::pdf::pdf_rename_folder,
            commands::pdf::pdf_move_folder,
            commands::pdf::pdf_delete_folder,
            commands::pdf::pdf_list_annotations,
            commands::pdf::pdf_create_annotation,
            commands::pdf::pdf_update_annotation,
            commands::pdf::pdf_delete_annotation,
            commands::pdf::pdf_list_bookmarks,
            commands::pdf::pdf_create_bookmark,
            commands::pdf::pdf_update_bookmark,
            commands::pdf::pdf_delete_bookmark,
            commands::pdf::pdf_apply_page_ops,
            commands::pdf::pdf_split_document,
            commands::pdf::pdf_write_exported_file,
            commands::pdf::pdf_read_raw_file,
            commands::pdf::pdf_export_backup,
            commands::pdf::pdf_import_backup,
            commands::checklist::cl_get_summary,
            commands::checklist::cl_get_tab,
            commands::checklist::cl_add_task,
            commands::checklist::cl_update_task,
            commands::checklist::cl_set_done,
            commands::checklist::cl_delete_task,
            commands::checklist::cl_move_task,
            commands::checklist::cl_get_settings,
            commands::checklist::cl_set_settings,
            commands::checklist::cl_get_pending_rollover,
            commands::checklist::cl_resolve_rollover,
            commands::checklist::cl_set_reminder,
            commands::checklist::cl_snooze,
            commands::checklist::cl_get_daemon_status,
            commands::checklist::cl_pause_reminders,
        ])
        .run(tauri::generate_context!())
        .expect("error while running E-Sách Tauri application");
}
