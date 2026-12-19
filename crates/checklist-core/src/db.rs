use std::path::Path;

use chrono::{Duration, Local, NaiveDate, NaiveDateTime};
use rusqlite::{params, Connection, OptionalExtension, Row};

use crate::models::{
    AddTaskInput, ChecklistSettings, ChecklistSummary, DayCount, HistoryData, MoveTaskInput,
    RolloverAction, RolloverDecision, SetReminderInput, SnoozeInput, TabData, TabKind, Task,
    UpdateSettingsInput, UpdateTaskInput,
};
use crate::{compute_fire_at, format_dt, ChecklistError, ChecklistResult};

pub const SCHEMA_SQL: &str = r#"
CREATE TABLE IF NOT EXISTS checklist_tasks (
  id                 INTEGER PRIMARY KEY AUTOINCREMENT,
  title              TEXT    NOT NULL CHECK (length(title) BETWEEN 1 AND 300),
  note               TEXT    NOT NULL DEFAULT '',
  plan_date          TEXT,
  hint_date          TEXT,
  status             TEXT    NOT NULL DEFAULT 'todo'
                     CHECK (status IN ('todo','done','dropped')),
  position           REAL    NOT NULL DEFAULT 0,
  rollover_count     INTEGER NOT NULL DEFAULT 0,

  remind_time        TEXT CHECK (remind_time IS NULL
                          OR remind_time GLOB '[0-1][0-9]:[0-5][0-9]'
                          OR remind_time GLOB '2[0-3]:[0-5][0-9]'),
  remind_lead_min    INTEGER NOT NULL DEFAULT 0 CHECK (remind_lead_min BETWEEN 0 AND 1440),
  fire_at            TEXT,
  snoozed_until      TEXT,
  snooze_count       INTEGER NOT NULL DEFAULT 0,
  reminder_fired_at  TEXT,

  created_at         TEXT NOT NULL DEFAULT (datetime('now','localtime')),
  updated_at         TEXT NOT NULL DEFAULT (datetime('now','localtime')),
  completed_at       TEXT
);

CREATE INDEX IF NOT EXISTS idx_cl_plan   ON checklist_tasks (plan_date, status, position);
CREATE INDEX IF NOT EXISTS idx_cl_status ON checklist_tasks (status, completed_at);
CREATE INDEX IF NOT EXISTS idx_cl_fire
  ON checklist_tasks (COALESCE(snoozed_until, fire_at))
  WHERE status = 'todo' AND fire_at IS NOT NULL AND reminder_fired_at IS NULL;

CREATE TABLE IF NOT EXISTS checklist_settings (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
"#;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct DueTask {
    pub id: i64,
    pub title: String,
    pub note: String,
    pub plan_date: Option<String>,
    pub remind_time: Option<String>,
    pub remind_lead_min: i64,
    pub due: String,
    pub snooze_count: i64,
}

/// Open a low-RAM SQLite connection configured per spec 6.2 & 6.6.
pub fn open_low_ram(path: &Path) -> ChecklistResult<Connection> {
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent).ok();
    }
    let conn = Connection::open(path)?;
    conn.execute_batch(
        "PRAGMA journal_mode = WAL;
         PRAGMA busy_timeout = 5000;
         PRAGMA foreign_keys = ON;
         PRAGMA cache_size = -512;
         PRAGMA mmap_size = 0;
         PRAGMA temp_store = FILE;",
    )?;
    conn.execute_batch(SCHEMA_SQL)?;
    Ok(conn)
}

pub fn get_setting(conn: &Connection, key: &str) -> ChecklistResult<Option<String>> {
    let val = conn
        .query_row(
            "SELECT value FROM checklist_settings WHERE key = ?1",
            [key],
            |r| r.get::<_, String>(0),
        )
        .optional()?;
    Ok(val)
}

pub fn set_setting(conn: &Connection, key: &str, value: &str) -> ChecklistResult<()> {
    conn.execute(
        "INSERT INTO checklist_settings (key, value) VALUES (?1, ?2)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value",
        params![key, value],
    )?;
    Ok(())
}

pub fn insert_task_with_reminder(
    conn: &mut Connection,
    title: &str,
    note: &str,
    plan_date: &str,
    remind_time: &str,
    remind_lead_min: i64,
    now: NaiveDateTime,
) -> ChecklistResult<i64> {
    let trimmed = title.trim();
    if trimmed.is_empty() || trimmed.chars().count() > 300 {
        return Err(ChecklistError::InvalidInput("Invalid title".into()));
    }
    let fire_dt = compute_fire_at(plan_date, remind_time, remind_lead_min)?;
    if fire_dt <= now {
        return Err(ChecklistError::ReminderInPast);
    }
    let fire_str = format_dt(fire_dt);
    let tx = conn.transaction()?;
    tx.execute(
        "INSERT INTO checklist_tasks (title, note, plan_date, remind_time, remind_lead_min, fire_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
        params![trimmed, note, plan_date, remind_time, remind_lead_min, fire_str],
    )?;
    let id = tx.last_insert_rowid();
    tx.commit()?;
    Ok(id)
}

/// Query the earliest pending reminder using partial index `idx_cl_fire`.
pub fn next_due_task(conn: &Connection) -> ChecklistResult<Option<DueTask>> {
    let mut stmt = conn.prepare_cached(
        "SELECT id, title, note, plan_date, remind_time, remind_lead_min,
                COALESCE(snoozed_until, fire_at) AS due, snooze_count
         FROM checklist_tasks
         WHERE status = 'todo' AND fire_at IS NOT NULL AND reminder_fired_at IS NULL
         ORDER BY due ASC
         LIMIT 1",
    )?;
    let task = stmt
        .query_row([], |row| {
            Ok(DueTask {
                id: row.get(0)?,
                title: row.get(1)?,
                note: row.get(2)?,
                plan_date: row.get(3)?,
                remind_time: row.get(4)?,
                remind_lead_min: row.get(5)?,
                due: row.get(6)?,
                snooze_count: row.get(7)?,
            })
        })
        .optional()?;
    Ok(task)
}

/// Fetch all pending reminders with due <= threshold.
pub fn due_tasks_up_to(conn: &Connection, threshold: &str) -> ChecklistResult<Vec<DueTask>> {
    let mut stmt = conn.prepare_cached(
        "SELECT id, title, note, plan_date, remind_time, remind_lead_min,
                COALESCE(snoozed_until, fire_at) AS due, snooze_count
         FROM checklist_tasks
         WHERE status = 'todo' AND fire_at IS NOT NULL AND reminder_fired_at IS NULL
           AND COALESCE(snoozed_until, fire_at) <= ?1
         ORDER BY due ASC",
    )?;
    let rows = stmt.query_map([threshold], |row| {
        Ok(DueTask {
            id: row.get(0)?,
            title: row.get(1)?,
            note: row.get(2)?,
            plan_date: row.get(3)?,
            remind_time: row.get(4)?,
            remind_lead_min: row.get(5)?,
            due: row.get(6)?,
            snooze_count: row.get(7)?,
        })
    })?;
    let mut out = Vec::new();
    for r in rows {
        out.push(r?);
    }
    Ok(out)
}

/// Mark reminders as fired and clear snoozed_until per spec 3.7.
pub fn mark_fired(conn: &mut Connection, ids: &[i64], now: NaiveDateTime) -> ChecklistResult<()> {
    if ids.is_empty() {
        return Ok(());
    }
    let fired_str = format_dt(now);
    let tx = conn.transaction()?;
    for id in ids {
        tx.execute(
            "UPDATE checklist_tasks
             SET reminder_fired_at = ?1, snoozed_until = NULL, updated_at = datetime('now','localtime')
             WHERE id = ?2",
            params![fired_str, id],
        )?;
    }
    tx.commit()?;
    Ok(())
}

/// Mark task done directly from notification action.
pub fn mark_done(conn: &mut Connection, id: i64) -> ChecklistResult<()> {
    let tx = conn.transaction()?;
    let changed = tx.execute(
        "UPDATE checklist_tasks
         SET status = 'done',
             completed_at = datetime('now','localtime'),
             updated_at = datetime('now','localtime')
         WHERE id = ?1 AND status != 'done'",
        params![id],
    )?;
    tx.commit()?;
    if changed == 0 {
        return Err(ChecklistError::NotFound);
    }
    Ok(())
}

/// Snooze a task by `minutes`. Resets `reminder_fired_at = NULL` so scheduler picks it up again.
pub fn snooze_task(
    conn: &mut Connection,
    id: i64,
    minutes: i64,
    now: NaiveDateTime,
) -> ChecklistResult<String> {
    let tx = conn.transaction()?;
    let snooze_count: i64 = tx
        .query_row(
            "SELECT snooze_count FROM checklist_tasks WHERE id = ?1 AND status = 'todo'",
            [id],
            |r| r.get(0),
        )
        .optional()?
        .ok_or(ChecklistError::NotFound)?;
    if snooze_count >= 5 {
        return Err(ChecklistError::SnoozeLimit);
    }
    let until = format_dt(now + Duration::minutes(minutes));
    tx.execute(
        "UPDATE checklist_tasks
         SET snoozed_until = ?1,
             reminder_fired_at = NULL,
             snooze_count = snooze_count + 1,
             updated_at = datetime('now','localtime')
         WHERE id = ?2",
        params![until, id],
    )?;
    tx.commit()?;
    Ok(until)
}

