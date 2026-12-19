use std::collections::HashSet;

use chrono::{
    Datelike, Duration, FixedOffset, Local, NaiveDate, NaiveDateTime, NaiveTime, Offset, TimeZone,
    Weekday,
};

use crate::calendar::models::{CalEvent, CalOccurrence};
use crate::error::{AppError, AppResult};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum RRuleFreq {
    Daily,
    Weekly,
    Monthly,
    Yearly,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ParsedRRule {
    pub freq: RRuleFreq,
    pub interval: u32,
    pub count: Option<u32>,
    pub until: Option<NaiveDateTime>,
    pub byday: Vec<(Option<i32>, Weekday)>,
    pub bymonthday: Vec<i32>,
    pub bymonth: Vec<u32>,
    pub wkst: Weekday,
}

pub fn tz_offset_seconds(tzid: &str, local_dt: NaiveDateTime) -> i32 {
    let trimmed = tzid.trim();
    match trimmed {
        "" => local_system_offset(local_dt),
        "UTC" | "Etc/UTC" | "GMT" | "Z" => 0,
        "Asia/Ho_Chi_Minh" | "Asia/Saigon" | "Asia/Bangkok" | "Asia/Jakarta" => 7 * 3600,
        "Asia/Singapore" | "Asia/Shanghai" | "Asia/Hong_Kong" | "Asia/Taipei" => 8 * 3600,
        "Asia/Tokyo" | "Asia/Seoul" => 9 * 3600,
        "Asia/Kolkata" => 5 * 3600 + 1800,
        "Europe/London" => 0,
        "Europe/Paris" | "Europe/Berlin" => 3600,
        "America/New_York" => -5 * 3600,
        "America/Chicago" => -6 * 3600,
        "America/Los_Angeles" => -8 * 3600,
        "Australia/Sydney" => 10 * 3600,
        other => {
            if let Some(secs) = parse_fixed_offset(other) {
                secs
            } else {
                local_system_offset(local_dt)
            }
        }
    }
}

fn parse_fixed_offset(s: &str) -> Option<i32> {
    let stripped = s.strip_prefix("UTC").or_else(|| s.strip_prefix("GMT")).unwrap_or(s);
    let sign = match stripped.chars().next()? {
        '+' => 1,
        '-' => -1,
        _ => return None,
    };
    let rest = &stripped[1..];
    let parts: Vec<&str> = rest.split(':').collect();
    let hours: i32 = parts.first()?.parse().ok()?;
    let mins: i32 = parts.get(1).and_then(|m| m.parse().ok()).unwrap_or(0);
    Some(sign * (hours * 3600 + mins * 60))
}

fn local_system_offset(local_dt: NaiveDateTime) -> i32 {
    Local
        .from_local_datetime(&local_dt)
        .earliest()
        .map(|dt| dt.offset().fix().local_minus_utc())
        .unwrap_or(7 * 3600)
}

pub fn local_to_utc_ts(local_dt: NaiveDateTime, tzid: &str) -> i64 {
    let offset = tz_offset_seconds(tzid, local_dt);
    let fixed = FixedOffset::east_opt(offset).unwrap_or_else(|| FixedOffset::east_opt(0).unwrap());
    fixed
        .from_local_datetime(&local_dt)
        .earliest()
        .map(|dt| dt.timestamp())
        .unwrap_or_else(|| local_dt.and_utc().timestamp() - offset as i64)
}

pub fn parse_local_dt(s: &str) -> Option<NaiveDateTime> {
    NaiveDateTime::parse_from_str(s, "%Y-%m-%dT%H:%M:%S")
        .or_else(|_| NaiveDateTime::parse_from_str(s, "%Y-%m-%dT%H:%M"))
        .ok()
}

pub fn format_local_dt(dt: NaiveDateTime) -> String {
    dt.format("%Y-%m-%dT%H:%M").to_string()
}

pub fn parse_date(s: &str) -> Option<NaiveDate> {
    NaiveDate::parse_from_str(s, "%Y-%m-%d").ok()
}

pub fn format_date(d: NaiveDate) -> String {
    d.format("%Y-%m-%d").to_string()
}

fn parse_weekday(code: &str) -> Option<Weekday> {
    match code.to_uppercase().as_str() {
        "MO" => Some(Weekday::Mon),
        "TU" => Some(Weekday::Tue),
        "WE" => Some(Weekday::Wed),
        "TH" => Some(Weekday::Thu),
        "FR" => Some(Weekday::Fri),
        "SA" => Some(Weekday::Sat),
        "SU" => Some(Weekday::Sun),
        _ => None,
    }
}

fn parse_byday_token(tok: &str) -> Option<(Option<i32>, Weekday)> {
    let t = tok.trim().to_uppercase();
    if t.len() < 2 {
        return None;
    }
    let wd_str = &t[t.len() - 2..];
    let wd = parse_weekday(wd_str)?;
    let prefix = &t[..t.len() - 2];
    let nth = if prefix.is_empty() {
        None
    } else {
        Some(prefix.parse::<i32>().ok()?)
    };
    Some((nth, wd))
}

fn parse_until(val: &str) -> Option<NaiveDateTime> {
    let v = val.trim().trim_end_matches('Z');
    if v.len() == 8 {
        let d = NaiveDate::parse_from_str(v, "%Y%m%d").ok()?;
        Some(d.and_time(NaiveTime::from_hms_opt(23, 59, 59)?))
    } else if v.len() >= 15 {
        NaiveDateTime::parse_from_str(&v[..15], "%Y%m%dT%H%M%S").ok()
    } else {
        parse_local_dt(v)
    }
}

pub fn parse_rrule(rule: &str) -> AppResult<ParsedRRule> {
    let cleaned = rule
        .trim()
        .strip_prefix("RRULE:")
        .unwrap_or(rule.trim());
    let mut freq: Option<RRuleFreq> = None;
    let mut interval: u32 = 1;
    let mut count: Option<u32> = None;
    let mut until: Option<NaiveDateTime> = None;
    let mut byday: Vec<(Option<i32>, Weekday)> = Vec::new();
    let mut bymonthday: Vec<i32> = Vec::new();
    let mut bymonth: Vec<u32> = Vec::new();
    let mut wkst = Weekday::Mon;

    for part in cleaned.split(';') {
        let part = part.trim();
        if part.is_empty() {
            continue;
        }
        let Some((k, v)) = part.split_once('=') else {
            continue;
        };
        match k.to_uppercase().as_str() {
            "FREQ" => {
                freq = match v.to_uppercase().as_str() {
                    "DAILY" => Some(RRuleFreq::Daily),
                    "WEEKLY" => Some(RRuleFreq::Weekly),
                    "MONTHLY" => Some(RRuleFreq::Monthly),
                    "YEARLY" => Some(RRuleFreq::Yearly),
                    _ => return Err(AppError::InvalidInput(format!("Unsupported FREQ: {v}"))),
                };
            }
            "INTERVAL" => {
                interval = v.parse::<u32>().unwrap_or(1).max(1);
            }
            "COUNT" => {
                count = v.parse::<u32>().ok();
            }
            "UNTIL" => {
                until = parse_until(v);
            }
            "BYDAY" => {
                for tok in v.split(',') {
                    if let Some(parsed) = parse_byday_token(tok) {
                        byday.push(parsed);
                    }
                }
            }
            "BYMONTHDAY" => {
                for tok in v.split(',') {
                    if let Ok(d) = tok.trim().parse::<i32>() {
                        if d != 0 && (-31..=31).contains(&d) {
                            bymonthday.push(d);
                        }
                    }
                }
            }
            "BYMONTH" => {
                for tok in v.split(',') {
                    if let Ok(m) = tok.trim().parse::<u32>() {
                        if (1..=12).contains(&m) {
                            bymonth.push(m);
                        }
                    }
                }
            }
            "WKST" => {
                if let Some(w) = parse_weekday(v) {
                    wkst = w;
                }
            }
            _ => {}
        }
    }

    let freq = freq.ok_or_else(|| AppError::InvalidInput("RRULE missing FREQ".into()))?;
    Ok(ParsedRRule {
        freq,
        interval,
        count,
        until,
        byday,
        bymonthday,
        bymonth,
        wkst,
    })
}

pub fn set_rrule_until(rule: &str, until_dt: NaiveDateTime) -> String {
    let cleaned = rule.trim().strip_prefix("RRULE:").unwrap_or(rule.trim());
    let mut parts: Vec<String> = cleaned
        .split(';')
        .filter(|p| {
            let up = p.trim().to_uppercase();
            !up.is_empty() && !up.starts_with("UNTIL=") && !up.starts_with("COUNT=")
        })
        .map(|s| s.trim().to_string())
        .collect();
    parts.push(format!("UNTIL={}", until_dt.format("%Y%m%dT%H%M%S")));
    parts.join(";")
}

fn days_in_month(year: i32, month: u32) -> u32 {
    let next = if month == 12 {
        NaiveDate::from_ymd_opt(year + 1, 1, 1)
    } else {
        NaiveDate::from_ymd_opt(year, month + 1, 1)
    };
    let cur = NaiveDate::from_ymd_opt(year, month, 1).unwrap();
    (next.unwrap() - cur).num_days() as u32
}

fn nth_weekday_of_month(year: i32, month: u32, wd: Weekday, nth: i32) -> Option<NaiveDate> {
    let dim = days_in_month(year, month);
    let mut matches = Vec::new();
    for d in 1..=dim {
        if let Some(date) = NaiveDate::from_ymd_opt(year, month, d) {
            if date.weekday() == wd {
                matches.push(date);
            }
        }
    }
    if nth > 0 {
        matches.get((nth - 1) as usize).copied()
    } else if nth < 0 {
        let idx = matches.len() as i32 + nth;
        if idx >= 0 {
            matches.get(idx as usize).copied()
        } else {
            None
        }
    } else {
        None
    }
}

fn weekday_index_from(wd: Weekday, wkst: Weekday) -> u32 {
    let w = wd.num_days_from_monday();
    let s = wkst.num_days_from_monday();
    (w + 7 - s) % 7
}

fn generate_dates(
    anchor: NaiveDate,
    time: NaiveTime,
    rule: &ParsedRRule,
    window_end_date: NaiveDate,
) -> Vec<NaiveDate> {
    let mut result = Vec::new();
    let max_total: usize = 10_000;
    let until_date = rule.until.map(|u| u.date());
    let hard_end = match until_date {
        Some(u) if u < window_end_date => u,
        _ => window_end_date,
    };
    if anchor > hard_end {
        return result;
    }

    let push_candidate = |d: NaiveDate, out: &mut Vec<NaiveDate>| -> bool {
        if d < anchor {
            return true;
        }
        if let Some(until_dt) = rule.until {
            if d.and_time(time) > until_dt {
                return false;
            }
        }
        if d > hard_end {
            return false;
        }
        out.push(d);
        if let Some(cnt) = rule.count {
            if out.len() >= cnt as usize {
                return false;
            }
        }
        out.len() < max_total
    };

    match rule.freq {
        RRuleFreq::Daily => {
            let mut cur = anchor;
            let step = Duration::days(rule.interval as i64);
            while cur <= hard_end {
                if !push_candidate(cur, &mut result) {
                    break;
                }
                cur += step;
            }
        }
        RRuleFreq::Weekly => {
            let weekdays: Vec<Weekday> = if rule.byday.is_empty() {
                vec![anchor.weekday()]
            } else {
                let mut wds: Vec<Weekday> = rule.byday.iter().map(|(_, w)| *w).collect();
                wds.sort_by_key(|w| weekday_index_from(*w, rule.wkst));
                wds.dedup();
                wds
            };
            let anchor_offset = weekday_index_from(anchor.weekday(), rule.wkst) as i64;
            let mut week_start = anchor - Duration::days(anchor_offset);
            let step = Duration::weeks(rule.interval as i64);
            'outer: while week_start <= hard_end {
                for &wd in &weekdays {
                    let off = weekday_index_from(wd, rule.wkst) as i64;
                    let d = week_start + Duration::days(off);
                    if d < anchor {
                        continue;
                    }
                    if !push_candidate(d, &mut result) {
                        break 'outer;
                    }
                }
                week_start += step;
            }
        }
        RRuleFreq::Monthly => {
            let mut year = anchor.year();
            let mut month = anchor.month();
            let mut guard = 0;
            'outer: while guard < max_total {
                guard += 1;
                let first_of_month = NaiveDate::from_ymd_opt(year, month, 1).unwrap();
                if first_of_month > hard_end {
                    break;
                }
                let mut candidates: Vec<NaiveDate> = Vec::new();
                if !rule.byday.is_empty() {
                    for &(nth, wd) in &rule.byday {
                        if let Some(n) = nth {
                            if let Some(d) = nth_weekday_of_month(year, month, wd, n) {
                                candidates.push(d);
                            }
                        } else {
                            let dim = days_in_month(year, month);
                            for day in 1..=dim {
                                if let Some(d) = NaiveDate::from_ymd_opt(year, month, day) {
                                    if d.weekday() == wd {
                                        candidates.push(d);
                                    }
                                }
                            }
                        }
                    }
                } else {
                    let monthdays: Vec<i32> = if rule.bymonthday.is_empty() {
                        vec![anchor.day() as i32]
                    } else {
                        rule.bymonthday.clone()
                    };
                    let dim = days_in_month(year, month) as i32;
                    for md in monthdays {
                        let actual = if md > 0 { md } else { dim + md + 1 };
                        if actual >= 1 && actual <= dim {
                            if let Some(d) = NaiveDate::from_ymd_opt(year, month, actual as u32) {
                                candidates.push(d);
                            }
                        }
                    }
                }
                candidates.sort();
                candidates.dedup();
                for d in candidates {
                    if d < anchor {
                        continue;
                    }
                    if !push_candidate(d, &mut result) {
                        break 'outer;
                    }
                }
                let total_months = (year * 12 + (month as i32 - 1)) + rule.interval as i32;
                year = total_months.div_euclid(12);
                month = (total_months.rem_euclid(12) + 1) as u32;
            }
        }
        RRuleFreq::Yearly => {
            let mut year = anchor.year();
            let months: Vec<u32> = if rule.bymonth.is_empty() {
                vec![anchor.month()]
            } else {
                let mut m = rule.bymonth.clone();
                m.sort();
                m.dedup();
                m
            };
            let mut guard = 0;
            'outer: while guard < max_total {
                guard += 1;
                if NaiveDate::from_ymd_opt(year, 1, 1).unwrap() > hard_end {
                    break;
                }
                for &m in &months {
                    let mut candidates: Vec<NaiveDate> = Vec::new();
                    if !rule.byday.is_empty() {
                        for &(nth, wd) in &rule.byday {
                            if let Some(n) = nth {
                                if let Some(d) = nth_weekday_of_month(year, m, wd, n) {
                                    candidates.push(d);
                                }
                            }
                        }
                    } else {
                        let day = rule.bymonthday.first().copied().unwrap_or(anchor.day() as i32);
                        let dim = days_in_month(year, m) as i32;
                        let actual = if day > 0 { day } else { dim + day + 1 };
                        if actual >= 1 && actual <= dim {
                            if let Some(d) = NaiveDate::from_ymd_opt(year, m, actual as u32) {
                                candidates.push(d);
                            }
                        }
                    }
                    candidates.sort();
                    candidates.dedup();
                    for d in candidates {
                        if d < anchor {
                            continue;
                        }
                        if !push_candidate(d, &mut result) {
                            break 'outer;
                        }
                    }
                }
                year += rule.interval as i32;
            }
        }
    }

    result
}

