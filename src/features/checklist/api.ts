import { invoke } from "@tauri-apps/api/core";
import { isTauriRuntime } from "@/lib/api";
import type {
  AddTaskInput,
  ChecklistLaunchIntent,
  ChecklistSettings,
  ChecklistSummary,
  ChecklistTask,
  DaemonStatus,
  DataTabKind,
  HistoryData,
  MoveTaskInput,
  RolloverDecision,
  SetReminderInput,
  SnoozeInput,
  TabData,
  UpdateSettingsInput,
  UpdateTaskInput,
} from "./types";

function localIsoDate(offsetDays = 0): string {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export const checklistApi = {
  async getSummary(): Promise<ChecklistSummary> {
    if (!isTauriRuntime()) {
      return {
        today_date: localIsoDate(0),
        tomorrow_date: localIsoDate(1),
        today: { n: 0, limit: 7 },
        tomorrow: { n: 0, limit: 7 },
        backlog_count: 0,
        hint_count: 0,
        overdue_count: 0,
        pending_reminders: 0,
      };
    }
    return invoke<ChecklistSummary>("cl_get_summary");
  },

  async getTab(
    tab: DataTabKind,
    opts?: { offset?: number; limit?: number; search?: string },
  ): Promise<TabData> {
    if (!isTauriRuntime()) {
      return {
        tab,
        date: tab === "today" ? localIsoDate(0) : tab === "tomorrow" ? localIsoDate(1) : null,
        tasks: [],
        overdue: [],
        total: 0,
      };
    }
    return invoke<TabData>("cl_get_tab", {
      tab,
      offset: opts?.offset,
      limit: opts?.limit,
      search: opts?.search,
    });
  },

  async addTask(input: AddTaskInput): Promise<ChecklistTask> {
    return invoke<ChecklistTask>("cl_add_task", { input });
  },

  async updateTask(input: UpdateTaskInput): Promise<ChecklistTask> {
    return invoke<ChecklistTask>("cl_update_task", { input });
  },

  async setDone(id: number, done: boolean): Promise<ChecklistTask> {
    return invoke<ChecklistTask>("cl_set_done", { id, done });
  },

  async deleteTask(id: number): Promise<void> {
    return invoke<void>("cl_delete_task", { id });
  },

  async moveTask(input: MoveTaskInput): Promise<ChecklistTask> {
    return invoke<ChecklistTask>("cl_move_task", { input });
  },

  async getSettings(): Promise<ChecklistSettings> {
    if (!isTauriRuntime()) {
      return {
        daily_limit: 7,
        default_lead_min: 0,
        missed_window_hours: 6,
        evening_snooze_time: "19:00",
        review_remind_time: "",
        on_close: "tray",
        autostart: false,
      };
    }
    return invoke<ChecklistSettings>("cl_get_settings");
  },

  async setSettings(input: UpdateSettingsInput): Promise<ChecklistSettings> {
    return invoke<ChecklistSettings>("cl_set_settings", { input });
  },

  async getPendingRollover(): Promise<ChecklistTask[]> {
    if (!isTauriRuntime()) return [];
    return invoke<ChecklistTask[]>("cl_get_pending_rollover");
  },

  async resolveRollover(decisions: RolloverDecision[]): Promise<number> {
    return invoke<number>("cl_resolve_rollover", { decisions });
  },

  async setReminder(input: SetReminderInput): Promise<ChecklistTask> {
    return invoke<ChecklistTask>("cl_set_reminder", { input });
  },

  async snooze(input: SnoozeInput): Promise<ChecklistTask> {
    return invoke<ChecklistTask>("cl_snooze", { input });
  },

  async getDaemonStatus(): Promise<DaemonStatus> {
    if (!isTauriRuntime()) {
      return {
        running: false,
        pid: null,
        rss_kb: null,
        next_due: null,
        paused_until: null,
        binary_found: false,
      };
    }
    return invoke<DaemonStatus>("cl_get_daemon_status");
  },

  async pauseReminders(minutes: number): Promise<DaemonStatus> {
    return invoke<DaemonStatus>("cl_pause_reminders", { minutes });
  },

  async takeLaunchIntent(): Promise<ChecklistLaunchIntent | null> {
    if (!isTauriRuntime()) return null;
    return invoke<ChecklistLaunchIntent | null>("cl_take_launch_intent");
  },

  async getHistory(opts?: {
    from?: string;
    to?: string;
    limit?: number;
    offset?: number;
  }): Promise<HistoryData> {
    if (!isTauriRuntime()) return { items: [], total: 0 };
    return invoke<HistoryData>("cl_get_history", {
      from: opts?.from,
      to: opts?.to,
      limit: opts?.limit,
      offset: opts?.offset,
    });
  },

  async restoreTask(id: number, target: DataTabKind): Promise<ChecklistTask> {
    return invoke<ChecklistTask>("cl_restore_task", { id, target });
  },

  async purgeHistory(olderThanDays: number): Promise<number> {
    return invoke<number>("cl_purge_history", { olderThanDays });
  },
};

