use std::path::PathBuf;
use std::sync::Arc;

use tauri::State;

use crate::calendar::db::{
    delete_calendar, ensure_default_calendar, get_event, get_settings, list_calendars, list_trash,
    now_unix, purge_trash, restore_event, search_events, set_setting, upsert_calendar,
};
use crate::calendar::ics::{
    commit_ics_import, export_ics, parse_ics, read_ics_file_safe, IcsExportScope, IcsImportOptions,
    IcsImportReport, IcsPreviewResponse, IcsSessionStore,
};
use crate::calendar::models::{
    CalCalendar, CalEvent, CalOccurrence, CalSettingsMap, EventScope, SearchFilter,
    UpsertCalendarInput, UpsertEventInput,
};
use crate::calendar::recurrence::{
    delete_event_with_scope, move_event_with_scope, query_range, upsert_event_with_scope,
};
use crate::calendar::reminders::rebuild_fire_queue;
use crate::checklist_sidecar::ChecklistSidecar;
use crate::db::Database;
use crate::error::{AppError, AppResult};

fn sync_fire_queue_and_sidecar(
    db: &Database,
    sidecar: &Arc<ChecklistSidecar>,
) -> AppResult<usize> {
    let mut conn = db.lock_conn_pub()?;
    let count = rebuild_fire_queue(&mut conn, now_unix())?;
    let has_work = checklist_core::db::has_pending_background_work(&conn).unwrap_or(count > 0);
    drop(conn);
    sidecar.wake_or_spawn(has_work);
    Ok(count)
}

#[tauri::command]
pub fn cal_list_calendars(db: State<'_, Database>) -> AppResult<Vec<CalCalendar>> {
    let conn = db.lock_conn_pub()?;
    ensure_default_calendar(&conn)?;
    list_calendars(&conn)
}

#[tauri::command]
pub fn cal_upsert_calendar(
    db: State<'_, Database>,
    input: UpsertCalendarInput,
) -> AppResult<CalCalendar> {
    let conn = db.lock_conn_pub()?;
    upsert_calendar(&conn, input)
}

#[tauri::command]
pub fn cal_delete_calendar(
    db: State<'_, Database>,
    sidecar: State<'_, Arc<ChecklistSidecar>>,
    id: i64,
) -> AppResult<()> {
    {
        let conn = db.lock_conn_pub()?;
        delete_calendar(&conn, id)?;
    }
    let _ = sync_fire_queue_and_sidecar(&db, &sidecar);
    Ok(())
}

#[tauri::command]
pub fn cal_query_range(
    db: State<'_, Database>,
    from_utc: i64,
    to_utc: i64,
    calendar_ids: Vec<i64>,
) -> AppResult<Vec<CalOccurrence>> {
    let conn = db.lock_conn_pub()?;
    query_range(&conn, from_utc, to_utc, &calendar_ids)
}

#[tauri::command]
pub fn cal_get_event(db: State<'_, Database>, id: i64) -> AppResult<Option<CalEvent>> {
    let conn = db.lock_conn_pub()?;
    get_event(&conn, id)
}

#[tauri::command]
pub fn cal_upsert_event(
    db: State<'_, Database>,
    sidecar: State<'_, Arc<ChecklistSidecar>>,
    input: UpsertEventInput,
    scope: Option<EventScope>,
    occurrence_start: Option<String>,
) -> AppResult<CalEvent> {
    let ev = {
        let conn = db.lock_conn_pub()?;
        upsert_event_with_scope(
            &conn,
            input,
            scope.unwrap_or(EventScope::All),
            occurrence_start.as_deref(),
        )?
    };
    let _ = sync_fire_queue_and_sidecar(&db, &sidecar);
    Ok(ev)
}

#[allow(clippy::too_many_arguments)]
#[tauri::command]
pub fn cal_move_event(
    db: State<'_, Database>,
    sidecar: State<'_, Arc<ChecklistSidecar>>,
    id: i64,
    all_day: bool,
    new_start_utc: Option<i64>,
    new_end_utc: Option<i64>,
    new_start_local: Option<String>,
    new_end_local: Option<String>,
    new_start_date: Option<String>,
    new_end_date: Option<String>,
    scope: Option<EventScope>,
    occurrence_start: Option<String>,
) -> AppResult<CalEvent> {
    let ev = {
        let conn = db.lock_conn_pub()?;
        move_event_with_scope(
            &conn,
            id,
            all_day,
            new_start_utc,
            new_end_utc,
            new_start_local,
            new_end_local,
            new_start_date,
            new_end_date,
            scope.unwrap_or(EventScope::All),
            occurrence_start.as_deref(),
        )?
    };
    let _ = sync_fire_queue_and_sidecar(&db, &sidecar);
    Ok(ev)
}

