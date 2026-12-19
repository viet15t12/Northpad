use std::path::PathBuf;
use std::sync::Arc;

use tauri::State;

use crate::calendar::csv_io::{
    export_csv, import_csv, preview_csv, CsvColumnMap, CsvPreviewResponse,
};
use crate::calendar::db::{
    delete_calendar, ensure_default_calendar, get_event, get_settings, list_calendars, list_trash,
    now_unix, purge_trash, restore_event, search_events, set_setting, upsert_calendar,
};
use crate::calendar::ics::{
    commit_ics_import, export_ics, parse_ics, read_ics_file_safe, IcsExportScope, IcsImportOptions,
    IcsImportReport, IcsPreviewResponse, IcsSessionStore,
};
use crate::calendar::lunar::{ensure_vn_holidays_calendar, solar_to_lunar, LunarDate};
use crate::calendar::models::{
    CalCalendar, CalEvent, CalOccurrence, CalSettingsMap, EventScope, SearchFilter,
    UpsertCalendarInput, UpsertEventInput,
};
use crate::calendar::recurrence::{
    delete_event_with_scope, move_event_with_scope, query_range, upsert_event_with_scope,
};
use crate::calendar::reminders::rebuild_fire_queue;
use crate::calendar::shifts::{
    compute_shift_stats, delete_shift_template, generate_shifts, list_shift_templates,
    shift_stats_to_csv, upsert_shift_template, GenerateShiftsInput, ShiftStatsReport,
    ShiftTemplate, UpsertShiftTemplateInput,
};
use crate::calendar::stage2::{
    add_link, check_conflicts, delete_tag, find_free_slots, list_checklist_tasks_for_calendar,
    list_event_tags, list_links, list_tags, query_year_density, remove_link,
    schedule_checklist_task, set_event_tags, toggle_checklist_task_done, upsert_tag, CalLink,
    CalTag, CalendarChecklistTask, FreeSlot,
};
use crate::calendar::study::{
    delete_course, delete_term, ensure_default_period_map, generate_course_sessions, list_courses,
    list_terms, save_period_map, upsert_course, upsert_term, CalCourse, CalTerm,
    CourseSessionInput, PeriodSlot, UpsertCourseInput, UpsertTermInput,
};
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
    let _ = ensure_vn_holidays_calendar(&conn);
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

// ---------- Stage 2 Commands ----------

#[tauri::command]
pub fn cal_solar_to_lunar(year: i32, month: u32, day: u32) -> LunarDate {
    solar_to_lunar(year, month, day)
}

#[tauri::command]
pub fn cal_year_density(
    db: State<'_, Database>,
    year: i32,
    calendar_ids: Vec<i64>,
) -> AppResult<std::collections::HashMap<String, usize>> {
    let conn = db.lock_conn_pub()?;
    query_year_density(&conn, year, &calendar_ids)
}

#[tauri::command]
pub fn cal_check_conflicts(
    db: State<'_, Database>,
    start_utc: i64,
    end_utc: i64,
    exclude_event_id: Option<i64>,
) -> AppResult<Vec<CalOccurrence>> {
    let conn = db.lock_conn_pub()?;
    check_conflicts(&conn, start_utc, end_utc, exclude_event_id)
}

#[allow(clippy::too_many_arguments)]
#[tauri::command]
pub fn cal_find_free_slots(
    db: State<'_, Database>,
    from_date: String,
    to_date: String,
    duration_min: i64,
    work_start: String,
    work_end: String,
    tzid: Option<String>,
    calendar_ids: Vec<i64>,
) -> AppResult<Vec<FreeSlot>> {
    let conn = db.lock_conn_pub()?;
    find_free_slots(
        &conn,
        &from_date,
        &to_date,
        duration_min,
        &work_start,
        &work_end,
        tzid.as_deref().unwrap_or("Asia/Ho_Chi_Minh"),
        &calendar_ids,
    )
}

#[tauri::command]
pub fn cal_list_tags(db: State<'_, Database>) -> AppResult<Vec<CalTag>> {
    let conn = db.lock_conn_pub()?;
    list_tags(&conn)
}

#[tauri::command]
pub fn cal_upsert_tag(
    db: State<'_, Database>,
    name: String,
    color: Option<String>,
) -> AppResult<CalTag> {
    let conn = db.lock_conn_pub()?;
    upsert_tag(&conn, &name, color.as_deref())
}

