use std::path::Path;

use chrono::{Duration, Local, NaiveDate, NaiveDateTime};
use rusqlite::{params, Connection, OptionalExtension, Row};

use crate::models::{
    AddTaskInput, ChecklistSummary, DayCount, TabData, TabKind, Task, UpdateTaskInput,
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
            let total: i64 = conn.query_row(
                "SELECT COUNT(1) FROM checklist_tasks WHERE plan_date IS NULL AND status = 'todo'",
                [],
                |r| r.get(0),
            )?;
            let sql = format!(
                "SELECT {TASK_COLS}
                 FROM checklist_tasks
                 WHERE plan_date IS NULL AND status = 'todo'
                 ORDER BY position ASC, id ASC
                 LIMIT ?1 OFFSET ?2"
            );
            let mut stmt = conn.prepare(&sql)?;
            let rows = stmt.query_map(params![lim, off], map_task_row)?;
            let mut items = Vec::new();
            for r in rows {
                items.push(r?);
            }
            (None, items, total)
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

        let tab = get_tab(&conn, TabKind::Today, now.date(), None, None).unwrap();
        let ids: Vec<i64> = tab.tasks.iter().map(|t| t.id).collect();
        assert_eq!(ids, vec![early.id, late.id, untimed.id, done_item.id]);
    }
}