#[tauri::command]
pub fn cal_delete_event(
    db: State<'_, Database>,
    sidecar: State<'_, Arc<ChecklistSidecar>>,
    id: i64,
    scope: Option<EventScope>,
    occurrence_start: Option<String>,
) -> AppResult<()> {
    {
        let conn = db.lock_conn_pub()?;
        delete_event_with_scope(
            &conn,
            id,
            scope.unwrap_or(EventScope::All),
            occurrence_start.as_deref(),
        )?;
    }
    let _ = sync_fire_queue_and_sidecar(&db, &sidecar);
    Ok(())
}

#[tauri::command]
pub fn cal_search(
    db: State<'_, Database>,
    query: String,
    filter: Option<SearchFilter>,
) -> AppResult<Vec<CalEvent>> {
    let conn = db.lock_conn_pub()?;
    search_events(&conn, &query, &filter.unwrap_or_default())
}

#[tauri::command]
pub fn cal_import_preview(
    sessions: State<'_, IcsSessionStore>,
    path: Option<String>,
    raw_content: Option<String>,
) -> AppResult<IcsPreviewResponse> {
    let content = if let Some(raw) = raw_content {
        raw
    } else if let Some(p) = path {
        read_ics_file_safe(&PathBuf::from(p))?
    } else {
        return Err(AppError::InvalidInput(
            "Thiếu đường dẫn hoặc nội dung tệp .ics".into(),
        ));
    };

    let (calendar_name, events, errors) = parse_ics(&content);
    let total_events = events.len();
    let session_id = sessions.store(events.clone());

    Ok(IcsPreviewResponse {
        session_id,
        calendar_name,
        total_events,
        events,
        errors,
    })
}

#[tauri::command]
pub fn cal_import_commit(
    db: State<'_, Database>,
    sidecar: State<'_, Arc<ChecklistSidecar>>,
    sessions: State<'_, IcsSessionStore>,
    options: IcsImportOptions,
) -> AppResult<IcsImportReport> {
    let events = sessions
        .take(&options.session_id)
        .ok_or_else(|| AppError::NotFound("Phiên nhập .ics đã hết hạn, vui lòng chọn lại tệp".into()))?;

    let report = {
        let mut conn = db.lock_conn_pub()?;
        commit_ics_import(&mut conn, &events, &options)?
    };
    let _ = sync_fire_queue_and_sidecar(&db, &sidecar);
    Ok(report)
}

#[tauri::command]
pub fn cal_export_ics(
    db: State<'_, Database>,
    scope: IcsExportScope,
    path: String,
) -> AppResult<String> {
    let content = {
        let conn = db.lock_conn_pub()?;
        export_ics(&conn, &scope)?
    };
    std::fs::write(&path, content.as_bytes())?;
    Ok(path)
}

#[tauri::command]
pub fn cal_get_settings(db: State<'_, Database>) -> AppResult<CalSettingsMap> {
    let conn = db.lock_conn_pub()?;
    get_settings(&conn)
}

#[tauri::command]
pub fn cal_set_setting(
    db: State<'_, Database>,
    key: String,
    value: String,
) -> AppResult<()> {
    let conn = db.lock_conn_pub()?;
    set_setting(&conn, &key, &value)
}

#[tauri::command]
pub fn cal_trash_list(db: State<'_, Database>) -> AppResult<Vec<CalEvent>> {
    let conn = db.lock_conn_pub()?;
    list_trash(&conn)
}

#[tauri::command]
pub fn cal_trash_restore(
    db: State<'_, Database>,
    sidecar: State<'_, Arc<ChecklistSidecar>>,
    id: i64,
) -> AppResult<CalEvent> {
    let ev = {
        let conn = db.lock_conn_pub()?;
        restore_event(&conn, id)?
    };
    let _ = sync_fire_queue_and_sidecar(&db, &sidecar);
    Ok(ev)
}

#[tauri::command]
pub fn cal_trash_purge(
    db: State<'_, Database>,
    older_than_days: Option<i64>,
) -> AppResult<usize> {
    let conn = db.lock_conn_pub()?;
    purge_trash(&conn, older_than_days)
}

#[tauri::command]
pub fn cal_rebuild_fire_queue(
    db: State<'_, Database>,
    sidecar: State<'_, Arc<ChecklistSidecar>>,
) -> AppResult<usize> {
    sync_fire_queue_and_sidecar(&db, &sidecar)
}