pub fn count_today_todo(conn: &Connection, today: &str) -> ChecklistResult<i64> {
    let n: i64 = conn.query_row(
        "SELECT COUNT(1) FROM checklist_tasks WHERE plan_date = ?1 AND status = 'todo'",
        [today],
        |r| r.get(0),
    )?;
    Ok(n)
}

/// Returns true if there is at least one pending reminder OR daily review reminder is enabled.
/// Used by `on_close = tray` and sidecar auto-spawn (spec 6.4).
pub fn has_pending_background_work(conn: &Connection) -> ChecklistResult<bool> {
    let pending: i64 = conn.query_row(
        "SELECT COUNT(1) FROM checklist_tasks
         WHERE status = 'todo' AND fire_at IS NOT NULL AND reminder_fired_at IS NULL",
        [],
        |r| r.get(0),
    )?;
    if pending > 0 {
        return Ok(true);
    }
    if cal_fire_queue_exists(conn) {
        let cal_pending: i64 = conn.query_row(
            "SELECT COUNT(1) FROM cal_fire_queue q
             JOIN cal_events e ON e.id = q.event_id
             WHERE q.fired = 0 AND e.deleted_at IS NULL",
            [],
            |r| r.get(0),
        )?;
        if cal_pending > 0 {
            return Ok(true);
        }
    }
    let review = get_setting(conn, "review_remind_time")?.unwrap_or_default();
    Ok(!review.trim().is_empty())
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct DueCalReminder {
    pub fire_id: i64,
    pub event_id: i64,
    pub title: String,
    pub location: Option<String>,
    pub occurrence_start: String,
    pub fire_at_utc: i64,
}

pub fn cal_fire_queue_exists(conn: &Connection) -> bool {
    conn.query_row(
        "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'cal_fire_queue'",
        [],
        |_| Ok(()),
    )
    .is_ok()
}

pub fn next_due_cal_reminder(conn: &Connection) -> ChecklistResult<Option<DueCalReminder>> {
    if !cal_fire_queue_exists(conn) {
        return Ok(None);
    }
    let mut stmt = conn.prepare(
        "SELECT q.id, q.event_id, e.title, e.location, q.occurrence_start,
                COALESCE(q.snoozed_until, q.fire_at_utc) AS eff_due
         FROM cal_fire_queue q
         JOIN cal_events e ON e.id = q.event_id
         WHERE q.fired = 0 AND e.deleted_at IS NULL
         ORDER BY eff_due ASC
         LIMIT 1",
    )?;
    let row = stmt
        .query_row([], |r| {
            Ok(DueCalReminder {
                fire_id: r.get(0)?,
                event_id: r.get(1)?,
                title: r.get(2)?,
                location: r.get(3)?,
                occurrence_start: r.get(4)?,
                fire_at_utc: r.get(5)?,
            })
        })
        .optional()?;
    Ok(row)
}

pub fn due_cal_reminders_up_to(
    conn: &Connection,
    threshold_utc: i64,
) -> ChecklistResult<Vec<DueCalReminder>> {
    if !cal_fire_queue_exists(conn) {
        return Ok(Vec::new());
    }
    let mut stmt = conn.prepare(
        "SELECT q.id, q.event_id, e.title, e.location, q.occurrence_start,
                COALESCE(q.snoozed_until, q.fire_at_utc) AS eff_due
         FROM cal_fire_queue q
         JOIN cal_events e ON e.id = q.event_id
         WHERE q.fired = 0 AND e.deleted_at IS NULL
           AND COALESCE(q.snoozed_until, q.fire_at_utc) <= ?1
         ORDER BY eff_due ASC",
    )?;
    let rows = stmt
        .query_map([threshold_utc], |r| {
            Ok(DueCalReminder {
                fire_id: r.get(0)?,
                event_id: r.get(1)?,
                title: r.get(2)?,
                location: r.get(3)?,
                occurrence_start: r.get(4)?,
                fire_at_utc: r.get(5)?,
            })
        })?
        .collect::<Result<Vec<_>, _>>()?;
    Ok(rows)
}

pub fn mark_cal_fire_fired(conn: &Connection, fire_ids: &[i64]) -> ChecklistResult<()> {
    if fire_ids.is_empty() || !cal_fire_queue_exists(conn) {
        return Ok(());
    }
    for &id in fire_ids {
        conn.execute("UPDATE cal_fire_queue SET fired = 1 WHERE id = ?1", [id])?;
    }
    Ok(())
}

pub fn snooze_cal_fire(
    conn: &Connection,
    fire_id: i64,
    minutes: i64,
    now_utc: i64,
) -> ChecklistResult<()> {
    if !cal_fire_queue_exists(conn) {
        return Ok(());
    }
    let until = now_utc + minutes.max(1) * 60;
    conn.execute(
        "UPDATE cal_fire_queue SET snoozed_until = ?1, fired = 0 WHERE id = ?2",
        params![until, fire_id],
    )?;
    Ok(())
}

pub fn now_local() -> NaiveDateTime {
    Local::now().naive_local()
}

pub fn format_date(d: NaiveDate) -> String {
    d.format("%Y-%m-%d").to_string()
}

fn map_task_row(row: &Row<'_>) -> rusqlite::Result<Task> {
    Ok(Task {
        id: row.get(0)?,
        title: row.get(1)?,
        note: row.get(2)?,
        plan_date: row.get(3)?,
        hint_date: row.get(4)?,
        status: row.get(5)?,
        position: row.get(6)?,
        rollover_count: row.get(7)?,
        remind_time: row.get(8)?,
        remind_lead_min: row.get(9)?,
        fire_at: row.get(10)?,
        snoozed_until: row.get(11)?,
        snooze_count: row.get(12)?,
        reminder_fired_at: row.get(13)?,
        created_at: row.get(14)?,
        updated_at: row.get(15)?,
        completed_at: row.get(16)?,
    })
}

const TASK_COLS: &str = "id, title, note, plan_date, hint_date, status, position, rollover_count,
    remind_time, remind_lead_min, fire_at, snoozed_until, snooze_count, reminder_fired_at,
    created_at, updated_at, completed_at";

pub fn get_daily_limit(conn: &Connection) -> ChecklistResult<i64> {
    let raw = get_setting(conn, "daily_limit")?;
    let val = raw
        .and_then(|s| s.parse::<i64>().ok())
        .unwrap_or(7)
        .max(0);
    Ok(val)
}

pub fn get_default_lead_min(conn: &Connection) -> ChecklistResult<i64> {
    let raw = get_setting(conn, "default_lead_min")?;
    let val = raw
        .and_then(|s| s.parse::<i64>().ok())
        .unwrap_or(0)
        .clamp(0, 1440);
    Ok(val)
}

pub fn get_all_settings(conn: &Connection) -> ChecklistResult<ChecklistSettings> {
    let daily_limit = get_daily_limit(conn)?;
    let default_lead_min = get_default_lead_min(conn)?;
    let missed_window_hours = get_setting(conn, "missed_window_hours")?
        .and_then(|s| s.parse::<i64>().ok())
        .unwrap_or(6)
        .clamp(1, 72);
    let evening_snooze_time =
        get_setting(conn, "evening_snooze_time")?.unwrap_or_else(|| "19:00".to_string());
    let review_remind_time = get_setting(conn, "review_remind_time")?.unwrap_or_default();
    let on_close = get_setting(conn, "on_close")?.unwrap_or_else(|| "tray".to_string());
    let autostart = get_setting(conn, "autostart")?.as_deref() == Some("1");

    Ok(ChecklistSettings {
        daily_limit,
        default_lead_min,
        missed_window_hours,
        evening_snooze_time,
        review_remind_time,
        on_close,
        autostart,
    })
}

pub fn update_settings(
    conn: &mut Connection,
    input: UpdateSettingsInput,
) -> ChecklistResult<ChecklistSettings> {
    if let Some(lim) = input.daily_limit {
        if !(0..=30).contains(&lim) {
            return Err(ChecklistError::InvalidInput(
                "Giới hạn ngày phải là 0 (tắt) hoặc từ 1 đến 30".into(),
            ));
        }
    }
    if let Some(lead) = input.default_lead_min {
        if !(0..=1440).contains(&lead) {
            return Err(ChecklistError::InvalidInput(
                "Nhắc trước mặc định phải từ 0 đến 1440 phút".into(),
            ));
        }
    }
    if let Some(win) = input.missed_window_hours {
        if !(1..=72).contains(&win) {
            return Err(ChecklistError::InvalidInput(
                "Cửa sổ nhắc bù phải từ 1 đến 72 giờ".into(),
            ));
        }
    }
    if let Some(ref evening) = input.evening_snooze_time {
        crate::parse_remind_time(evening.trim())?;
    }
    if let Some(ref review) = input.review_remind_time {
        let trimmed = review.trim();
        if !trimmed.is_empty() {
            crate::parse_remind_time(trimmed)?;
        }
    }
    if let Some(ref on_close) = input.on_close {
        if !matches!(on_close.as_str(), "tray" | "quit") {
            return Err(ChecklistError::InvalidInput(
                "on_close phải là 'tray' hoặc 'quit'".into(),
            ));
        }
    }

    let tx = conn.transaction()?;
    if let Some(lim) = input.daily_limit {
        set_setting(&tx, "daily_limit", &lim.to_string())?;
    }
    if let Some(lead) = input.default_lead_min {
        set_setting(&tx, "default_lead_min", &lead.to_string())?;
    }
    if let Some(win) = input.missed_window_hours {
        set_setting(&tx, "missed_window_hours", &win.to_string())?;
    }
    if let Some(ref evening) = input.evening_snooze_time {
        set_setting(&tx, "evening_snooze_time", evening.trim())?;
    }
    if let Some(ref review) = input.review_remind_time {
        set_setting(&tx, "review_remind_time", review.trim())?;
    }
    if let Some(ref on_close) = input.on_close {
        set_setting(&tx, "on_close", on_close)?;
    }
    if let Some(auto) = input.autostart {
        set_setting(&tx, "autostart", if auto { "1" } else { "0" })?;
    }
    tx.commit()?;

    get_all_settings(conn)
}

pub fn get_task(conn: &Connection, id: i64) -> ChecklistResult<Task> {
    let sql = format!("SELECT {TASK_COLS} FROM checklist_tasks WHERE id = ?1");
    conn.query_row(&sql, [id], map_task_row)
        .optional()?
        .ok_or(ChecklistError::NotFound)
}

pub fn get_summary(conn: &Connection, today: NaiveDate) -> ChecklistResult<ChecklistSummary> {
    let today_str = format_date(today);
    let tomorrow_str = format_date(today + Duration::days(1));
    let limit = get_daily_limit(conn)?;

    let today_n: i64 = conn.query_row(
        "SELECT COUNT(1) FROM checklist_tasks
         WHERE plan_date = ?1 AND status IN ('todo', 'done')",
        [&today_str],
        |r| r.get(0),
    )?;
    let tomorrow_n: i64 = conn.query_row(
        "SELECT COUNT(1) FROM checklist_tasks
         WHERE plan_date = ?1 AND status IN ('todo', 'done')",
        [&tomorrow_str],
        |r| r.get(0),
    )?;
    let backlog_count: i64 = conn.query_row(
        "SELECT COUNT(1) FROM checklist_tasks
         WHERE plan_date IS NULL AND status = 'todo'",
        [],
        |r| r.get(0),
    )?;
    let hint_count: i64 = conn.query_row(
        "SELECT COUNT(1) FROM checklist_tasks
         WHERE plan_date IS NULL AND status = 'todo'
           AND hint_date IS NOT NULL AND hint_date <= ?1",
        [&tomorrow_str],
        |r| r.get(0),
    )?;
    let overdue_count: i64 = conn.query_row(
        "SELECT COUNT(1) FROM checklist_tasks
         WHERE plan_date IS NOT NULL AND plan_date < ?1 AND status = 'todo'",
        [&today_str],
        |r| r.get(0),
    )?;
    let pending_reminders: i64 = conn.query_row(
        "SELECT COUNT(1) FROM checklist_tasks
         WHERE status = 'todo' AND plan_date = ?1
           AND fire_at IS NOT NULL AND reminder_fired_at IS NULL",
        [&today_str],
        |r| r.get(0),
    )?;

    Ok(ChecklistSummary {
        today_date: today_str,
        tomorrow_date: tomorrow_str,
        today: DayCount { n: today_n, limit },
        tomorrow: DayCount {
            n: tomorrow_n,
            limit,
        },
        backlog_count,
        hint_count,
        overdue_count,
        pending_reminders,
    })
}

/// Fetch tasks for a single tab (`today`, `tomorrow`, or `backlog`).
/// Ordering: timed `todo` tasks first (by `remind_time ASC`), then untimed `todo` (by `position ASC, id ASC`),
/// then `done` tasks at the bottom (by `completed_at DESC, id DESC`).
pub fn get_tab(
    conn: &Connection,
    tab: TabKind,
    today: NaiveDate,
    offset: Option<i64>,
    limit: Option<i64>,
    search: Option<&str>,
) -> ChecklistResult<TabData> {
    let today_str = format_date(today);
    let tomorrow_str = format_date(today + Duration::days(1));

    let (date, tasks, total) = match tab {
        TabKind::Today | TabKind::Tomorrow => {
            let target_date = if tab == TabKind::Today {
                today_str.clone()
            } else {
                tomorrow_str
            };
            let sql = format!(
                "SELECT {TASK_COLS}
                 FROM checklist_tasks
                 WHERE plan_date = ?1 AND status IN ('todo', 'done')
                 ORDER BY
                   CASE status WHEN 'todo' THEN 0 ELSE 1 END ASC,
                   CASE WHEN status = 'todo' AND remind_time IS NOT NULL THEN 0 ELSE 1 END ASC,
                   CASE WHEN status = 'todo' AND remind_time IS NOT NULL THEN remind_time ELSE NULL END ASC,
                   CASE WHEN status = 'todo' THEN position ELSE 0 END ASC,
                   CASE WHEN status = 'done' THEN completed_at ELSE NULL END DESC,
                   id ASC"
            );
            let mut stmt = conn.prepare(&sql)?;
            let rows = stmt.query_map([&target_date], map_task_row)?;
            let mut items = Vec::new();
            for r in rows {
                items.push(r?);
            }
            let total = items.len() as i64;
            (Some(target_date), items, total)
        }
        TabKind::Backlog => {
            let lim = limit.unwrap_or(50).clamp(1, 500);
            let off = offset.unwrap_or(0).max(0);
            let q = search.map(str::trim).filter(|s| !s.is_empty());
            if let Some(q_str) = q {
                let pattern = format!("%{q_str}%");
                let total: i64 = conn.query_row(
                    "SELECT COUNT(1) FROM checklist_tasks
                     WHERE plan_date IS NULL AND status = 'todo'
                       AND (title LIKE ?1 OR note LIKE ?1)",
                    [&pattern],
                    |r| r.get(0),
                )?;
                let sql = format!(
                    "SELECT {TASK_COLS}
                     FROM checklist_tasks
                     WHERE plan_date IS NULL AND status = 'todo'
                       AND (title LIKE ?1 OR note LIKE ?1)
                     ORDER BY
                       CASE WHEN hint_date IS NOT NULL AND hint_date <= ?2 THEN 0 ELSE 1 END ASC,
                       position ASC, id ASC
                     LIMIT ?3 OFFSET ?4"
                );
                let mut stmt = conn.prepare(&sql)?;
                let rows = stmt.query_map(params![pattern, tomorrow_str, lim, off], map_task_row)?;
                let mut items = Vec::new();
                for r in rows {
                    items.push(r?);
                }
                (None, items, total)
            } else {
                let total: i64 = conn.query_row(
                    "SELECT COUNT(1) FROM checklist_tasks WHERE plan_date IS NULL AND status = 'todo'",
                    [],
                    |r| r.get(0),
                )?;
                let sql = format!(
                    "SELECT {TASK_COLS}
                     FROM checklist_tasks
                     WHERE plan_date IS NULL AND status = 'todo'
                     ORDER BY
                       CASE WHEN hint_date IS NOT NULL AND hint_date <= ?1 THEN 0 ELSE 1 END ASC,
                       position ASC, id ASC
                     LIMIT ?2 OFFSET ?3"
                );
                let mut stmt = conn.prepare(&sql)?;
                let rows = stmt.query_map(params![tomorrow_str, lim, off], map_task_row)?;
                let mut items = Vec::new();
                for r in rows {
                    items.push(r?);
                }
                (None, items, total)
            }
        }
    };

    let overdue = if tab == TabKind::Today {
        let sql = format!(
            "SELECT {TASK_COLS}
             FROM checklist_tasks
             WHERE plan_date IS NOT NULL AND plan_date < ?1 AND status = 'todo'
             ORDER BY plan_date ASC, position ASC, id ASC"
        );
        let mut stmt = conn.prepare(&sql)?;
        let rows = stmt.query_map([&today_str], map_task_row)?;
        let mut items = Vec::new();
        for r in rows {
            items.push(r?);
        }
        items
    } else {
        Vec::new()
    };

    Ok(TabData {
        tab,
        date,
        tasks,
        overdue,
        total,
    })
}

pub fn add_task(
    conn: &mut Connection,
    input: AddTaskInput,
    now: NaiveDateTime,
) -> ChecklistResult<Task> {
    let title = input.title.trim().to_string();
    if title.is_empty() || title.chars().count() > 300 {
        return Err(ChecklistError::InvalidInput(
            "Tiêu đề phải từ 1 đến 300 ký tự".into(),
        ));
    }
    let note = input.note.trim().to_string();

    let today = now.date();
    let plan_date = match input.target {
        TabKind::Today => Some(format_date(today)),
        TabKind::Tomorrow => Some(format_date(today + Duration::days(1))),
        TabKind::Backlog => None,
    };

    let lead_min = match input.remind_lead_min {
        Some(m) if (0..=1440).contains(&m) => m,
        Some(m) => {
            return Err(ChecklistError::InvalidInput(format!(
                "remind_lead_min không hợp lệ: {m}"
            )))
        }
        None => get_default_lead_min(conn)?,
    };

    let remind_time = input
        .remind_time
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());

    let fire_at = match (&plan_date, &remind_time) {
        (Some(pd), Some(rt)) => {
            let dt = compute_fire_at(pd, rt, lead_min)?;
            if dt <= now {
                return Err(ChecklistError::ReminderInPast);
            }
            Some(format_dt(dt))
        }
        (None, Some(rt)) => {
            // Backlog keeps remind_time dormant (fire_at = NULL), still validate format
            crate::parse_remind_time(rt)?;
            None
        }
        _ => None,
    };

    let tx = conn.transaction()?;

    // Enforce daily_limit atomically inside the write transaction
    if let Some(ref pd) = plan_date {
        let limit = get_daily_limit(&tx)?;
        if limit > 0 {
            let current: i64 = tx.query_row(
                "SELECT COUNT(1) FROM checklist_tasks
                 WHERE plan_date = ?1 AND status IN ('todo', 'done')",
                [pd],
                |r| r.get(0),
            )?;
            if current >= limit {
                return Err(ChecklistError::LimitReached {
                    day: pd.clone(),
                    limit,
                });
            }
        }
    }

    let next_pos: f64 = match &plan_date {
        Some(pd) => tx.query_row(
            "SELECT COALESCE(MAX(position), 0) + 1.0 FROM checklist_tasks WHERE plan_date = ?1",
            [pd],
            |r| r.get(0),
        )?,
        None => tx.query_row(
            "SELECT COALESCE(MAX(position), 0) + 1.0 FROM checklist_tasks WHERE plan_date IS NULL",
            [],
            |r| r.get(0),
        )?,
    };

    tx.execute(
        "INSERT INTO checklist_tasks
           (title, note, plan_date, hint_date, status, position, remind_time, remind_lead_min, fire_at)
         VALUES (?1, ?2, ?3, ?4, 'todo', ?5, ?6, ?7, ?8)",
        params![
            title,
            note,
            plan_date,
            input.hint_date,
            next_pos,
            remind_time,
            lead_min,
            fire_at
        ],
    )?;
    let id = tx.last_insert_rowid();
    tx.commit()?;

    get_task(conn, id)
}

