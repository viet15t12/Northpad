use std::collections::HashMap;
use std::time::{SystemTime, UNIX_EPOCH};

use rusqlite::{params, Connection, OptionalExtension, Row};
use uuid::Uuid;

use crate::calendar::models::{
    CalCalendar, CalEvent, CalReminder, CalSettingsMap, ReminderInput, SearchFilter,
    UpsertCalendarInput, UpsertEventInput,
};
use crate::error::{AppError, AppResult};

pub fn now_unix() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0)
}

fn map_calendar(row: &Row<'_>) -> rusqlite::Result<CalCalendar> {
    Ok(CalCalendar {
        id: row.get(0)?,
        name: row.get(1)?,
        description: row.get(2)?,
        cal_type: row.get(3)?,
        color: row.get(4)?,
        tzid: row.get(5)?,
        visible: row.get::<_, i64>(6)? != 0,
        read_only: row.get::<_, i64>(7)? != 0,
        source_url: row.get(8)?,
        refresh_min: row.get(9)?,
        default_reminder_min: row.get(10)?,
        sort_order: row.get(11)?,
        external_id: row.get(12)?,
        created_at: row.get(13)?,
        updated_at: row.get(14)?,
    })
}

fn map_event_base(row: &Row<'_>) -> rusqlite::Result<CalEvent> {
    let exdates_json: Option<String> = row.get(16)?;
    let exdates: Vec<String> = exdates_json
        .as_deref()
        .and_then(|s| serde_json::from_str(s).ok())
        .unwrap_or_default();
    Ok(CalEvent {
        id: row.get(0)?,
        calendar_id: row.get(1)?,
        uid: row.get(2)?,
        kind: row.get(3)?,
        title: row.get(4)?,
        description: row.get(5)?,
        location: row.get(6)?,
        meet_url: row.get(7)?,
        all_day: row.get::<_, i64>(8)? != 0,
        tzid: row.get(9)?,
        start_utc: row.get(10)?,
        end_utc: row.get(11)?,
        start_local: row.get(12)?,
        end_local: row.get(13)?,
        start_date: row.get(14)?,
        end_date: row.get(15)?,
        rrule: row.get(17)?,
        exdates,
        parent_id: row.get(18)?,
        original_start: row.get(19)?,
        status: row.get(20)?,
        busy: row.get::<_, i64>(21)? != 0,
        visibility: row.get(22)?,
        color: row.get(23)?,
        done: row.get::<_, Option<i64>>(24)?.map(|v| v != 0),
        due_date: row.get(25)?,
        raw_ical: row.get(26)?,
        sequence: row.get(27)?,
        created_at: row.get(28)?,
        updated_at: row.get(29)?,
        deleted_at: row.get(30)?,
        reminders: Vec::new(),
    })
}

const EVENT_SELECT_COLS: &str = "
    id, calendar_id, uid, kind, title, description, location, meet_url,
    all_day, tzid, start_utc, end_utc, start_local, end_local, start_date, end_date,
    exdates, rrule, parent_id, original_start, status, busy, visibility, color,
    done, due_date, raw_ical, sequence, created_at, updated_at, deleted_at
";

pub fn ensure_default_calendar(conn: &Connection) -> AppResult<CalCalendar> {
    let count: i64 = conn.query_row("SELECT COUNT(*) FROM cal_calendars", [], |r| r.get(0))?;
    if count == 0 {
        let now = now_unix();
        conn.execute(
            "INSERT INTO cal_calendars
             (name, description, type, color, tzid, visible, read_only, default_reminder_min, sort_order, created_at, updated_at)
             VALUES (?1, ?2, 'personal', ?3, 'Asia/Ho_Chi_Minh', 1, 0, 10, 0, ?4, ?4)",
            params!["Cá nhân", "Lịch cá nhân mặc định", "#1a73e8", now],
        )?;
        let id = conn.last_insert_rowid();
        return get_calendar(conn, id)?
            .ok_or_else(|| AppError::NotFound("Default calendar missing".into()));
    }
    let list = list_calendars(conn)?;
    list.into_iter()
        .next()
        .ok_or_else(|| AppError::NotFound("No calendar found".into()))
}

