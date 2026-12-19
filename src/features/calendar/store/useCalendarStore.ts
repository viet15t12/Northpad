import { create } from "zustand";
import { calendarApi } from "../api";
import {
  DEFAULT_CALENDAR_SETTINGS,
  type CalCalendar,
  type CalEvent,
  type CalOccurrence,
  type CalendarSettings,
  type CalendarViewMode,
  type EventScope,
  type UpsertCalendarInput,
  type UpsertEventInput,
} from "../types";

export interface UndoEntry {
  label: string;
  undo: () => Promise<void>;
  redo: () => Promise<void>;
}

export interface CalendarToast {
  id: number;
  message: string;
  canUndo?: boolean;
}

function parseSettings(raw: Record<string, string>): CalendarSettings {
  return {
    weekStart: raw.weekStart === "0" ? 0 : 1,
    timeFormat: raw.timeFormat === "12h" ? "12h" : "24h",
    hideWeekends: raw.hideWeekends === "true",
    dimPastEvents: raw.dimPastEvents !== "false",
    showLunar: raw.showLunar === "true",
    nDaysCount: Math.max(2, Math.min(7, Number(raw.nDaysCount) || 4)),
    workStart: raw.workStart || "08:00",
    workEnd: raw.workEnd || "17:30",
    defaultDurationMin: Number(raw.defaultDurationMin) || 60,
    defaultReminderMin:
      raw.defaultReminderMin !== undefined ? Number(raw.defaultReminderMin) : 10,
    snapMinutes: Number(raw.snapMinutes) || 15,
    primaryTz: raw.primaryTz || "Asia/Ho_Chi_Minh",
    secondaryTz: raw.secondaryTz || "",
  };
}

function getQueryBounds(anchor: Date, mode: CalendarViewMode): [number, number] {
  const y = anchor.getFullYear();
  const m = anchor.getMonth();
  const d = anchor.getDate();
  if (mode === "agenda") {
    const start = new Date(y, m, d - 7, 0, 0, 0);
    const end = new Date(y, m, d + 90, 23, 59, 59);
    return [Math.floor(start.getTime() / 1000), Math.floor(end.getTime() / 1000)];
  }
  // 1-month buffer on both sides per spec Section 6.4
  const start = new Date(y, m - 1, 1, 0, 0, 0);
  const end = new Date(y, m + 2, 0, 23, 59, 59);
  return [Math.floor(start.getTime() / 1000), Math.floor(end.getTime() / 1000)];
}

function eventToUpsertInput(ev: CalEvent): UpsertEventInput {
  return {
    id: ev.id,
    calendarId: ev.calendarId,
    uid: ev.uid,
    kind: ev.kind,
    title: ev.title,
    description: ev.description,
    location: ev.location,
    meetUrl: ev.meetUrl,
    allDay: ev.allDay,
    tzid: ev.tzid,
    startUtc: ev.startUtc,
    endUtc: ev.endUtc,
    startLocal: ev.startLocal,
    endLocal: ev.endLocal,
    startDate: ev.startDate,
    endDate: ev.endDate,
    rrule: ev.rrule,
    exdates: ev.exdates,
    parentId: ev.parentId,
    originalStart: ev.originalStart,
    status: ev.status,
    busy: ev.busy,
    visibility: ev.visibility,
    color: ev.color,
    done: ev.done,
    dueDate: ev.dueDate,
    rawIcal: ev.rawIcal,
    reminders: ev.reminders.map((r) => ({
      minutesBefore: r.minutesBefore,
      method: r.method,
    })),
  };
}

interface CalendarState {
  initialized: boolean;
  loading: boolean;
  error: string | null;
  calendars: CalCalendar[];
  occurrences: CalOccurrence[];
  viewMode: CalendarViewMode;
  anchorDate: Date;
  hourHeight: number;
  sidebarOpen: boolean;
  selectedOccurrence: CalOccurrence | null;
  searchActive: boolean;
  searchQuery: string;
  searchResults: CalEvent[];
  settings: CalendarSettings;
  undoStack: UndoEntry[];
  redoStack: UndoEntry[];
  toast: CalendarToast | null;