fn event_to_single_occurrence(
    ev: &CalEvent,
    calendar_color: &str,
    master_id: i64,
    is_recurring: bool,
    is_exception: bool,
) -> CalOccurrence {
    let occ_start = if !ev.original_start.is_empty() {
        ev.original_start.clone()
    } else if ev.all_day {
        ev.start_date.clone().unwrap_or_default()
    } else {
        ev.start_local.clone().unwrap_or_default()
    };
    CalOccurrence {
        event_id: ev.id,
        master_id,
        calendar_id: ev.calendar_id,
        uid: ev.uid.clone(),
        kind: ev.kind.clone(),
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
        is_recurring,
        is_exception,
        occurrence_start: occ_start,
        rrule: ev.rrule.clone(),
        status: ev.status.clone(),
        busy: ev.busy,
        visibility: ev.visibility.clone(),
        color: ev.color.clone(),
        calendar_color: calendar_color.to_string(),
        reminders: ev.reminders.clone(),
    }
}

fn overlaps_range(ev: &CalEvent, range_start_utc: i64, range_end_utc: i64) -> bool {
    if ev.all_day {
        let Some(sd) = ev.start_date.as_deref().and_then(parse_date) else {
            return false;
        };
        let ed = ev
            .end_date
            .as_deref()
            .and_then(parse_date)
            .unwrap_or_else(|| sd + Duration::days(1));
        let s_ts = sd.and_hms_opt(0, 0, 0).unwrap().and_utc().timestamp() - 86_400;
        let e_ts = ed.and_hms_opt(0, 0, 0).unwrap().and_utc().timestamp() + 86_400;
        s_ts < range_end_utc && e_ts > range_start_utc
    } else {
        let Some(s) = ev.start_utc else {
            return false;
        };
        let e = ev.end_utc.unwrap_or(s + 3600);
        s < range_end_utc && e > range_start_utc
    }
}

