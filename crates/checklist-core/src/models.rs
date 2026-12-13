use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum TabKind {
    Today,
    Tomorrow,
    Backlog,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Task {
    pub id: i64,
    pub title: String,
    pub note: String,
    pub plan_date: Option<String>,
    pub hint_date: Option<String>,
    pub status: String,
    pub position: f64,
    pub rollover_count: i64,
    pub remind_time: Option<String>,
    pub remind_lead_min: i64,
    pub fire_at: Option<String>,
    pub snoozed_until: Option<String>,
    pub snooze_count: i64,
    pub reminder_fired_at: Option<String>,
    pub created_at: String,
    pub updated_at: String,
    pub completed_at: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct DayCount {
    pub n: i64,
    pub limit: i64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ChecklistSummary {
    pub today_date: String,
    pub tomorrow_date: String,
    pub today: DayCount,
    pub tomorrow: DayCount,
    pub backlog_count: i64,
    pub hint_count: i64,
    pub overdue_count: i64,
    pub pending_reminders: i64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct TabData {
    pub tab: TabKind,
    pub date: Option<String>,
    pub tasks: Vec<Task>,
    pub overdue: Vec<Task>,
    pub total: i64,
}

#[derive(Debug, Clone, Deserialize)]
pub struct AddTaskInput {
    pub title: String,
    pub target: TabKind,
    #[serde(default)]
    pub note: String,
    pub hint_date: Option<String>,
    pub remind_time: Option<String>,
    pub remind_lead_min: Option<i64>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct UpdateTaskInput {
    pub id: i64,
    pub title: Option<String>,
    pub note: Option<String>,
    pub hint_date: Option<Option<String>>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct MoveTaskInput {
    pub id: i64,
    pub target: TabKind,
    pub before_id: Option<i64>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ChecklistSettings {
    pub daily_limit: i64,
    pub default_lead_min: i64,
    pub missed_window_hours: i64,
    pub evening_snooze_time: String,
    pub review_remind_time: String,
    pub on_close: String,
    pub autostart: bool,
}

#[derive(Debug, Clone, Default, Deserialize)]
pub struct UpdateSettingsInput {
    pub daily_limit: Option<i64>,
    pub default_lead_min: Option<i64>,
    pub missed_window_hours: Option<i64>,
    pub evening_snooze_time: Option<String>,
    pub review_remind_time: Option<String>,
    pub on_close: Option<String>,
    pub autostart: Option<bool>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum RolloverAction {
    Today,
    Tomorrow,
    Backlog,
    Drop,
}

#[derive(Debug, Clone, Deserialize)]
pub struct RolloverDecision {
    pub id: i64,
    pub action: RolloverAction,
}

#[derive(Debug, Clone, Deserialize)]
pub struct SetReminderInput {
    pub id: i64,
    pub remind_time: Option<String>,
    pub remind_lead_min: Option<i64>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct SnoozeInput {
    pub id: i64,
    pub minutes: Option<i64>,
    /// Either `"evening"` (uses `evening_snooze_time` setting) or `'YYYY-MM-DD HH:MM'` local.
    pub until: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct HistoryData {
    pub items: Vec<Task>,
    pub total: i64,
}

