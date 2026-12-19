use std::collections::HashMap;
use std::path::Path;
use std::sync::Mutex;

use chrono::{DateTime, Duration, NaiveDate, NaiveDateTime};
use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::calendar::db::{
    get_calendar, get_event, list_active_events_for_calendars, upsert_calendar, upsert_event_raw,
};
use crate::calendar::models::{
    CalEvent, ReminderInput, UpsertCalendarInput, UpsertEventInput,
};
use crate::calendar::rrule::{
    format_date, format_local_dt, local_to_utc_ts, parse_date, parse_local_dt, tz_offset_seconds,
};
use crate::error::{AppError, AppResult};

const MAX_ICS_BYTES: u64 = 10 * 1024 * 1024; // 10 MB safety limit

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct IcsPreviewEvent {
    pub index: usize,
    pub uid: String,
    pub title: String,
    pub description: Option<String>,
    pub location: Option<String>,
    pub meet_url: Option<String>,
    pub all_day: bool,
    pub tzid: Option<String>,
    pub start_utc: Option<i64>,
    pub end_utc: Option<i64>,
    pub start_local: Option<String>,
    pub end_local: Option<String>,
    pub start_date: Option<String>,
    pub end_date: Option<String>,
    pub rrule: Option<String>,
    pub exdates: Vec<String>,
    pub original_start: String,
    pub reminders: Vec<ReminderInput>,
    pub raw_ical: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct IcsPreviewResponse {
    pub session_id: String,
    pub calendar_name: Option<String>,
    pub total_events: usize,
    pub events: Vec<IcsPreviewEvent>,
    pub errors: Vec<String>,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq, Default)]