  bootstrap: () => Promise<void>;
  refreshRange: () => Promise<void>;
  setViewMode: (mode: CalendarViewMode) => void;
  setAnchorDate: (date: Date) => void;
  goToday: () => void;
  navigate: (delta: -1 | 1) => void;
  setHourHeight: (px: number) => void;
  setSidebarOpen: (open: boolean) => void;
  setSelectedOccurrence: (occ: CalOccurrence | null) => void;
  toggleCalendarVisibility: (id: number) => Promise<void>;
  showOnlyCalendar: (id: number) => Promise<void>;
  upsertCalendar: (input: UpsertCalendarInput) => Promise<CalCalendar>;
  deleteCalendar: (id: number) => Promise<void>;
  saveEvent: (
    input: UpsertEventInput,
    scope?: EventScope,
    occurrenceStart?: string | null,
  ) => Promise<CalEvent>;
  moveEvent: (params: {
    id: number;
    allDay: boolean;
    newStartUtc?: number | null;
    newEndUtc?: number | null;
    newStartLocal?: string | null;
    newEndLocal?: string | null;
    newStartDate?: string | null;
    newEndDate?: string | null;
    scope?: EventScope;
    occurrenceStart?: string | null;
  }) => Promise<CalEvent>;
  deleteEvent: (
    id: number,
    scope?: EventScope,
    occurrenceStart?: string | null,
  ) => Promise<void>;
  duplicateEvent: (occ: CalOccurrence) => Promise<CalEvent>;
  undo: () => Promise<void>;
  redo: () => Promise<void>;
  setSearchActive: (active: boolean) => void;
  runSearch: (query: string) => Promise<void>;
  updateSetting: <K extends keyof CalendarSettings>(
    key: K,
    value: CalendarSettings[K],
  ) => Promise<void>;
  showToast: (message: string, canUndo?: boolean) => void;
  dismissToast: () => void;
  clearError: () => void;
}

const MAX_UNDO = 20;

