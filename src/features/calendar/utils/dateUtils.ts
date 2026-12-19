export const WEEKDAY_SHORT_VI = ["CN", "T2", "T3", "T4", "T5", "T6", "T7"];
export const WEEKDAY_FULL_VI = [
  "Chủ nhật",
  "Thứ 2",
  "Thứ 3",
  "Thứ 4",
  "Thứ 5",
  "Thứ 6",
  "Thứ 7",
];

export function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

export function toDateStr(d: Date): string {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

export function toLocalIso(d: Date): string {
  return `${toDateStr(d)}T${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

export function parseDateStr(s: string): Date {
  const [y, m, d] = s.split("-").map(Number);
  return new Date(y, (m || 1) - 1, d || 1, 0, 0, 0, 0);
}

export function parseLocalIso(s: string): Date {
  const [datePart, timePart = "00:00"] = s.split("T");
  const [y, m, d] = datePart.split("-").map(Number);
  const [hh, mm] = timePart.split(":").map(Number);
  return new Date(y, (m || 1) - 1, d || 1, hh || 0, mm || 0, 0, 0);
}

export function addDays(d: Date, days: number): Date {
  const next = new Date(d);
  next.setDate(next.getDate() + days);
  return next;
}

export function isSameDay(a: Date, b: Date): boolean {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

export function isToday(d: Date): boolean {
  return isSameDay(d, new Date());
}

export function startOfWeek(d: Date, weekStart: 0 | 1): Date {
  const copy = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const day = copy.getDay();
  const diff = (day - weekStart + 7) % 7;
  copy.setDate(copy.getDate() - diff);
  return copy;
}

export function getWeekDays(
  anchor: Date,
  weekStart: 0 | 1,
  hideWeekends: boolean,
): Date[] {
  const start = startOfWeek(anchor, weekStart);
  const days = Array.from({ length: 7 }, (_, i) => addDays(start, i));
  if (!hideWeekends) return days;
  return days.filter((d) => d.getDay() !== 0 && d.getDay() !== 6);
}

export function getMonthGridDays(
  year: number,
  month: number,
  weekStart: 0 | 1,
): Date[] {
  const firstOfMonth = new Date(year, month, 1);
  const gridStart = startOfWeek(firstOfMonth, weekStart);
  return Array.from({ length: 42 }, (_, i) => addDays(gridStart, i));
}

export function formatMonthYearVi(d: Date): string {
  return `Tháng ${d.getMonth() + 1}, ${d.getFullYear()}`;
}

export function formatHourLabel(hour: number, timeFormat: "24h" | "12h"): string {
  if (timeFormat === "24h") {
    return `${pad2(hour)}:00`;
  }
  if (hour === 0) return "12 AM";
  if (hour < 12) return `${hour} AM`;
  if (hour === 12) return "12 PM";
  return `${hour - 12} PM`;
}

export function formatTimeShort(
  hours: number,
  minutes: number,
  timeFormat: "24h" | "12h",
): string {
  if (timeFormat === "24h") {
    return `${pad2(hours)}:${pad2(minutes)}`;
  }
  const suffix = hours < 12 ? "AM" : "PM";
  const h12 = hours % 12 === 0 ? 12 : hours % 12;
  return `${h12}:${pad2(minutes)} ${suffix}`;
}

export function formatHeaderRange(
  anchor: Date,
  viewMode: "day" | "week" | "ndays" | "month" | "year" | "agenda",
  weekStart: 0 | 1,
): string {
  if (viewMode === "year") {
    return `Năm ${anchor.getFullYear()}`;
  }
  if (viewMode === "day") {
    return `${WEEKDAY_FULL_VI[anchor.getDay()]}, ${anchor.getDate()} tháng ${anchor.getMonth() + 1}, ${anchor.getFullYear()}`;
  }
  if (viewMode === "week") {
    const start = startOfWeek(anchor, weekStart);
    const end = addDays(start, 6);
    if (start.getMonth() === end.getMonth()) {
      return `Tháng ${start.getMonth() + 1}, ${start.getFullYear()}`;
    }
    if (start.getFullYear() === end.getFullYear()) {
      return `Thg ${start.getMonth() + 1} – Thg ${end.getMonth() + 1}, ${start.getFullYear()}`;
    }
    return `Thg ${start.getMonth() + 1}/${start.getFullYear()} – Thg ${end.getMonth() + 1}/${end.getFullYear()}`;
  }
  return formatMonthYearVi(anchor);
}

export function formatGmtOffset(tzid: string): string {
  try {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone: tzid || undefined,
      timeZoneName: "shortOffset",
    }).formatToParts(new Date());
    const tzPart = parts.find((p) => p.type === "timeZoneName")?.value;
    return tzPart || "GMT+7";
  } catch {
    return "GMT+7";
  }
}

export function snapMinutes(mins: number, snap: number): number {
  return Math.round(mins / snap) * snap;
}
