import type { CalOccurrence } from "../types";
import { parseDateStr, parseLocalIso, toDateStr } from "./dateUtils";

export interface PositionedTimedEvent {
  occ: CalOccurrence;
  startMin: number;
  endMin: number;
  colIndex: number;
  colCount: number;
}

export interface SpanningBarSegment {
  occ: CalOccurrence;
  startCol: number; // 0-indexed within row
  spanCols: number; // >= 1
  lane: number; // vertical lane index
  continuesBefore: boolean;
  continuesAfter: boolean;
}

export function getOccurrenceLocalTimes(occ: CalOccurrence): {
  start: Date;
  end: Date;
} {
  if (occ.startLocal) {
    const start = parseLocalIso(occ.startLocal);
    const end = occ.endLocal
      ? parseLocalIso(occ.endLocal)
      : new Date(start.getTime() + 3600_000);
    return { start, end };
  }
  const sMs = (occ.startUtc ?? 0) * 1000;
  const eMs = (occ.endUtc ?? (occ.startUtc ?? 0) + 3600) * 1000;
  return { start: new Date(sMs), end: new Date(eMs) };
}

/**
 * Google Calendar-style overlap column layout for timed events on a single day.
 * Guarantees 0 <= colIndex < colCount and colCount >= 1.
 */
export function computeOverlapColumns(
  dayDate: Date,
  events: CalOccurrence[],
): PositionedTimedEvent[] {
  const dayStart = new Date(
    dayDate.getFullYear(),
    dayDate.getMonth(),
    dayDate.getDate(),
    0,
    0,
    0,
  ).getTime();
  const dayEnd = dayStart + 24 * 3600_000;

  const items = events
    .filter((ev) => !ev.allDay)
    .map((occ) => {
      const { start, end } = getOccurrenceLocalTimes(occ);
      const rawStart = start.getTime();
      const rawEnd = Math.max(end.getTime(), rawStart + 15 * 60_000);
      if (rawEnd <= dayStart || rawStart >= dayEnd) return null;
      const sMs = Math.max(rawStart, dayStart);
      const eMs = Math.min(rawEnd, dayEnd);
      const startMin = (sMs - dayStart) / 60_000;
      const endMin = Math.max(startMin + 15, (eMs - dayStart) / 60_000);
      return { occ, startMin, endMin };
    })
    .filter((x): x is NonNullable<typeof x> => x !== null)
    .sort((a, b) => a.startMin - b.startMin || b.endMin - a.endMin);

  if (items.length === 0) return [];

  // Partition into connected overlap clusters
  const result: PositionedTimedEvent[] = [];
  let cluster: typeof items = [];
  let clusterEnd = -1;

  const flushCluster = () => {
    if (cluster.length === 0) return;
    const colEnds: number[] = [];
    const assigned: { item: (typeof items)[number]; col: number }[] = [];

    for (const item of cluster) {
      let col = colEnds.findIndex((endMin) => endMin <= item.startMin);
      if (col === -1) {
        col = colEnds.length;
        colEnds.push(item.endMin);
      } else {
        colEnds[col] = item.endMin;
      }
      assigned.push({ item, col });
    }

    const colCount = Math.max(1, colEnds.length);
    for (const { item, col } of assigned) {
      result.push({
        occ: item.occ,
        startMin: item.startMin,
        endMin: item.endMin,
        colIndex: col,
        colCount,
      });
    }
    cluster = [];
    clusterEnd = -1;
  };

  for (const item of items) {
    if (cluster.length > 0 && item.startMin >= clusterEnd) {
      flushCluster();
    }
    cluster.push(item);
    clusterEnd = Math.max(clusterEnd, item.endMin);
  }
  flushCluster();

  return result;
}

/**
 * Computes horizontal spanning bars for all-day (and multi-day) events across a row of days.
 * Respects RFC 5545 exclusive `endDate` (e.g. 2026-12-19..2026-12-21 = 2 days: Dec 19 & Dec 20).
 */
export function segmentAllDayRow(
  rowDays: Date[],
  events: CalOccurrence[],
): SpanningBarSegment[] {
  if (rowDays.length === 0) return [];
  const rowStartStr = toDateStr(rowDays[0]);
  const rowEndStr = toDateStr(rowDays[rowDays.length - 1]);

  const raw: Omit<SpanningBarSegment, "lane">[] = [];

  for (const occ of events) {
    if (!occ.allDay) continue;
    const sStr = occ.startDate ?? toDateStr(getOccurrenceLocalTimes(occ).start);
    const sDate = parseDateStr(sStr);
    let eExclusive = occ.endDate ? parseDateStr(occ.endDate) : new Date(sDate);
    if (eExclusive.getTime() <= sDate.getTime()) {
      eExclusive = new Date(sDate);
      eExclusive.setDate(eExclusive.getDate() + 1);
    }
    const eInclusive = new Date(eExclusive);
    eInclusive.setDate(eInclusive.getDate() - 1);
    const eInclStr = toDateStr(eInclusive);

    if (eInclStr < rowStartStr || sStr > rowEndStr) continue;

    let startCol = 0;
    let endCol = rowDays.length - 1;
    for (let i = 0; i < rowDays.length; i++) {
      const ds = toDateStr(rowDays[i]);
      if (ds === sStr) startCol = i;
      if (ds === eInclStr) endCol = i;
    }
    if (sStr < rowStartStr) startCol = 0;
    if (eInclStr > rowEndStr) endCol = rowDays.length - 1;

    raw.push({
      occ,
      startCol,
      spanCols: Math.max(1, endCol - startCol + 1),
      continuesBefore: sStr < rowStartStr,
      continuesAfter: eInclStr > rowEndStr,
    });
  }

  raw.sort((a, b) => a.startCol - b.startCol || b.spanCols - a.spanCols);

  const laneOccupied: boolean[][] = [];
  const out: SpanningBarSegment[] = [];

  for (const seg of raw) {
    let lane = 0;
    while (true) {
      if (!laneOccupied[lane]) {
        laneOccupied[lane] = Array(rowDays.length).fill(false);
      }
      let conflict = false;
      for (let c = seg.startCol; c < seg.startCol + seg.spanCols; c++) {
        if (laneOccupied[lane][c]) {
          conflict = true;
          break;
        }
      }
      if (!conflict) {
        for (let c = seg.startCol; c < seg.startCol + seg.spanCols; c++) {
          laneOccupied[lane][c] = true;
        }
        out.push({ ...seg, lane });
        break;
      }
      lane++;
    }
  }

  return out;
}