pub fn update_task(conn: &mut Connection, input: UpdateTaskInput) -> ChecklistResult<Task> {
    let existing = get_task(conn, input.id)?;
    let title = match input.title {
        Some(t) => {
            let trimmed = t.trim().to_string();
            if trimmed.is_empty() || trimmed.chars().count() > 300 {
                return Err(ChecklistError::InvalidInput(
                    "Tiêu đề phải từ 1 đến 300 ký tự".into(),
                ));
            }
            trimmed
        }
        None => existing.title,
    };
    let note = match input.note {
        Some(n) => n.trim().to_string(),
        None => existing.note,
    };
    let hint_date = match input.hint_date {
        Some(h) => h,
        None => existing.hint_date,
    };

    let tx = conn.transaction()?;
    tx.execute(
        "UPDATE checklist_tasks
         SET title = ?1, note = ?2, hint_date = ?3, updated_at = datetime('now','localtime')
         WHERE id = ?4",
        params![title, note, hint_date, input.id],
    )?;
    tx.commit()?;
    get_task(conn, input.id)
}

pub fn set_done(conn: &mut Connection, id: i64, done: bool) -> ChecklistResult<Task> {
    let tx = conn.transaction()?;
    let changed = if done {
        tx.execute(
            "UPDATE checklist_tasks
             SET status = 'done',
                 completed_at = datetime('now','localtime'),
                 snoozed_until = NULL,
                 updated_at = datetime('now','localtime')
             WHERE id = ?1 AND status != 'dropped'",
            [id],
        )?
    } else {
        tx.execute(
            "UPDATE checklist_tasks
             SET status = 'todo',
                 completed_at = NULL,
                 updated_at = datetime('now','localtime')
             WHERE id = ?1 AND status != 'dropped'",
            [id],
        )?
    };
    tx.commit()?;
    if changed == 0 {
        return Err(ChecklistError::NotFound);
    }
    get_task(conn, id)
}