pub fn get_calendar(conn: &Connection, id: i64) -> AppResult<Option<CalCalendar>> {
    let mut stmt = conn.prepare(
        "SELECT id, name, description, type, color, tzid, visible, read_only,
                source_url, refresh_min, default_reminder_min, sort_order,
                external_id, created_at, updated_at
         FROM cal_calendars WHERE id = ?1",
    )?;
    let cal = stmt.query_row([id], map_calendar).optional()?;
    Ok(cal)
}

pub fn list_calendars(conn: &Connection) -> AppResult<Vec<CalCalendar>> {
    let mut stmt = conn.prepare(
        "SELECT id, name, description, type, color, tzid, visible, read_only,
                source_url, refresh_min, default_reminder_min, sort_order,
                external_id, created_at, updated_at
         FROM cal_calendars
         ORDER BY sort_order ASC, id ASC",
    )?;
    let rows = stmt
        .query_map([], map_calendar)?
        .collect::<Result<Vec<_>, _>>()?;
    Ok(rows)
}

pub fn upsert_calendar(conn: &Connection, input: UpsertCalendarInput) -> AppResult<CalCalendar> {
    let name = input.name.trim();
    if name.is_empty() {
        return Err(AppError::InvalidInput(
            "Tên lịch không được để trống".into(),
        ));
    }
    let now = now_unix();
    if let Some(id) = input.id {
        let existing = get_calendar(conn, id)?
            .ok_or_else(|| AppError::NotFound(format!("Calendar {id} not found")))?;
        conn.execute(
            "UPDATE cal_calendars
             SET name = ?1, description = ?2, type = ?3, color = ?4, tzid = ?5,
                 visible = ?6, read_only = ?7, default_reminder_min = ?8,
                 sort_order = ?9, updated_at = ?10
             WHERE id = ?11",
            params![
                name,
                input.description.or(existing.description),
                input.cal_type.unwrap_or(existing.cal_type),
                input.color,
                input.tzid.unwrap_or(existing.tzid),
                if input.visible.unwrap_or(existing.visible) {
                    1
                } else {
                    0
                },
                if input.read_only.unwrap_or(existing.read_only) {
                    1
                } else {
                    0
                },
                input.default_reminder_min.or(existing.default_reminder_min),
                input.sort_order.unwrap_or(existing.sort_order),
                now,
                id
            ],
        )?;
        get_calendar(conn, id)?
            .ok_or_else(|| AppError::NotFound(format!("Calendar {id} not found")))
    } else {
        let next_order: i64 = conn.query_row(
            "SELECT COALESCE(MAX(sort_order), -1) + 1 FROM cal_calendars",
            [],
            |r| r.get(0),
        )?;
        conn.execute(
            "INSERT INTO cal_calendars
             (name, description, type, color, tzid, visible, read_only, default_reminder_min, sort_order, created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?10)",
            params![
                name,
                input.description,
                input.cal_type.unwrap_or_else(|| "personal".to_string()),
                input.color,
                input.tzid.unwrap_or_else(|| "Asia/Ho_Chi_Minh".to_string()),
                if input.visible.unwrap_or(true) { 1 } else { 0 },
                if input.read_only.unwrap_or(false) { 1 } else { 0 },
                input.default_reminder_min.or(Some(10)),
                input.sort_order.unwrap_or(next_order),
                now
            ],
        )?;
        let id = conn.last_insert_rowid();
        get_calendar(conn, id)?
            .ok_or_else(|| AppError::NotFound(format!("Calendar {id} not found")))
    }
}

pub fn delete_calendar(conn: &Connection, id: i64) -> AppResult<()> {
    let changed = conn.execute("DELETE FROM cal_calendars WHERE id = ?1", [id])?;
    if changed == 0 {
        return Err(AppError::NotFound(format!("Calendar {id} not found")));
    }
    Ok(())
}

