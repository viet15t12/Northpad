import { invoke } from "@tauri-apps/api/core";
import type {
  CalCalendar,
  CalEvent,
  CalOccurrence,
  EventScope,
  IcsExportScope,
  IcsImportOptions,
  IcsImportReport,
  IcsPreviewResponse,
  SearchFilter,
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
};