pub fn delete_task(conn: &mut Connection, id: i64) -> ChecklistResult<()> {
    let tx = conn.transaction()?;
    let changed = tx.execute(
        "UPDATE checklist_tasks
         SET status = 'dropped',
             snoozed_until = NULL,
             updated_at = datetime('now','localtime')
         WHERE id = ?1 AND status != 'dropped'",
        [id],
    )?;
    tx.commit()?;
    if changed == 0 {
        return Err(ChecklistError::NotFound);
    }
    Ok(())
}

/// Move a task to another bucket (`today` / `tomorrow` / `backlog`) and/or reorder before `before_id`.
/// Enforces `daily_limit` when entering a different day, recalculates `fire_at`, and normalizes
/// `position` if midpoint spacing drops below `1e-6`.
pub fn move_task(
    conn: &mut Connection,
    input: MoveTaskInput,
    now: NaiveDateTime,
) -> ChecklistResult<Task> {
    let existing = get_task(conn, input.id)?;
    if existing.status == "dropped" {
        return Err(ChecklistError::NotFound);
    }

    let today = now.date();
    let target_plan_date = match input.target {
        TabKind::Today => Some(format_date(today)),
        TabKind::Tomorrow => Some(format_date(today + Duration::days(1))),
        TabKind::Backlog => None,
    };

    let changing_bucket = existing.plan_date != target_plan_date;

    // Recalculate fire_at according to spec 3.7 #6 & #7
    let (new_fire_at, reset_fired) = match (&target_plan_date, &existing.remind_time) {
        (Some(pd), Some(rt)) => {
            if let Ok(dt) = compute_fire_at(pd, rt, existing.remind_lead_min) {
                if dt > now && existing.status == "todo" {
                    (Some(format_dt(dt)), true)
                } else {
                    // Past reminder after moving: do not fire, keep remind_time so UI shows "giờ nhắc đã qua"
                    (None, false)
                }
            } else {
                (None, false)
            }
        }
        // Moving to Backlog: keep remind_time dormant, fire_at = NULL
        (None, _) => (None, false),
        (_, None) => (None, false),
    };

    let tx = conn.transaction()?;

    // Enforce daily_limit if moving into a different day
    if changing_bucket {
        if let Some(ref pd) = target_plan_date {
            let limit = get_daily_limit(&tx)?;
            if limit > 0 {
                let current: i64 = tx.query_row(
                    "SELECT COUNT(1) FROM checklist_tasks
                     WHERE plan_date = ?1 AND status IN ('todo', 'done')",
                    [pd],
                    |r| r.get(0),
                )?;
                if current >= limit {
                    return Err(ChecklistError::LimitReached {
                        day: pd.clone(),
                        limit,
                    });
                }
            }
        }
    }

    // Compute new position
    let (new_pos, needs_normalize) = if let Some(before_id) = input.before_id.filter(|&b| b != input.id) {
        let before_pos: Option<f64> = match &target_plan_date {
            Some(pd) => tx
                .query_row(
                    "SELECT position FROM checklist_tasks
                     WHERE id = ?1 AND plan_date = ?2 AND status = 'todo'",
                    params![before_id, pd],
                    |r| r.get(0),
                )
                .optional()?,
            None => tx
                .query_row(
                    "SELECT position FROM checklist_tasks
                     WHERE id = ?1 AND plan_date IS NULL AND status = 'todo'",
                    params![before_id],
                    |r| r.get(0),
                )
                .optional()?,
        };

        if let Some(bp) = before_pos {
            let prev_pos: Option<f64> = match &target_plan_date {
                Some(pd) => tx
                    .query_row(
                        "SELECT MAX(position) FROM checklist_tasks
                         WHERE plan_date = ?1 AND status = 'todo' AND id != ?2 AND position < ?3",
                        params![pd, input.id, bp],
                        |r| r.get(0),
                    )
                    .optional()?
                    .flatten(),
                None => tx
                    .query_row(
                        "SELECT MAX(position) FROM checklist_tasks
                         WHERE plan_date IS NULL AND status = 'todo' AND id != ?1 AND position < ?2",
                        params![input.id, bp],
                        |r| r.get(0),
                    )
                    .optional()?
                    .flatten(),
            };
            match prev_pos {
                Some(pp) => {
                    let mid = (pp + bp) / 2.0;
                    (mid, (bp - pp).abs() < 1e-6)
                }
                None => (bp - 1.0, false),
            }
        } else {
            (next_position_in_bucket(&tx, target_plan_date.as_deref())?, false)
        }
    } else {
        // Place at the end of the target bucket (both cross-bucket moves and same-bucket drag-to-end)
        (next_position_in_bucket(&tx, target_plan_date.as_deref())?, false)
    };

    let next_fired_at: Option<String> = if reset_fired {
        None
    } else {
        existing.reminder_fired_at.clone()
    };

    tx.execute(
        "UPDATE checklist_tasks
         SET plan_date = ?1,
             position = ?2,
             fire_at = ?3,
             snoozed_until = NULL,
             reminder_fired_at = ?4,
             updated_at = datetime('now','localtime')
         WHERE id = ?5",
        params![
            target_plan_date,
            new_pos,
            new_fire_at,
            next_fired_at,
            input.id
        ],
    )?;

    if needs_normalize {
        normalize_positions(&tx, target_plan_date.as_deref())?;
    }

    tx.commit()?;
    get_task(conn, input.id)
}

