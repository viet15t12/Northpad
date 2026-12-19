use std::collections::HashMap;

use chrono::Duration;
use rusqlite::{params, Connection};

use crate::calendar::db::{
    get_event, list_active_events_for_calendars, list_calendars, now_unix, soft_delete_event,
    upsert_event_raw,
};
use crate::calendar::models::{
    CalEvent, CalOccurrence, EventScope, ReminderInput, UpsertEventInput,
};
use crate::calendar::rrule::{
    expand_event_occurrences, parse_date, parse_local_dt, set_rrule_until,
};
use crate::error::{AppError, AppResult};

pub fn query_range(
    conn: &Connection,
    from_utc: i64,
    to_utc: i64,
    calendar_ids: &[i64],
) -> AppResult<Vec<CalOccurrence>> {
    let calendars = list_calendars(conn)?;
    let color_map: HashMap<i64, String> = calendars
        .iter()
        .map(|c| (c.id, c.color.clone()))
        .collect();

    let target_ids: Vec<i64> = if calendar_ids.is_empty() {
        calendars
            .iter()
            .filter(|c| c.visible)
            .map(|c| c.id)
            .collect()
    } else {
        calendar_ids.to_vec()
    };

    let events = list_active_events_for_calendars(conn, &target_ids)?;
    let mut masters: Vec<CalEvent> = Vec::new();
    let mut exceptions_by_parent: HashMap<i64, Vec<CalEvent>> = HashMap::new();

    for ev in events {
        if let Some(pid) = ev.parent_id {
            exceptions_by_parent.entry(pid).or_default().push(ev);
        } else {
            masters.push(ev);
        }
    }

    let mut occurrences = Vec::new();
    for master in &masters {
        let color = color_map
            .get(&master.calendar_id)
            .map(|s| s.as_str())
            .unwrap_or("#1a73e8");
        let exs = exceptions_by_parent
            .get(&master.id)
            .map(|v| v.as_slice())
            .unwrap_or(&[]);
        occurrences.extend(expand_event_occurrences(
            master,
            exs,
            color,
            from_utc,
            to_utc,
        ));
    }

    occurrences.sort_by(|a, b| {
        let a_key = a
            .start_utc
            .unwrap_or_else(|| {
                a.start_date
                    .as_deref()
                    .and_then(parse_date)
                    .map(|d| d.and_hms_opt(0, 0, 0).unwrap().and_utc().timestamp())
                    .unwrap_or(0)
            });
        let b_key = b
            .start_utc
            .unwrap_or_else(|| {
                b.start_date
                    .as_deref()
                    .and_then(parse_date)
                    .map(|d| d.and_hms_opt(0, 0, 0).unwrap().and_utc().timestamp())
                    .unwrap_or(0)
            });
        a_key.cmp(&b_key).then_with(|| a.event_id.cmp(&b.event_id))
    });

    Ok(occurrences)
}

fn add_exdate(conn: &Connection, master: &CalEvent, occ_start: &str) -> AppResult<()> {
    let mut exdates = master.exdates.clone();
    if !exdates.iter().any(|d| d == occ_start) {
        exdates.push(occ_start.to_string());
    }
    let json = serde_json::to_string(&exdates).unwrap_or_else(|_| "[]".to_string());
    conn.execute(
        "UPDATE cal_events SET exdates = ?1, sequence = sequence + 1, updated_at = ?2 WHERE id = ?3",
        params![json, now_unix(), master.id],
    )?;
    Ok(())
}

fn compute_until_before(occ_start: &str, all_day: bool) -> Option<chrono::NaiveDateTime> {
    if all_day {
        let d = parse_date(occ_start)?;
        let prev = d - Duration::days(1);
        prev.and_hms_opt(23, 59, 59)
    } else {
        let dt = parse_local_dt(occ_start)?;
        Some(dt - Duration::seconds(1))
    }
}

