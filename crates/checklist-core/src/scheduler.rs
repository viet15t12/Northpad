use std::time::Duration;

use chrono::{Duration as ChronoDuration, NaiveDateTime};
use rusqlite::Connection;

use crate::db::{count_today_todo, due_tasks_up_to, get_setting, mark_fired, next_due_task, set_setting, DueTask};
use crate::{format_dt, parse_dt, parse_remind_time, ChecklistResult};

pub const MAX_SLEEP_WITH_REMINDER: Duration = Duration::from_secs(5 * 60);
pub const MAX_SLEEP_IDLE: Duration = Duration::from_secs(30 * 60);
pub const DEFAULT_MISSED_WINDOW_HOURS: i64 = 6;

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum SchedulerAction {
    FireTasks(Vec<DueTask>),
    FireMissedBatch(Vec<DueTask>),
    FireReview { today_todo_count: i64 },
}

/// Compute next sleep duration given earliest task due and optional review reminder time.
pub fn compute_sleep_duration(
    conn: &Connection,
    now: NaiveDateTime,
) -> ChecklistResult<(Duration, Option<String>)> {
    let mut earliest: Option<(NaiveDateTime, String)> = None;

    if let Some(task) = next_due_task(conn)? {
        if let Ok(dt) = parse_dt(&task.due) {
            earliest = Some((dt, format!("task#{}:{}", task.id, task.due)));
        }
    }

    if let Some(review_dt) = next_review_due(conn, now)? {
        let label = format!("review:{}", format_dt(review_dt));
        match &earliest {
            Some((t, _)) if review_dt < *t => earliest = Some((review_dt, label)),
            None => earliest = Some((review_dt, label)),
            _ => {}
        }
    }

    match earliest {
        Some((target, label)) => {
            let diff = target.signed_duration_since(now);
            if diff <= ChronoDuration::zero() {
                Ok((Duration::from_secs(0), Some(label)))
            } else {
                let secs = diff.num_seconds().max(1) as u64;
                Ok((Duration::from_secs(secs).min(MAX_SLEEP_WITH_REMINDER), Some(label)))
            }
        }
        None => Ok((MAX_SLEEP_IDLE, None)),
    }
}

/// Compute next review_remind_time occurrence if enabled and not yet fired today.
pub fn next_review_due(
    conn: &Connection,
    now: NaiveDateTime,
) -> ChecklistResult<Option<NaiveDateTime>> {
    let Some(raw) = get_setting(conn, "review_remind_time")? else {
        return Ok(None);
    };
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Ok(None);
    }
    let time = match parse_remind_time(trimmed) {
        Ok(t) => t,
        Err(_) => return Ok(None),
    };
    let today_str = now.date().format("%Y-%m-%d").to_string();
    let last_fired = get_setting(conn, "review_last_fired_date")?.unwrap_or_default();
    if last_fired == today_str {
        // Already fired today; schedule for tomorrow
        let tomorrow = now.date() + ChronoDuration::days(1);
        return Ok(Some(NaiveDateTime::new(tomorrow, time)));
    }
    Ok(Some(NaiveDateTime::new(now.date(), time)))
}

/// Detect wall-clock jump (e.g. after system suspend/resume) per spec 6.2 #8.
pub fn is_clock_jump(expected_sleep: Duration, actual_wall_elapsed: ChronoDuration) -> bool {
    if expected_sleep < Duration::from_secs(5) {
        return false;
    }
    let actual_secs = actual_wall_elapsed.num_seconds();
    actual_secs < 0 || (actual_secs as u64) > expected_sleep.as_secs().saturating_mul(2)
}

/// Process catch-up (missed reminders) on startup or after wall-clock jump.
pub fn process_missed_catchup(
    conn: &mut Connection,
    now: NaiveDateTime,
) -> ChecklistResult<Option<SchedulerAction>> {
    let window_hours = get_setting(conn, "missed_window_hours")?
        .and_then(|v| v.parse::<i64>().ok())
        .unwrap_or(DEFAULT_MISSED_WINDOW_HOURS);
    let now_str = format_dt(now);
    let overdue = due_tasks_up_to(conn, &now_str)?;
    if overdue.is_empty() {
        return Ok(None);
    }

    let cutoff = now - ChronoDuration::hours(window_hours);
    let mut notify_batch = Vec::new();
    let mut all_ids = Vec::new();

    for task in overdue {
        all_ids.push(task.id);
        if let Ok(due_dt) = parse_dt(&task.due) {
            if due_dt >= cutoff {
                notify_batch.push(task);
            }
        }
    }

    mark_fired(conn, &all_ids, now)?;

    if notify_batch.is_empty() {
        Ok(None)
    } else {
        Ok(Some(SchedulerAction::FireMissedBatch(notify_batch)))
    }
}