pub fn list_reminders(conn: &Connection, event_id: i64) -> AppResult<Vec<CalReminder>> {
    let mut stmt = conn.prepare(
        "SELECT id, event_id, minutes_before, method
         FROM cal_reminders WHERE event_id = ?1 ORDER BY minutes_before ASC",
    )?;
    let rows = stmt
        .query_map([event_id], |r| {
            Ok(CalReminder {
                id: r.get(0)?,
                event_id: r.get(1)?,
                minutes_before: r.get(2)?,
                method: r.get(3)?,
            })
        })?
        .collect::<Result<Vec<_>, _>>()?;
    Ok(rows)
}

pub fn replace_reminders(
    conn: &Connection,
    event_id: i64,
    reminders: &[ReminderInput],
) -> AppResult<Vec<CalReminder>> {
    conn.execute("DELETE FROM cal_reminders WHERE event_id = ?1", [event_id])?;
    for r in reminders {
        let method = r.method.as_deref().unwrap_or("notification");
        conn.execute(
            "INSERT INTO cal_reminders (event_id, minutes_before, method) VALUES (?1, ?2, ?3)",
            params![event_id, r.minutes_before.max(0), method],
        )?;
    }
    list_reminders(conn, event_id)
}

pub fn get_event(conn: &Connection, id: i64) -> AppResult<Option<CalEvent>> {
    let sql = format!("SELECT {EVENT_SELECT_COLS} FROM cal_events WHERE id = ?1");
    let mut stmt = conn.prepare(&sql)?;
    let mut ev = match stmt.query_row([id], map_event_base).optional()? {
        Some(e) => e,
        None => return Ok(None),
    };
    ev.reminders = list_reminders(conn, ev.id)?;
    Ok(Some(ev))
}

pub fn list_active_events_for_calendars(
    conn: &Connection,
    calendar_ids: &[i64],
) -> AppResult<Vec<CalEvent>> {
    if calendar_ids.is_empty() {
        return Ok(Vec::new());
    }
    let placeholders = calendar_ids
        .iter()
        .map(|_| "?")
        .collect::<Vec<_>>()
        .join(",");
    let sql = format!(
        "SELECT {EVENT_SELECT_COLS} FROM cal_events
         WHERE deleted_at IS NULL AND calendar_id IN ({placeholders})
         ORDER BY COALESCE(start_utc, 0) ASC, COALESCE(start_date, '') ASC, id ASC"
    );
    let mut stmt = conn.prepare(&sql)?;
    let mut events = stmt
        .query_map(rusqlite::params_from_iter(calendar_ids.iter()), map_event_base)?
        .collect::<Result<Vec<_>, _>>()?;

    for ev in &mut events {
        ev.reminders = list_reminders(conn, ev.id)?;
    }
    Ok(events)
}