#[tauri::command]
pub fn cal_delete_tag(db: State<'_, Database>, id: i64) -> AppResult<()> {
    let conn = db.lock_conn_pub()?;
    delete_tag(&conn, id)
}

#[tauri::command]
pub fn cal_list_event_tags(db: State<'_, Database>, event_id: i64) -> AppResult<Vec<CalTag>> {
    let conn = db.lock_conn_pub()?;
    list_event_tags(&conn, event_id)
}

#[tauri::command]
pub fn cal_set_event_tags(
    db: State<'_, Database>,
    event_id: i64,
    tag_ids: Vec<i64>,
) -> AppResult<Vec<CalTag>> {
    let conn = db.lock_conn_pub()?;
    set_event_tags(&conn, event_id, &tag_ids)
}

#[tauri::command]
pub fn cal_list_links(db: State<'_, Database>, event_id: i64) -> AppResult<Vec<CalLink>> {
    let conn = db.lock_conn_pub()?;
    list_links(&conn, event_id)
}

#[tauri::command]
pub fn cal_add_link(
    db: State<'_, Database>,
    event_id: i64,
    module: String,
    ref_id: String,
) -> AppResult<()> {
    let conn = db.lock_conn_pub()?;
    add_link(&conn, event_id, &module, &ref_id)
}

#[tauri::command]
pub fn cal_remove_link(
    db: State<'_, Database>,
    event_id: i64,
    module: String,
    ref_id: String,
) -> AppResult<()> {
    let conn = db.lock_conn_pub()?;
    remove_link(&conn, event_id, &module, &ref_id)
}

#[tauri::command]
pub fn cal_list_checklist_tasks(db: State<'_, Database>) -> AppResult<Vec<CalendarChecklistTask>> {
    let conn = db.lock_conn_pub()?;
    list_checklist_tasks_for_calendar(&conn)
}

#[tauri::command]
pub fn cal_schedule_checklist_task(
    db: State<'_, Database>,
    task_id: i64,
    plan_date: Option<String>,
) -> AppResult<()> {
    let conn = db.lock_conn_pub()?;
    schedule_checklist_task(&conn, task_id, plan_date.as_deref())
}

#[tauri::command]
pub fn cal_toggle_checklist_task_done(
    db: State<'_, Database>,
    task_id: i64,
    done: bool,
) -> AppResult<()> {
    let conn = db.lock_conn_pub()?;
    toggle_checklist_task_done(&conn, task_id, done)
}

#[tauri::command]
pub fn cal_list_shift_templates(
    db: State<'_, Database>,
    calendar_id: i64,
) -> AppResult<Vec<ShiftTemplate>> {
    let conn = db.lock_conn_pub()?;
    list_shift_templates(&conn, calendar_id)
}

#[tauri::command]
pub fn cal_upsert_shift_template(
    db: State<'_, Database>,
    input: UpsertShiftTemplateInput,
) -> AppResult<ShiftTemplate> {
    let conn = db.lock_conn_pub()?;
    upsert_shift_template(&conn, input)
}

#[tauri::command]
pub fn cal_delete_shift_template(db: State<'_, Database>, id: i64) -> AppResult<()> {
    let conn = db.lock_conn_pub()?;
    delete_shift_template(&conn, id)
}

#[tauri::command]
pub fn cal_generate_shifts(
    db: State<'_, Database>,
    sidecar: State<'_, Arc<ChecklistSidecar>>,
    input: GenerateShiftsInput,
) -> AppResult<usize> {
    let n = {
        let mut conn = db.lock_conn_pub()?;
        generate_shifts(&mut conn, input)?
    };
    let _ = sync_fire_queue_and_sidecar(&db, &sidecar);
    Ok(n)
}

#[tauri::command]
pub fn cal_shift_stats(
    db: State<'_, Database>,
    calendar_id: i64,
    from_utc: i64,
    to_utc: i64,
) -> AppResult<ShiftStatsReport> {
    let conn = db.lock_conn_pub()?;
    compute_shift_stats(&conn, calendar_id, from_utc, to_utc)
}

