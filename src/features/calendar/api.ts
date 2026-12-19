import { invoke } from "@tauri-apps/api/core";
import type {
  BreakRange,
  CalCalendar,
  CalCourse,
  CalEvent,
  CalLink,
  CalOccurrence,
  CalTag,
  CalTerm,
  CalendarChecklistTask,
  CsvColumnMap,
  CsvPreviewResponse,
  EventScope,
  FreeSlot,
  IcsExportScope,
  IcsImportOptions,
  IcsImportReport,
  IcsPreviewResponse,
  PeriodSlot,
  SearchFilter,
  ShiftStatsReport,
  ShiftTemplate,
  UpsertCalendarInput,
  UpsertEventInput,
} from "./types";

export const calendarApi = {
  listCalendars: () => invoke<CalCalendar[]>("cal_list_calendars"),

  upsertCalendar: (input: UpsertCalendarInput) =>
    invoke<CalCalendar>("cal_upsert_calendar", { input }),

  deleteCalendar: (id: number) => invoke<void>("cal_delete_calendar", { id }),

  queryRange: (fromUtc: number, toUtc: number, calendarIds: number[]) =>
    invoke<CalOccurrence[]>("cal_query_range", { fromUtc, toUtc, calendarIds }),

  getEvent: (id: number) => invoke<CalEvent | null>("cal_get_event", { id }),

  upsertEvent: (
    input: UpsertEventInput,
    scope: EventScope = "all",
    occurrenceStart?: string | null,
  ) =>
    invoke<CalEvent>("cal_upsert_event", {
      input,
      scope,
      occurrenceStart: occurrenceStart ?? null,
    }),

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
  }) =>
    invoke<CalEvent>("cal_move_event", {
      id: params.id,
      allDay: params.allDay,
      newStartUtc: params.newStartUtc ?? null,
      newEndUtc: params.newEndUtc ?? null,
      newStartLocal: params.newStartLocal ?? null,
      newEndLocal: params.newEndLocal ?? null,
      newStartDate: params.newStartDate ?? null,
      newEndDate: params.newEndDate ?? null,
      scope: params.scope ?? "all",
      occurrenceStart: params.occurrenceStart ?? null,
    }),

  deleteEvent: (
    id: number,
    scope: EventScope = "all",
    occurrenceStart?: string | null,
  ) =>
    invoke<void>("cal_delete_event", {
      id,
      scope,
      occurrenceStart: occurrenceStart ?? null,
    }),

  search: (query: string, filter?: SearchFilter) =>
    invoke<CalEvent[]>("cal_search", { query, filter: filter ?? null }),

  importPreview: (params: { path?: string; rawContent?: string }) =>
    invoke<IcsPreviewResponse>("cal_import_preview", {
      path: params.path ?? null,
      rawContent: params.rawContent ?? null,
    }),

  importCommit: (options: IcsImportOptions) =>
    invoke<IcsImportReport>("cal_import_commit", { options }),

  exportIcs: (scope: IcsExportScope, path: string) =>
    invoke<string>("cal_export_ics", { scope, path }),

  getSettings: () => invoke<Record<string, string>>("cal_get_settings"),

  setSetting: (key: string, value: string) =>
    invoke<void>("cal_set_setting", { key, value }),

  trashList: () => invoke<CalEvent[]>("cal_trash_list"),

  trashRestore: (id: number) => invoke<CalEvent>("cal_trash_restore", { id }),

  trashPurge: (olderThanDays?: number | null) =>
    invoke<number>("cal_trash_purge", { olderThanDays: olderThanDays ?? null }),

  rebuildFireQueue: () => invoke<number>("cal_rebuild_fire_queue"),

  // Stage 2
  yearDensity: (year: number, calendarIds: number[]) =>
    invoke<Record<string, number>>("cal_year_density", { year, calendarIds }),

  checkConflicts: (startUtc: number, endUtc: number, excludeEventId?: number | null) =>
    invoke<CalOccurrence[]>("cal_check_conflicts", {
      startUtc,
      endUtc,
      excludeEventId: excludeEventId ?? null,
    }),

  findFreeSlots: (params: {
    fromDate: string;
    toDate: string;
    durationMin: number;
    workStart: string;
    workEnd: string;
    tzid?: string;
    calendarIds: number[];
  }) => invoke<FreeSlot[]>("cal_find_free_slots", params),

  listTags: () => invoke<CalTag[]>("cal_list_tags"),
  upsertTag: (name: string, color?: string | null) =>
    invoke<CalTag>("cal_upsert_tag", { name, color: color ?? null }),
  deleteTag: (id: number) => invoke<void>("cal_delete_tag", { id }),
  listEventTags: (eventId: number) =>
    invoke<CalTag[]>("cal_list_event_tags", { eventId }),
  setEventTags: (eventId: number, tagIds: number[]) =>
    invoke<CalTag[]>("cal_set_event_tags", { eventId, tagIds }),

  listLinks: (eventId: number) => invoke<CalLink[]>("cal_list_links", { eventId }),
  addLink: (eventId: number, module: string, refId: string) =>
    invoke<void>("cal_add_link", { eventId, module, refId }),
  removeLink: (eventId: number, module: string, refId: string) =>
    invoke<void>("cal_remove_link", { eventId, module, refId }),

  listChecklistTasks: () =>
    invoke<CalendarChecklistTask[]>("cal_list_checklist_tasks"),
  scheduleChecklistTask: (taskId: number, planDate: string | null) =>
    invoke<void>("cal_schedule_checklist_task", { taskId, planDate }),
  toggleChecklistTaskDone: (taskId: number, done: boolean) =>
    invoke<void>("cal_toggle_checklist_task_done", { taskId, done }),

  listShiftTemplates: (calendarId: number) =>
    invoke<ShiftTemplate[]>("cal_list_shift_templates", { calendarId }),
  upsertShiftTemplate: (input: {
    id?: number;
    calendarId: number;
    name: string;
    startTime?: string | null;
    endTime?: string | null;
    color?: string | null;
    weight?: number;
    reminderMin?: number | null;
  }) => invoke<ShiftTemplate>("cal_upsert_shift_template", { input }),
  deleteShiftTemplate: (id: number) =>
    invoke<void>("cal_delete_shift_template", { id }),
  generateShifts: (input: {
    calendarId: number;
    name: string;
    cycle: (number | null)[];
    startDate: string;
    endDate: string;
    tzid?: string;
  }) => invoke<number>("cal_generate_shifts", { input }),
  shiftStats: (calendarId: number, fromUtc: number, toUtc: number) =>
    invoke<ShiftStatsReport>("cal_shift_stats", { calendarId, fromUtc, toUtc }),
  exportShiftStatsCsv: (
    calendarId: number,
    fromUtc: number,
    toUtc: number,
    path: string,
  ) =>
    invoke<string>("cal_export_shift_stats_csv", {
      calendarId,
      fromUtc,
      toUtc,
      path,
    }),

  listTerms: (calendarId: number) =>
    invoke<CalTerm[]>("cal_list_terms", { calendarId }),
  upsertTerm: (input: {
    id?: number;
    calendarId: number;
    name: string;
    startDate: string;
    endDate: string;
    breaks?: BreakRange[];
  }) => invoke<CalTerm>("cal_upsert_term", { input }),
  deleteTerm: (id: number) => invoke<void>("cal_delete_term", { id }),

  listCourses: (termId: number) =>
    invoke<CalCourse[]>("cal_list_courses", { termId }),
  upsertCourse: (input: {
    id?: number;
    termId: number;
    code?: string | null;
    name: string;
    teacher?: string | null;
    room?: string | null;
    color?: string | null;
  }) => invoke<CalCourse>("cal_upsert_course", { input }),
  deleteCourse: (id: number) => invoke<void>("cal_delete_course", { id }),

  getPeriodMap: () => invoke<PeriodSlot[]>("cal_get_period_map"),
  savePeriodMap: (slots: PeriodSlot[]) =>
    invoke<PeriodSlot[]>("cal_save_period_map", { slots }),
  generateCourses: (
    termId: number,
    sessions: {
      courseId: number;
      weekday: number;
      startPeriod?: number | null;
      endPeriod?: number | null;
      startTime?: string | null;
      endTime?: string | null;
      room?: string | null;
    }[],
    tzid?: string,
  ) => invoke<number>("cal_generate_courses", { termId, sessions, tzid }),

  previewCsv: (path: string) =>
    invoke<CsvPreviewResponse>("cal_preview_csv", { path }),
  importCsv: (
    path: string,
    calendarId: number,
    columnMap: CsvColumnMap,
    tzid?: string,
  ) =>
    invoke<number>("cal_import_csv", {
      path,
      calendarId,
      columnMap,
      tzid: tzid ?? null,
    }),
  exportCsv: (calendarIds: number[], path: string) =>
    invoke<string>("cal_export_csv", { calendarIds, path }),
};
