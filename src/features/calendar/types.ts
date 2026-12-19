export type CalendarViewMode = "day" | "week" | "month" | "agenda";

export type EventScope = "this" | "following" | "all";

export type DuplicatePolicy = "skip" | "overwrite" | "keep_both";

export interface CalCalendar {
  id: number;
  name: string;
  description: string | null;
  type: string;
  color: string;
  tzid: string;
  visible: boolean;
  readOnly: boolean;
  sourceUrl: string | null;
  refreshMin: number | null;
  defaultReminderMin: number | null;
  sortOrder: number;
  externalId: string | null;
  createdAt: number;
  updatedAt: number;
}

export interface UpsertCalendarInput {
  id?: number;
  name: string;
  description?: string | null;
  type?: string;
  color: string;
  tzid?: string;
  visible?: boolean;
  readOnly?: boolean;
  defaultReminderMin?: number | null;
  sortOrder?: number;
}

export interface CalReminder {
  id: number;
  eventId: number;
  minutesBefore: number;
  method: string;
}

export interface ReminderInput {
  minutesBefore: number;
  method?: string;
}

export interface CalEvent {
  id: number;
  calendarId: number;
  uid: string;
  kind: string;
  title: string;
  description: string | null;
  location: string | null;
  meetUrl: string | null;
  allDay: boolean;
  tzid: string | null;
  startUtc: number | null;
  endUtc: number | null;
  startLocal: string | null;
  endLocal: string | null;
  startDate: string | null;
  endDate: string | null;
  rrule: string | null;
  exdates: string[];
  parentId: number | null;
  originalStart: string;
  status: string;
  busy: boolean;
  visibility: string;
  color: string | null;
  done: boolean | null;
  dueDate: string | null;
  rawIcal: string | null;
  sequence: number;
  createdAt: number;
  updatedAt: number;
  deletedAt: number | null;
  reminders: CalReminder[];
}

export interface UpsertEventInput {
  id?: number;
  calendarId: number;
  uid?: string;
  kind?: string;
  title: string;
  description?: string | null;
  location?: string | null;
  meetUrl?: string | null;
  allDay: boolean;
  tzid?: string | null;
  startUtc?: number | null;
  endUtc?: number | null;
  startLocal?: string | null;
  endLocal?: string | null;
  startDate?: string | null;
  endDate?: string | null;
  rrule?: string | null;
  exdates?: string[];
  parentId?: number | null;
  originalStart?: string;
  status?: string;
  busy?: boolean;
  visibility?: string;
  color?: string | null;
  done?: boolean | null;
  dueDate?: string | null;
  rawIcal?: string | null;
  reminders?: ReminderInput[];
}

export interface CalOccurrence {
  eventId: number;
  masterId: number;
  calendarId: number;
  uid: string;
  kind: string;
  title: string;
  description: string | null;
  location: string | null;
  meetUrl: string | null;
  allDay: boolean;
  tzid: string | null;
  startUtc: number | null;
  endUtc: number | null;
  startLocal: string | null;
  endLocal: string | null;
  startDate: string | null;
  endDate: string | null;
  isRecurring: boolean;
  isException: boolean;
  occurrenceStart: string;
  rrule: string | null;
  status: string;
  busy: boolean;
  visibility: string;
  color: string | null;
  calendarColor: string;
  reminders: CalReminder[];
}

export interface SearchFilter {
  calendarIds?: number[];
  fromUtc?: number;
  toUtc?: number;
  kind?: string;
}

export interface IcsPreviewEvent {
  index: number;
  uid: string;
  title: string;
  description: string | null;
  location: string | null;
  meetUrl: string | null;
  allDay: boolean;
  tzid: string | null;
  startUtc: number | null;
  endUtc: number | null;
  startLocal: string | null;
  endLocal: string | null;
  startDate: string | null;
  endDate: string | null;
  rrule: string | null;
  exdates: string[];
  originalStart: string;
  reminders: ReminderInput[];
  rawIcal: string;
}

export interface IcsPreviewResponse {
  sessionId: string;
  calendarName: string | null;
  totalEvents: number;
  events: IcsPreviewEvent[];
  errors: string[];
}

export interface IcsImportOptions {
  sessionId: string;
  calendarId?: number | null;
  newCalendarName?: string | null;
  newCalendarColor?: string | null;
  duplicatePolicy: DuplicatePolicy;
  selectedIndices?: number[] | null;
}

export interface IcsImportReport {
  calendarId: number;
  imported: number;
  skipped: number;
  overwritten: number;
  errors: string[];
}

export type IcsExportScope =
  | { type: "event"; eventId: number }
  | { type: "calendar"; calendarId: number }
  | { type: "range"; calendarIds: number[]; fromUtc: number; toUtc: number };

export interface CalendarSettings {
  weekStart: 0 | 1; // 0 = Sunday, 1 = Monday
  timeFormat: "24h" | "12h";
  hideWeekends: boolean;
  dimPastEvents: boolean;
  defaultDurationMin: number;
  defaultReminderMin: number;
  snapMinutes: number;
  primaryTz: string;
  secondaryTz: string;
}

export const DEFAULT_CALENDAR_SETTINGS: CalendarSettings = {
  weekStart: 1,
  timeFormat: "24h",
  hideWeekends: false,
  dimPastEvents: true,
  defaultDurationMin: 60,
  defaultReminderMin: 10,
  snapMinutes: 15,
  primaryTz: "Asia/Ho_Chi_Minh",
  secondaryTz: "",
};

export const CALENDAR_COLORS = [
  { name: "Xanh dương", hex: "#1a73e8" },
  { name: "Cà chua", hex: "#d50000" },
  { name: "Hồng hạc", hex: "#e67c73" },
  { name: "Quýt", hex: "#f4511e" },
  { name: "Chuối", hex: "#f6bf26" },
  { name: "Xô thơm", hex: "#33b679" },
  { name: "Húng quế", hex: "#0b8043" },
  { name: "Công", hex: "#039be5" },
  { name: "Việt quất", hex: "#3f51b5" },
  { name: "Oải hương", hex: "#7986cb" },
  { name: "Nho", hex: "#8e24aa" },
  { name: "Than chì", hex: "#616161" },
];