#[tauri::command]
pub fn cal_export_shift_stats_csv(
    db: State<'_, Database>,
    calendar_id: i64,
    from_utc: i64,
    to_utc: i64,
    path: String,
) -> AppResult<String> {
    let report = {
        let conn = db.lock_conn_pub()?;
        compute_shift_stats(&conn, calendar_id, from_utc, to_utc)?
    };
    let csv = shift_stats_to_csv(&report);
    std::fs::write(&path, csv.as_bytes())?;
    Ok(path)
}

#[tauri::command]
pub fn cal_list_terms(db: State<'_, Database>, calendar_id: i64) -> AppResult<Vec<CalTerm>> {
    let conn = db.lock_conn_pub()?;
    list_terms(&conn, calendar_id)
}

#[tauri::command]
pub fn cal_upsert_term(db: State<'_, Database>, input: UpsertTermInput) -> AppResult<CalTerm> {
    let conn = db.lock_conn_pub()?;
    upsert_term(&conn, input)
}

#[tauri::command]
pub fn cal_delete_term(db: State<'_, Database>, id: i64) -> AppResult<()> {
    let conn = db.lock_conn_pub()?;
    delete_term(&conn, id)
}

#[tauri::command]
pub fn cal_list_courses(db: State<'_, Database>, term_id: i64) -> AppResult<Vec<CalCourse>> {
    let conn = db.lock_conn_pub()?;
    list_courses(&conn, term_id)
}

#[tauri::command]
pub fn cal_upsert_course(
    db: State<'_, Database>,
    input: UpsertCourseInput,
) -> AppResult<CalCourse> {
    let conn = db.lock_conn_pub()?;
    upsert_course(&conn, input)
}

#[tauri::command]
pub fn cal_delete_course(db: State<'_, Database>, id: i64) -> AppResult<()> {
    let conn = db.lock_conn_pub()?;
    delete_course(&conn, id)
}

#[tauri::command]
pub fn cal_get_period_map(db: State<'_, Database>) -> AppResult<Vec<PeriodSlot>> {
    let conn = db.lock_conn_pub()?;
    ensure_default_period_map(&conn)
}

#[tauri::command]
pub fn cal_save_period_map(
    db: State<'_, Database>,
    slots: Vec<PeriodSlot>,
) -> AppResult<Vec<PeriodSlot>> {
    let mut conn = db.lock_conn_pub()?;
    save_period_map(&mut conn, &slots)
}

#[tauri::command]
pub fn cal_generate_courses(
    db: State<'_, Database>,
    sidecar: State<'_, Arc<ChecklistSidecar>>,
    term_id: i64,
    sessions: Vec<CourseSessionInput>,
    tzid: Option<String>,
) -> AppResult<usize> {
    let n = {
        let mut conn = db.lock_conn_pub()?;
        generate_course_sessions(
            &mut conn,
            term_id,
            &sessions,
            tzid.as_deref().unwrap_or("Asia/Ho_Chi_Minh"),
        )?
    };
    let _ = sync_fire_queue_and_sidecar(&db, &sidecar);
    Ok(n)
}

#[tauri::command]
pub fn cal_preview_csv(path: String) -> AppResult<CsvPreviewResponse> {
    preview_csv(&PathBuf::from(path))
}

#[tauri::command]
pub fn cal_import_csv(
    db: State<'_, Database>,
    sidecar: State<'_, Arc<ChecklistSidecar>>,
    path: String,
    calendar_id: i64,
    column_map: CsvColumnMap,
    tzid: Option<String>,
) -> AppResult<usize> {
    let n = {
        let mut conn = db.lock_conn_pub()?;
        import_csv(
            &mut conn,
            &PathBuf::from(path),
            calendar_id,
            &column_map,
            tzid.as_deref().unwrap_or("Asia/Ho_Chi_Minh"),
        )?
    };
    let _ = sync_fire_queue_and_sidecar(&db, &sidecar);
    Ok(n)
}

#[tauri::command]
pub fn cal_export_csv(
    db: State<'_, Database>,
    calendar_ids: Vec<i64>,
    path: String,
) -> AppResult<String> {
    let csv = {
        let conn = db.lock_conn_pub()?;
        export_csv(&conn, &calendar_ids)?
    };
    std::fs::write(&path, csv.as_bytes())?;
    Ok(path)
}