fn next_position_in_bucket(conn: &Connection, plan_date: Option<&str>) -> ChecklistResult<f64> {
    let pos: f64 = match plan_date {
        Some(pd) => conn.query_row(
            "SELECT COALESCE(MAX(position), 0) + 1.0 FROM checklist_tasks WHERE plan_date = ?1",
            [pd],
            |r| r.get(0),
        )?,
        None => conn.query_row(
            "SELECT COALESCE(MAX(position), 0) + 1.0 FROM checklist_tasks WHERE plan_date IS NULL",
            [],
            |r| r.get(0),
        )?,
    };
    Ok(pos)
}

fn normalize_positions(conn: &Connection, plan_date: Option<&str>) -> ChecklistResult<()> {
    let ids: Vec<i64> = match plan_date {
        Some(pd) => {
            let mut stmt = conn.prepare(
                "SELECT id FROM checklist_tasks
                 WHERE plan_date = ?1 AND status = 'todo'
                 ORDER BY position ASC, id ASC",
            )?;
            let rows = stmt.query_map([pd], |r| r.get(0))?;
            rows.collect::<Result<Vec<_>, _>>()?
        }
        None => {
            let mut stmt = conn.prepare(
                "SELECT id FROM checklist_tasks
                 WHERE plan_date IS NULL AND status = 'todo'
                 ORDER BY position ASC, id ASC",
            )?;
            let rows = stmt.query_map([], |r| r.get(0))?;
            rows.collect::<Result<Vec<_>, _>>()?
        }
    };
    for (idx, id) in ids.iter().enumerate() {
        conn.execute(
            "UPDATE checklist_tasks SET position = ?1 WHERE id = ?2",
            params![(idx + 1) as f64, id],
        )?;
    }
    Ok(())
}

/// Return all pending rollover tasks (`status = 'todo'` and `plan_date < today`).
pub fn get_pending_rollover(conn: &Connection, today: NaiveDate) -> ChecklistResult<Vec<Task>> {
    let today_str = format_date(today);
    let sql = format!(
        "SELECT {TASK_COLS}
         FROM checklist_tasks
         WHERE plan_date IS NOT NULL AND plan_date < ?1 AND status = 'todo'
         ORDER BY plan_date ASC, position ASC, id ASC"
    );
    let mut stmt = conn.prepare(&sql)?;
    let rows = stmt.query_map([&today_str], map_task_row)?;
    let mut out = Vec::new();
    for r in rows {
        out.push(r?);
    }
    Ok(out)
}

/// Apply rollover decisions atomically in a single transaction.
/// Validates `daily_limit` for both Today and Tomorrow before mutating, increments `rollover_count`
/// when pushed to a new day, and recalculates `fire_at` (past reminders are cleared, not fired).
pub fn resolve_rollover(
    conn: &mut Connection,
    decisions: &[RolloverDecision],
    now: NaiveDateTime,
) -> ChecklistResult<usize> {
    if decisions.is_empty() {
        return Ok(0);
    }

    let today = now.date();
    let today_str = format_date(today);
    let tomorrow_str = format_date(today + Duration::days(1));

    let tx = conn.transaction()?;
    let limit = get_daily_limit(&tx)?;

    if limit > 0 {
        let add_today = decisions
            .iter()
            .filter(|d| d.action == RolloverAction::Today)
            .count() as i64;
        if add_today > 0 {
            let cur_today: i64 = tx.query_row(
                "SELECT COUNT(1) FROM checklist_tasks
                 WHERE plan_date = ?1 AND status IN ('todo', 'done')",
                [&today_str],
                |r| r.get(0),
            )?;
            if cur_today + add_today > limit {
                return Err(ChecklistError::LimitReached {
                    day: today_str,
                    limit,
                });
            }
        }

        let add_tomorrow = decisions
            .iter()
            .filter(|d| d.action == RolloverAction::Tomorrow)
            .count() as i64;
        if add_tomorrow > 0 {
            let cur_tomorrow: i64 = tx.query_row(
                "SELECT COUNT(1) FROM checklist_tasks
                 WHERE plan_date = ?1 AND status IN ('todo', 'done')",
                [&tomorrow_str],
                |r| r.get(0),
            )?;
            if cur_tomorrow + add_tomorrow > limit {
                return Err(ChecklistError::LimitReached {
                    day: tomorrow_str,
                    limit,
                });
            }
        }
    }

    let mut applied = 0usize;
    for dec in decisions {
        let task_row: Option<(Option<String>, i64)> = tx
            .query_row(
                "SELECT remind_time, remind_lead_min
                 FROM checklist_tasks
                 WHERE id = ?1 AND status = 'todo' AND plan_date IS NOT NULL AND plan_date < ?2",
                params![dec.id, &today_str],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .optional()?;

        let Some((remind_time, remind_lead_min)) = task_row else {
            continue;
        };

        match dec.action {
            RolloverAction::Today | RolloverAction::Tomorrow => {
                let target_date = if dec.action == RolloverAction::Today {
                    &today_str
                } else {
                    &tomorrow_str
                };
                let next_pos = next_position_in_bucket(&tx, Some(target_date))?;
                let new_fire_at = remind_time.as_deref().and_then(|rt| {
                    compute_fire_at(target_date, rt, remind_lead_min)
                        .ok()
                        .filter(|dt| *dt > now)
                        .map(format_dt)
                });
                tx.execute(
                    "UPDATE checklist_tasks
                     SET plan_date = ?1,
                         position = ?2,
                         rollover_count = rollover_count + 1,
                         fire_at = ?3,
                         snoozed_until = NULL,
                         reminder_fired_at = NULL,
                         updated_at = datetime('now','localtime')
                     WHERE id = ?4",
                    params![target_date, next_pos, new_fire_at, dec.id],
                )?;
            }
            RolloverAction::Backlog => {
                let next_pos = next_position_in_bucket(&tx, None)?;
                tx.execute(
                    "UPDATE checklist_tasks
                     SET plan_date = NULL,
                         position = ?1,
                         fire_at = NULL,
                         snoozed_until = NULL,
                         updated_at = datetime('now','localtime')
                     WHERE id = ?2",
                    params![next_pos, dec.id],
                )?;
            }
            RolloverAction::Drop => {
                tx.execute(
                    "UPDATE checklist_tasks
                     SET status = 'dropped',
                         fire_at = NULL,
                         snoozed_until = NULL,
                         updated_at = datetime('now','localtime')
                     WHERE id = ?1",
                    params![dec.id],
                )?;
            }
        }
        applied += 1;
    }

    tx.commit()?;
    Ok(applied)
}

/// Set, update, or clear (`remind_time = None`) a task's reminder.
/// Rejects past `fire_at` with `ReminderInPast` for scheduled tasks (Today/Tomorrow).
pub fn set_reminder(
    conn: &mut Connection,
    input: SetReminderInput,
    now: NaiveDateTime,
) -> ChecklistResult<Task> {
    let existing = get_task(conn, input.id)?;
    if existing.status == "dropped" {
        return Err(ChecklistError::NotFound);
    }

    let remind_time = input
        .remind_time
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());

    let lead_min = match input.remind_lead_min {
        Some(m) if (0..=1440).contains(&m) => m,
        Some(m) => {
            return Err(ChecklistError::InvalidInput(format!(
                "remind_lead_min không hợp lệ: {m}"
            )))
        }
        None => existing.remind_lead_min,
    };

    let fire_at = match (&existing.plan_date, &remind_time) {
        (Some(pd), Some(rt)) => {
            let dt = compute_fire_at(pd, rt, lead_min)?;
            if dt <= now {
                return Err(ChecklistError::ReminderInPast);
            }
            Some(format_dt(dt))
        }
        (None, Some(rt)) => {
            crate::parse_remind_time(rt)?;
            None
        }
        _ => None,
    };

    let tx = conn.transaction()?;
    tx.execute(
        "UPDATE checklist_tasks
         SET remind_time = ?1,
             remind_lead_min = ?2,
             fire_at = ?3,
             snoozed_until = NULL,
             reminder_fired_at = NULL,
             snooze_count = 0,
             updated_at = datetime('now','localtime')
         WHERE id = ?4",
        params![remind_time, lead_min, fire_at, input.id],
    )?;
    tx.commit()?;
    get_task(conn, input.id)
}