pub fn upsert_event_with_scope(
    conn: &Connection,
    mut input: UpsertEventInput,
    scope: EventScope,
    occurrence_start: Option<&str>,
) -> AppResult<CalEvent> {
    let Some(id) = input.id else {
        return upsert_event_raw(conn, input);
    };

    let existing = get_event(conn, id)?
        .ok_or_else(|| AppError::NotFound(format!("Event {id} not found")))?;

    let is_recurring_master = existing
        .rrule
        .as_deref()
        .map(|r| !r.trim().is_empty())
        .unwrap_or(false)
        && existing.parent_id.is_none();

    if !is_recurring_master || scope == EventScope::All {
        return upsert_event_raw(conn, input);
    }

    let occ_start = occurrence_start
        .filter(|s| !s.is_empty())
        .ok_or_else(|| AppError::InvalidInput("Missing occurrenceStart for recurring edit".into()))?;

    let master_start = if existing.all_day {
        existing.start_date.as_deref().unwrap_or("")
    } else {
        existing.start_local.as_deref().unwrap_or("")
    };

    match scope {
        EventScope::This => {
            add_exdate(conn, &existing, occ_start)?;
            let existing_child_id: Option<i64> = conn
                .query_row(
                    "SELECT id FROM cal_events WHERE parent_id = ?1 AND original_start = ?2",
                    params![existing.id, occ_start],
                    |r| r.get(0),
                )
                .ok();
            input.id = existing_child_id;
            input.uid = Some(existing.uid.clone());
            input.parent_id = Some(existing.id);
            input.original_start = Some(occ_start.to_string());
            input.rrule = None;
            upsert_event_raw(conn, input)
        }
        EventScope::Following => {
            if occ_start == master_start {
                return upsert_event_raw(conn, input);
            }
            if let Some(until_dt) = compute_until_before(occ_start, existing.all_day) {
                let updated_rrule = set_rrule_until(existing.rrule.as_deref().unwrap_or(""), until_dt);
                conn.execute(
                    "UPDATE cal_events SET rrule = ?1, sequence = sequence + 1, updated_at = ?2 WHERE id = ?3",
                    params![updated_rrule, now_unix(), existing.id],
                )?;
            }
            conn.execute(
                "UPDATE cal_events SET deleted_at = ?1, updated_at = ?1
                 WHERE parent_id = ?2 AND original_start >= ?3",
                params![now_unix(), existing.id, occ_start],
            )?;
            input.id = None;
            input.uid = None;
            input.parent_id = None;
            input.original_start = Some(String::new());
            if input.rrule.is_none() {
                input.rrule = existing.rrule.clone();
            }
            upsert_event_raw(conn, input)
        }
        EventScope::All => upsert_event_raw(conn, input),
    }
}

#[allow(clippy::too_many_arguments)]
pub fn move_event_with_scope(
    conn: &Connection,
    id: i64,
    all_day: bool,
    new_start_utc: Option<i64>,
    new_end_utc: Option<i64>,
    new_start_local: Option<String>,
    new_end_local: Option<String>,
    new_start_date: Option<String>,
    new_end_date: Option<String>,
    scope: EventScope,
    occurrence_start: Option<&str>,
) -> AppResult<CalEvent> {
    let existing = get_event(conn, id)?
        .ok_or_else(|| AppError::NotFound(format!("Event {id} not found")))?;

    let input = UpsertEventInput {
        id: Some(existing.id),
        calendar_id: existing.calendar_id,
        uid: Some(existing.uid.clone()),
        kind: Some(existing.kind.clone()),
        title: existing.title.clone(),
        description: existing.description.clone(),
        location: existing.location.clone(),
        meet_url: existing.meet_url.clone(),
        all_day,
        tzid: existing.tzid.clone(),
        start_utc: new_start_utc,
        end_utc: new_end_utc,
        start_local: new_start_local,
        end_local: new_end_local,
        start_date: new_start_date,
        end_date: new_end_date,
        rrule: existing.rrule.clone(),
        exdates: Some(existing.exdates.clone()),
        parent_id: existing.parent_id,
        original_start: Some(existing.original_start.clone()),
        status: Some(existing.status.clone()),
        busy: Some(existing.busy),
        visibility: Some(existing.visibility.clone()),
        color: existing.color.clone(),
        done: existing.done,
        due_date: existing.due_date.clone(),
        raw_ical: existing.raw_ical.clone(),
        reminders: Some(
            existing
                .reminders
                .iter()
                .map(|r| ReminderInput {
                    minutes_before: r.minutes_before,
                    method: Some(r.method.clone()),
                })
                .collect(),
        ),
    };

    upsert_event_with_scope(conn, input, scope, occurrence_start)
}

