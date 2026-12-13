use std::sync::Arc;

use checklist_core::db::{
    add_task, delete_task, get_all_settings, get_history, get_pending_rollover, get_summary,
    get_tab, has_pending_background_work, move_task, now_local, purge_old_history,
    resolve_rollover, restore_task, set_done, set_reminder, snooze_task_flexible, update_settings,
    update_task,
};
use checklist_core::models::{
    AddTaskInput, ChecklistSettings, ChecklistSummary, HistoryData, MoveTaskInput,
    RolloverDecision, SetReminderInput, SnoozeInput, TabData, TabKind, Task, UpdateSettingsInput,
    UpdateTaskInput,
};
use checklist_core::{ChecklistError, ChecklistResult};
use tauri::State;

use crate::checklist_sidecar::{ChecklistSidecar, DaemonStatus};
use crate::db::Database;
use crate::{ChecklistLaunchIntent, LaunchIntentState};

fn notify_sidecar(db: &Database, sidecar: &Arc<ChecklistSidecar>) {
    let has_work = db
        .lock_conn_pub()
        .ok()
        .and_then(|c| has_pending_background_work(&c).ok())
        .unwrap_or(false);
    sidecar.wake_or_spawn(has_work);
}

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
pub fn cl_add_task(
    db: State<'_, Database>,
    sidecar: State<'_, Arc<ChecklistSidecar>>,
    input: AddTaskInput,
) -> ChecklistResult<Task> {
    let task = {
        let mut conn = db
            .lock_conn_pub()
            .map_err(|e| ChecklistError::InvalidInput(e.to_string()))?;
        add_task(&mut conn, input, now_local())?
    };
    if task.fire_at.is_some() {
        notify_sidecar(&db, &sidecar);
    }
    Ok(task)
}

#[tauri::command]
pub fn cl_update_task(db: State<'_, Database>, input: UpdateTaskInput) -> ChecklistResult<Task> {
    let mut conn = db
        .lock_conn_pub()
        .map_err(|e| ChecklistError::InvalidInput(e.to_string()))?;
    update_task(&mut conn, input)
}

#[tauri::command]
pub fn cl_set_done(
    db: State<'_, Database>,
    sidecar: State<'_, Arc<ChecklistSidecar>>,
    id: i64,
    done: bool,
) -> ChecklistResult<Task> {
    let task = {
        let mut conn = db
            .lock_conn_pub()
            .map_err(|e| ChecklistError::InvalidInput(e.to_string()))?;
        set_done(&mut conn, id, done)?
    };
    if task.remind_time.is_some() {
        notify_sidecar(&db, &sidecar);
    }
    Ok(task)
}

#[tauri::command]
pub fn cl_delete_task(
    db: State<'_, Database>,
    sidecar: State<'_, Arc<ChecklistSidecar>>,
    id: i64,
) -> ChecklistResult<()> {
    {
        let mut conn = db
            .lock_conn_pub()
            .map_err(|e| ChecklistError::InvalidInput(e.to_string()))?;
        delete_task(&mut conn, id)?;
    }
    notify_sidecar(&db, &sidecar);
    Ok(())
}

