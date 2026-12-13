export interface ParsedReminderInput {
  title: string;
  remindTime: string | null;
  invalidToken: string | null;
}

const TRAILING_TIME_RE = /\s+(@(\d{1,2})[:hH](\d{2})?)$/;

/**
 * Parse trailing `@14:30`, `@14h30`, `@9:05`, or `@9h` from task input (spec 3.7 & 9 #3).
 * Invalid tokens like `@25:99` are kept verbatim in the title and flagged via `invalidToken`.
 */
export function parseReminderFromTitle(raw: string): ParsedReminderInput {
  const trimmed = raw.trim();
  const match = TRAILING_TIME_RE.exec(trimmed);
  if (!match) {
    return { title: trimmed, remindTime: null, invalidToken: null };
  }

  const token = match[1];
  const hour = Number.parseInt(match[2], 10);
  const minute = match[3] !== undefined ? Number.parseInt(match[3], 10) : 0;

  if (Number.isNaN(hour) || Number.isNaN(minute) || hour < 0 || hour > 23 || minute < 0 || minute > 59) {
    return { title: trimmed, remindTime: null, invalidToken: token };
  }

  const cleanTitle = trimmed.slice(0, match.index).trim();
  if (!cleanTitle) {
    return { title: trimmed, remindTime: null, invalidToken: null };
  }

  const hh = String(hour).padStart(2, "0");
  const mm = String(minute).padStart(2, "0");
  return {
    title: cleanTitle,
    remindTime: `${hh}:${mm}`,
    invalidToken: null,
  };
}