pub fn upsert_event_raw(conn: &Connection, input: UpsertEventInput) -> AppResult<CalEvent> {
    let title = input.title.trim();
    if title.is_empty() {
        return Err(AppError::InvalidInput(
            "Tiêu đề sự kiện không được để trống".into(),
        ));
    }
    let now = now_unix();
    let exdates_json = input
        .exdates
        .as_ref()
        .map(|v| serde_json::to_string(v).unwrap_or_else(|_| "[]".to_string()));

    let id = if let Some(id) = input.id {
        let existing = get_event(conn, id)?
            .ok_or_else(|| AppError::NotFound(format!("Event {id} not found")))?;
        let final_exdates = exdates_json.unwrap_or_else(|| {
            serde_json::to_string(&existing.exdates).unwrap_or_else(|_| "[]".to_string())
        });
        conn.execute(
            "UPDATE cal_events SET
                calendar_id = ?1, kind = ?2, title = ?3, description = ?4, location = ?5,
                meet_url = ?6, all_day = ?7, tzid = ?8, start_utc = ?9, end_utc = ?10,
                start_local = ?11, end_local = ?12, start_date = ?13, end_date = ?14,
                rrule = ?15, exdates = ?16, parent_id = ?17, original_start = ?18,
                status = ?19, busy = ?20, visibility = ?21, color = ?22, done = ?23,
                due_date = ?24, raw_ical = ?25, sequence = sequence + 1, updated_at = ?26
             WHERE id = ?27",
            params![
                input.calendar_id,
                input.kind.unwrap_or(existing.kind),
                title,
                input.description,
                input.location,
                input.meet_url,
                if input.all_day { 1 } else { 0 },
                input.tzid.or(existing.tzid),
                input.start_utc,
                input.end_utc,
                input.start_local,
                input.end_local,
                input.start_date,
                input.end_date,
                input.rrule,
                final_exdates,
                input.parent_id.or(existing.parent_id),
                input.original_start.unwrap_or(existing.original_start),
                input.status.unwrap_or(existing.status),
                if input.busy.unwrap_or(existing.busy) { 1 } else { 0 },
                input.visibility.unwrap_or(existing.visibility),
                input.color,
                input.done.or(existing.done).map(|b| if b { 1 } else { 0 }),
                input.due_date.or(existing.due_date),
                input.raw_ical.or(existing.raw_ical),
                now,
                id
            ],
        )?;
        id
    } else {
        let uid = input
            .uid
            .filter(|u| !u.trim().is_empty())
            .unwrap_or_else(|| format!("{}@northpad.local", Uuid::new_v4()));
        let orig_start = input.original_start.unwrap_or_default();
        conn.execute(
            "INSERT INTO cal_events (
                calendar_id, uid, kind, title, description, location, meet_url,
                all_day, tzid, start_utc, end_utc, start_local, end_local, start_date, end_date,
                rrule, exdates, parent_id, original_start, status, busy, visibility, color,
                done, due_date, raw_ical, sequence, created_at, updated_at
             ) VALUES (
                ?1, ?2, ?3, ?4, ?5, ?6, ?7,
                ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15,
                ?16, ?17, ?18, ?19, ?20, ?21, ?22, ?23,
                ?24, ?25, ?26, 0, ?27, ?27
             )",
            params![
                input.calendar_id,
                uid,
                input.kind.unwrap_or_else(|| "event".to_string()),
                title,
                input.description,
                input.location,
                input.meet_url,
                if input.all_day { 1 } else { 0 },
                input.tzid.or_else(|| Some("Asia/Ho_Chi_Minh".to_string())),
                input.start_utc,
                input.end_utc,
                input.start_local,
                input.end_local,
                input.start_date,
                input.end_date,
                input.rrule,
                exdates_json.unwrap_or_else(|| "[]".to_string()),
                input.parent_id,
                orig_start,
                input.status.unwrap_or_else(|| "confirmed".to_string()),
                if input.busy.unwrap_or(true) { 1 } else { 0 },
                input.visibility.unwrap_or_else(|| "default".to_string()),
                input.color,
                input.done.map(|b| if b { 1 } else { 0 }),
                input.due_date,
                input.raw_ical,
                now
            ],
        )?;
        conn.last_insert_rowid()
    };

    if let Some(reminders) = input.reminders.as_deref() {
        replace_reminders(conn, id, reminders)?;
    }

    get_event(conn, id)?.ok_or_else(|| AppError::NotFound(format!("Event {id} not found")))
}

pub fn soft_delete_event(conn: &Connection, id: i64) -> AppResult<()> {
    let now = now_unix();
    let changed = conn.execute(
        "UPDATE cal_events SET deleted_at = ?1, updated_at = ?1 WHERE id = ?2 OR parent_id = ?2",
        params![now, id],
    )?;
    if changed == 0 {
        return Err(AppError::NotFound(format!("Event {id} not found")));
    }
    conn.execute("DELETE FROM cal_fire_queue WHERE event_id = ?1", [id])?;
    Ok(())
}

pub fn restore_event(conn: &Connection, id: i64) -> AppResult<CalEvent> {
    let now = now_unix();
    let changed = conn.execute(
        "UPDATE cal_events SET deleted_at = NULL, updated_at = ?1 WHERE id = ?2 OR parent_id = ?2",
        params![now, id],
    )?;
    if changed == 0 {
        return Err(AppError::NotFound(format!("Event {id} not found")));
    }
    get_event(conn, id)?.ok_or_else(|| AppError::NotFound(format!("Event {id} not found")))
}