pub fn delete_event_with_scope(
    conn: &Connection,
    id: i64,
    scope: EventScope,
    occurrence_start: Option<&str>,
) -> AppResult<()> {
    let existing = get_event(conn, id)?
        .ok_or_else(|| AppError::NotFound(format!("Event {id} not found")))?;

    let is_recurring_master = existing
        .rrule
        .as_deref()
        .map(|r| !r.trim().is_empty())
        .unwrap_or(false)
        && existing.parent_id.is_none();

    if !is_recurring_master || scope == EventScope::All {
        return soft_delete_event(conn, id);
    }

    let occ_start = occurrence_start
        .filter(|s| !s.is_empty())
        .ok_or_else(|| AppError::InvalidInput("Missing occurrenceStart for recurring delete".into()))?;

    let master_start = if existing.all_day {
        existing.start_date.as_deref().unwrap_or("")
    } else {
        existing.start_local.as_deref().unwrap_or("")
    };

    match scope {
        EventScope::This => {
            add_exdate(conn, &existing, occ_start)?;
            conn.execute(
                "UPDATE cal_events SET deleted_at = ?1, updated_at = ?1
                 WHERE parent_id = ?2 AND original_start = ?3",
                params![now_unix(), existing.id, occ_start],
            )?;
            Ok(())
        }
        EventScope::Following => {
            if occ_start == master_start {
                return soft_delete_event(conn, existing.id);
            }
            if let Some(until_dt) = compute_until_before(occ_start, existing.all_day) {
                let updated_rrule = set_rrule_until(existing.rrule.as_deref().unwrap_or(""), until_dt);
                conn.execute(
                    "UPDATE cal_events SET rrule = ?1, sequence = sequence + 1, updated_at = ?2 WHERE id = ?3",
                    params![updated_rrule, now_unix(), existing.id],
                )?;
            }
            conn.execute(
                "UPDATE cal_events SET deleted_at = ?1, updated_at = ?1
                 WHERE parent_id = ?2 AND original_start >= ?3",
                params![now_unix(), existing.id, occ_start],
            )?;
            Ok(())
        }
        EventScope::All => soft_delete_event(conn, id),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::calendar::db::ensure_default_calendar;
    use crate::calendar::rrule::local_to_utc_ts;
    use crate::db::Database;

    #[test]
    fn test_scope_this_following_all_edit_and_delete() {
        let db = Database::open_in_memory().unwrap();
        let conn = db.lock_conn_pub().unwrap();
        let cal = ensure_default_calendar(&conn).unwrap();

        let s_dt = parse_local_dt("2026-12-14T09:00").unwrap();
        let s_utc = local_to_utc_ts(s_dt, "Asia/Ho_Chi_Minh");
        let master = upsert_event_raw(
            &conn,
            UpsertEventInput {
                calendar_id: cal.id,
                title: "Daily sync".into(),
                all_day: false,
                tzid: Some("Asia/Ho_Chi_Minh".into()),
                start_utc: Some(s_utc),
                end_utc: Some(s_utc + 1800),
                start_local: Some("2026-12-14T09:00".into()),
                end_local: Some("2026-12-14T09:30".into()),
                rrule: Some("FREQ=DAILY;COUNT=5".into()),
                ..Default::default()
            },
        )
        .unwrap();

        // 1. Edit THIS (Dec 15) -> creates exception
        let dec15_utc = local_to_utc_ts(parse_local_dt("2026-12-15T10:00").unwrap(), "Asia/Ho_Chi_Minh");
        upsert_event_with_scope(
            &conn,
            UpsertEventInput {
                id: Some(master.id),
                calendar_id: cal.id,
                title: "Daily sync (đặc biệt)".into(),
                all_day: false,
                tzid: Some("Asia/Ho_Chi_Minh".into()),
                start_utc: Some(dec15_utc),
                end_utc: Some(dec15_utc + 1800),
                start_local: Some("2026-12-15T10:00".into()),
                end_local: Some("2026-12-15T10:30".into()),
                ..Default::default()
            },
            EventScope::This,
            Some("2026-12-15T09:00"),
        )
        .unwrap();

        let from = local_to_utc_ts(parse_local_dt("2026-12-13T00:00").unwrap(), "Asia/Ho_Chi_Minh");
        let to = local_to_utc_ts(parse_local_dt("2026-12-22T00:00").unwrap(), "Asia/Ho_Chi_Minh");
        let occs = query_range(&conn, from, to, &[cal.id]).unwrap();
        assert_eq!(occs.len(), 5);
        assert!(occs.iter().any(|o| o.is_exception && o.title == "Daily sync (đặc biệt)"));

        // 2. Edit FOLLOWING from Dec 17 -> splits series without duplicating Dec 17
        let dec17_utc = local_to_utc_ts(parse_local_dt("2026-12-17T14:00").unwrap(), "Asia/Ho_Chi_Minh");
        let split_new = upsert_event_with_scope(
            &conn,
            UpsertEventInput {
                id: Some(master.id),
                calendar_id: cal.id,
                title: "Afternoon sync".into(),
                all_day: false,
                tzid: Some("Asia/Ho_Chi_Minh".into()),
                start_utc: Some(dec17_utc),
                end_utc: Some(dec17_utc + 1800),
                start_local: Some("2026-12-17T14:00".into()),
                end_local: Some("2026-12-17T14:30".into()),
                rrule: Some("FREQ=DAILY;COUNT=2".into()),
                ..Default::default()
            },
            EventScope::Following,
            Some("2026-12-17T09:00"),
        )
        .unwrap();

        let occs2 = query_range(&conn, from, to, &[cal.id]).unwrap();
        // Old series: Dec 14, Dec 15 (exception), Dec 16 = 3; New series: Dec 17, Dec 18 = 2 -> total 5
        assert_eq!(occs2.len(), 5);
        assert_eq!(
            occs2.iter().filter(|o| o.title == "Afternoon sync").count(),
            2
        );

        // 3. Delete THIS (Dec 18) on new series
        delete_event_with_scope(&conn, split_new.id, EventScope::This, Some("2026-12-18T14:00")).unwrap();
        let occs3 = query_range(&conn, from, to, &[cal.id]).unwrap();
        assert_eq!(occs3.len(), 4);

        // 4. Delete ALL on old master -> removes Dec 14, Dec 15 (exception), Dec 16
        delete_event_with_scope(&conn, master.id, EventScope::All, None).unwrap();
        let occs4 = query_range(&conn, from, to, &[cal.id]).unwrap();
        assert_eq!(occs4.len(), 1);
        assert_eq!(occs4[0].title, "Afternoon sync");
    }
}
