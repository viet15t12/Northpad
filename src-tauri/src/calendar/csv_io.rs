use std::path::Path;

use chrono::{Duration, NaiveDate, NaiveTime};
use rusqlite::Connection;
use serde::{Deserialize, Serialize};

use crate::calendar::db::{list_active_events_for_calendars, upsert_event_raw};
use crate::calendar::models::UpsertEventInput;
use crate::calendar::rrule::{format_date, format_local_dt, local_to_utc_ts, parse_date};
use crate::error::{AppError, AppResult};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CsvPreviewResponse {
    pub headers: Vec<String>,
    pub sample_rows: Vec<Vec<String>>,
    pub total_rows: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CsvColumnMap {
    pub title: usize,
    pub start_date: usize,
    pub start_time: Option<usize>,
    pub end_date: Option<usize>,
    pub end_time: Option<usize>,
    pub all_day: Option<usize>,
    pub location: Option<usize>,
    pub description: Option<usize>,
}

fn parse_csv_line(line: &str) -> Vec<String> {
    let mut fields = Vec::new();
    let mut cur = String::new();
    let mut in_quotes = false;
    let mut chars = line.chars().peekable();
    while let Some(ch) = chars.next() {
        if in_quotes {
            if ch == '"' {
                if chars.peek() == Some(&'"') {
                    chars.next();
                    cur.push('"');
                } else {
                    in_quotes = false;
                }
            } else {
                cur.push(ch);
            }
        } else if ch == '"' {
            in_quotes = true;
        } else if ch == ',' {
            fields.push(cur.trim().to_string());
            cur.clear();
        } else {
            cur.push(ch);
        }
    }
    fields.push(cur.trim().to_string());
    fields
}

pub fn parse_csv_rows(content: &str) -> Vec<Vec<String>> {
    content
        .replace("\r\n", "\n")
        .replace('\r', "\n")
        .lines()
        .filter(|l| !l.trim().is_empty())
        .map(parse_csv_line)
        .collect()
}

pub fn preview_csv(path: &Path) -> AppResult<CsvPreviewResponse> {
    let content = std::fs::read_to_string(path)?;
    let rows = parse_csv_rows(&content);
    if rows.is_empty() {
        return Err(AppError::InvalidInput("Tệp CSV rỗng".into()));
    }
    let headers = rows[0].clone();
    let data_rows = &rows[1..];
    Ok(CsvPreviewResponse {
        headers,
        sample_rows: data_rows.iter().take(10).cloned().collect(),
        total_rows: data_rows.len(),
    })
}

fn parse_flexible_date(s: &str) -> Option<NaiveDate> {
    let t = s.trim();
    parse_date(t)
        .or_else(|| NaiveDate::parse_from_str(t, "%m/%d/%Y").ok())
        .or_else(|| NaiveDate::parse_from_str(t, "%d/%m/%Y").ok())
}

fn parse_flexible_time(s: &str) -> Option<NaiveTime> {
    let t = s.trim();
    NaiveTime::parse_from_str(t, "%H:%M")
        .or_else(|_| NaiveTime::parse_from_str(t, "%H:%M:%S"))
        .or_else(|_| NaiveTime::parse_from_str(t, "%I:%M %p"))
        .or_else(|_| NaiveTime::parse_from_str(t, "%I:%M:%S %p"))
        .ok()
}

pub fn import_csv(
    conn: &mut Connection,
    path: &Path,
    calendar_id: i64,
    map: &CsvColumnMap,
    tzid: &str,
) -> AppResult<usize> {
    let content = std::fs::read_to_string(path)?;
    let rows = parse_csv_rows(&content);
    if rows.len() <= 1 {
        return Ok(0);
    }

    let tx = conn.transaction()?;
    let mut imported = 0usize;

    for row in &rows[1..] {
        let title = row.get(map.title).cloned().unwrap_or_default();
        if title.trim().is_empty() {
            continue;
        }
        let Some(sd) = row
            .get(map.start_date)
            .and_then(|s| parse_flexible_date(s))
        else {
            continue;
        };
        let ed_opt = map
            .end_date
            .and_then(|i| row.get(i))
            .and_then(|s| parse_flexible_date(s));
        let st_opt = map
            .start_time
            .and_then(|i| row.get(i))
            .and_then(|s| parse_flexible_time(s));
        let et_opt = map
            .end_time
            .and_then(|i| row.get(i))
            .and_then(|s| parse_flexible_time(s));
        let all_day_flag = map
            .all_day
            .and_then(|i| row.get(i))
            .map(|v| matches!(v.to_lowercase().as_str(), "true" | "1" | "yes" | "có"))
            .unwrap_or(st_opt.is_none());

        let location = map
            .location
            .and_then(|i| row.get(i))
            .filter(|s| !s.is_empty())
            .cloned();
        let description = map
            .description
            .and_then(|i| row.get(i))
            .filter(|s| !s.is_empty())
            .cloned();

        let input = if all_day_flag || st_opt.is_none() {
            let ed = ed_opt
                .map(|d| if d <= sd { sd + Duration::days(1) } else { d })
                .unwrap_or_else(|| sd + Duration::days(1));
            UpsertEventInput {
                calendar_id,
                title,
                description,
                location,
                all_day: true,
                tzid: Some(tzid.to_string()),
                start_date: Some(format_date(sd)),
                end_date: Some(format_date(ed)),
                ..Default::default()
            }
        } else {
            let st = st_opt.unwrap();
            let s_dt = sd.and_time(st);
            let e_dt = match (ed_opt, et_opt) {
                (Some(ed), Some(et)) if ed.and_time(et) > s_dt => ed.and_time(et),
                (None, Some(et)) if sd.and_time(et) > s_dt => sd.and_time(et),
                _ => s_dt + Duration::hours(1),
            };
            UpsertEventInput {
                calendar_id,
                title,
                description,
                location,
                all_day: false,
                tzid: Some(tzid.to_string()),
                start_utc: Some(local_to_utc_ts(s_dt, tzid)),
                end_utc: Some(local_to_utc_ts(e_dt, tzid)),
                start_local: Some(format_local_dt(s_dt)),
                end_local: Some(format_local_dt(e_dt)),
                ..Default::default()
            }
        };

        if upsert_event_raw(&tx, input).is_ok() {
            imported += 1;
        }
    }

    tx.commit()?;
    Ok(imported)
}

fn csv_escape(s: &str) -> String {
    if s.contains(',') || s.contains('"') || s.contains('\n') {
        format!("\"{}\"", s.replace('"', "\"\""))
    } else {
        s.to_string()
    }
}

pub fn export_csv(conn: &Connection, calendar_ids: &[i64]) -> AppResult<String> {
    let events = list_active_events_for_calendars(conn, calendar_ids)?;
    let mut lines = vec![
        "Subject,Start Date,Start Time,End Date,End Time,All Day Event,Description,Location"
            .to_string(),
    ];
    for ev in events {
        let (sd, st, ed, et) = if ev.all_day {
            (
                ev.start_date.unwrap_or_default(),
                String::new(),
                ev.end_date.unwrap_or_default(),
                String::new(),
            )
        } else {
            let sl = ev.start_local.unwrap_or_default();
            let el = ev.end_local.unwrap_or_default();
            (
                sl.get(0..10).unwrap_or("").to_string(),
                sl.get(11..16).unwrap_or("").to_string(),
                el.get(0..10).unwrap_or("").to_string(),
                el.get(11..16).unwrap_or("").to_string(),
            )
        };
        lines.push(
            [
                csv_escape(&ev.title),
                sd,
                st,
                ed,
                et,
                if ev.all_day { "True" } else { "False" }.to_string(),
                csv_escape(ev.description.as_deref().unwrap_or("")),
                csv_escape(ev.location.as_deref().unwrap_or("")),
            ]
            .join(","),
        );
    }
    Ok(lines.join("\n") + "\n")
}