pub fn list_trash(conn: &Connection) -> AppResult<Vec<CalEvent>> {
    let sql = format!(
        "SELECT {EVENT_SELECT_COLS} FROM cal_events
         WHERE deleted_at IS NOT NULL AND parent_id IS NULL
         ORDER BY deleted_at DESC"
    );
    let mut stmt = conn.prepare(&sql)?;
    let mut rows = stmt
        .query_map([], map_event_base)?
        .collect::<Result<Vec<_>, _>>()?;
    for ev in &mut rows {
        ev.reminders = list_reminders(conn, ev.id)?;
    }
    Ok(rows)
}

pub fn purge_trash(conn: &Connection, older_than_days: Option<i64>) -> AppResult<usize> {
    let deleted = if let Some(days) = older_than_days {
        let cutoff = now_unix() - days * 86_400;
        conn.execute(
            "DELETE FROM cal_events WHERE deleted_at IS NOT NULL AND deleted_at <= ?1",
            [cutoff],
        )?
    } else {
        conn.execute("DELETE FROM cal_events WHERE deleted_at IS NOT NULL", [])?
    };
    Ok(deleted)
}

pub fn search_events(
    conn: &Connection,
    query: &str,
    filter: &SearchFilter,
) -> AppResult<Vec<CalEvent>> {
    let trimmed = query.trim();
    if trimmed.is_empty() {
        return Ok(Vec::new());
    }
    let fts_query: String = trimmed
        .split_whitespace()
        .map(|tok| {
            let clean: String = tok
                .chars()
                .filter(|c| c.is_alphanumeric() || *c == '_' || *c == '-')
                .collect();
            if clean.is_empty() {
                String::new()
            } else {
                format!("\"{clean}\"*")
            }
        })
        .filter(|s| !s.is_empty())
        .collect::<Vec<_>>()
        .join(" ");

    if fts_query.is_empty() {
        return Ok(Vec::new());
    }

    let sql = format!(
        "SELECT {cols}
         FROM cal_events e
         JOIN cal_events_fts fts ON fts.rowid = e.id
         WHERE e.deleted_at IS NULL AND cal_events_fts MATCH ?1
         ORDER BY COALESCE(e.start_utc, 0) DESC, COALESCE(e.start_date, '') DESC
         LIMIT 200",
        cols = EVENT_SELECT_COLS
            .split(',')
            .map(|c| format!("e.{}", c.trim()))
            .collect::<Vec<_>>()
            .join(", ")
    );
    let mut stmt = conn.prepare(&sql)?;
    let mut rows = stmt
        .query_map([fts_query], map_event_base)?
        .collect::<Result<Vec<_>, _>>()?;

    rows.retain(|ev| {
        if let Some(cids) = &filter.calendar_ids {
            if !cids.contains(&ev.calendar_id) {
                return false;
            }
        }
        if let Some(kind) = &filter.kind {
            if &ev.kind != kind {
                return false;
            }
        }
        if let Some(from) = filter.from_utc {
            if let Some(end) = ev.end_utc {
                if end < from {
                    return false;
                }
            }
        }
        if let Some(to) = filter.to_utc {
            if let Some(start) = ev.start_utc {
                if start > to {
                    return false;
                }
            }
        }
        true
    });

    for ev in &mut rows {
        ev.reminders = list_reminders(conn, ev.id)?;
    }
    Ok(rows)
}

pub fn get_settings(conn: &Connection) -> AppResult<CalSettingsMap> {
    let mut stmt = conn.prepare("SELECT key, value FROM cal_settings")?;
    let mut map = HashMap::new();
    let rows = stmt.query_map([], |r| {
        Ok((r.get::<_, String>(0)?, r.get::<_, Option<String>>(1)?))
    })?;
    for row in rows {
        let (k, v) = row?;
        if let Some(val) = v {
            map.insert(k, val);
        }
    }
    Ok(map)
}

