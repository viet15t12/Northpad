pub mod backup;
pub mod calendar;
pub mod checklist_sidecar;
pub mod commands;
pub mod db;
pub mod epub;
pub mod error;
pub mod markdown;
pub mod pdf;
pub mod sync;

use std::sync::{Arc, Mutex};

use tauri::{Manager, WindowEvent};

use crate::checklist_sidecar::ChecklistSidecar;
use crate::db::Database;

#[derive(Debug, Clone, Default, serde::Serialize)]
pub struct ChecklistLaunchIntent {
    pub open_checklist: bool,
    pub task_id: Option<i64>,
}

pub struct LaunchIntentState(pub Mutex<Option<ChecklistLaunchIntent>>);

fn parse_launch_intent() -> Option<ChecklistLaunchIntent> {
    let args: Vec<String> = std::env::args().collect();
    let open = args.iter().any(|a| a == "--open-checklist");
    if !open {
        return None;
    }
    let task_id = args
        .windows(2)
        .find(|w| w[0] == "--task")
        .and_then(|w| w[1].parse::<i64>().ok());
    Some(ChecklistLaunchIntent {
        open_checklist: true,
        task_id,
    })
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .register_asynchronous_uri_scheme_protocol(pdf::protocol::SCHEME, pdf::protocol::handler)
        .register_asynchronous_uri_scheme_protocol(
            markdown::protocol::SCHEME,
            markdown::protocol::handler,
        )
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
            app.manage(LaunchIntentState(Mutex::new(parse_launch_intent())));

            let pdf_state = pdf::PdfState::init(&db_path, &app_data_dir)
                .map_err(|e| std::io::Error::new(std::io::ErrorKind::Other, e))?;
            pdf::vault::cleanup_tmp(&pdf_state.vault_dir);
            pdf::vault::cleanup_tmp(&pdf_state.thumbs_dir);
            app.manage(pdf_state);

            let md_state = markdown::MarkdownState::init(&db_path, &app_data_dir)
                .map_err(|e| std::io::Error::new(std::io::ErrorKind::Other, e))?;
            markdown::vault::cleanup_tmp(&md_state.vault_dir);
            markdown::vault::cleanup_tmp(&md_state.assets_dir);
            app.manage(md_state);
            Ok(())
        })
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { .. } = event {
                let app = window.app_handle();
                if let Some(md) = app.try_state::<markdown::MarkdownState>() {
                    if let Ok(mut srv) = md.preview_server.lock() {
                        srv.shutdown_all();
                    }
                }
                if let (Some(db), Some(sidecar)) = (
                    app.try_state::<Database>(),
                    app.try_state::<Arc<ChecklistSidecar>>(),
                ) {
                    let (on_close, has_work) = db
                        .lock_conn_pub()
                        .ok()
                        .map(|conn| {
                            let mode = checklist_core::db::get_setting(&conn, "on_close")
                                .ok()
                                .flatten()
                                .unwrap_or_else(|| "tray".to_string());
                            let work = checklist_core::db::has_pending_background_work(&conn)
                                .unwrap_or(false);
                            (mode, work)
                        })
                        .unwrap_or_else(|| ("tray".to_string(), false));

                    // Spec 6.4: only keep sidecar running when on_close='tray' AND there is pending work
                    if on_close == "tray" && has_work {
                        sidecar.wake_or_spawn(true);
                    } else {
                        sidecar.quit();
                    }
                }
            }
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
            commands::pdf::pdf_copy_file_path,
            commands::pdf::pdf_copy_file,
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
            commands::checklist::cl_take_launch_intent,
            commands::checklist::cl_get_history,
            commands::checklist::cl_restore_task,
            commands::checklist::cl_purge_history,
            commands::markdown::md_list_workspace,
            commands::markdown::md_create_folder,
            commands::markdown::md_rename_folder,
            commands::markdown::md_move_folder,
            commands::markdown::md_delete_folder,
            commands::markdown::md_create_doc,
            commands::markdown::md_import_docs,
            commands::markdown::md_rename_doc,
            commands::markdown::md_move_doc,
            commands::markdown::md_delete_doc,
            commands::markdown::md_relink_doc,
            commands::markdown::md_toggle_favorite,
            commands::markdown::md_save_pasted_image,
            commands::markdown::md_start_repo_watchers,
            commands::markdown::md_add_repo,
            commands::markdown::md_create_new_repo,
            commands::markdown::md_remove_repo,
            commands::markdown::md_set_repo_show_all,
            commands::markdown::md_set_repo_expanded,
            commands::markdown::md_list_repo_tree,
            commands::markdown::md_repo_create_file,
            commands::markdown::md_repo_create_dir,
            commands::markdown::md_repo_rename_entry,
            commands::markdown::md_repo_delete_entry,
            commands::markdown::md_search_in_repo,
            commands::markdown::md_scan_knowledge_index,
            commands::markdown::md_search_standalone,
            commands::markdown::md_image_info,
            commands::markdown::md_git_info,
            commands::markdown::md_git_diff,
            commands::markdown::md_git_stage,
            commands::markdown::md_git_unstage,
            commands::markdown::md_git_discard,
            commands::markdown::md_git_commit,
            commands::markdown::md_git_undo_last_commit,
            commands::markdown::md_git_fetch,
            commands::markdown::md_git_pull,
            commands::markdown::md_git_push,
            commands::markdown::md_git_branches,
            commands::markdown::md_git_checkout,
            commands::markdown::md_git_create_branch,
            commands::markdown::md_git_log,
            commands::markdown::md_git_show_file_at,
            commands::markdown::md_git_init,
            commands::markdown::md_git_stash,
            commands::markdown::md_git_stash_list,
            commands::markdown::md_git_stash_pop,
            commands::markdown::md_git_stash_drop,
            commands::markdown::md_git_remote_get,
            commands::markdown::md_git_remote_set,
            commands::markdown::md_git_config_user_get,
            commands::markdown::md_git_config_user_set,
            commands::markdown::md_git_resolve_conflict,
            commands::markdown::md_git_abort_operation,
            commands::markdown::md_browser_preview_start,
            commands::markdown::md_browser_preview_push,
            commands::markdown::md_browser_preview_stop,
            commands::markdown::md_read_file,
            commands::markdown::md_write_file,
            commands::markdown::md_get_file_pref,
            commands::markdown::md_set_file_autosave,
            commands::markdown::md_load_open_tabs,
            commands::markdown::md_save_open_tabs,
            commands::markdown::md_get_settings,
            commands::markdown::md_set_setting,
            commands::markdown::md_list_snippets,
            commands::markdown::md_upsert_snippet,
            commands::markdown::md_delete_snippet,
            commands::markdown::md_toggle_snippet,
            commands::markdown::md_bump_snippet_use,
            commands::markdown::md_export_snippets,
            commands::markdown::md_import_snippets,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Northpad Tauri application");
}