#[tauri::command]
pub fn cl_move_task(
    db: State<'_, Database>,
    sidecar: State<'_, Arc<ChecklistSidecar>>,
    input: MoveTaskInput,
) -> ChecklistResult<Task> {
    let task = {
        let mut conn = db
            .lock_conn_pub()
            .map_err(|e| ChecklistError::InvalidInput(e.to_string()))?;
        move_task(&mut conn, input, now_local())?
    };
    if task.remind_time.is_some() {
        notify_sidecar(&db, &sidecar);
    }
    Ok(task)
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
    sidecar: State<'_, Arc<ChecklistSidecar>>,
    input: UpdateSettingsInput,
) -> ChecklistResult<ChecklistSettings> {
    let autostart_change = input.autostart;
    let updated = {
        let mut conn = db
            .lock_conn_pub()
            .map_err(|e| ChecklistError::InvalidInput(e.to_string()))?;
        update_settings(&mut conn, input)?
    };
    if let Some(enabled) = autostart_change {
        sidecar
            .set_autostart(enabled)
            .map_err(ChecklistError::InvalidInput)?;
    }
    notify_sidecar(&db, &sidecar);
    Ok(updated)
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
    sidecar: State<'_, Arc<ChecklistSidecar>>,
    decisions: Vec<RolloverDecision>,
) -> ChecklistResult<usize> {
    let applied = {
        let mut conn = db
            .lock_conn_pub()
            .map_err(|e| ChecklistError::InvalidInput(e.to_string()))?;
        resolve_rollover(&mut conn, &decisions, now_local())?
    };
    notify_sidecar(&db, &sidecar);
    Ok(applied)
}

#[tauri::command]
pub fn cl_set_reminder(
    db: State<'_, Database>,
    sidecar: State<'_, Arc<ChecklistSidecar>>,
    input: SetReminderInput,
) -> ChecklistResult<Task> {
    let task = {
        let mut conn = db
            .lock_conn_pub()
            .map_err(|e| ChecklistError::InvalidInput(e.to_string()))?;
        set_reminder(&mut conn, input, now_local())?
    };
    notify_sidecar(&db, &sidecar);
    Ok(task)
}

#[tauri::command]
pub fn cl_snooze(
    db: State<'_, Database>,
    sidecar: State<'_, Arc<ChecklistSidecar>>,
    input: SnoozeInput,
) -> ChecklistResult<Task> {
    let task = {
        let mut conn = db
            .lock_conn_pub()
            .map_err(|e| ChecklistError::InvalidInput(e.to_string()))?;
        snooze_task_flexible(&mut conn, input, now_local())?
    };
    notify_sidecar(&db, &sidecar);
    Ok(task)
}

#[tauri::command]
pub fn cl_get_daemon_status(sidecar: State<'_, Arc<ChecklistSidecar>>) -> DaemonStatus {
    sidecar.status()
}

#[tauri::command]
pub fn cl_pause_reminders(
    sidecar: State<'_, Arc<ChecklistSidecar>>,
    minutes: i64,
) -> DaemonStatus {
    sidecar.pause(minutes)
}

#[tauri::command]
pub fn cl_take_launch_intent(
    state: State<'_, LaunchIntentState>,
) -> Option<ChecklistLaunchIntent> {
    state.0.lock().ok().and_then(|mut guard| guard.take())
}

#[tauri::command]
pub fn cl_get_history(
    db: State<'_, Database>,
    from: Option<String>,
    to: Option<String>,
    limit: Option<i64>,
    offset: Option<i64>,
) -> ChecklistResult<HistoryData> {
    let conn = db
        .lock_conn_pub()
        .map_err(|e| ChecklistError::InvalidInput(e.to_string()))?;
    get_history(&conn, from.as_deref(), to.as_deref(), limit, offset)
}

#[tauri::command]
pub fn cl_restore_task(
    db: State<'_, Database>,
    sidecar: State<'_, Arc<ChecklistSidecar>>,
    id: i64,
    target: TabKind,
) -> ChecklistResult<Task> {
    let task = {
        let mut conn = db
            .lock_conn_pub()
            .map_err(|e| ChecklistError::InvalidInput(e.to_string()))?;
        restore_task(&mut conn, id, target, now_local())?
    };
    if task.fire_at.is_some() {
        notify_sidecar(&db, &sidecar);
    }
    Ok(task)
}

#[tauri::command]
pub fn cl_purge_history(
    db: State<'_, Database>,
    older_than_days: i64,
) -> ChecklistResult<usize> {
    let mut conn = db
        .lock_conn_pub()
        .map_err(|e| ChecklistError::InvalidInput(e.to_string()))?;
    purge_old_history(&mut conn, older_than_days, now_local())
}
