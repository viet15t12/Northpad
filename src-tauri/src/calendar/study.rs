use chrono::{Datelike, Duration, NaiveTime};
use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};

use crate::calendar::db::upsert_event_raw;
use crate::calendar::models::{ReminderInput, UpsertEventInput};
use crate::calendar::rrule::{format_local_dt, local_to_utc_ts, parse_date};
use crate::error::{AppError, AppResult};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BreakRange {
    pub start_date: String,
    pub end_date: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CalTerm {
    pub id: i64,
    pub calendar_id: i64,
    pub name: String,
    pub start_date: String,
    pub end_date: String,
    pub breaks: Vec<BreakRange>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpsertTermInput {
    pub id: Option<i64>,
    pub calendar_id: i64,
    pub name: String,
    pub start_date: String,
    pub end_date: String,
    pub breaks: Option<Vec<BreakRange>>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CalCourse {
    pub id: i64,
    pub term_id: i64,
    pub code: Option<String>,
    pub name: String,
    pub teacher: Option<String>,
    pub room: Option<String>,
    pub color: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpsertCourseInput {
    pub id: Option<i64>,
    pub term_id: i64,
    pub code: Option<String>,
    pub name: String,
    pub teacher: Option<String>,
    pub room: Option<String>,
    pub color: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PeriodSlot {
    pub period: i64,
    pub start_time: String,
    pub end_time: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CourseSessionInput {
    pub course_id: i64,
    pub weekday: u32, // 1=Mon .. 7=Sun
    pub start_period: Option<i64>,
    pub end_period: Option<i64>,
    pub start_time: Option<String>,
    pub end_time: Option<String>,
    pub room: Option<String>,
}

pub fn list_terms(conn: &Connection, calendar_id: i64) -> AppResult<Vec<CalTerm>> {
    let mut stmt = conn.prepare(
        "SELECT id, calendar_id, name, start_date, end_date, breaks_json
         FROM cal_terms WHERE calendar_id = ?1 ORDER BY start_date DESC",
    )?;
    let rows = stmt
        .query_map([calendar_id], |r| {
            let b_json: Option<String> = r.get(5)?;
            let breaks: Vec<BreakRange> = b_json
                .as_deref()
                .and_then(|s| serde_json::from_str(s).ok())
                .unwrap_or_default();
            Ok(CalTerm {
                id: r.get(0)?,
                calendar_id: r.get(1)?,
                name: r.get(2)?,
                start_date: r.get(3)?,
                end_date: r.get(4)?,
                breaks,
            })
        })?
        .collect::<Result<Vec<_>, _>>()?;
    Ok(rows)
}

pub fn upsert_term(conn: &Connection, input: UpsertTermInput) -> AppResult<CalTerm> {
    let breaks_json = serde_json::to_string(&input.breaks.unwrap_or_default())
        .unwrap_or_else(|_| "[]".to_string());
    let id = if let Some(id) = input.id {
        conn.execute(
            "UPDATE cal_terms SET name = ?1, start_date = ?2, end_date = ?3, breaks_json = ?4 WHERE id = ?5",
            params![input.name.trim(), input.start_date, input.end_date, breaks_json, id],
        )?;
        id
    } else {
        conn.execute(
            "INSERT INTO cal_terms (calendar_id, name, start_date, end_date, breaks_json)
             VALUES (?1, ?2, ?3, ?4, ?5)",
            params![
                input.calendar_id,
                input.name.trim(),
                input.start_date,
                input.end_date,
                breaks_json
            ],
        )?;
        conn.last_insert_rowid()
    };
    let mut terms = list_terms(conn, input.calendar_id)?;
    terms
        .retain(|t| t.id == id);
    terms
        .into_iter()
        .next()
        .ok_or_else(|| AppError::NotFound("Term missing".into()))
}

pub fn delete_term(conn: &Connection, id: i64) -> AppResult<()> {
    conn.execute("DELETE FROM cal_terms WHERE id = ?1", [id])?;
    Ok(())
}

pub fn list_courses(conn: &Connection, term_id: i64) -> AppResult<Vec<CalCourse>> {
    let mut stmt = conn.prepare(
        "SELECT id, term_id, code, name, teacher, room, color
         FROM cal_courses WHERE term_id = ?1 ORDER BY id ASC",
    )?;
    let rows = stmt
        .query_map([term_id], |r| {
            Ok(CalCourse {
                id: r.get(0)?,
                term_id: r.get(1)?,
                code: r.get(2)?,
                name: r.get(3)?,
                teacher: r.get(4)?,
                room: r.get(5)?,
                color: r.get(6)?,
            })
        })?
        .collect::<Result<Vec<_>, _>>()?;
    Ok(rows)
}

pub fn upsert_course(conn: &Connection, input: UpsertCourseInput) -> AppResult<CalCourse> {
    let id = if let Some(id) = input.id {
        conn.execute(
            "UPDATE cal_courses SET code = ?1, name = ?2, teacher = ?3, room = ?4, color = ?5 WHERE id = ?6",
            params![input.code, input.name.trim(), input.teacher, input.room, input.color, id],
        )?;
        id
    } else {
        conn.execute(
            "INSERT INTO cal_courses (term_id, code, name, teacher, room, color)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
            params![input.term_id, input.code, input.name.trim(), input.teacher, input.room, input.color],
        )?;
        conn.last_insert_rowid()
    };
    let row = conn.query_row(
        "SELECT id, term_id, code, name, teacher, room, color FROM cal_courses WHERE id = ?1",
        [id],
        |r| {
            Ok(CalCourse {
                id: r.get(0)?,
                term_id: r.get(1)?,
                code: r.get(2)?,
                name: r.get(3)?,
                teacher: r.get(4)?,
                room: r.get(5)?,
                color: r.get(6)?,
            })
        },
    )?;
    Ok(row)
}

pub fn delete_course(conn: &Connection, id: i64) -> AppResult<()> {
    conn.execute("DELETE FROM cal_courses WHERE id = ?1", [id])?;
    Ok(())
}

pub fn ensure_default_period_map(conn: &Connection) -> AppResult<Vec<PeriodSlot>> {
    let count: i64 = conn.query_row("SELECT COUNT(*) FROM cal_period_map", [], |r| r.get(0))?;
    if count == 0 {
        let defaults = [
            (1, "07:00", "07:50"),
            (2, "07:55", "08:45"),
            (3, "08:50", "09:40"),
            (4, "09:50", "10:40"),
            (5, "10:45", "11:35"),
            (6, "13:00", "13:50"),
            (7, "13:55", "14:45"),
            (8, "14:50", "15:40"),
            (9, "15:50", "16:40"),
            (10, "16:45", "17:35"),
        ];
        for (p, s, e) in defaults {
            conn.execute(
                "INSERT INTO cal_period_map (period, start_time, end_time) VALUES (?1, ?2, ?3)",
                params![p, s, e],
            )?;
        }
    }
    let mut stmt = conn.prepare(
        "SELECT period, start_time, end_time FROM cal_period_map ORDER BY period ASC",
    )?;
    let rows = stmt
        .query_map([], |r| {
            Ok(PeriodSlot {
                period: r.get(0)?,
                start_time: r.get(1)?,
                end_time: r.get(2)?,
            })
        })?
        .collect::<Result<Vec<_>, _>>()?;
    Ok(rows)
}

pub fn save_period_map(conn: &mut Connection, slots: &[PeriodSlot]) -> AppResult<Vec<PeriodSlot>> {
    let tx = conn.transaction()?;
    tx.execute("DELETE FROM cal_period_map", [])?;
    for s in slots {
        tx.execute(
            "INSERT INTO cal_period_map (period, start_time, end_time) VALUES (?1, ?2, ?3)",
            params![s.period, s.start_time, s.end_time],
        )?;
    }
    tx.commit()?;
    ensure_default_period_map(conn)
}

fn weekday_to_ical(w: u32) -> &'static str {
    match w {
        1 => "MO",
        2 => "TU",
        3 => "WE",
        4 => "TH",
        5 => "FR",
        6 => "SA",
        _ => "SU",
    }
}

/// Generates recurring weekly class events for a term, adding EXDATEs for term breaks.
pub fn generate_course_sessions(
    conn: &mut Connection,
    term_id: i64,
    sessions: &[CourseSessionInput],
    tzid: &str,
) -> AppResult<usize> {
    let term: CalTerm = conn.query_row(
        "SELECT id, calendar_id, name, start_date, end_date, breaks_json FROM cal_terms WHERE id = ?1",
        [term_id],
        |r| {
            let b_json: Option<String> = r.get(5)?;
            let breaks: Vec<BreakRange> = b_json
                .as_deref()
                .and_then(|s| serde_json::from_str(s).ok())
                .unwrap_or_default();
            Ok(CalTerm {
                id: r.get(0)?,
                calendar_id: r.get(1)?,
                name: r.get(2)?,
                start_date: r.get(3)?,
                end_date: r.get(4)?,
                breaks,
            })
        },
    )?;

    let term_start = parse_date(&term.start_date)
        .ok_or_else(|| AppError::InvalidInput("Ngày bắt đầu học kỳ không hợp lệ".into()))?;
    let term_end = parse_date(&term.end_date)
        .ok_or_else(|| AppError::InvalidInput("Ngày kết thúc học kỳ không hợp lệ".into()))?;

    let period_map: std::collections::HashMap<i64, PeriodSlot> =
        ensure_default_period_map(conn)?
            .into_iter()
            .map(|p| (p.period, p))
            .collect();
    let courses: std::collections::HashMap<i64, CalCourse> = list_courses(conn, term_id)?
        .into_iter()
        .map(|c| (c.id, c))
        .collect();

    let tx = conn.transaction()?;
    let mut created = 0usize;

    for sess in sessions {
        let Some(course) = courses.get(&sess.course_id) else {
            continue;
        };
        let st_str = sess
            .start_time
            .clone()
            .or_else(|| {
                sess.start_period
                    .and_then(|p| period_map.get(&p))
                    .map(|s| s.start_time.clone())
            })
            .unwrap_or_else(|| "07:00".to_string());
        let et_str = sess
            .end_time
            .clone()
            .or_else(|| {
                sess.end_period
                    .and_then(|p| period_map.get(&p))
                    .map(|s| s.end_time.clone())
            })
            .unwrap_or_else(|| "08:45".to_string());

        let (Ok(st), Ok(et)) = (
            NaiveTime::parse_from_str(&st_str, "%H:%M"),
            NaiveTime::parse_from_str(&et_str, "%H:%M"),
        ) else {
            continue;
        };

        // Find first date >= term_start matching sess.weekday (1=Mon..7=Sun)
        let target_wd = sess.weekday.clamp(1, 7);
        let start_wd = term_start.weekday().number_from_monday();
        let delta = ((target_wd as i64 - start_wd as i64) + 7) % 7;
        let first_day = term_start + Duration::days(delta);
        if first_day > term_end {
            continue;
        }

        // Compute EXDATEs for breaks
        let mut exdates = Vec::new();
        for br in &term.breaks {
            if let (Some(bs), Some(be)) = (parse_date(&br.start_date), parse_date(&br.end_date)) {
                let mut cur = first_day;
                while cur <= term_end {
                    if cur >= bs && cur <= be {
                        exdates.push(format_local_dt(cur.and_time(st)));
                    }
                    cur += Duration::weeks(1);
                }
            }
        }

        let start_dt = first_day.and_time(st);
        let end_dt = first_day.and_time(et);
        let s_utc = local_to_utc_ts(start_dt, tzid);
        let e_utc = local_to_utc_ts(end_dt, tzid);
        let rrule = format!(
            "FREQ=WEEKLY;BYDAY={};UNTIL={}T235959",
            weekday_to_ical(target_wd),
            term_end.format("%Y%m%d")
        );
        let title = match &course.code {
            Some(code) if !code.trim().is_empty() => format!("[{}] {}", code.trim(), course.name),
            _ => course.name.clone(),
        };
        let desc = course
            .teacher
            .as_deref()
            .filter(|t| !t.trim().is_empty())
            .map(|t| format!("Giảng viên: {t}"));

        upsert_event_raw(
            &tx,
            UpsertEventInput {
                calendar_id: term.calendar_id,
                kind: Some("event".into()),
                title,
                description: desc,
                location: sess.room.clone().or_else(|| course.room.clone()),
                all_day: false,
                tzid: Some(tzid.to_string()),
                start_utc: Some(s_utc),
                end_utc: Some(e_utc),
                start_local: Some(format_local_dt(start_dt)),
                end_local: Some(format_local_dt(end_dt)),
                rrule: Some(rrule),
                exdates: Some(exdates),
                color: course.color.clone(),
                busy: Some(true),
                reminders: Some(vec![ReminderInput {
                    minutes_before: 15,
                    method: None,
                }]),
                ..Default::default()
            },
        )?;
        created += 1;
    }

    tx.commit()?;
    Ok(created)
}