pub fn set_setting(conn: &Connection, key: &str, value: &str) -> AppResult<()> {
    conn.execute(
        "INSERT INTO cal_settings (key, value) VALUES (?1, ?2)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value",
        params![key, value],
    )?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::Database;

    #[test]
    fn test_migration_and_default_calendar() {
        let db = Database::open_in_memory().unwrap();
        let conn = db.lock_conn_pub().unwrap();
        let c1 = ensure_default_calendar(&conn).unwrap();
        let c2 = ensure_default_calendar(&conn).unwrap();
        assert_eq!(c1.id, c2.id);
        assert_eq!(c1.name, "Cá nhân");
        assert_eq!(list_calendars(&conn).unwrap().len(), 1);
    }

    #[test]
    fn test_calendar_crud_and_cascade() {
        let db = Database::open_in_memory().unwrap();
        let conn = db.lock_conn_pub().unwrap();
        let cal = upsert_calendar(
            &conn,
            UpsertCalendarInput {
                id: None,
                name: "Công việc".into(),
                description: Some("Lịch công ty".into()),
                cal_type: Some("personal".into()),
                color: "#d50000".into(),
                tzid: None,
                visible: Some(true),
                read_only: None,
                default_reminder_min: Some(15),
                sort_order: None,
            },
        )
        .unwrap();
        let ev = upsert_event_raw(
            &conn,
            UpsertEventInput {
                calendar_id: cal.id,
                title: "Họp sprint".into(),
                all_day: false,
                start_utc: Some(1_797_650_000),
                end_utc: Some(1_797_653_600),
                reminders: Some(vec![ReminderInput {
                    minutes_before: 10,
                    method: None,
                }]),
                ..Default::default()
            },
        )
        .unwrap();
        assert_eq!(ev.reminders.len(), 1);

        delete_calendar(&conn, cal.id).unwrap();
        assert!(get_event(&conn, ev.id).unwrap().is_none());
    }

    #[test]
    fn test_event_crud_and_fts_vietnamese_search() {
        let db = Database::open_in_memory().unwrap();
        let conn = db.lock_conn_pub().unwrap();
        let cal = ensure_default_calendar(&conn).unwrap();
        upsert_event_raw(
            &conn,
            UpsertEventInput {
                calendar_id: cal.id,
                title: "Họp nhóm tuần".into(),
                location: Some("Phòng họp lớn".into()),
                all_day: false,
                start_utc: Some(1_797_650_000),
                end_utc: Some(1_797_653_600),
                ..Default::default()
            },
        )
        .unwrap();

        let hits = search_events(&conn, "hop nhom", &SearchFilter::default()).unwrap();
        assert_eq!(hits.len(), 1);
        assert_eq!(hits[0].title, "Họp nhóm tuần");
    }

    #[test]
    fn test_soft_delete_and_trash_restore() {
        let db = Database::open_in_memory().unwrap();
        let conn = db.lock_conn_pub().unwrap();
        let cal = ensure_default_calendar(&conn).unwrap();
        let ev = upsert_event_raw(
            &conn,
            UpsertEventInput {
                calendar_id: cal.id,
                title: "Khám răng".into(),
                all_day: true,
                start_date: Some("2026-12-20".into()),
                end_date: Some("2026-12-21".into()),
                ..Default::default()
            },
        )
        .unwrap();

        soft_delete_event(&conn, ev.id).unwrap();
        assert_eq!(list_active_events_for_calendars(&conn, &[cal.id]).unwrap().len(), 0);
        assert_eq!(list_trash(&conn).unwrap().len(), 1);

        restore_event(&conn, ev.id).unwrap();
        assert_eq!(list_active_events_for_calendars(&conn, &[cal.id]).unwrap().len(), 1);

        soft_delete_event(&conn, ev.id).unwrap();
        assert_eq!(purge_trash(&conn, None).unwrap(), 1);
        assert_eq!(list_trash(&conn).unwrap().len(), 0);
    }
}
