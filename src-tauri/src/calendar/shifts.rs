use std::collections::HashMap;

use chrono::{Duration, NaiveTime};
use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};

use crate::calendar::db::upsert_event_raw;
use crate::calendar::models::{ReminderInput, UpsertEventInput};
use crate::calendar::recurrence::query_range;
use crate::calendar::rrule::{format_local_dt, local_to_utc_ts, parse_date};
use crate::error::{AppError, AppResult};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ShiftTemplate {
    pub id: i64,
    pub calendar_id: i64,
    pub name: String,
    pub start_time: Option<String>, // HH:MM
    pub end_time: Option<String>,   // HH:MM (can be < start_time for overnight)
    pub color: Option<String>,
    pub weight: f64,
    pub reminder_min: Option<i64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpsertShiftTemplateInput {
    pub id: Option<i64>,
    pub calendar_id: i64,
    pub name: String,
    pub start_time: Option<String>,
    pub end_time: Option<String>,
    pub color: Option<String>,
    pub weight: Option<f64>,
    pub reminder_min: Option<i64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GenerateShiftsInput {
    pub calendar_id: i64,
    pub name: String,
    pub cycle: Vec<Option<i64>>, // shift template IDs, None = day off
    pub start_date: String,
    pub end_date: String,
    pub tzid: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ShiftStatRow {
    pub name: String,
    pub count: usize,
    pub total_hours: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ShiftStatsReport {
    pub total_shifts: usize,
    pub total_hours: f64,
    pub night_hours: f64,
    pub by_type: Vec<ShiftStatRow>,
}

pub fn list_shift_templates(
    conn: &Connection,
    calendar_id: i64,
) -> AppResult<Vec<ShiftTemplate>> {
    let mut stmt = conn.prepare(
        "SELECT id, calendar_id, name, start_time, end_time, color, COALESCE(weight, 1.0), reminder_min
         FROM cal_shift_templates WHERE calendar_id = ?1 ORDER BY id ASC",
    )?;
    let rows = stmt
        .query_map([calendar_id], |r| {
            Ok(ShiftTemplate {
                id: r.get(0)?,
                calendar_id: r.get(1)?,
                name: r.get(2)?,
                start_time: r.get(3)?,
                end_time: r.get(4)?,
                color: r.get(5)?,
                weight: r.get(6)?,
                reminder_min: r.get(7)?,
            })
        })?
        .collect::<Result<Vec<_>, _>>()?;
    Ok(rows)
}

pub fn upsert_shift_template(
    conn: &Connection,
    input: UpsertShiftTemplateInput,
) -> AppResult<ShiftTemplate> {
    let name = input.name.trim();
    if name.is_empty() {
        return Err(AppError::InvalidInput("Tên ca không được để trống".into()));
    }
    let id = if let Some(id) = input.id {
        conn.execute(
            "UPDATE cal_shift_templates
             SET name = ?1, start_time = ?2, end_time = ?3, color = ?4, weight = ?5, reminder_min = ?6
             WHERE id = ?7",
            params![
                name,
                input.start_time,
                input.end_time,
                input.color,
                input.weight.unwrap_or(1.0),
                input.reminder_min,
                id
            ],
        )?;
        id
    } else {
        conn.execute(
            "INSERT INTO cal_shift_templates
             (calendar_id, name, start_time, end_time, color, weight, reminder_min)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
            params![
                input.calendar_id,
                name,
                input.start_time,
                input.end_time,
                input.color,
                input.weight.unwrap_or(1.0),
                input.reminder_min
            ],
        )?;
        conn.last_insert_rowid()
    };

    let row = conn.query_row(
        "SELECT id, calendar_id, name, start_time, end_time, color, COALESCE(weight, 1.0), reminder_min
         FROM cal_shift_templates WHERE id = ?1",
        [id],
        |r| {
            Ok(ShiftTemplate {
                id: r.get(0)?,
                calendar_id: r.get(1)?,
                name: r.get(2)?,
                start_time: r.get(3)?,
                end_time: r.get(4)?,
                color: r.get(5)?,
                weight: r.get(6)?,
                reminder_min: r.get(7)?,
            })
        },
    )?;
    Ok(row)
}

pub fn delete_shift_template(conn: &Connection, id: i64) -> AppResult<()> {
    conn.execute("DELETE FROM cal_shift_templates WHERE id = ?1", [id])?;
    Ok(())
}

/// Generates shift events across `[start_date..=end_date]` from a repeating cycle.
pub fn generate_shifts(conn: &mut Connection, input: GenerateShiftsInput) -> AppResult<usize> {
    if input.cycle.is_empty() {
        return Err(AppError::InvalidInput("Chu kỳ ca không được rỗng".into()));
    }
    let start_d = parse_date(&input.start_date)
        .ok_or_else(|| AppError::InvalidInput("Ngày bắt đầu không hợp lệ".into()))?;
    let end_d = parse_date(&input.end_date)
        .ok_or_else(|| AppError::InvalidInput("Ngày kết thúc không hợp lệ".into()))?;
    if end_d < start_d {
        return Err(AppError::InvalidInput("Ngày kết thúc phải sau ngày bắt đầu".into()));
    }

    let templates: HashMap<i64, ShiftTemplate> = list_shift_templates(conn, input.calendar_id)?
        .into_iter()
        .map(|t| (t.id, t))
        .collect();
    let tzid = input.tzid.as_deref().unwrap_or("Asia/Ho_Chi_Minh");

    let tx = conn.transaction()?;
    let cycle_json = serde_json::to_string(&input.cycle).unwrap_or_else(|_| "[]".to_string());
    tx.execute(
        "INSERT INTO cal_shift_patterns (calendar_id, name, cycle_json, start_date, end_date)
         VALUES (?1, ?2, ?3, ?4, ?5)",
        params![
            input.calendar_id,
            input.name.trim(),
            cycle_json,
            input.start_date,
            input.end_date
        ],
    )?;

    let mut created = 0usize;
    let mut cur = start_d;
    let mut idx = 0usize;
    while cur <= end_d && idx < 366 {
        let tpl_id = input.cycle[idx % input.cycle.len()];
        if let Some(tid) = tpl_id {
            if let Some(tpl) = templates.get(&tid) {
                if let (Some(st_s), Some(et_s)) = (&tpl.start_time, &tpl.end_time) {
                    if let (Ok(st), Ok(et)) = (
                        NaiveTime::parse_from_str(st_s, "%H:%M"),
                        NaiveTime::parse_from_str(et_s, "%H:%M"),
                    ) {
                        let start_dt = cur.and_time(st);
                        let end_dt = if et <= st {
                            (cur + Duration::days(1)).and_time(et)
                        } else {
                            cur.and_time(et)
                        };
                        let s_utc = local_to_utc_ts(start_dt, tzid);
                        let e_utc = local_to_utc_ts(end_dt, tzid);
                        let reminders = tpl
                            .reminder_min
                            .map(|m| {
                                vec![ReminderInput {
                                    minutes_before: m,
                                    method: None,
                                }]
                            })
                            .unwrap_or_default();
                        upsert_event_raw(
                            &tx,
                            UpsertEventInput {
                                calendar_id: input.calendar_id,
                                kind: Some("event".into()),
                                title: tpl.name.clone(),
                                all_day: false,
                                tzid: Some(tzid.to_string()),
                                start_utc: Some(s_utc),
                                end_utc: Some(e_utc),
                                start_local: Some(format_local_dt(start_dt)),
                                end_local: Some(format_local_dt(end_dt)),
                                color: tpl.color.clone(),
                                busy: Some(true),
                                reminders: Some(reminders),
                                ..Default::default()
                            },
                        )?;
                        created += 1;
                    }
                }
            }
        }
        cur += Duration::days(1);
        idx += 1;
    }

    tx.commit()?;
    Ok(created)
}

/// Computes shift hours & counts in `[from_utc, to_utc]` for a shift calendar.
pub fn compute_shift_stats(
    conn: &Connection,
    calendar_id: i64,
    from_utc: i64,
    to_utc: i64,
) -> AppResult<ShiftStatsReport> {
    let occs = query_range(conn, from_utc, to_utc, &[calendar_id])?;
    let mut map: HashMap<String, (usize, f64)> = HashMap::new();
    let mut total_hours = 0.0;
    let mut night_hours = 0.0;
    let mut total_shifts = 0usize;

    for occ in occs {
        if occ.all_day {
            continue;
        }
        if let (Some(s), Some(e)) = (occ.start_utc, occ.end_utc) {
            if e <= s {
                continue;
            }
            let hrs = (e - s) as f64 / 3600.0;
            total_shifts += 1;
            total_hours += hrs;

            // Night hours heuristic: starts >= 22:00 or < 06:00 local
            if let Some(sl) = occ.start_local.as_deref() {
                if let Some(hh_str) = sl.get(11..13) {
                    if let Ok(hh) = hh_str.parse::<u32>() {
                        if hh >= 22 || hh < 6 {
                            night_hours += hrs;
                        }
                    }
                }
            }

            let entry = map.entry(occ.title).or_insert((0, 0.0));
            entry.0 += 1;
            entry.1 += hrs;
        }
    }

    let mut by_type: Vec<ShiftStatRow> = map
        .into_iter()
        .map(|(name, (count, hrs))| ShiftStatRow {
            name,
            count,
            total_hours: (hrs * 100.0).round() / 100.0,
        })
        .collect();
    by_type.sort_by(|a, b| a.name.cmp(&b.name));

    Ok(ShiftStatsReport {
        total_shifts,
        total_hours: (total_hours * 100.0).round() / 100.0,
        night_hours: (night_hours * 100.0).round() / 100.0,
        by_type,
    })
}

pub fn shift_stats_to_csv(report: &ShiftStatsReport) -> String {
    let mut out = vec!["Tên ca,Số ca,Tổng giờ".to_string()];
    for row in &report.by_type {
        out.push(format!(
            "\"{}\",{},{}",
            row.name.replace('"', "\"\""),
            row.count,
            row.total_hours
        ));
    }
    out.push(format!(
        "\"TỔNG\",{},{}",
        report.total_shifts, report.total_hours
    ));
    out.join("\n") + "\n"
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::calendar::db::upsert_calendar;
    use crate::calendar::models::UpsertCalendarInput;
    use crate::calendar::rrule::parse_local_dt;
    use crate::db::Database;

    #[test]
    fn test_generate_overnight_shifts_and_stats() {
        let db = Database::open_in_memory().unwrap();
        let mut conn = db.lock_conn_pub().unwrap();
        let cal = upsert_calendar(
            &conn,
            UpsertCalendarInput {
                id: None,
                name: "Ca làm".into(),
                description: None,
                cal_type: Some("shift".into()),
                color: "#f4511e".into(),
                tzid: None,
                visible: Some(true),
                read_only: None,
                default_reminder_min: Some(60),
                sort_order: None,
            },
        )
        .unwrap();

        let morning = upsert_shift_template(
            &conn,
            UpsertShiftTemplateInput {
                id: None,
                calendar_id: cal.id,
                name: "Ca sáng".into(),
                start_time: Some("07:00".into()),
                end_time: Some("15:00".into()),
                color: Some("#33b679".into()),
                weight: Some(1.0),
                reminder_min: Some(60),
            },
        )
        .unwrap();

        let night = upsert_shift_template(
            &conn,
            UpsertShiftTemplateInput {
                id: None,
                calendar_id: cal.id,
                name: "Ca đêm".into(),
                start_time: Some("22:00".into()),
                end_time: Some("06:00".into()),
                color: Some("#3f51b5".into()),
                weight: Some(1.3),
                reminder_min: Some(60),
            },
        )
        .unwrap();

        let n = generate_shifts(
            &mut conn,
            GenerateShiftsInput {
                calendar_id: cal.id,
                name: "Chu kỳ 3 ngày".into(),
                cycle: vec![Some(morning.id), Some(night.id), None],
                start_date: "2026-12-01".into(),
                end_date: "2026-12-06".into(),
                tzid: Some("Asia/Ho_Chi_Minh".into()),
            },
        )
        .unwrap();
        assert_eq!(n, 4);

        let from = local_to_utc_ts(parse_local_dt("2026-12-01T00:00").unwrap(), "Asia/Ho_Chi_Minh");
        let to = local_to_utc_ts(parse_local_dt("2026-12-10T00:00").unwrap(), "Asia/Ho_Chi_Minh");
        let stats = compute_shift_stats(&conn, cal.id, from, to).unwrap();
        assert_eq!(stats.total_shifts, 4);
        assert!((stats.total_hours - 32.0).abs() < 0.01);
        assert!((stats.night_hours - 16.0).abs() < 0.01);
    }
}
