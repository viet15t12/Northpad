use chrono::{Datelike, Duration, NaiveTime};
use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};

use crate::calendar::db::{get_event, list_calendars, now_unix};
use crate::calendar::models::CalOccurrence;
use crate::calendar::recurrence::query_range;
use crate::calendar::rrule::{format_local_dt, local_to_utc_ts, parse_date};
use crate::error::{AppError, AppResult};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FreeSlot {
    pub start_utc: i64,
    pub end_utc: i64,
    pub start_local: String,
    pub end_local: String,
    pub duration_min: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CalTag {
    pub id: i64,
    pub name: String,
    pub color: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CalLink {
    pub event_id: i64,
    pub module: String,
    pub ref_id: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CalendarChecklistTask {
    pub id: i64,
    pub title: String,
    pub note: String,
    pub plan_date: Option<String>,
    pub status: String,
    pub remind_time: Option<String>,
}

/// Returns busy occurrences overlapping `[start_utc, end_utc)`.
pub fn check_conflicts(
    conn: &Connection,
    start_utc: i64,
    end_utc: i64,
    exclude_event_id: Option<i64>,
) -> AppResult<Vec<CalOccurrence>> {
    if end_utc <= start_utc {
        return Ok(Vec::new());
    }
    let visible_ids: Vec<i64> = list_calendars(conn)?
        .into_iter()
        .filter(|c| c.visible)
        .map(|c| c.id)
        .collect();
    let occs = query_range(conn, start_utc, end_utc, &visible_ids)?;
    Ok(occs
        .into_iter()
        .filter(|o| {
            if !o.busy || o.all_day {
                return false;
            }
            if let Some(ex) = exclude_event_id {
                if o.event_id == ex || o.master_id == ex {
                    return false;
                }
            }
            match (o.start_utc, o.end_utc) {
                (Some(s), Some(e)) => s < end_utc && e > start_utc,
                _ => false,
            }
        })
        .collect())
}

/// Finds free time slots of at least `duration_min` minutes within working hours.
#[allow(clippy::too_many_arguments)]
pub fn find_free_slots(
    conn: &Connection,
    from_date: &str,
    to_date: &str,
    duration_min: i64,
    work_start_hhmm: &str,
    work_end_hhmm: &str,
    tzid: &str,
    calendar_ids: &[i64],
) -> AppResult<Vec<FreeSlot>> {
    let start_d = parse_date(from_date)
        .ok_or_else(|| AppError::InvalidInput("Ngày bắt đầu không hợp lệ".into()))?;
    let end_d = parse_date(to_date)
        .ok_or_else(|| AppError::InvalidInput("Ngày kết thúc không hợp lệ".into()))?;
    let ws = NaiveTime::parse_from_str(work_start_hhmm, "%H:%M")
        .unwrap_or_else(|_| NaiveTime::from_hms_opt(8, 0, 0).unwrap());
    let we = NaiveTime::parse_from_str(work_end_hhmm, "%H:%M")
        .unwrap_or_else(|_| NaiveTime::from_hms_opt(17, 30, 0).unwrap());
    let dur_secs = duration_min.max(15) * 60;

    let range_from_utc = local_to_utc_ts(start_d.and_time(ws), tzid);
    let range_to_utc = local_to_utc_ts(end_d.and_time(we), tzid);
    let occs = query_range(conn, range_from_utc, range_to_utc, calendar_ids)?;

    let mut busy_intervals: Vec<(i64, i64)> = occs
        .into_iter()
        .filter(|o| o.busy && !o.all_day)
        .filter_map(|o| match (o.start_utc, o.end_utc) {
            (Some(s), Some(e)) if e > s => Some((s, e)),
            _ => None,
        })
        .collect();
    busy_intervals.sort_by_key(|&(s, _)| s);

    let mut slots = Vec::new();
    let mut d = start_d;
    let mut days_checked = 0;
    while d <= end_d && days_checked < 60 {
        days_checked += 1;
        let day_start_local = d.and_time(ws);
        let day_end_local = d.and_time(we);
        let day_start = local_to_utc_ts(day_start_local, tzid);
        let day_end = local_to_utc_ts(day_end_local, tzid);

        let mut cursor = day_start;
        for &(bs, be) in &busy_intervals {
            if be <= day_start || bs >= day_end {
                continue;
            }
            let clamped_s = bs.max(day_start);
            let clamped_e = be.min(day_end);
            if clamped_s - cursor >= dur_secs {
                let s_local = day_start_local + Duration::seconds(cursor - day_start);
                let e_local = day_start_local + Duration::seconds(clamped_s - day_start);
                slots.push(FreeSlot {
                    start_utc: cursor,
                    end_utc: clamped_s,
                    start_local: format_local_dt(s_local),
                    end_local: format_local_dt(e_local),
                    duration_min: (clamped_s - cursor) / 60,
                });
            }
            cursor = cursor.max(clamped_e);
        }

        if day_end - cursor >= dur_secs {
            let s_local = day_start_local + Duration::seconds(cursor - day_start);
            slots.push(FreeSlot {
                start_utc: cursor,
                end_utc: day_end,
                start_local: format_local_dt(s_local),
                end_local: format_local_dt(day_end_local),
                duration_min: (day_end - cursor) / 60,
            });
        }

        d += Duration::days(1);
    }

    Ok(slots)
}

// ---------- Tags ----------

pub fn list_tags(conn: &Connection) -> AppResult<Vec<CalTag>> {
    let mut stmt = conn.prepare("SELECT id, name, color FROM cal_tags ORDER BY name ASC")?;
    let rows = stmt
        .query_map([], |r| {
            Ok(CalTag {
                id: r.get(0)?,
                name: r.get(1)?,
                color: r.get(2)?,
            })
        })?
        .collect::<Result<Vec<_>, _>>()?;
    Ok(rows)
}

pub fn upsert_tag(conn: &Connection, name: &str, color: Option<&str>) -> AppResult<CalTag> {
    let trimmed = name.trim();
    if trimmed.is_empty() {
        return Err(AppError::InvalidInput("Tên nhãn không được để trống".into()));
    }
    conn.execute(
        "INSERT INTO cal_tags (name, color) VALUES (?1, ?2)
         ON CONFLICT(name) DO UPDATE SET color = COALESCE(excluded.color, cal_tags.color)",
        params![trimmed, color],
    )?;
    let tag = conn.query_row(
        "SELECT id, name, color FROM cal_tags WHERE name = ?1",
        [trimmed],
        |r| {
            Ok(CalTag {
                id: r.get(0)?,
                name: r.get(1)?,
                color: r.get(2)?,
            })
        },
    )?;
    Ok(tag)
}

pub fn delete_tag(conn: &Connection, id: i64) -> AppResult<()> {
    conn.execute("DELETE FROM cal_tags WHERE id = ?1", [id])?;
    Ok(())
}

pub fn list_event_tags(conn: &Connection, event_id: i64) -> AppResult<Vec<CalTag>> {
    let mut stmt = conn.prepare(
        "SELECT t.id, t.name, t.color
         FROM cal_tags t
         JOIN cal_event_tags et ON et.tag_id = t.id
         WHERE et.event_id = ?1
         ORDER BY t.name ASC",
    )?;
    let rows = stmt
        .query_map([event_id], |r| {
            Ok(CalTag {
                id: r.get(0)?,
                name: r.get(1)?,
                color: r.get(2)?,
            })
        })?
        .collect::<Result<Vec<_>, _>>()?;
    Ok(rows)
}

pub fn set_event_tags(conn: &Connection, event_id: i64, tag_ids: &[i64]) -> AppResult<Vec<CalTag>> {
    conn.execute("DELETE FROM cal_event_tags WHERE event_id = ?1", [event_id])?;
    for &tid in tag_ids {
        conn.execute(
            "INSERT OR IGNORE INTO cal_event_tags (event_id, tag_id) VALUES (?1, ?2)",
            params![event_id, tid],
        )?;
    }
    list_event_tags(conn, event_id)
}

// ---------- Module Links (Markdown / Checklist) ----------

pub fn list_links(conn: &Connection, event_id: i64) -> AppResult<Vec<CalLink>> {
    let mut stmt = conn.prepare(
        "SELECT event_id, module, ref_id FROM cal_links WHERE event_id = ?1",
    )?;
    let rows = stmt
        .query_map([event_id], |r| {
            Ok(CalLink {
                event_id: r.get(0)?,
                module: r.get(1)?,
                ref_id: r.get(2)?,
            })
        })?
        .collect::<Result<Vec<_>, _>>()?;
    Ok(rows)
}

pub fn add_link(conn: &Connection, event_id: i64, module: &str, ref_id: &str) -> AppResult<()> {
    if get_event(conn, event_id)?.is_none() {
        return Err(AppError::NotFound(format!("Event {event_id} not found")));
    }
    conn.execute(
        "INSERT OR IGNORE INTO cal_links (event_id, module, ref_id) VALUES (?1, ?2, ?3)",
        params![event_id, module, ref_id],
    )?;
    Ok(())
}

pub fn remove_link(conn: &Connection, event_id: i64, module: &str, ref_id: &str) -> AppResult<()> {
    conn.execute(
        "DELETE FROM cal_links WHERE event_id = ?1 AND module = ?2 AND ref_id = ?3",
        params![event_id, module, ref_id],
    )?;
    Ok(())
}

// ---------- Two-way Checklist Bridge ----------

pub fn list_checklist_tasks_for_calendar(
    conn: &Connection,
) -> AppResult<Vec<CalendarChecklistTask>> {
    let mut stmt = conn.prepare(
        "SELECT id, title, note, plan_date, status, remind_time
         FROM checklist_tasks
         WHERE status IN ('todo', 'done')
         ORDER BY CASE WHEN plan_date IS NULL THEN 1 ELSE 0 END, plan_date ASC, position ASC
         LIMIT 200",
    )?;
    let rows = stmt
        .query_map([], |r| {
            Ok(CalendarChecklistTask {
                id: r.get(0)?,
                title: r.get(1)?,
                note: r.get(2)?,
                plan_date: r.get(3)?,
                status: r.get(4)?,
                remind_time: r.get(5)?,
            })
        })?
        .collect::<Result<Vec<_>, _>>()?;
    Ok(rows)
}

pub fn schedule_checklist_task(
    conn: &Connection,
    task_id: i64,
    plan_date: Option<&str>,
) -> AppResult<()> {
    let now = chrono::Local::now().format("%Y-%m-%d %H:%M:%S").to_string();
    conn.execute(
        "UPDATE checklist_tasks SET plan_date = ?1, updated_at = ?2 WHERE id = ?3",
        params![plan_date, now, task_id],
    )?;
    Ok(())
}

pub fn toggle_checklist_task_done(
    conn: &Connection,
    task_id: i64,
    done: bool,
) -> AppResult<()> {
    let now = chrono::Local::now().format("%Y-%m-%d %H:%M:%S").to_string();
    if done {
        conn.execute(
            "UPDATE checklist_tasks SET status = 'done', completed_at = ?1, updated_at = ?1 WHERE id = ?2",
            params![now, task_id],
        )?;
    } else {
        conn.execute(
            "UPDATE checklist_tasks SET status = 'todo', completed_at = NULL, updated_at = ?1 WHERE id = ?2",
            params![now, task_id],
        )?;
    }
    Ok(())
}

/// Counts events per day in a year for Year View density heat-map.
pub fn query_year_density(
    conn: &Connection,
    year: i32,
    calendar_ids: &[i64],
) -> AppResult<std::collections::HashMap<String, usize>> {
    let from = chrono::NaiveDate::from_ymd_opt(year, 1, 1)
        .unwrap()
        .and_hms_opt(0, 0, 0)
        .unwrap()
        .and_utc()
        .timestamp()
        - 86_400;
    let to = chrono::NaiveDate::from_ymd_opt(year, 12, 31)
        .unwrap()
        .and_hms_opt(23, 59, 59)
        .unwrap()
        .and_utc()
        .timestamp()
        + 86_400;
    let occs = query_range(conn, from, to, calendar_ids)?;
    let mut map = std::collections::HashMap::new();
    for occ in occs {
        let key = if occ.all_day {
            occ.start_date.clone().unwrap_or_default()
        } else {
            occ.start_local
                .as_deref()
                .map(|s| s.chars().take(10).collect::<String>())
                .unwrap_or_default()
        };
        if key.starts_with(&format!("{year}-")) {
            *map.entry(key).or_insert(0) += 1;
        }
    }
    let _ = (now_unix(), chrono::NaiveDate::from_ymd_opt(year, 1, 1).map(|d| d.year()));
    Ok(map)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::calendar::db::{ensure_default_calendar, upsert_event_raw};
    use crate::calendar::models::UpsertEventInput;
    use crate::calendar::rrule::parse_local_dt;
    use crate::db::Database;

    #[test]
    fn test_conflicts_and_free_slots() {
        let db = Database::open_in_memory().unwrap();
        let conn = db.lock_conn_pub().unwrap();
        let cal = ensure_default_calendar(&conn).unwrap();

        let s = local_to_utc_ts(parse_local_dt("2026-12-21T09:00").unwrap(), "Asia/Ho_Chi_Minh");
        let e = local_to_utc_ts(parse_local_dt("2026-12-21T11:00").unwrap(), "Asia/Ho_Chi_Minh");
        upsert_event_raw(
            &conn,
            UpsertEventInput {
                calendar_id: cal.id,
                title: "Họp sáng".into(),
                all_day: false,
                tzid: Some("Asia/Ho_Chi_Minh".into()),
                start_utc: Some(s),
                end_utc: Some(e),
                start_local: Some("2026-12-21T09:00".into()),
                end_local: Some("2026-12-21T11:00".into()),
                busy: Some(true),
                ..Default::default()
            },
        )
        .unwrap();

        let conflicts = check_conflicts(&conn, s + 1800, e + 1800, None).unwrap();
        assert_eq!(conflicts.len(), 1);

        let free = find_free_slots(
            &conn,
            "2026-12-21",
            "2026-12-21",
            60,
            "08:00",
            "17:00",
            "Asia/Ho_Chi_Minh",
            &[cal.id],
        )
        .unwrap();
        // 08:00-09:00 (60m) and 11:00-17:00 (360m)
        assert_eq!(free.len(), 2);
        assert_eq!(free[0].start_local, "2026-12-21T08:00");
        assert_eq!(free[1].start_local, "2026-12-21T11:00");
    }

    #[test]
    fn test_tags_and_links() {
        let db = Database::open_in_memory().unwrap();
        let conn = db.lock_conn_pub().unwrap();
        let cal = ensure_default_calendar(&conn).unwrap();
        let ev = upsert_event_raw(
            &conn,
            UpsertEventInput {
                calendar_id: cal.id,
                title: "Review".into(),
                all_day: true,
                start_date: Some("2026-12-22".into()),
                end_date: Some("2026-12-23".into()),
                ..Default::default()
            },
        )
        .unwrap();

        let t = upsert_tag(&conn, "Quan trọng", Some("#d50000")).unwrap();
        let assigned = set_event_tags(&conn, ev.id, &[t.id]).unwrap();
        assert_eq!(assigned.len(), 1);

        add_link(&conn, ev.id, "markdown", "notes/meeting.md").unwrap();
        assert_eq!(list_links(&conn, ev.id).unwrap().len(), 1);
        remove_link(&conn, ev.id, "markdown", "notes/meeting.md").unwrap();
        assert_eq!(list_links(&conn, ev.id).unwrap().len(), 0);
    }
}
