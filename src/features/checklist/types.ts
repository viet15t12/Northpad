export type ChecklistTab = "today" | "tomorrow" | "backlog" | "history" | "settings";
export type DataTabKind = "today" | "tomorrow" | "backlog";
export type TaskStatus = "todo" | "done" | "dropped";

export interface ChecklistTask {
  id: number;
  title: string;
  note: string;
  plan_date: string | null;
  hint_date: string | null;
  status: TaskStatus;
  position: number;
  rollover_count: number;
  remind_time: string | null;
  remind_lead_min: number;
  fire_at: string | null;
  snoozed_until: string | null;
  snooze_count: number;
  reminder_fired_at: string | null;
  created_at: string;
  updated_at: string;
  completed_at: string | null;
}

export interface DayCount {
  n: number;
  limit: number;
}

export interface ChecklistSummary {
  today_date: string;
  tomorrow_date: string;
  today: DayCount;
  tomorrow: DayCount;
  backlog_count: number;
  hint_count: number;
  overdue_count: number;
  pending_reminders: number;
}

export interface TabData {
  tab: DataTabKind;
  date: string | null;
  tasks: ChecklistTask[];
  overdue: ChecklistTask[];
  total: number;
}

export interface AddTaskInput {
  title: string;
  target: DataTabKind;
  note?: string;
  hint_date?: string | null;
  remind_time?: string | null;
  remind_lead_min?: number | null;
}

export interface UpdateTaskInput {
  id: number;
  title?: string;
  note?: string;
  hint_date?: string | null;
}

export interface MoveTaskInput {
  id: number;
  target: DataTabKind;
  before_id?: number | null;
}

export interface ChecklistSettings {
  daily_limit: number;
  default_lead_min: number;
  missed_window_hours: number;
  evening_snooze_time: string;
  review_remind_time: string;
  on_close: "tray" | "quit";
  autostart: boolean;
}

export interface UpdateSettingsInput {
  daily_limit?: number;
  default_lead_min?: number;
  missed_window_hours?: number;
  evening_snooze_time?: string;
  review_remind_time?: string;
  on_close?: "tray" | "quit";
  autostart?: boolean;
}

export interface DraggedTaskInfo {
  id: number;
  title: string;
  from: DataTabKind;
  timed: boolean;
}

export type RolloverAction = "today" | "tomorrow" | "backlog" | "drop";

export interface RolloverDecision {
  id: number;
  action: RolloverAction;
}

export interface SetReminderInput {
  id: number;
  remind_time: string | null;
  remind_lead_min?: number | null;
}

export interface SnoozeInput {
  id: number;
  minutes?: number | null;
  until?: string | null;
}

export interface DaemonStatus {
  running: boolean;
  pid: number | null;
  rss_kb: number | null;
  next_due: string | null;
  paused_until: string | null;
  binary_found: boolean;
}

export interface ChecklistLaunchIntent {
  open_checklist: boolean;
  task_id: number | null;
}

export interface HistoryData {
  items: ChecklistTask[];
  total: number;
}

export interface ChecklistErrorPayload {
  code:
    | "LimitReached"
    | "ReminderInPast"
    | "NotFound"
    | "InvalidTarget"
    | "InvalidInput"
    | "SnoozeLimit"
    | "Db"
    | "Notify";
  message: string;
  day?: string;
  limit?: number;
}

export function parseChecklistError(err: unknown): ChecklistErrorPayload {
  if (typeof err === "object" && err !== null && "code" in err && "message" in err) {
    return err as ChecklistErrorPayload;
  }
  if (typeof err === "string") {
    try {
      const parsed = JSON.parse(err) as ChecklistErrorPayload;
      if (parsed && parsed.code) return parsed;
    } catch {
      // plain string
    }
    return { code: "InvalidInput", message: err };
  }
  return { code: "InvalidInput", message: String(err) };
}