/// Process normal due tick (batching tasks due within 60 seconds + checking review_remind_time).
pub fn process_tick(
    conn: &mut Connection,
    now: NaiveDateTime,
) -> ChecklistResult<Vec<SchedulerAction>> {
    let mut actions = Vec::new();
    let batch_threshold = format_dt(now + ChronoDuration::seconds(60));
    let due = due_tasks_up_to(conn, &batch_threshold)?;
    let ready: Vec<DueTask> = due
        .into_iter()
        .filter(|t| parse_dt(&t.due).map(|dt| dt <= now).unwrap_or(false))
        .collect();

    if !ready.is_empty() {
        // Also grab any tasks due within the next 60s to batch per spec 6.3
        let batched = due_tasks_up_to(conn, &batch_threshold)?;
        let ids: Vec<i64> = batched.iter().map(|t| t.id).collect();
        mark_fired(conn, &ids, now)?;
        actions.push(SchedulerAction::FireTasks(batched));
    }

    if let Some(review_dt) = next_review_due(conn, now)? {
        if review_dt <= now {
            let today_str = now.date().format("%Y-%m-%d").to_string();
            set_setting(conn, "review_last_fired_date", &today_str)?;
            let todo_count = count_today_todo(conn, &today_str)?;
            if todo_count > 0 {
                actions.push(SchedulerAction::FireReview {
                    today_todo_count: todo_count,
                });
            }
        }
    }

    Ok(actions)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::{insert_task_with_reminder, SCHEMA_SQL};

    fn mem_conn() -> Connection {
        let conn = Connection::open_in_memory().unwrap();
        conn.execute_batch(SCHEMA_SQL).unwrap();
        conn
    }

    #[test]
    fn sleep_cap_and_clock_jump_detection() {
        let mut conn = mem_conn();
        let now = parse_dt("2026-12-14 10:00").unwrap();

        // Idle -> 30 min cap
        let (dur, next) = compute_sleep_duration(&conn, now).unwrap();
        assert_eq!(dur, MAX_SLEEP_IDLE);
        assert!(next.is_none());

        // Task 2 hours away -> capped at 5 min
        insert_task_with_reminder(&mut conn, "Họp", "", "2026-12-14", "12:00", 0, now).unwrap();
        let (dur, _) = compute_sleep_duration(&conn, now).unwrap();
        assert_eq!(dur, MAX_SLEEP_WITH_REMINDER);

        // Clock jump after 2h suspend when expected 5 min
        assert!(is_clock_jump(
            Duration::from_secs(300),
            ChronoDuration::seconds(7200)
        ));
        assert!(!is_clock_jump(
            Duration::from_secs(300),
            ChronoDuration::seconds(305)
        ));
    }

    #[test]
    fn missed_window_batches_recent_and_silences_old() {
        let mut conn = mem_conn();
        let base = parse_dt("2026-12-14 08:00").unwrap();
        insert_task_with_reminder(&mut conn, "Cũ >6h", "", "2026-12-14", "08:30", 0, base).unwrap();
        insert_task_with_reminder(&mut conn, "Lỡ 1h", "", "2026-12-14", "15:00", 0, base).unwrap();

        // Wake up at 16:00 (08:30 is 7.5h old > 6h window; 15:00 is 1h old <= 6h)
        let wake_now = parse_dt("2026-12-14 16:00").unwrap();
        let action = process_missed_catchup(&mut conn, wake_now).unwrap();
        match action {
            Some(SchedulerAction::FireMissedBatch(tasks)) => {
                assert_eq!(tasks.len(), 1);
                assert_eq!(tasks[0].title, "Lỡ 1h");
            }
            other => panic!("Unexpected action: {other:?}"),
        }
        // Both are marked fired, nothing left pending
        assert!(next_due_task(&conn).unwrap().is_none());
    }

    #[test]
    fn review_reminder_fires_once_only_when_todo_exists() {
        let mut conn = mem_conn();
        set_setting(&conn, "review_remind_time", "21:00").unwrap();

        let now = parse_dt("2026-12-14 21:00").unwrap();
        // No todo -> silent
        let actions = process_tick(&mut conn, now).unwrap();
        assert!(actions.is_empty());

        // Reset flag, add a todo, fire again -> fires once
        set_setting(&conn, "review_last_fired_date", "").unwrap();
        let earlier = parse_dt("2026-12-14 10:00").unwrap();
        insert_task_with_reminder(&mut conn, "Chưa xong", "", "2026-12-14", "22:00", 0, earlier)
            .unwrap();
        let actions = process_tick(&mut conn, now).unwrap();
        assert_eq!(
            actions,
            vec![SchedulerAction::FireReview {
                today_todo_count: 1
            }]
        );

        // Second tick same day -> does not repeat
        let actions2 = process_tick(&mut conn, parse_dt("2026-12-14 21:05").unwrap()).unwrap();
        assert!(actions2.is_empty());
    }
}

