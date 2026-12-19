use std::collections::HashSet;

use chrono::NaiveTime;
use rusqlite::{params, Connection};

use crate::calendar::db::list_calendars;
use crate::calendar::recurrence::query_range;
use crate::calendar::rrule::{local_to_utc_ts, parse_date};
use crate::error::AppResult;

pub const FIRE_QUEUE_WINDOW_SECS: i64 = 48 * 3600;

/// Rebuilds `cal_fire_queue` for the next 48 hours while preserving already-fired
/// or snoozed entries.
pub fn rebuild_fire_queue(conn: &mut Connection, now_utc: i64) -> AppResult<usize> {
    let all_cal_ids: Vec<i64> = list_calendars(conn)?.into_iter().map(|c| c.id).collect();
    if all_cal_ids.is_empty() {
        conn.execute("DELETE FROM cal_fire_queue WHERE fired = 0", [])?;
        return Ok(0);
    }

    let window_start = now_utc - 60;
    let window_end = now_utc + FIRE_QUEUE_WINDOW_SECS;
    // Query a wider event window so reminders with large lead times (e.g. 7 days) are included.
    let occs = query_range(conn, window_start, window_end + 14 * 86_400, &all_cal_ids)?;

    let mut desired: Vec<(i64, String, i64)> = Vec::new();
    let mut desired_set: HashSet<(i64, String, i64)> = HashSet::new();

    for occ in &occs {
        if occ.reminders.is_empty() {
            continue;
        }
        let event_start_utc = if occ.all_day {
            let Some(d) = occ.start_date.as_deref().and_then(parse_date) else {
                continue;
            };
            let tz = occ.tzid.as_deref().unwrap_or("Asia/Ho_Chi_Minh");
            local_to_utc_ts(d.and_time(NaiveTime::from_hms_opt(0, 0, 0).unwrap()), tz)
        } else {
            let Some(s) = occ.start_utc else {
                continue;
            };
            s
        };

        for rem in &occ.reminders {
            let fire_at = event_start_utc - rem.minutes_before.max(0) * 60;
            if fire_at >= window_start && fire_at <= window_end {
                let key = (occ.event_id, occ.occurrence_start.clone(), fire_at);
                if desired_set.insert(key.clone()) {
                    desired.push(key);
                }
            }
        }
    }

    let tx = conn.transaction()?;
    // Remove old fired rows older than 7 days to keep table compact
    tx.execute(
        "DELETE FROM cal_fire_queue WHERE fired = 1 AND fire_at_utc < ?1",
        [now_utc - 7 * 86_400],
    )?;

    // Collect existing unfired rows so we delete only stale ones (preserving snoozed_until)
    let existing_unfired: Vec<(i64, i64, String, i64)> = {
        let mut stmt = tx.prepare(
            "SELECT id, event_id, occurrence_start, fire_at_utc FROM cal_fire_queue WHERE fired = 0",
        )?;
        let rows = stmt
            .query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)))?
            .collect::<Result<Vec<_>, _>>()?;
        rows
    };

    for (qid, eid, occ_start, fire_at) in existing_unfired {
        if !desired_set.contains(&(eid, occ_start, fire_at)) {
            tx.execute("DELETE FROM cal_fire_queue WHERE id = ?1", [qid])?;
        }
    }

    for (eid, occ_start, fire_at) in &desired {
        tx.execute(
            "INSERT OR IGNORE INTO cal_fire_queue (event_id, occurrence_start, fire_at_utc, fired)
             VALUES (?1, ?2, ?3, 0)",
            params![eid, occ_start, fire_at],
        )?;
    }

    tx.commit()?;
    Ok(desired.len())
}

pub fn snooze_fire_item(conn: &Connection, fire_id: i64, minutes: i64, now_utc: i64) -> AppResult<()> {
    let until = now_utc + minutes.max(1) * 60;
    conn.execute(
        "UPDATE cal_fire_queue SET snoozed_until = ?1, fired = 0 WHERE id = ?2",
        params![until, fire_id],
    )?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::calendar::db::{ensure_default_calendar, upsert_event_raw};
    use crate::calendar::models::{ReminderInput, UpsertEventInput};
    use crate::calendar::rrule::parse_local_dt;
    use crate::db::Database;

    #[test]
    fn test_rebuild_fire_queue_48h_window_and_idempotency() {
        let db = Database::open_in_memory().unwrap();
        let mut conn = db.lock_conn_pub().unwrap();
        let cal = ensure_default_calendar(&conn).unwrap();

        let now_dt = parse_local_dt("2026-12-19T08:00").unwrap();
        let now_utc = local_to_utc_ts(now_dt, "Asia/Ho_Chi_Minh");
        let start_dt = parse_local_dt("2026-12-19T09:00").unwrap();
        let start_utc = local_to_utc_ts(start_dt, "Asia/Ho_Chi_Minh");

        upsert_event_raw(
            &conn,
            UpsertEventInput {
                calendar_id: cal.id,
                title: "Daily standup".into(),
                all_day: false,
                tzid: Some("Asia/Ho_Chi_Minh".into()),
                start_utc: Some(start_utc),
                end_utc: Some(start_utc + 1800),
                start_local: Some("2026-12-19T09:00".into()),
                end_local: Some("2026-12-19T09:30".into()),
                rrule: Some("FREQ=DAILY;COUNT=5".into()),
                reminders: Some(vec![ReminderInput {
                    minutes_before: 10,
                    method: None,
                }]),
                ..Default::default()
            },
        )
        .unwrap();

        // Within 48h from 2026-12-19 08:00 -> Dec 19 08:50 and Dec 20 08:50 (2 items)
        let n = rebuild_fire_queue(&mut conn, now_utc).unwrap();
        assert_eq!(n, 2);

        // Mark first item fired, rebuild again -> fired=1 must be preserved
        conn.execute(
            "UPDATE cal_fire_queue SET fired = 1 WHERE fire_at_utc = ?1",
            [start_utc - 600],
        )
        .unwrap();
        rebuild_fire_queue(&mut conn, now_utc).unwrap();
        let fired_count: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM cal_fire_queue WHERE fired = 1",
                [],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(fired_count, 1);
    }
}