#[serde(rename_all = "snake_case")]
pub enum DuplicatePolicy {
    #[default]
    Skip,
    Overwrite,
    KeepBoth,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct IcsImportOptions {
    pub session_id: String,
    pub calendar_id: Option<i64>,
    pub new_calendar_name: Option<String>,
    pub new_calendar_color: Option<String>,
    pub duplicate_policy: DuplicatePolicy,
    pub selected_indices: Option<Vec<usize>>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct IcsImportReport {
    pub calendar_id: i64,
    pub imported: usize,
    pub skipped: usize,
    pub overwritten: usize,
    pub errors: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum IcsExportScope {
    Event {
        event_id: i64,
    },
    Calendar {
        calendar_id: i64,
    },
    Range {
        calendar_ids: Vec<i64>,
        from_utc: i64,
        to_utc: i64,
    },
}

pub struct IcsSessionStore {
    sessions: Mutex<HashMap<String, Vec<IcsPreviewEvent>>>,
}

impl Default for IcsSessionStore {
    fn default() -> Self {
        Self {
            sessions: Mutex::new(HashMap::new()),
        }
    }
}

impl IcsSessionStore {
    pub fn store(&self, events: Vec<IcsPreviewEvent>) -> String {
        let id = Uuid::new_v4().to_string();
        if let Ok(mut guard) = self.sessions.lock() {
            if guard.len() > 20 {
                guard.clear();
            }
            guard.insert(id.clone(), events);
        }
        id
    }

    pub fn take(&self, session_id: &str) -> Option<Vec<IcsPreviewEvent>> {
        self.sessions
            .lock()
            .ok()
            .and_then(|mut g| g.remove(session_id))
    }
}

fn unfold_lines(content: &str) -> Vec<String> {
    let normalized = content.replace("\r\n", "\n").replace('\r', "\n");
    let mut lines: Vec<String> = Vec::new();
    for raw in normalized.split('\n') {
        if (raw.starts_with(' ') || raw.starts_with('\t')) && !lines.is_empty() {
            if let Some(last) = lines.last_mut() {
                last.push_str(&raw[1..]);
            }
        } else {
            lines.push(raw.to_string());
        }
    }
    lines
}

fn unescape_ical_text(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    let mut chars = s.chars();
    while let Some(c) = chars.next() {
        if c == '\\' {
            match chars.next() {
                Some('n') | Some('N') => out.push('\n'),
                Some(',') => out.push(','),
                Some(';') => out.push(';'),
                Some('\\') => out.push('\\'),
                Some(other) => {
                    out.push('\\');
                    out.push(other);
                }
                None => out.push('\\'),
            }
        } else {
            out.push(c);
        }
    }
    out
}

fn escape_ical_text(s: &str) -> String {
    s.replace('\\', "\\\\")
        .replace('\n', "\\n")
        .replace(',', "\\,")
        .replace(';', "\\;")
}

fn fold_ical_line(line: &str) -> String {
    if line.len() <= 75 {
        return line.to_string();
    }
    let mut out = String::new();
    let mut cur_bytes = 0;
    for ch in line.chars() {
        let len = ch.len_utf8();
        if cur_bytes + len > 75 {
            out.push_str("\r\n ");
            cur_bytes = 1;
        }
        out.push(ch);
        cur_bytes += len;
    }
    out
}

fn parse_prop_line(line: &str) -> Option<(String, HashMap<String, String>, String)> {
    let (left, value) = line.split_once(':')?;
    let mut parts = left.split(';');
    let name = parts.next()?.trim().to_uppercase();
    let mut params_map = HashMap::new();
    for p in parts {
        if let Some((pk, pv)) = p.split_once('=') {
            params_map.insert(
                pk.trim().to_uppercase(),
                pv.trim().trim_matches('"').to_string(),
            );
        }
    }
    Some((name, params_map, value.to_string()))
}

enum ParsedIcalDt {
    AllDay(NaiveDate),
    Timed {
        utc: i64,
        local: NaiveDateTime,
        tzid: String,
    },
}

fn parse_ical_datetime(
    val: &str,
    params_map: &HashMap<String, String>,
    default_tz: &str,
) -> Option<ParsedIcalDt> {
    let v = val.trim();
    let is_date = params_map
        .get("VALUE")
        .map(|s| s.eq_ignore_ascii_case("DATE"))
        .unwrap_or(false)
        || (v.len() == 8 && v.chars().all(|c| c.is_ascii_digit()));

    if is_date {
        let d = NaiveDate::parse_from_str(&v[..8.min(v.len())], "%Y%m%d").ok()?;
        return Some(ParsedIcalDt::AllDay(d));
    }

    if let Some(stripped) = v.strip_suffix('Z') {
        let ndt = NaiveDateTime::parse_from_str(stripped, "%Y%m%dT%H%M%S")
            .or_else(|_| NaiveDateTime::parse_from_str(stripped, "%Y%m%dT%H%M"))
            .ok()?;
        let utc = ndt.and_utc().timestamp();
        let off = tz_offset_seconds(default_tz, ndt);
        let local = ndt + Duration::seconds(off as i64);
        return Some(ParsedIcalDt::Timed {
            utc,
            local,
            tzid: default_tz.to_string(),
        });
    }

    let tzid = params_map
        .get("TZID")
        .cloned()
        .unwrap_or_else(|| default_tz.to_string());
    let ndt = NaiveDateTime::parse_from_str(v, "%Y%m%dT%H%M%S")
        .or_else(|_| NaiveDateTime::parse_from_str(v, "%Y%m%dT%H%M"))
        .ok()?;
    let utc = local_to_utc_ts(ndt, &tzid);
    Some(ParsedIcalDt::Timed {
        utc,
        local: ndt,
        tzid,
    })
}

fn parse_valarm_trigger_minutes(val: &str) -> Option<i64> {
    let v = val.trim().to_uppercase();
    let stripped = v.strip_prefix('-').unwrap_or(&v);
    let stripped = stripped.strip_prefix('P')?;
    let mut total_mins: i64 = 0;
    let mut num = String::new();
    let mut in_time = false;
    for ch in stripped.chars() {
        if ch == 'T' {
            in_time = true;
            continue;
        }
        if ch.is_ascii_digit() {
            num.push(ch);
            continue;
        }
        let n: i64 = num.parse().unwrap_or(0);
        num.clear();
        match (in_time, ch) {
            (false, 'W') => total_mins += n * 7 * 1440,
            (false, 'D') => total_mins += n * 1440,
            (true, 'H') => total_mins += n * 60,
            (true, 'M') => total_mins += n,
            (true, 'S') => total_mins += n / 60,
            _ => {}
        }
    }
    Some(total_mins)
}

pub fn parse_ics(content: &str) -> (Option<String>, Vec<IcsPreviewEvent>, Vec<String>) {
    let lines = unfold_lines(content);
    let mut cal_name: Option<String> = None;
    let mut events: Vec<IcsPreviewEvent> = Vec::new();
    let mut errors: Vec<String> = Vec::new();
    let default_tz = "Asia/Ho_Chi_Minh";

    let mut in_event = false;
    let mut in_alarm = false;
    let mut raw_lines: Vec<String> = Vec::new();

    let mut uid = String::new();
    let mut title = String::new();
    let mut description: Option<String> = None;
    let mut location: Option<String> = None;
    let mut meet_url: Option<String> = None;
    let mut dtstart: Option<ParsedIcalDt> = None;
    let mut dtend: Option<ParsedIcalDt> = None;
    let mut rrule: Option<String> = None;
    let mut exdates: Vec<String> = Vec::new();
    let mut original_start = String::new();
    let mut reminders: Vec<ReminderInput> = Vec::new();
    let mut event_line_start = 0usize;

    for (line_idx, line) in lines.iter().enumerate() {
        let trimmed = line.trim();
        if trimmed.is_empty() {
            continue;
        }
        if !in_event {
            if trimmed.eq_ignore_ascii_case("BEGIN:VEVENT") {
                in_event = true;
                in_alarm = false;
                event_line_start = line_idx + 1;
                raw_lines.clear();
                raw_lines.push(line.clone());
                uid.clear();
                title.clear();
                description = None;
                location = None;
                meet_url = None;
                dtstart = None;
                dtend = None;
                rrule = None;
                exdates.clear();
                original_start.clear();
                reminders.clear();
            } else if let Some((name, _, val)) = parse_prop_line(trimmed) {
                if name == "X-WR-CALNAME" && cal_name.is_none() {
                    cal_name = Some(unescape_ical_text(&val));
                }
            }
            continue;
        }

        raw_lines.push(line.clone());

        if trimmed.eq_ignore_ascii_case("BEGIN:VALARM") {
            in_alarm = true;
            continue;
        }
        if trimmed.eq_ignore_ascii_case("END:VALARM") {
            in_alarm = false;
            continue;
        }
        if trimmed.eq_ignore_ascii_case("END:VEVENT") {
            in_event = false;
            let idx = events.len();
            match dtstart.take() {
                Some(ParsedIcalDt::AllDay(sd)) => {
                    let ed = match dtend.take() {
                        Some(ParsedIcalDt::AllDay(e)) if e > sd => e,
                        _ => sd + Duration::days(1),
                    };
                    events.push(IcsPreviewEvent {
                        index: idx,
                        uid: if uid.is_empty() {
                            format!("{}@northpad.import", Uuid::new_v4())
                        } else {
                            uid.clone()
                        },
                        title: if title.trim().is_empty() {
                            "(Không có tiêu đề)".to_string()
                        } else {
                            title.clone()
                        },
                        description: description.take(),
                        location: location.take(),
                        meet_url: meet_url.take(),
                        all_day: true,
                        tzid: None,
                        start_utc: None,
                        end_utc: None,
                        start_local: None,
                        end_local: None,
                        start_date: Some(format_date(sd)),
                        end_date: Some(format_date(ed)),
                        rrule: rrule.take(),
                        exdates: std::mem::take(&mut exdates),
                        original_start: std::mem::take(&mut original_start),
                        reminders: std::mem::take(&mut reminders),
                        raw_ical: raw_lines.join("\r\n"),
                    });
                }
                Some(ParsedIcalDt::Timed { utc, local, tzid }) => {
                    let (end_utc, end_local) = match dtend.take() {
                        Some(ParsedIcalDt::Timed {
                            utc: eu,
                            local: el,
                            ..
                        }) if eu > utc => (eu, el),
                        _ => (utc + 3600, local + Duration::hours(1)),
                    };
                    events.push(IcsPreviewEvent {
                        index: idx,
                        uid: if uid.is_empty() {
                            format!("{}@northpad.import", Uuid::new_v4())
                        } else {
                            uid.clone()
                        },
                        title: if title.trim().is_empty() {
                            "(Không có tiêu đề)".to_string()
                        } else {
                            title.clone()
                        },
                        description: description.take(),
                        location: location.take(),
                        meet_url: meet_url.take(),
                        all_day: false,
                        tzid: Some(tzid),
                        start_utc: Some(utc),
                        end_utc: Some(end_utc),
                        start_local: Some(format_local_dt(local)),
                        end_local: Some(format_local_dt(end_local)),
                        start_date: None,
                        end_date: None,
                        rrule: rrule.take(),
                        exdates: std::mem::take(&mut exdates),
                        original_start: std::mem::take(&mut original_start),
                        reminders: std::mem::take(&mut reminders),
                        raw_ical: raw_lines.join("\r\n"),
                    });
                }
                None => {
                    errors.push(format!(
                        "Dòng {event_line_start}: VEVENT thiếu hoặc sai định dạng DTSTART"
                    ));
                }
            }
            continue;
        }

        let Some((name, params_map, val)) = parse_prop_line(trimmed) else {
            continue;
        };

        if in_alarm {
            if name == "TRIGGER" {
                if let Some(mins) = parse_valarm_trigger_minutes(&val) {
                    reminders.push(ReminderInput {
                        minutes_before: mins,
                        method: Some("notification".to_string()),
                    });
                }
            }
            continue;
        }

        match name.as_str() {
            "UID" => uid = val.trim().to_string(),
            "SUMMARY" => title = unescape_ical_text(&val),
            "DESCRIPTION" => description = Some(unescape_ical_text(&val)),
            "LOCATION" => location = Some(unescape_ical_text(&val)),
            "URL" => meet_url = Some(val.trim().to_string()),
            "DTSTART" => {
                dtstart = parse_ical_datetime(&val, &params_map, default_tz);
                if dtstart.is_none() {
                    errors.push(format!("Dòng {}: Không đọc được DTSTART '{val}'", line_idx + 1));
                }
            }
            "DTEND" => {
                dtend = parse_ical_datetime(&val, &params_map, default_tz);
            }
            "RRULE" => rrule = Some(val.trim().to_string()),
            "EXDATE" => {
                for tok in val.split(',') {
                    if let Some(parsed) = parse_ical_datetime(tok, &params_map, default_tz) {
                        match parsed {
                            ParsedIcalDt::AllDay(d) => exdates.push(format_date(d)),
                            ParsedIcalDt::Timed { local, .. } => {
                                exdates.push(format_local_dt(local))
                            }
                        }
                    }
                }
            }
            "RECURRENCE-ID" => {
                if let Some(parsed) = parse_ical_datetime(&val, &params_map, default_tz) {
                    original_start = match parsed {
                        ParsedIcalDt::AllDay(d) => format_date(d),
                        ParsedIcalDt::Timed { local, .. } => format_local_dt(local),
                    };
                }
            }
            _ => {}
        }
    }

    (cal_name, events, errors)
}

pub fn read_ics_file_safe(path: &Path) -> AppResult<String> {
    let meta = std::fs::metadata(path)?;
    if meta.len() > MAX_ICS_BYTES {
        return Err(AppError::InvalidInput(
            "Tệp .ics vượt quá giới hạn 10 MB".into(),
        ));
    }
    Ok(std::fs::read_to_string(path)?)
}

pub fn commit_ics_import(
    conn: &mut Connection,
    events: &[IcsPreviewEvent],
    options: &IcsImportOptions,
) -> AppResult<IcsImportReport> {
    let target_cal_id = if let Some(cid) = options.calendar_id {
        if get_calendar(conn, cid)?.is_none() {
            return Err(AppError::NotFound(format!("Calendar {cid} not found")));
        }
        cid
    } else {
        let name = options
            .new_calendar_name
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .unwrap_or("Lịch đã nhập")
            .to_string();
        let cal = upsert_calendar(
            conn,
            UpsertCalendarInput {
                id: None,
                name,
                description: None,
                cal_type: Some("imported".to_string()),
                color: options
                    .new_calendar_color
                    .clone()
                    .unwrap_or_else(|| "#0b8043".to_string()),
                tzid: None,
                visible: Some(true),
                read_only: Some(false),
                default_reminder_min: Some(10),
                sort_order: None,
            },
        )?;
        cal.id
    };

    let selected: Option<std::collections::HashSet<usize>> = options
        .selected_indices
        .as_ref()
        .map(|v| v.iter().copied().collect());

    let tx = conn.transaction()?;
    let mut imported = 0usize;
    let mut skipped = 0usize;
    let mut overwritten = 0usize;
    let mut errors = Vec::new();

    for ev in events {
        if let Some(sel) = &selected {
            if !sel.contains(&ev.index) {
                continue;
            }
        }

        let existing_id: Option<i64> = tx
            .query_row(
                "SELECT id FROM cal_events
                 WHERE calendar_id = ?1 AND uid = ?2 AND original_start = ?3",
                params![target_cal_id, &ev.uid, &ev.original_start],
                |r| r.get(0),
            )
            .optional()?;

        let (upsert_id, final_uid) = match (existing_id, options.duplicate_policy) {
            (Some(_), DuplicatePolicy::Skip) => {
                skipped += 1;
                continue;
            }
            (Some(eid), DuplicatePolicy::Overwrite) => {
                overwritten += 1;
                (Some(eid), ev.uid.clone())
            }
            (Some(_), DuplicatePolicy::KeepBoth) => {
                imported += 1;
                (None, format!("{}@northpad.import", Uuid::new_v4()))
            }
            (None, _) => {
                imported += 1;
                (None, ev.uid.clone())
            }
        };

        let input = UpsertEventInput {
            id: upsert_id,
            calendar_id: target_cal_id,
            uid: Some(final_uid),
            kind: Some("event".to_string()),
            title: ev.title.clone(),
            description: ev.description.clone(),
            location: ev.location.clone(),
            meet_url: ev.meet_url.clone(),
            all_day: ev.all_day,
            tzid: ev.tzid.clone(),
            start_utc: ev.start_utc,
            end_utc: ev.end_utc,
            start_local: ev.start_local.clone(),
            end_local: ev.end_local.clone(),
            start_date: ev.start_date.clone(),
            end_date: ev.end_date.clone(),
            rrule: ev.rrule.clone(),
            exdates: Some(ev.exdates.clone()),
            parent_id: None,
            original_start: Some(ev.original_start.clone()),
            status: Some("confirmed".to_string()),
            busy: Some(true),
            visibility: Some("default".to_string()),
            color: None,
            done: None,
            due_date: None,
            raw_ical: Some(ev.raw_ical.clone()),
            reminders: Some(ev.reminders.clone()),
        };

        if let Err(err) = upsert_event_raw(&tx, input) {
            errors.push(format!("Sự kiện '{}': {err}", ev.title));
        }
    }

    tx.commit()?;

    Ok(IcsImportReport {
        calendar_id: target_cal_id,
        imported,
        skipped,
        overwritten,
        errors,
    })
}

fn format_utc_ical(ts: i64) -> String {
    DateTime::from_timestamp(ts, 0)
        .map(|dt| dt.format("%Y%m%dT%H%M%SZ").to_string())
        .unwrap_or_else(|| "19700101T000000Z".to_string())
}

fn serialize_event_to_vevent(ev: &CalEvent) -> String {
    let mut lines = Vec::new();
    lines.push("BEGIN:VEVENT".to_string());
    lines.push(format!("UID:{}", ev.uid));
    lines.push(format!("DTSTAMP:{}", format_utc_ical(ev.updated_at.max(ev.created_at))));
    lines.push(format!("SUMMARY:{}", escape_ical_text(&ev.title)));

    if let Some(desc) = &ev.description {
        if !desc.is_empty() {
            lines.push(format!("DESCRIPTION:{}", escape_ical_text(desc)));
        }
    }
    if let Some(loc) = &ev.location {
        if !loc.is_empty() {
            lines.push(format!("LOCATION:{}", escape_ical_text(loc)));
        }
    }
    if let Some(url) = &ev.meet_url {
        if !url.is_empty() {
            lines.push(format!("URL:{url}"));
        }
    }

    if ev.all_day {
        if let Some(sd) = ev.start_date.as_deref().and_then(parse_date) {
            lines.push(format!("DTSTART;VALUE=DATE:{}", sd.format("%Y%m%d")));
            let ed = ev
                .end_date
                .as_deref()
                .and_then(parse_date)
                .unwrap_or_else(|| sd + Duration::days(1));
            lines.push(format!("DTEND;VALUE=DATE:{}", ed.format("%Y%m%d")));
        }
    } else if let Some(sl) = ev.start_local.as_deref().and_then(parse_local_dt) {
        let tz = ev.tzid.as_deref().unwrap_or("Asia/Ho_Chi_Minh");
        lines.push(format!("DTSTART;TZID={tz}:{}", sl.format("%Y%m%dT%H%M%S")));
        let el = ev
            .end_local
            .as_deref()
            .and_then(parse_local_dt)
            .unwrap_or_else(|| sl + Duration::hours(1));
        lines.push(format!("DTEND;TZID={tz}:{}", el.format("%Y%m%dT%H%M%S")));
    } else if let Some(su) = ev.start_utc {
        lines.push(format!("DTSTART:{}", format_utc_ical(su)));
        lines.push(format!("DTEND:{}", format_utc_ical(ev.end_utc.unwrap_or(su + 3600))));
    }

    if let Some(rrule) = &ev.rrule {
        if !rrule.trim().is_empty() {
            lines.push(format!("RRULE:{}", rrule.trim()));
        }
    }
    if !ev.exdates.is_empty() {
        let tz = ev.tzid.as_deref().unwrap_or("Asia/Ho_Chi_Minh");
        for ex in &ev.exdates {
            if ev.all_day {
                if let Some(d) = parse_date(ex) {
                    lines.push(format!("EXDATE;VALUE=DATE:{}", d.format("%Y%m%d")));
                }
            } else if let Some(dt) = parse_local_dt(ex) {
                lines.push(format!("EXDATE;TZID={tz}:{}", dt.format("%Y%m%dT%H%M%S")));
            }
        }
    }
    if !ev.original_start.is_empty() {
        let tz = ev.tzid.as_deref().unwrap_or("Asia/Ho_Chi_Minh");
        if ev.all_day {
            if let Some(d) = parse_date(&ev.original_start) {
                lines.push(format!("RECURRENCE-ID;VALUE=DATE:{}", d.format("%Y%m%d")));
            }
        } else if let Some(dt) = parse_local_dt(&ev.original_start) {
            lines.push(format!("RECURRENCE-ID;TZID={tz}:{}", dt.format("%Y%m%dT%H%M%S")));
        }
    }

    for rem in &ev.reminders {
        lines.push("BEGIN:VALARM".to_string());
        lines.push("ACTION:DISPLAY".to_string());
        lines.push(format!("DESCRIPTION:{}", escape_ical_text(&ev.title)));
        lines.push(format!("TRIGGER:-PT{}M", rem.minutes_before));
        lines.push("END:VALARM".to_string());
    }

    lines.push("END:VEVENT".to_string());
    lines
        .into_iter()
        .map(|l| fold_ical_line(&l))
        .collect::<Vec<_>>()
        .join("\r\n")
}

pub fn export_ics(conn: &Connection, scope: &IcsExportScope) -> AppResult<String> {
    let (cal_name, events) = match scope {
        IcsExportScope::Event { event_id } => {
            let ev = get_event(conn, *event_id)?
                .ok_or_else(|| AppError::NotFound(format!("Event {event_id} not found")))?;
            (ev.title.clone(), vec![ev])
        }
        IcsExportScope::Calendar { calendar_id } => {
            let cal = get_calendar(conn, *calendar_id)?
                .ok_or_else(|| AppError::NotFound(format!("Calendar {calendar_id} not found")))?;
            let evs = list_active_events_for_calendars(conn, &[*calendar_id])?;
            (cal.name, evs)
        }
        IcsExportScope::Range {
            calendar_ids,
            from_utc,
            to_utc,
        } => {
            let mut evs = list_active_events_for_calendars(conn, calendar_ids)?;
            evs.retain(|e| {
                if e.rrule.is_some() {
                    return true;
                }
                if let Some(s) = e.start_utc {
                    let end = e.end_utc.unwrap_or(s + 3600);
                    s < *to_utc && end > *from_utc
                } else {
                    true
                }
            });
            ("Northpad Export".to_string(), evs)
        }
    };

    let mut out = vec![
        "BEGIN:VCALENDAR".to_string(),
        "VERSION:2.0".to_string(),
        "PRODID:-//Northpad//Calendar 1.0//VI".to_string(),
        "CALSCALE:GREGORIAN".to_string(),
        fold_ical_line(&format!("X-WR-CALNAME:{}", escape_ical_text(&cal_name))),
    ];
    for ev in &events {
        out.push(serialize_event_to_vevent(ev));
    }
    out.push("END:VCALENDAR".to_string());
    Ok(out.join("\r\n") + "\r\n")
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::calendar::db::ensure_default_calendar;
    use crate::db::Database;

    const SAMPLE_ICS: &str = "\
BEGIN:VCALENDAR\r\n\
VERSION:2.0\r\n\
X-WR-CALNAME:Lịch kiểm thử\r\n\
BEGIN:VEVENT\r\n\
UID:evt-1@example.com\r\n\
SUMMARY:Họp dự án \r\n cuối năm\r\n\
DESCRIPTION:Nội dung\\nchi tiết\\, quan trọng\r\n\
LOCATION:Phòng A1\r\n\
DTSTART;TZID=Asia/Ho_Chi_Minh:20261220T090000\r\n\
DTEND;TZID=Asia/Ho_Chi_Minh:20261220T103000\r\n\
RRULE:FREQ=WEEKLY;COUNT=3\r\n\
EXDATE;TZID=Asia/Ho_Chi_Minh:20261227T090000\r\n\
BEGIN:VALARM\r\n\
ACTION:DISPLAY\r\n\
TRIGGER:-PT15M\r\n\
END:VALARM\r\n\
END:VEVENT\r\n\
BEGIN:VEVENT\r\n\
UID:evt-allday@example.com\r\n\
SUMMARY:Nghỉ lễ\r\n\
DTSTART;VALUE=DATE:20261225\r\n\
DTEND;VALUE=DATE:20261226\r\n\
END:VEVENT\r\n\
END:VCALENDAR\r\n";

    #[test]
    fn test_parse_ics_unfolding_and_vevent_fields() {
        let (name, events, errors) = parse_ics(SAMPLE_ICS);
        assert!(errors.is_empty());
        assert_eq!(name.as_deref(), Some("Lịch kiểm thử"));
        assert_eq!(events.len(), 2);
        assert_eq!(events[0].title, "Họp dự án cuối năm");
        assert_eq!(
            events[0].description.as_deref(),
            Some("Nội dung\nchi tiết, quan trọng")
        );
        assert_eq!(events[0].rrule.as_deref(), Some("FREQ=WEEKLY;COUNT=3"));
        assert_eq!(events[0].exdates, vec!["2026-12-27T09:00"]);
        assert_eq!(events[0].reminders.len(), 1);
        assert_eq!(events[0].reminders[0].minutes_before, 15);
        assert!(events[0].raw_ical.contains("UID:evt-1@example.com"));
        assert!(events[1].all_day);
        assert_eq!(events[1].start_date.as_deref(), Some("2026-12-25"));
        assert_eq!(events[1].end_date.as_deref(), Some("2026-12-26"));
    }

    #[test]
    fn test_duplicate_policies_skip_overwrite_keep_both() {
        let db = Database::open_in_memory().unwrap();
        let mut conn = db.lock_conn_pub().unwrap();
        let cal = ensure_default_calendar(&conn).unwrap();
        let (_, events, _) = parse_ics(SAMPLE_ICS);

        let r1 = commit_ics_import(
            &mut conn,
            &events,
            &IcsImportOptions {
                session_id: "s1".into(),
                calendar_id: Some(cal.id),
                new_calendar_name: None,
                new_calendar_color: None,
                duplicate_policy: DuplicatePolicy::Skip,
                selected_indices: None,
            },
        )
        .unwrap();
        assert_eq!(r1.imported, 2);

        // Re-import with Skip
        let r2 = commit_ics_import(
            &mut conn,
            &events,
            &IcsImportOptions {
                session_id: "s2".into(),
                calendar_id: Some(cal.id),
                new_calendar_name: None,
                new_calendar_color: None,
                duplicate_policy: DuplicatePolicy::Skip,
                selected_indices: None,
            },
        )
        .unwrap();
        assert_eq!(r2.skipped, 2);
        assert_eq!(r2.imported, 0);

        // Re-import with Overwrite
        let r3 = commit_ics_import(
            &mut conn,
            &events,
            &IcsImportOptions {
                session_id: "s3".into(),
                calendar_id: Some(cal.id),
                new_calendar_name: None,
                new_calendar_color: None,
                duplicate_policy: DuplicatePolicy::Overwrite,
                selected_indices: None,
            },
        )
        .unwrap();
        assert_eq!(r3.overwritten, 2);
        assert_eq!(list_active_events_for_calendars(&conn, &[cal.id]).unwrap().len(), 2);

        // Re-import with KeepBoth
        let r4 = commit_ics_import(
            &mut conn,
            &events,
            &IcsImportOptions {
                session_id: "s4".into(),
                calendar_id: Some(cal.id),
                new_calendar_name: None,
                new_calendar_color: None,
                duplicate_policy: DuplicatePolicy::KeepBoth,
                selected_indices: None,
            },
        )
        .unwrap();
        assert_eq!(r4.imported, 2);
        assert_eq!(list_active_events_for_calendars(&conn, &[cal.id]).unwrap().len(), 4);
    }

    #[test]
    fn test_export_and_reimport_roundtrip() {
        let db = Database::open_in_memory().unwrap();
        let mut conn = db.lock_conn_pub().unwrap();
        let cal = ensure_default_calendar(&conn).unwrap();
        let (_, events, _) = parse_ics(SAMPLE_ICS);
        commit_ics_import(
            &mut conn,
            &events,
            &IcsImportOptions {
                session_id: "s1".into(),
                calendar_id: Some(cal.id),
                new_calendar_name: None,
                new_calendar_color: None,
                duplicate_policy: DuplicatePolicy::Skip,
                selected_indices: None,
            },
        )
        .unwrap();

        let exported = export_ics(&conn, &IcsExportScope::Calendar { calendar_id: cal.id }).unwrap();
        let (_, parsed_back, errs) = parse_ics(&exported);
        assert!(errs.is_empty());
        assert_eq!(parsed_back.len(), 2);
        assert!(parsed_back.iter().any(|e| e.title == "Họp dự án cuối năm" && e.reminders.len() == 1));
        assert!(parsed_back.iter().any(|e| e.title == "Nghỉ lễ" && e.all_day));
    }

    #[test]
    fn test_malformed_ics_does_not_panic() {
        let bad = "BEGIN:VCALENDAR\nBEGIN:VEVENT\nSUMMARY:Bad\nDTSTART:NOTADATE\nEND:VEVENT\nBEGIN:VEVENT\nSUMMARY:Good\nDTSTART;VALUE=DATE:20261220\nEND:VEVENT\nEND:VCALENDAR";
        let (_, events, errors) = parse_ics(bad);
        assert_eq!(events.len(), 1);
        assert_eq!(events[0].title, "Good");
        assert!(!errors.is_empty());
    }
}