pub fn expand_event_occurrences(
    event: &CalEvent,
    exceptions: &[CalEvent],
    calendar_color: &str,
    range_start_utc: i64,
    range_end_utc: i64,
) -> Vec<CalOccurrence> {
    let mut out = Vec::new();
    let Some(rrule_str) = event.rrule.as_deref().filter(|s| !s.trim().is_empty()) else {
        if overlaps_range(event, range_start_utc, range_end_utc) {
            out.push(event_to_single_occurrence(
                event,
                calendar_color,
                event.id,
                false,
                false,
            ));
        }
        return out;
    };

    // Support Vietnamese lunar yearly recurrence: `LUNAR:MM-DD`
    if rrule_str.trim().starts_with("LUNAR:") {
        let mut excluded: HashSet<String> = event.exdates.iter().cloned().collect();
        for ex in exceptions {
            if !ex.original_start.is_empty() {
                excluded.insert(ex.original_start.clone());
            }
            if ex.deleted_at.is_none() && overlaps_range(ex, range_start_utc, range_end_utc) {
                out.push(event_to_single_occurrence(
                    ex,
                    calendar_color,
                    event.id,
                    true,
                    true,
                ));
            }
        }
        let from_year = chrono::DateTime::from_timestamp(range_start_utc, 0)
            .map(|dt| dt.year())
            .unwrap_or(2025);
        let to_year = chrono::DateTime::from_timestamp(range_end_utc, 0)
            .map(|dt| dt.year())
            .unwrap_or(2030);
        for d in crate::calendar::lunar::expand_lunar_yearly(rrule_str, from_year, to_year) {
            let occ_key = format_date(d);
            if excluded.contains(&occ_key) {
                continue;
            }
            let ed = d + Duration::days(1);
            let s_ts = d.and_hms_opt(0, 0, 0).unwrap().and_utc().timestamp() - 86_400;
            let e_ts = ed.and_hms_opt(0, 0, 0).unwrap().and_utc().timestamp() + 86_400;
            if s_ts < range_end_utc && e_ts > range_start_utc {
                out.push(CalOccurrence {
                    event_id: event.id,
                    master_id: event.id,
                    calendar_id: event.calendar_id,
                    uid: event.uid.clone(),
                    kind: event.kind.clone(),
                    title: event.title.clone(),
                    description: event.description.clone(),
                    location: event.location.clone(),
                    meet_url: event.meet_url.clone(),
                    all_day: true,
                    tzid: event.tzid.clone(),
                    start_utc: None,
                    end_utc: None,
                    start_local: None,
                    end_local: None,
                    start_date: Some(occ_key.clone()),
                    end_date: Some(format_date(ed)),
                    is_recurring: true,
                    is_exception: false,
                    occurrence_start: occ_key,
                    rrule: event.rrule.clone(),
                    status: event.status.clone(),
                    busy: event.busy,
                    visibility: event.visibility.clone(),
                    color: event.color.clone(),
                    calendar_color: calendar_color.to_string(),
                    reminders: event.reminders.clone(),
                });
            }
        }
        return out;
    }

    let Ok(parsed) = parse_rrule(rrule_str) else {
        if overlaps_range(event, range_start_utc, range_end_utc) {
            out.push(event_to_single_occurrence(
                event,
                calendar_color,
                event.id,
                true,
                false,
            ));
        }
        return out;
    };

    let mut excluded: HashSet<String> = event.exdates.iter().cloned().collect();
    for ex in exceptions {
        if !ex.original_start.is_empty() {
            excluded.insert(ex.original_start.clone());
        }
        if ex.deleted_at.is_none() && overlaps_range(ex, range_start_utc, range_end_utc) {
            out.push(event_to_single_occurrence(
                ex,
                calendar_color,
                event.id,
                true,
                true,
            ));
        }
    }

    let window_end_date = chrono::DateTime::from_timestamp(range_end_utc, 0)
        .map(|dt| dt.date_naive() + Duration::days(2))
        .unwrap_or_else(|| NaiveDate::from_ymd_opt(2100, 1, 1).unwrap());

    if event.all_day {
        let Some(anchor) = event.start_date.as_deref().and_then(parse_date) else {
            return out;
        };
        let end_anchor = event
            .end_date
            .as_deref()
            .and_then(parse_date)
            .unwrap_or_else(|| anchor + Duration::days(1));
        let span_days = (end_anchor - anchor).num_days().max(1);
        let dates = generate_dates(
            anchor,
            NaiveTime::from_hms_opt(0, 0, 0).unwrap(),
            &parsed,
            window_end_date,
        );
        for d in dates {
            let occ_key = format_date(d);
            if excluded.contains(&occ_key) {
                continue;
            }
            let ed = d + Duration::days(span_days);
            let s_ts = d.and_hms_opt(0, 0, 0).unwrap().and_utc().timestamp() - 86_400;
            let e_ts = ed.and_hms_opt(0, 0, 0).unwrap().and_utc().timestamp() + 86_400;
            if s_ts < range_end_utc && e_ts > range_start_utc {
                out.push(CalOccurrence {
                    event_id: event.id,
                    master_id: event.id,
                    calendar_id: event.calendar_id,
                    uid: event.uid.clone(),
                    kind: event.kind.clone(),
                    title: event.title.clone(),
                    description: event.description.clone(),
                    location: event.location.clone(),
                    meet_url: event.meet_url.clone(),
                    all_day: true,
                    tzid: event.tzid.clone(),
                    start_utc: None,
                    end_utc: None,
                    start_local: None,
                    end_local: None,
                    start_date: Some(occ_key.clone()),
                    end_date: Some(format_date(ed)),
                    is_recurring: true,
                    is_exception: false,
                    occurrence_start: occ_key,
                    rrule: event.rrule.clone(),
                    status: event.status.clone(),
                    busy: event.busy,
                    visibility: event.visibility.clone(),
                    color: event.color.clone(),
                    calendar_color: calendar_color.to_string(),
                    reminders: event.reminders.clone(),
                });
            }
        }
    } else {
        let tzid = event.tzid.as_deref().unwrap_or("Asia/Ho_Chi_Minh");
        let anchor_dt = event
            .start_local
            .as_deref()
            .and_then(parse_local_dt)
            .or_else(|| {
                event.start_utc.and_then(|ts| {
                    chrono::DateTime::from_timestamp(ts, 0).map(|dt| {
                        let off = tz_offset_seconds(tzid, dt.naive_utc());
                        dt.naive_utc() + Duration::seconds(off as i64)
                    })
                })
            });
        let Some(anchor_dt) = anchor_dt else {
            return out;
        };
        let duration_secs = match (event.start_utc, event.end_utc) {
            (Some(s), Some(e)) if e > s => e - s,
            _ => match (
                event.start_local.as_deref().and_then(parse_local_dt),
                event.end_local.as_deref().and_then(parse_local_dt),
            ) {
                (Some(sl), Some(el)) if el > sl => (el - sl).num_seconds(),
                _ => 3600,
            },
        };
        let dates = generate_dates(anchor_dt.date(), anchor_dt.time(), &parsed, window_end_date);
        for d in dates {
            let occ_local_start = d.and_time(anchor_dt.time());
            let occ_key = format_local_dt(occ_local_start);
            if excluded.contains(&occ_key) {
                continue;
            }
            let occ_local_end = occ_local_start + Duration::seconds(duration_secs);
            let s_utc = local_to_utc_ts(occ_local_start, tzid);
            let e_utc = s_utc + duration_secs;
            if s_utc < range_end_utc && e_utc > range_start_utc {
                out.push(CalOccurrence {
                    event_id: event.id,
                    master_id: event.id,
                    calendar_id: event.calendar_id,
                    uid: event.uid.clone(),
                    kind: event.kind.clone(),
                    title: event.title.clone(),
                    description: event.description.clone(),
                    location: event.location.clone(),
                    meet_url: event.meet_url.clone(),
                    all_day: false,
                    tzid: event.tzid.clone(),
                    start_utc: Some(s_utc),
                    end_utc: Some(e_utc),
                    start_local: Some(occ_key.clone()),
                    end_local: Some(format_local_dt(occ_local_end)),
                    start_date: None,
                    end_date: None,
                    is_recurring: true,
                    is_exception: false,
                    occurrence_start: occ_key,
                    rrule: event.rrule.clone(),
                    status: event.status.clone(),
                    busy: event.busy,
                    visibility: event.visibility.clone(),
                    color: event.color.clone(),
                    calendar_color: calendar_color.to_string(),
                    reminders: event.reminders.clone(),
                });
            }
        }
    }

    out
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sample_timed_event(start_local: &str, rrule: &str) -> CalEvent {
        let dt = parse_local_dt(start_local).unwrap();
        let s_utc = local_to_utc_ts(dt, "Asia/Ho_Chi_Minh");
        CalEvent {
            id: 1,
            calendar_id: 1,
            uid: "u1@test".into(),
            kind: "event".into(),
            title: "Standup".into(),
            description: None,
            location: None,
            meet_url: None,
            all_day: false,
            tzid: Some("Asia/Ho_Chi_Minh".into()),
            start_utc: Some(s_utc),
            end_utc: Some(s_utc + 1800),
            start_local: Some(start_local.into()),
            end_local: Some(format_local_dt(dt + Duration::minutes(30))),
            start_date: None,
            end_date: None,
            rrule: Some(rrule.into()),
            exdates: vec![],
            parent_id: None,
            original_start: String::new(),
            status: "confirmed".into(),
            busy: true,
            visibility: "default".into(),
            color: None,
            done: None,
            due_date: None,
            raw_ical: None,
            sequence: 0,
            created_at: 0,
            updated_at: 0,
            deleted_at: None,
            reminders: vec![],
        }
    }

    #[test]
    fn test_daily_weekly_byday_count_until() {
        let ev = sample_timed_event("2026-12-14T09:00", "FREQ=WEEKLY;BYDAY=MO,WE,FR;COUNT=5");
        let from = local_to_utc_ts(parse_local_dt("2026-12-01T00:00").unwrap(), "Asia/Ho_Chi_Minh");
        let to = local_to_utc_ts(parse_local_dt("2027-01-31T00:00").unwrap(), "Asia/Ho_Chi_Minh");
        let occs = expand_event_occurrences(&ev, &[], "#1a73e8", from, to);
        assert_eq!(occs.len(), 5);
        assert_eq!(occs[0].occurrence_start, "2026-12-14T09:00");
        assert_eq!(occs[1].occurrence_start, "2026-12-16T09:00");
        assert_eq!(occs[2].occurrence_start, "2026-12-18T09:00");
        assert_eq!(occs[3].occurrence_start, "2026-12-21T09:00");
        assert_eq!(occs[4].occurrence_start, "2026-12-23T09:00");
    }

    #[test]
    fn test_monthly_bymonthday_31_and_nth_byday() {
        let ev31 = sample_timed_event("2026-01-31T10:00", "FREQ=MONTHLY;BYMONTHDAY=31;COUNT=4");
        let from = local_to_utc_ts(parse_local_dt("2026-01-01T00:00").unwrap(), "Asia/Ho_Chi_Minh");
        let to = local_to_utc_ts(parse_local_dt("2026-12-31T23:59").unwrap(), "Asia/Ho_Chi_Minh");
        let occs = expand_event_occurrences(&ev31, &[], "#1a73e8", from, to);
        let starts: Vec<&str> = occs.iter().map(|o| o.occurrence_start.as_str()).collect();
        assert_eq!(
            starts,
            vec![
                "2026-01-31T10:00",
                "2026-03-31T10:00",
                "2026-05-31T10:00",
                "2026-07-31T10:00",
            ]
        );

        let ev_last_fri = sample_timed_event("2026-01-30T15:00", "FREQ=MONTHLY;BYDAY=-1FR;COUNT=3");
        let occs2 = expand_event_occurrences(&ev_last_fri, &[], "#1a73e8", from, to);
        let starts2: Vec<&str> = occs2.iter().map(|o| o.occurrence_start.as_str()).collect();
        assert_eq!(
            starts2,
            vec!["2026-01-30T15:00", "2026-02-27T15:00", "2026-03-27T15:00"]
        );
    }

    #[test]
    fn test_yearly_leap_day() {
        let ev = sample_timed_event("2024-02-29T08:00", "FREQ=YEARLY;COUNT=2");
        let from = local_to_utc_ts(parse_local_dt("2024-01-01T00:00").unwrap(), "Asia/Ho_Chi_Minh");
        let to = local_to_utc_ts(parse_local_dt("2030-01-01T00:00").unwrap(), "Asia/Ho_Chi_Minh");
        let occs = expand_event_occurrences(&ev, &[], "#1a73e8", from, to);
        assert_eq!(occs.len(), 2);
        assert_eq!(occs[0].occurrence_start, "2024-02-29T08:00");
        assert_eq!(occs[1].occurrence_start, "2028-02-29T08:00");
    }

    #[test]
    fn test_exdate_and_exception_override() {
        let mut ev = sample_timed_event("2026-12-14T09:00", "FREQ=DAILY;COUNT=3");
        ev.exdates = vec!["2026-12-15T09:00".into()];

        let mut ex = sample_timed_event("2026-12-16T11:00", "");
        ex.id = 2;
        ex.title = "Standup dời giờ".into();
        ex.rrule = None;
        ex.parent_id = Some(1);
        ex.original_start = "2026-12-16T09:00".into();

        let from = local_to_utc_ts(parse_local_dt("2026-12-13T00:00").unwrap(), "Asia/Ho_Chi_Minh");
        let to = local_to_utc_ts(parse_local_dt("2026-12-20T00:00").unwrap(), "Asia/Ho_Chi_Minh");
        let occs = expand_event_occurrences(&ev, &[ex], "#1a73e8", from, to);
        assert_eq!(occs.len(), 2);
        assert!(occs.iter().any(|o| o.occurrence_start == "2026-12-14T09:00"));
        assert!(occs.iter().any(|o| o.is_exception && o.title == "Standup dời giờ"));
    }
}
