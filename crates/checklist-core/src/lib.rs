pub mod db;
pub mod models;
pub mod notify;
pub mod scheduler;

use chrono::{Duration, NaiveDate, NaiveDateTime, NaiveTime};
use serde::Serialize;
use thiserror::Error;

#[derive(Debug, Error)]
pub enum ChecklistError {
    #[error("Limit reached for {day}: {limit}")]
    LimitReached { day: String, limit: i64 },
    #[error("Reminder time is in the past")]
    ReminderInPast,
    #[error("Not found")]
    NotFound,
    #[error("Invalid target")]
    InvalidTarget,
    #[error("Invalid input: {0}")]
    InvalidInput(String),
    #[error("Snooze limit reached")]
    SnoozeLimit,
    #[error("Database error: {0}")]
    Db(#[from] rusqlite::Error),
    #[error("Notification error: {0}")]
    Notify(String),
}

impl Serialize for ChecklistError {
    fn serialize<S>(&self, serializer: S) -> Result<S::Ok, S::Error>
    where
        S: serde::Serializer,
    {
        #[derive(Serialize)]
        struct ErrorBody<'a> {
            code: &'static str,
            message: String,
            #[serde(skip_serializing_if = "Option::is_none")]
            day: Option<&'a str>,
            #[serde(skip_serializing_if = "Option::is_none")]
            limit: Option<i64>,
        }

        let body = match self {
            ChecklistError::LimitReached { day, limit } => ErrorBody {
                code: "LimitReached",
                message: self.to_string(),
                day: Some(day.as_str()),
                limit: Some(*limit),
            },
            ChecklistError::ReminderInPast => ErrorBody {
                code: "ReminderInPast",
                message: self.to_string(),
                day: None,
                limit: None,
            },
            ChecklistError::NotFound => ErrorBody {
                code: "NotFound",
                message: self.to_string(),
                day: None,
                limit: None,
            },
            ChecklistError::InvalidTarget => ErrorBody {
                code: "InvalidTarget",
                message: self.to_string(),
                day: None,
                limit: None,
            },
            ChecklistError::InvalidInput(_) => ErrorBody {
                code: "InvalidInput",
                message: self.to_string(),
                day: None,
                limit: None,
            },
            ChecklistError::SnoozeLimit => ErrorBody {
                code: "SnoozeLimit",
                message: self.to_string(),
                day: None,
                limit: None,
            },
            ChecklistError::Db(_) => ErrorBody {
                code: "Db",
                message: self.to_string(),
                day: None,
                limit: None,
            },
            ChecklistError::Notify(_) => ErrorBody {
                code: "Notify",
                message: self.to_string(),
                day: None,
                limit: None,
            },
        };
        body.serialize(serializer)
    }
}

pub type ChecklistResult<T> = Result<T, ChecklistError>;

/// Parse HH:MM strictly in 00:00..=23:59.
pub fn parse_remind_time(raw: &str) -> ChecklistResult<NaiveTime> {
    let bytes = raw.as_bytes();
    if bytes.len() != 5 || bytes[2] != b':' {
        return Err(ChecklistError::InvalidInput(format!(
            "Invalid remind_time format: {raw}"
        )));
    }
    let hour: u32 = raw[0..2]
        .parse()
        .map_err(|_| ChecklistError::InvalidInput(format!("Invalid hour: {raw}")))?;
    let minute: u32 = raw[3..5]
        .parse()
        .map_err(|_| ChecklistError::InvalidInput(format!("Invalid minute: {raw}")))?;
    if hour > 23 || minute > 59 {
        return Err(ChecklistError::InvalidInput(format!(
            "Out-of-range remind_time: {raw}"
        )));
    }
    NaiveTime::from_hms_opt(hour, minute, 0)
        .ok_or_else(|| ChecklistError::InvalidInput(format!("Invalid time: {raw}")))
}

/// Compute `fire_at = plan_date + remind_time - remind_lead_min` as `'YYYY-MM-DD HH:MM'`.
/// Allowed to cross midnight to the previous day (e.g. tomorrow 00:10 - 30 min -> today 23:40).
pub fn compute_fire_at(
    plan_date: &str,
    remind_time: &str,
    remind_lead_min: i64,
) -> ChecklistResult<NaiveDateTime> {
    if !(0..=1440).contains(&remind_lead_min) {
        return Err(ChecklistError::InvalidInput(format!(
            "remind_lead_min out of range: {remind_lead_min}"
        )));
    }
    let date = NaiveDate::parse_from_str(plan_date, "%Y-%m-%d")
        .map_err(|e| ChecklistError::InvalidInput(format!("Invalid plan_date {plan_date}: {e}")))?;
    let time = parse_remind_time(remind_time)?;
    let dt = NaiveDateTime::new(date, time) - Duration::minutes(remind_lead_min);
    Ok(dt)
}

pub fn format_dt(dt: NaiveDateTime) -> String {
    dt.format("%Y-%m-%d %H:%M").to_string()
}

pub fn parse_dt(raw: &str) -> ChecklistResult<NaiveDateTime> {
    NaiveDateTime::parse_from_str(raw, "%Y-%m-%d %H:%M")
        .map_err(|e| ChecklistError::InvalidInput(format!("Invalid datetime {raw}: {e}")))
}

/// Read current process VmRSS in KiB on Linux from `/proc/self/status`.
#[cfg(target_os = "linux")]
pub fn current_rss_kb() -> Option<u64> {
    let text = std::fs::read_to_string("/proc/self/status").ok()?;
    for line in text.lines() {
        if let Some(rest) = line.strip_prefix("VmRSS:") {
            let num = rest.split_whitespace().next()?;
            return num.parse::<u64>().ok();
        }
    }
    None
}

#[cfg(not(target_os = "linux"))]
pub fn current_rss_kb() -> Option<u64> {
    None
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reject_24_00_and_invalid_times() {
        assert!(parse_remind_time("24:00").is_err());
        assert!(parse_remind_time("25:99").is_err());
        assert!(parse_remind_time("23:60").is_err());
        assert!(parse_remind_time("00:00").is_ok());
        assert!(parse_remind_time("23:59").is_ok());
    }

    #[test]
    fn fire_at_crosses_midnight_to_previous_day() {
        let dt = compute_fire_at("2026-12-15", "00:10", 30).unwrap();
        assert_eq!(format_dt(dt), "2026-12-14 23:40");
    }
}