/// Flexible snooze supporting `minutes` (e.g. 10, 60) or `until` (`"evening"` or `'YYYY-MM-DD HH:MM'`).
/// Enforces max 5 snoozes per task and resets `reminder_fired_at = NULL`.
pub fn snooze_task_flexible(
    conn: &mut Connection,
    input: SnoozeInput,
    now: NaiveDateTime,
) -> ChecklistResult<Task> {
    let target_dt = if let Some(mins) = input.minutes {
        if !(1..=1440).contains(&mins) {
            return Err(ChecklistError::InvalidInput(
                "Số phút hoãn phải từ 1 đến 1440".into(),
            ));
        }
        now + Duration::minutes(mins)
    } else if let Some(ref until_raw) = input.until {
        let trimmed = until_raw.trim();
        if trimmed.eq_ignore_ascii_case("evening") {
            let evening_str =
                get_setting(conn, "evening_snooze_time")?.unwrap_or_else(|| "19:00".to_string());
            let evening_time = crate::parse_remind_time(&evening_str)?;
            let today_evening = NaiveDateTime::new(now.date(), evening_time);
            if today_evening > now {
                today_evening
            } else {
                NaiveDateTime::new(now.date() + Duration::days(1), evening_time)
            }
        } else {
            let parsed = crate::parse_dt(trimmed)?;
            if parsed <= now {
                return Err(ChecklistError::ReminderInPast);
            }
            parsed
        }
    } else {
        now + Duration::minutes(10)
    };

    let tx = conn.transaction()?;
    let snooze_count: i64 = tx
        .query_row(
            "SELECT snooze_count FROM checklist_tasks WHERE id = ?1 AND status = 'todo'",
            [input.id],
            |r| r.get(0),
        )
        .optional()?
        .ok_or(ChecklistError::NotFound)?;
    if snooze_count >= 5 {
        return Err(ChecklistError::SnoozeLimit);
    }

    let until_str = format_dt(target_dt);
    tx.execute(
        "UPDATE checklist_tasks
         SET snoozed_until = ?1,
             fire_at = COALESCE(fire_at, ?1),
             reminder_fired_at = NULL,
             snooze_count = snooze_count + 1,
             updated_at = datetime('now','localtime')
         WHERE id = ?2",
        params![until_str, input.id],
    )?;
    tx.commit()?;
    get_task(conn, input.id)
}

/// Recompute `fire_at` for all active pending reminders (called on scheduler startup per spec 5).
/// Intentionally skips rows with `fire_at IS NULL` (e.g. dormant backlog tasks or past reminders
/// left disabled after rollover/restore).
pub fn recompute_all_fire_at(conn: &mut Connection) -> ChecklistResult<usize> {
    let rows: Vec<(i64, String, String, i64)> = {
        let mut stmt = conn.prepare(
            "SELECT id, plan_date, remind_time, remind_lead_min
             FROM checklist_tasks
             WHERE status = 'todo' AND plan_date IS NOT NULL AND remind_time IS NOT NULL
               AND fire_at IS NOT NULL AND reminder_fired_at IS NULL",
        )?;
        let iter = stmt.query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)))?;
        iter.collect::<Result<Vec<_>, _>>()?
    };

    let tx = conn.transaction()?;
    let mut updated = 0usize;
    for (id, pd, rt, lead) in rows {
        if let Ok(dt) = compute_fire_at(&pd, &rt, lead) {
            let fire_str = format_dt(dt);
            tx.execute(
                "UPDATE checklist_tasks SET fire_at = ?1 WHERE id = ?2",
                params![fire_str, id],
            )?;
            updated += 1;
        }
    }
    tx.commit()?;
    Ok(updated)
}

/// Restore a `dropped` or `done` task back into `today`, `tomorrow`, or `backlog` (Undo / History).
/// Respects `daily_limit` and never re-fires a past reminder (spec 9 #7).
pub fn restore_task(
    conn: &mut Connection,
    id: i64,
    target: TabKind,
    now: NaiveDateTime,
) -> ChecklistResult<Task> {
    let existing = get_task(conn, id)?;
    let today = now.date();
    let target_plan_date = match target {
        TabKind::Today => Some(format_date(today)),
        TabKind::Tomorrow => Some(format_date(today + Duration::days(1))),
        TabKind::Backlog => None,
    };

    let new_fire_at = match (&target_plan_date, &existing.remind_time) {
        (Some(pd), Some(rt)) => compute_fire_at(pd, rt, existing.remind_lead_min)
            .ok()
            .filter(|dt| *dt > now)
            .map(format_dt),
        _ => None,
    };

    let tx = conn.transaction()?;
    if let Some(ref pd) = target_plan_date {
        let limit = get_daily_limit(&tx)?;
        if limit > 0 {
            let current: i64 = tx.query_row(
                "SELECT COUNT(1) FROM checklist_tasks
                 WHERE plan_date = ?1 AND status IN ('todo', 'done') AND id != ?2",
                params![pd, id],
                |r| r.get(0),
            )?;
            if current >= limit {
                return Err(ChecklistError::LimitReached {
                    day: pd.clone(),
                    limit,
                });
            }
        }
    }

    let next_pos = next_position_in_bucket(&tx, target_plan_date.as_deref())?;
    let next_fired_at: Option<String> = if new_fire_at.is_some() {
        None
    } else {
        existing.reminder_fired_at.clone()
    };

    tx.execute(
        "UPDATE checklist_tasks
         SET status = 'todo',
             plan_date = ?1,
             position = ?2,
             completed_at = NULL,
             fire_at = ?3,
             snoozed_until = NULL,
             reminder_fired_at = ?4,
             updated_at = datetime('now','localtime')
         WHERE id = ?5",
        params![target_plan_date, next_pos, new_fire_at, next_fired_at, id],
    )?;
    tx.commit()?;
    get_task(conn, id)
}

/// Fetch completed (`done`) and soft-deleted (`dropped`) tasks with optional date range & pagination.
pub fn get_history(
    conn: &Connection,
    from: Option<&str>,
    to: Option<&str>,
    limit: Option<i64>,
    offset: Option<i64>,
) -> ChecklistResult<HistoryData> {
    let lim = limit.unwrap_or(50).clamp(1, 500);
    let off = offset.unwrap_or(0).max(0);
    let from_val = from.map(str::trim).filter(|s| !s.is_empty());
    let to_val = to.map(str::trim).filter(|s| !s.is_empty());

    let total: i64 = conn.query_row(
        "SELECT COUNT(1)
         FROM checklist_tasks
         WHERE status IN ('done', 'dropped')
           AND (?1 IS NULL OR substr(COALESCE(completed_at, updated_at), 1, 10) >= ?1)
           AND (?2 IS NULL OR substr(COALESCE(completed_at, updated_at), 1, 10) <= ?2)",
        params![from_val, to_val],
        |r| r.get(0),
    )?;

    let sql = format!(
        "SELECT {TASK_COLS}
         FROM checklist_tasks
         WHERE status IN ('done', 'dropped')
           AND (?1 IS NULL OR substr(COALESCE(completed_at, updated_at), 1, 10) >= ?1)
           AND (?2 IS NULL OR substr(COALESCE(completed_at, updated_at), 1, 10) <= ?2)
         ORDER BY COALESCE(completed_at, updated_at) DESC, id DESC
         LIMIT ?3 OFFSET ?4"
    );
    let mut stmt = conn.prepare(&sql)?;
    let rows = stmt.query_map(params![from_val, to_val, lim, off], map_task_row)?;
    let mut items = Vec::new();
    for r in rows {
        items.push(r?);
    }

    Ok(HistoryData { items, total })
}

