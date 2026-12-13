use checklist_core::db::{
    add_task, delete_task, get_all_settings, get_pending_rollover, get_summary, get_tab, move_task,
    now_local, resolve_rollover, set_done, set_reminder, snooze_task_flexible, update_settings,
    update_task,
};
use checklist_core::models::{
    AddTaskInput, ChecklistSettings, ChecklistSummary, MoveTaskInput, RolloverDecision,
    SetReminderInput, SnoozeInput, TabData, TabKind, Task, UpdateSettingsInput, UpdateTaskInput,
};
use checklist_core::{ChecklistError, ChecklistResult};
use tauri::State;

use crate::db::Database;

#[tauri::command]
pub fn cl_get_summary(db: State<'_, Database>) -> ChecklistResult<ChecklistSummary> {
    let conn = db
        .lock_conn_pub()
        .map_err(|e| ChecklistError::InvalidInput(e.to_string()))?;
    get_summary(&conn, now_local().date())
}

#[tauri::command]
pub fn cl_get_tab(
    db: State<'_, Database>,
    tab: TabKind,
    offset: Option<i64>,
    limit: Option<i64>,
    search: Option<String>,
) -> ChecklistResult<TabData> {
    let conn = db
        .lock_conn_pub()
        .map_err(|e| ChecklistError::InvalidInput(e.to_string()))?;
    get_tab(&conn, tab, now_local().date(), offset, limit, search.as_deref())
}

#[tauri::command]
pub fn cl_add_task(db: State<'_, Database>, input: AddTaskInput) -> ChecklistResult<Task> {
    let mut conn = db
        .lock_conn_pub()
        .map_err(|e| ChecklistError::InvalidInput(e.to_string()))?;
    add_task(&mut conn, input, now_local())
}

#[tauri::command]
pub fn cl_update_task(db: State<'_, Database>, input: UpdateTaskInput) -> ChecklistResult<Task> {
    let mut conn = db
        .lock_conn_pub()
        .map_err(|e| ChecklistError::InvalidInput(e.to_string()))?;
    update_task(&mut conn, input)
}

#[tauri::command]
pub fn cl_set_done(db: State<'_, Database>, id: i64, done: bool) -> ChecklistResult<Task> {
    let mut conn = db
        .lock_conn_pub()
        .map_err(|e| ChecklistError::InvalidInput(e.to_string()))?;
    set_done(&mut conn, id, done)
}

#[tauri::command]
pub fn cl_delete_task(db: State<'_, Database>, id: i64) -> ChecklistResult<()> {
    let mut conn = db
        .lock_conn_pub()
        .map_err(|e| ChecklistError::InvalidInput(e.to_string()))?;
    delete_task(&mut conn, id)
}

#[tauri::command]
pub fn cl_move_task(db: State<'_, Database>, input: MoveTaskInput) -> ChecklistResult<Task> {
    let mut conn = db
        .lock_conn_pub()
        .map_err(|e| ChecklistError::InvalidInput(e.to_string()))?;
    move_task(&mut conn, input, now_local())
}

#[tauri::command]
pub fn cl_get_settings(db: State<'_, Database>) -> ChecklistResult<ChecklistSettings> {
    let conn = db
        .lock_conn_pub()
        .map_err(|e| ChecklistError::InvalidInput(e.to_string()))?;
    get_all_settings(&conn)
}

#[tauri::command]
pub fn cl_set_settings(
    db: State<'_, Database>,
    input: UpdateSettingsInput,
) -> ChecklistResult<ChecklistSettings> {
    let mut conn = db
        .lock_conn_pub()
        .map_err(|e| ChecklistError::InvalidInput(e.to_string()))?;
    update_settings(&mut conn, input)
}

#[tauri::command]
pub fn cl_get_pending_rollover(db: State<'_, Database>) -> ChecklistResult<Vec<Task>> {
    let conn = db
        .lock_conn_pub()
        .map_err(|e| ChecklistError::InvalidInput(e.to_string()))?;
    get_pending_rollover(&conn, now_local().date())
}

#[tauri::command]
pub fn cl_resolve_rollover(
    db: State<'_, Database>,
    decisions: Vec<RolloverDecision>,
) -> ChecklistResult<usize> {
    let mut conn = db
        .lock_conn_pub()
        .map_err(|e| ChecklistError::InvalidInput(e.to_string()))?;
    resolve_rollover(&mut conn, &decisions, now_local())
}

#[tauri::command]
pub fn cl_set_reminder(db: State<'_, Database>, input: SetReminderInput) -> ChecklistResult<Task> {
    let mut conn = db
        .lock_conn_pub()
        .map_err(|e| ChecklistError::InvalidInput(e.to_string()))?;
    set_reminder(&mut conn, input, now_local())
}

#[tauri::command]
pub fn cl_snooze(db: State<'_, Database>, input: SnoozeInput) -> ChecklistResult<Task> {
    let mut conn = db
        .lock_conn_pub()
        .map_err(|e| ChecklistError::InvalidInput(e.to_string()))?;
    snooze_task_flexible(&mut conn, input, now_local())
}