export const useCalendarStore = create<CalendarState>((set, get) => {
  let toastTimer: number | null = null;

  const pushUndo = (entry: UndoEntry) => {
    set((s) => ({
      undoStack: [...s.undoStack.slice(-(MAX_UNDO - 1)), entry],
      redoStack: [],
    }));
  };

  return {
    initialized: false,
    loading: false,
    error: null,
    calendars: [],
    occurrences: [],
    viewMode: "week",
    anchorDate: new Date(),
    hourHeight: 48,
    sidebarOpen: true,
    selectedOccurrence: null,
    searchActive: false,
    searchQuery: "",
    searchResults: [],
    settings: DEFAULT_CALENDAR_SETTINGS,
    undoStack: [],
    redoStack: [],
    toast: null,

    bootstrap: async () => {
      set({ loading: true, error: null });
      try {
        const [calendars, rawSettings] = await Promise.all([
          calendarApi.listCalendars(),
          calendarApi.getSettings(),
        ]);
        const settings = parseSettings(rawSettings);
        set({ calendars, settings, initialized: true });
        await get().refreshRange();
      } catch (err) {
        set({ error: String(err) });
      } finally {
        set({ loading: false });
      }
    },

    refreshRange: async () => {
      const { anchorDate, viewMode, calendars } = get();
      const visibleIds = calendars.filter((c) => c.visible).map((c) => c.id);
      if (visibleIds.length === 0) {
        set({ occurrences: [] });
        return;
      }
      const [fromUtc, toUtc] = getQueryBounds(anchorDate, viewMode);
      try {
        const occurrences = await calendarApi.queryRange(
          fromUtc,
          toUtc,
          visibleIds,
        );
        set({ occurrences });
      } catch (err) {
        set({ error: String(err) });
      }
    },

    setViewMode: (mode) => {
      set({ viewMode: mode });
      void get().refreshRange();
    },

    setAnchorDate: (date) => {
      set({ anchorDate: date });
      void get().refreshRange();
    },

    goToday: () => {
      set({ anchorDate: new Date() });
      void get().refreshRange();
    },

    navigate: (delta) => {
      const { anchorDate, viewMode, settings } = get();
      const next = new Date(anchorDate);
      if (viewMode === "day") next.setDate(next.getDate() + delta);
      else if (viewMode === "ndays")
        next.setDate(next.getDate() + delta * settings.nDaysCount);
      else if (viewMode === "week") next.setDate(next.getDate() + delta * 7);
      else if (viewMode === "month") next.setMonth(next.getMonth() + delta);
      else if (viewMode === "year")
        next.setFullYear(next.getFullYear() + delta);
      else next.setDate(next.getDate() + delta * 14);
      set({ anchorDate: next });
      void get().refreshRange();
    },

    setHourHeight: (px) => {
      set({ hourHeight: Math.max(32, Math.min(96, Math.round(px))) });
    },

    setSidebarOpen: (open) => set({ sidebarOpen: open }),

    setSelectedOccurrence: (occ) => set({ selectedOccurrence: occ }),

    toggleCalendarVisibility: async (id) => {
      const cal = get().calendars.find((c) => c.id === id);
      if (!cal) return;
      const updated = await calendarApi.upsertCalendar({
        id: cal.id,
        name: cal.name,
        color: cal.color,
        visible: !cal.visible,
      });
      set((s) => ({
        calendars: s.calendars.map((c) => (c.id === id ? updated : c)),
      }));
      await get().refreshRange();
    },

    showOnlyCalendar: async (id) => {
      const cals = get().calendars;
      const updated = await Promise.all(
        cals.map((c) =>
          calendarApi.upsertCalendar({
            id: c.id,
            name: c.name,
            color: c.color,
            visible: c.id === id,
          }),
        ),
      );
      set({ calendars: updated });
      await get().refreshRange();
    },

    upsertCalendar: async (input) => {
      const saved = await calendarApi.upsertCalendar(input);
      const calendars = await calendarApi.listCalendars();
      set({ calendars });
      await get().refreshRange();
      return saved;
    },

    deleteCalendar: async (id) => {
      await calendarApi.deleteCalendar(id);
      const calendars = await calendarApi.listCalendars();
      set({ calendars });
      await get().refreshRange();
    },

    saveEvent: async (input, scope = "all", occurrenceStart = null) => {
      const prev = input.id ? await calendarApi.getEvent(input.id) : null;
      const saved = await calendarApi.upsertEvent(input, scope, occurrenceStart);
      const targetCal = get().calendars.find((c) => c.id === saved.calendarId);
      if (targetCal && !targetCal.visible) {
        const updatedCal = await calendarApi.upsertCalendar({
          id: targetCal.id,
          name: targetCal.name,
          color: targetCal.color,
          visible: true,
        });
        set((s) => ({
          calendars: s.calendars.map((c) => (c.id === updatedCal.id ? updatedCal : c)),
        }));
      }
      pushUndo({
        label: prev ? "Cập nhật sự kiện" : "Tạo sự kiện",
        undo: async () => {
          if (prev) {
            await calendarApi.upsertEvent(eventToUpsertInput(prev), "all", null);
            if (saved.id !== prev.id) {
              await calendarApi.deleteEvent(saved.id, "all", null);
            }
          } else {
            await calendarApi.deleteEvent(saved.id, "all", null);
          }
          await get().refreshRange();
        },
        redo: async () => {
          if (prev) {
            await calendarApi.upsertEvent(input, scope, occurrenceStart);
          } else {
            await calendarApi.trashRestore(saved.id);
          }
          await get().refreshRange();
        },
      });
      await get().refreshRange();
      return saved;
    },

    moveEvent: async (params) => {
      const prev = await calendarApi.getEvent(params.id);
      const moved = await calendarApi.moveEvent(params);
      if (prev) {
        pushUndo({
          label: "Di chuyển sự kiện",
          undo: async () => {
            await calendarApi.upsertEvent(eventToUpsertInput(prev), "all", null);
            if (moved.id !== prev.id) {
              await calendarApi.deleteEvent(moved.id, "all", null);
            }
            await get().refreshRange();
          },
          redo: async () => {
            await calendarApi.moveEvent(params);
            await get().refreshRange();
          },
        });
      }
      await get().refreshRange();
      return moved;
    },

    deleteEvent: async (id, scope = "all", occurrenceStart = null) => {
      const prev = await calendarApi.getEvent(id);
      await calendarApi.deleteEvent(id, scope, occurrenceStart);
      set({ selectedOccurrence: null });
      if (prev) {
        pushUndo({
          label: "Xoá sự kiện",
          undo: async () => {
            if (scope === "all") {
              await calendarApi.trashRestore(id);
            } else {
              await calendarApi.upsertEvent(eventToUpsertInput(prev), "all", null);
            }
            await get().refreshRange();
          },
          redo: async () => {
            await calendarApi.deleteEvent(id, scope, occurrenceStart);
            await get().refreshRange();
          },
        });
        get().showToast(`Đã xoá "${prev.title}"`, true);
      }
      await get().refreshRange();
    },

    duplicateEvent: async (occ) => {
      const input: UpsertEventInput = {
        calendarId: occ.calendarId,
        kind: occ.kind,
        title: `${occ.title} (bản sao)`,
        description: occ.description,
        location: occ.location,
        meetUrl: occ.meetUrl,
        allDay: occ.allDay,
        tzid: occ.tzid,
        startUtc: occ.startUtc,
        endUtc: occ.endUtc,
        startLocal: occ.startLocal,
        endLocal: occ.endLocal,
        startDate: occ.startDate,
        endDate: occ.endDate,
        status: occ.status,
        busy: occ.busy,
        visibility: occ.visibility,
        color: occ.color,
        reminders: occ.reminders.map((r) => ({
          minutesBefore: r.minutesBefore,
          method: r.method,
        })),
      };
      const created = await get().saveEvent(input, "all", null);
      get().showToast("Đã nhân bản sự kiện");
      return created;
    },

    undo: async () => {
      const stack = get().undoStack;
      if (stack.length === 0) return;
      const entry = stack[stack.length - 1];
      set((s) => ({
        undoStack: s.undoStack.slice(0, -1),
        redoStack: [...s.redoStack, entry],
      }));
      await entry.undo();
      get().showToast(`Đã hoàn tác: ${entry.label}`);
    },

    redo: async () => {
      const stack = get().redoStack;
      if (stack.length === 0) return;
      const entry = stack[stack.length - 1];
      set((s) => ({
        redoStack: s.redoStack.slice(0, -1),
        undoStack: [...s.undoStack, entry],
      }));
      await entry.redo();
      get().showToast(`Đã làm lại: ${entry.label}`);
    },

    setSearchActive: (active) => {
      set({ searchActive: active });
      if (!active) set({ searchQuery: "", searchResults: [] });
    },

    runSearch: async (query) => {
      set({ searchQuery: query });
      if (!query.trim()) {
        set({ searchResults: [] });
        return;
      }
      try {
        const results = await calendarApi.search(query);
        set({ searchResults: results });
      } catch (err) {
        set({ error: String(err) });
      }
    },

    updateSetting: async (key, value) => {
      await calendarApi.setSetting(key, String(value));
      set((s) => ({
        settings: { ...s.settings, [key]: value },
      }));
    },

    showToast: (message, canUndo = false) => {
      if (toastTimer !== null) window.clearTimeout(toastTimer);
      set({ toast: { id: Date.now(), message, canUndo } });
      toastTimer = window.setTimeout(() => {
        set({ toast: null });
        toastTimer = null;
      }, canUndo ? 10_000 : 3_500);
    },

    dismissToast: () => {
      if (toastTimer !== null) {
        window.clearTimeout(toastTimer);
        toastTimer = null;
      }
      set({ toast: null });
    },

    clearError: () => set({ error: null }),
  };
});