/// Permanently remove `done`/`dropped` history records older than `older_than_days` (spec 8).
pub fn purge_old_history(
    conn: &mut Connection,
    older_than_days: i64,
    now: NaiveDateTime,
) -> ChecklistResult<usize> {
    if !(1..=3650).contains(&older_than_days) {
        return Err(ChecklistError::InvalidInput(
            "Số ngày dọn lịch sử phải từ 1 đến 3650".into(),
        ));
    }
    let cutoff = format_date(now.date() - Duration::days(older_than_days));
    let tx = conn.transaction()?;
    let deleted = tx.execute(
        "DELETE FROM checklist_tasks
         WHERE status IN ('done', 'dropped')
           AND substr(COALESCE(completed_at, updated_at), 1, 10) < ?1",
        [&cutoff],
    )?;
    tx.commit()?;
    Ok(deleted)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::parse_dt;

    fn mem_conn() -> Connection {
        let conn = Connection::open_in_memory().unwrap();
        conn.execute_batch(SCHEMA_SQL).unwrap();
        conn
    }

    #[test]
    fn db_check_rejects_24_00() {
        let conn = mem_conn();
        let res = conn.execute(
            "INSERT INTO checklist_tasks (title, plan_date, remind_time) VALUES ('x', '2026-12-14', '24:00')",
            [],
        );
        assert!(res.is_err());
    }

    #[test]
    fn snooze_resets_reminder_fired_at_so_scheduler_sees_it() {
        let mut conn = mem_conn();
        let now = parse_dt("2026-12-14 14:00").unwrap();
        let id = insert_task_with_reminder(&mut conn, "Họp nhóm", "", "2026-12-14", "14:30", 0, now)
            .unwrap();

        // Fire reminder
        mark_fired(&mut conn, &[id], parse_dt("2026-12-14 14:30").unwrap()).unwrap();
        assert!(next_due_task(&conn).unwrap().is_none());

        // Snooze 10 minutes -> must reappear in next_due_task!
        let until = snooze_task(&mut conn, id, 10, parse_dt("2026-12-14 14:30").unwrap()).unwrap();
        assert_eq!(until, "2026-12-14 14:40");
        let next = next_due_task(&conn).unwrap().expect("snoozed task must be scheduled");
        assert_eq!(next.id, id);
        assert_eq!(next.due, "2026-12-14 14:40");
        assert_eq!(next.snooze_count, 1);
    }

    #[test]
    fn snooze_limit_enforced_at_5() {
        let mut conn = mem_conn();
        let now = parse_dt("2026-12-14 14:00").unwrap();
        let id = insert_task_with_reminder(&mut conn, "Test", "", "2026-12-14", "14:30", 0, now)
            .unwrap();
        for _ in 0..5 {
            snooze_task(&mut conn, id, 10, now).unwrap();
        }
        let err = snooze_task(&mut conn, id, 10, now).unwrap_err();
        assert!(matches!(err, ChecklistError::SnoozeLimit));
    }

    #[test]
    fn add_task_enforces_daily_limit_and_allows_backlog() {
        let mut conn = mem_conn();
        set_setting(&conn, "daily_limit", "2").unwrap();
        let now = parse_dt("2026-12-14 09:00").unwrap();

        let t1 = add_task(
            &mut conn,
            AddTaskInput {
                title: "Việc 1".into(),
                target: TabKind::Today,
                note: "".into(),
                hint_date: None,
                remind_time: None,
                remind_lead_min: None,
            },
            now,
        )
        .unwrap();
        let _t2 = add_task(
            &mut conn,
            AddTaskInput {
                title: "Việc 2".into(),
                target: TabKind::Today,
                note: "".into(),
                hint_date: None,
                remind_time: Some("14:30".into()),
                remind_lead_min: Some(0),
            },
            now,
        )
        .unwrap();

        // Mark t1 done: still counts toward daily_limit per spec 3.3
        set_done(&mut conn, t1.id, true).unwrap();

        let err = add_task(
            &mut conn,
            AddTaskInput {
                title: "Việc 3".into(),
                target: TabKind::Today,
                note: "".into(),
                hint_date: None,
                remind_time: None,
                remind_lead_min: None,
            },
            now,
        )
        .unwrap_err();
        assert!(matches!(err, ChecklistError::LimitReached { limit: 2, .. }));

        // Backlog is never blocked
        let b = add_task(
            &mut conn,
            AddTaskInput {
                title: "Ý tưởng".into(),
                target: TabKind::Backlog,
                note: "".into(),
                hint_date: None,
                remind_time: None,
                remind_lead_min: None,
            },
            now,
        )
        .unwrap();
        assert!(b.plan_date.is_none());

        // Soft delete frees a slot on Today
        delete_task(&mut conn, t1.id).unwrap();
        let summary = get_summary(&conn, now.date()).unwrap();
        assert_eq!(summary.today.n, 1);
        assert_eq!(summary.today.limit, 2);
        assert_eq!(summary.backlog_count, 1);
        assert_eq!(summary.pending_reminders, 1);
    }

    #[test]
    fn get_tab_orders_timed_todo_then_untimed_todo_then_done() {
        let mut conn = mem_conn();
        let now = parse_dt("2026-12-14 08:00").unwrap();

        let untimed = add_task(
            &mut conn,
            AddTaskInput {
                title: "Không giờ".into(),
                target: TabKind::Today,
                note: "".into(),
                hint_date: None,
                remind_time: None,
                remind_lead_min: None,
            },
            now,
        )
        .unwrap();
        let late = add_task(
            &mut conn,
            AddTaskInput {
                title: "Họp 17h".into(),
                target: TabKind::Today,
                note: "".into(),
                hint_date: None,
                remind_time: Some("17:00".into()),
                remind_lead_min: Some(0),
            },
            now,
        )
        .unwrap();
        let early = add_task(
            &mut conn,
            AddTaskInput {
                title: "Họp 10h".into(),
                target: TabKind::Today,
                note: "".into(),
                hint_date: None,
                remind_time: Some("10:00".into()),
                remind_lead_min: Some(0),
            },
            now,
        )
        .unwrap();
        let done_item = add_task(
            &mut conn,
            AddTaskInput {
                title: "Đã xong".into(),
                target: TabKind::Today,
                note: "".into(),
                hint_date: None,
                remind_time: Some("09:00".into()),
                remind_lead_min: Some(0),
            },
            now,
        )
        .unwrap();
        set_done(&mut conn, done_item.id, true).unwrap();

        let tab = get_tab(&conn, TabKind::Today, now.date(), None, None, None).unwrap();
        let ids: Vec<i64> = tab.tasks.iter().map(|t| t.id).collect();
        assert_eq!(ids, vec![early.id, late.id, untimed.id, done_item.id]);
    }

    #[test]
    fn move_task_between_backlog_and_today_updates_fire_at_and_respects_limit() {
        let mut conn = mem_conn();
        set_setting(&conn, "daily_limit", "1").unwrap();
        let now = parse_dt("2026-12-14 09:00").unwrap();

        let t = add_task(
            &mut conn,
            AddTaskInput {
                title: "Gọi điện".into(),
                target: TabKind::Today,
                note: "".into(),
                hint_date: None,
                remind_time: Some("14:30".into()),
                remind_lead_min: Some(0),
            },
            now,
        )
        .unwrap();
        assert_eq!(t.fire_at.as_deref(), Some("2026-12-14 14:30"));

        // Move to Backlog: keeps remind_time dormant, clears fire_at
        let in_backlog = move_task(
            &mut conn,
            MoveTaskInput {
                id: t.id,
                target: TabKind::Backlog,
                before_id: None,
            },
            now,
        )
        .unwrap();
        assert!(in_backlog.plan_date.is_none());
        assert_eq!(in_backlog.remind_time.as_deref(), Some("14:30"));
        assert!(in_backlog.fire_at.is_none());

        // Move to Tomorrow: reactivates fire_at for tomorrow
        let in_tomorrow = move_task(
            &mut conn,
            MoveTaskInput {
                id: t.id,
                target: TabKind::Tomorrow,
                before_id: None,
            },
            now,
        )
        .unwrap();
        assert_eq!(in_tomorrow.plan_date.as_deref(), Some("2026-12-15"));
        assert_eq!(in_tomorrow.fire_at.as_deref(), Some("2026-12-15 14:30"));

        // Fill Today to limit (1) then moving back to Today must fail with LimitReached
        add_task(
            &mut conn,
            AddTaskInput {
                title: "Chiếm chỗ".into(),
                target: TabKind::Today,
                note: "".into(),
                hint_date: None,
                remind_time: None,
                remind_lead_min: None,
            },
            now,
        )
        .unwrap();

        let err = move_task(
            &mut conn,
            MoveTaskInput {
                id: t.id,
                target: TabKind::Today,
                before_id: None,
            },
            now,
        )
        .unwrap_err();
        assert!(matches!(err, ChecklistError::LimitReached { limit: 1, .. }));
    }

    #[test]
    fn backlog_search_and_hint_date_prioritization() {
        let mut conn = mem_conn();
        let now = parse_dt("2026-12-14 09:00").unwrap();

        let normal = add_task(
            &mut conn,
            AddTaskInput {
                title: "Đọc sách Rust".into(),
                target: TabKind::Backlog,
                note: "".into(),
                hint_date: Some("2026-12-20".into()),
                remind_time: None,
                remind_lead_min: None,
            },
            now,
        )
        .unwrap();
        let due_hint = add_task(
            &mut conn,
            AddTaskInput {
                title: "Nộp báo cáo".into(),
                target: TabKind::Backlog,
                note: "Gửi sếp".into(),
                hint_date: Some("2026-12-15".into()), // <= tomorrow -> prioritized
                remind_time: None,
                remind_lead_min: None,
            },
            now,
        )
        .unwrap();

        let tab = get_tab(&conn, TabKind::Backlog, now.date(), None, None, None).unwrap();
        assert_eq!(tab.tasks[0].id, due_hint.id);
        assert_eq!(tab.tasks[1].id, normal.id);

        let filtered =
            get_tab(&conn, TabKind::Backlog, now.date(), None, None, Some("Rust")).unwrap();
        assert_eq!(filtered.total, 1);
        assert_eq!(filtered.tasks[0].id, normal.id);
    }

    #[test]
    fn reorder_within_same_bucket_and_update_daily_limit() {
        let mut conn = mem_conn();
        let now = parse_dt("2026-12-14 09:00").unwrap();

        let a = add_task(
            &mut conn,
            AddTaskInput {
                title: "A".into(),
                target: TabKind::Today,
                note: "".into(),
                hint_date: None,
                remind_time: None,
                remind_lead_min: None,
            },
            now,
        )
        .unwrap();
        let b = add_task(
            &mut conn,
            AddTaskInput {
                title: "B".into(),
                target: TabKind::Today,
                note: "".into(),
                hint_date: None,
                remind_time: None,
                remind_lead_min: None,
            },
            now,
        )
        .unwrap();
        let c = add_task(
            &mut conn,
            AddTaskInput {
                title: "C".into(),
                target: TabKind::Today,
                note: "".into(),
                hint_date: None,
                remind_time: None,
                remind_lead_min: None,
            },
            now,
        )
        .unwrap();

        // Move C before A -> order should be C, A, B
        move_task(
            &mut conn,
            MoveTaskInput {
                id: c.id,
                target: TabKind::Today,
                before_id: Some(a.id),
            },
            now,
        )
        .unwrap();
        let tab = get_tab(&conn, TabKind::Today, now.date(), None, None, None).unwrap();
        let ids: Vec<i64> = tab.tasks.iter().map(|t| t.id).collect();
        assert_eq!(ids, vec![c.id, a.id, b.id]);

        // Move C to end (before_id: None) -> order should be A, B, C
        move_task(
            &mut conn,
            MoveTaskInput {
                id: c.id,
                target: TabKind::Today,
                before_id: None,
            },
            now,
        )
        .unwrap();
        let tab2 = get_tab(&conn, TabKind::Today, now.date(), None, None, None).unwrap();
        let ids2: Vec<i64> = tab2.tasks.iter().map(|t| t.id).collect();
        assert_eq!(ids2, vec![a.id, b.id, c.id]);

        // Lower daily_limit below existing count (2 < 3): does not delete anything, blocks new add
        let settings = update_settings(
            &mut conn,
            UpdateSettingsInput {
                daily_limit: Some(2),
                ..Default::default()
            },
        )
        .unwrap();
        assert_eq!(settings.daily_limit, 2);
        let err = add_task(
            &mut conn,
            AddTaskInput {
                title: "D".into(),
                target: TabKind::Today,
                note: "".into(),
                hint_date: None,
                remind_time: None,
                remind_lead_min: None,
            },
            now,
        )
        .unwrap_err();
        assert!(matches!(err, ChecklistError::LimitReached { limit: 2, .. }));

        // Disable limit (0) -> allows adding D
        update_settings(
            &mut conn,
            UpdateSettingsInput {
                daily_limit: Some(0),
                ..Default::default()
            },
        )
        .unwrap();
        assert!(add_task(
            &mut conn,
            AddTaskInput {
                title: "D".into(),
                target: TabKind::Today,
                note: "".into(),
                hint_date: None,
                remind_time: None,
                remind_lead_min: None,
            },
            now,
        )
        .is_ok());
    }

    #[test]
    fn resolve_rollover_is_atomic_and_updates_rollover_count_and_fire_at() {
        let mut conn = mem_conn();
        set_setting(&conn, "daily_limit", "1").unwrap();

        // Seed 2 overdue tasks from yesterday (2026-12-13)
        conn.execute(
            "INSERT INTO checklist_tasks (title, plan_date, remind_time, remind_lead_min, fire_at, rollover_count)
             VALUES ('Quá hạn 1', '2026-12-13', '10:00', 0, '2026-12-13 10:00', 2)",
            [],
        )
        .unwrap();
        let id1 = conn.last_insert_rowid();
        conn.execute(
            "INSERT INTO checklist_tasks (title, plan_date, remind_time, remind_lead_min, fire_at, rollover_count)
             VALUES ('Quá hạn 2', '2026-12-13', '18:00', 0, '2026-12-13 18:00', 0)",
            [],
        )
        .unwrap();
        let id2 = conn.last_insert_rowid();

        let now = parse_dt("2026-12-14 15:00").unwrap();
        let pending = get_pending_rollover(&conn, now.date()).unwrap();
        assert_eq!(pending.len(), 2);

        // Sending both to Today violates daily_limit=1 -> entire tx must fail atomically
        let err = resolve_rollover(
            &mut conn,
            &[
                RolloverDecision {
                    id: id1,
                    action: RolloverAction::Today,
                },
                RolloverDecision {
                    id: id2,
                    action: RolloverAction::Today,
                },
            ],
            now,
        )
        .unwrap_err();
        assert!(matches!(err, ChecklistError::LimitReached { limit: 1, .. }));
        assert_eq!(get_pending_rollover(&conn, now.date()).unwrap().len(), 2);

        // Send id1 -> Today (10:00 is in past at 15:00 -> fire_at NULL, rollover_count 2->3)
        // Send id2 -> Tomorrow (18:00 tomorrow -> fire_at active, rollover_count 0->1)
        let applied = resolve_rollover(
            &mut conn,
            &[
                RolloverDecision {
                    id: id1,
                    action: RolloverAction::Today,
                },
                RolloverDecision {
                    id: id2,
                    action: RolloverAction::Tomorrow,
                },
            ],
            now,
        )
        .unwrap();
        assert_eq!(applied, 2);
        assert!(get_pending_rollover(&conn, now.date()).unwrap().is_empty());

        let t1 = get_task(&conn, id1).unwrap();
        assert_eq!(t1.plan_date.as_deref(), Some("2026-12-14"));
        assert_eq!(t1.rollover_count, 3);
        assert!(t1.fire_at.is_none()); // 10:00 already passed at 15:00

        let t2 = get_task(&conn, id2).unwrap();
        assert_eq!(t2.plan_date.as_deref(), Some("2026-12-15"));
        assert_eq!(t2.rollover_count, 1);
        assert_eq!(t2.fire_at.as_deref(), Some("2026-12-15 18:00"));
    }

    #[test]
    fn set_reminder_and_flexible_evening_snooze() {
        let mut conn = mem_conn();
        set_setting(&conn, "evening_snooze_time", "19:00").unwrap();
        let now = parse_dt("2026-12-14 14:00").unwrap();

        let t = add_task(
            &mut conn,
            AddTaskInput {
                title: "Gọi khách hàng".into(),
                target: TabKind::Today,
                note: "".into(),
                hint_date: None,
                remind_time: None,
                remind_lead_min: None,
            },
            now,
        )
        .unwrap();

        // Past reminder rejected
        let past_err = set_reminder(
            &mut conn,
            SetReminderInput {
                id: t.id,
                remind_time: Some("13:00".into()),
                remind_lead_min: Some(0),
            },
            now,
        )
        .unwrap_err();
        assert!(matches!(past_err, ChecklistError::ReminderInPast));

        // Valid reminder with 15 min lead
        let updated = set_reminder(
            &mut conn,
            SetReminderInput {
                id: t.id,
                remind_time: Some("15:00".into()),
                remind_lead_min: Some(15),
            },
            now,
        )
        .unwrap();
        assert_eq!(updated.fire_at.as_deref(), Some("2026-12-14 14:45"));

        // Snooze to evening -> 19:00 today, resets reminder_fired_at
        mark_fired(&mut conn, &[t.id], parse_dt("2026-12-14 14:45").unwrap()).unwrap();
        let snoozed = snooze_task_flexible(
            &mut conn,
            SnoozeInput {
                id: t.id,
                minutes: None,
                until: Some("evening".into()),
            },
            parse_dt("2026-12-14 14:45").unwrap(),
        )
        .unwrap();
        assert_eq!(snoozed.snoozed_until.as_deref(), Some("2026-12-14 19:00"));
        assert!(snoozed.reminder_fired_at.is_none());
        assert_eq!(snoozed.snooze_count, 1);

        // Clear reminder
        let cleared = set_reminder(
            &mut conn,
            SetReminderInput {
                id: t.id,
                remind_time: None,
                remind_lead_min: Some(0),
            },
            now,
        )
        .unwrap();
        assert!(cleared.remind_time.is_none());
        assert!(cleared.fire_at.is_none());
    }

    #[test]
    fn history_restore_does_not_refire_past_reminder_and_purge_works() {
        let mut conn = mem_conn();
        let morning = parse_dt("2026-12-14 09:00").unwrap();
        let t = add_task(
            &mut conn,
            AddTaskInput {
                title: "Họp sáng".into(),
                target: TabKind::Today,
                note: "".into(),
                hint_date: None,
                remind_time: Some("10:00".into()),
                remind_lead_min: Some(0),
            },
            morning,
        )
        .unwrap();

        delete_task(&mut conn, t.id).unwrap();
        let hist = get_history(&conn, None, None, Some(50), Some(0)).unwrap();
        assert_eq!(hist.total, 1);
        assert_eq!(hist.items[0].status, "dropped");

        // Restore at 15:00 (after 10:00) -> status returns to todo, fire_at must be NULL (spec 9 #7)
        let afternoon = parse_dt("2026-12-14 15:00").unwrap();
        let restored = restore_task(&mut conn, t.id, TabKind::Today, afternoon).unwrap();
        assert_eq!(restored.status, "todo");
        assert!(restored.fire_at.is_none());

        // recompute_all_fire_at must NOT resurrect intentionally disabled (fire_at IS NULL) reminders
        assert_eq!(recompute_all_fire_at(&mut conn).unwrap(), 0);
        assert!(get_task(&conn, t.id).unwrap().fire_at.is_none());

        // Seed an old done record and verify purge_old_history removes only old records
        conn.execute(
            "INSERT INTO checklist_tasks (title, status, completed_at) VALUES ('Cũ', 'done', '2026-01-01 10:00:00')",
            [],
        )
        .unwrap();
        let purged = purge_old_history(&mut conn, 30, afternoon).unwrap();
        assert_eq!(purged, 1);
    }
}

