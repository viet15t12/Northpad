use serde::{Deserialize, Serialize};
use std::collections::HashMap;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct CalCalendar {
    pub id: i64,
    pub name: String,
    pub description: Option<String>,
    #[serde(rename = "type")]
    pub cal_type: String,
    pub color: String,
    pub tzid: String,
    pub visible: bool,
    pub read_only: bool,
    pub source_url: Option<String>,
    pub refresh_min: Option<i64>,
    pub default_reminder_min: Option<i64>,
    pub sort_order: i64,
    pub external_id: Option<String>,
    pub created_at: i64,
    pub updated_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpsertCalendarInput {
    pub id: Option<i64>,
    pub name: String,
    pub description: Option<String>,
    #[serde(rename = "type")]
    pub cal_type: Option<String>,
    pub color: String,
    pub tzid: Option<String>,
    pub visible: Option<bool>,
    pub read_only: Option<bool>,
    pub default_reminder_min: Option<i64>,
    pub sort_order: Option<i64>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct CalReminder {
    pub id: i64,
    pub event_id: i64,
    pub minutes_before: i64,
    pub method: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ReminderInput {
    pub minutes_before: i64,
    pub method: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct CalEvent {
    pub id: i64,
    pub calendar_id: i64,
    pub uid: String,
    pub kind: String,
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
    pub parent_id: Option<i64>,
    pub original_start: String,
    pub status: String,
    pub busy: bool,
    pub visibility: String,
    pub color: Option<String>,
    pub done: Option<bool>,
    pub due_date: Option<String>,
    pub raw_ical: Option<String>,
    pub sequence: i64,
    pub created_at: i64,
    pub updated_at: i64,
    pub deleted_at: Option<i64>,
    pub reminders: Vec<CalReminder>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct UpsertEventInput {
    pub id: Option<i64>,
    pub calendar_id: i64,
    pub uid: Option<String>,
    pub kind: Option<String>,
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
    pub exdates: Option<Vec<String>>,
    pub parent_id: Option<i64>,
    pub original_start: Option<String>,
    pub status: Option<String>,
    pub busy: Option<bool>,
    pub visibility: Option<String>,
    pub color: Option<String>,
    pub done: Option<bool>,
    pub due_date: Option<String>,
    pub raw_ical: Option<String>,
    pub reminders: Option<Vec<ReminderInput>>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct CalOccurrence {
    pub event_id: i64,
    pub master_id: i64,
    pub calendar_id: i64,
    pub uid: String,
    pub kind: String,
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
    pub is_recurring: bool,
    pub is_exception: bool,
    pub occurrence_start: String,
    pub rrule: Option<String>,
    pub status: String,
    pub busy: bool,
    pub visibility: String,
    pub color: Option<String>,
    pub calendar_color: String,
    pub reminders: Vec<CalReminder>,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq, Default)]
#[serde(rename_all = "lowercase")]
pub enum EventScope {
    This,
    Following,
    #[default]
    All,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct SearchFilter {
    pub calendar_ids: Option<Vec<i64>>,
    pub from_utc: Option<i64>,
    pub to_utc: Option<i64>,
    pub kind: Option<String>,
}

pub type CalSettingsMap = HashMap<String, String>;
