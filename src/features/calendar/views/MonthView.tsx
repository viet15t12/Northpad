import { useMemo, useState } from "react";
import { X } from "lucide-react";
import { useCalendarStore } from "../store/useCalendarStore";
import type { CalOccurrence } from "../types";
import {
  WEEKDAY_SHORT_VI,
  formatTimeShort,
  getMonthGridDays,
  isToday,
  toDateStr,
} from "../utils/dateUtils";
import { getReadableTextColor } from "../utils/colorContrast";
import { formatLunarShort } from "../utils/lunarUtils";
import {
  getOccurrenceLocalTimes,
  segmentAllDayRow,
} from "../utils/overlapLayout";
import type { QuickCreateSlot } from "./TimeGridView";

interface MonthViewProps {
  onQuickCreate: (slot: QuickCreateSlot) => void;
  onSelectEvent: (occ: CalOccurrence, rect: DOMRect) => void;
  onEditEvent: (occ: CalOccurrence) => void;
  onContextMenuEvent: (occ: CalOccurrence, x: number, y: number) => void;
}

const MAX_VISIBLE_ITEMS = 3;

export function MonthView({
  onQuickCreate,
  onSelectEvent,
  onEditEvent,
  onContextMenuEvent,
}: MonthViewProps) {
  const anchorDate = useCalendarStore((s) => s.anchorDate);
  const occurrences = useCalendarStore((s) => s.occurrences);
  const settings = useCalendarStore((s) => s.settings);

  const [overflowDay, setOverflowDay] = useState<{
    date: Date;
    events: CalOccurrence[];
  } | null>(null);

  const allDays = useMemo(
    () =>
      getMonthGridDays(
        anchorDate.getFullYear(),
        anchorDate.getMonth(),
        settings.weekStart,
      ),
    [anchorDate, settings.weekStart],
  );

  const weeks = useMemo(() => {
    const out: Date[][] = [];
    for (let i = 0; i < 42; i += 7) {
      out.push(allDays.slice(i, i + 7));
    }
    return out;
  }, [allDays]);

  const weekdayHeaders = useMemo(() => {
    if (settings.weekStart === 1) {
      return [...WEEKDAY_SHORT_VI.slice(1), WEEKDAY_SHORT_VI[0]];
    }
    return WEEKDAY_SHORT_VI;
  }, [settings.weekStart]);

  const timedByDate = useMemo(() => {
    const map = new Map<string, CalOccurrence[]>();
    for (const occ of occurrences) {
      if (occ.allDay) continue;
      const { start } = getOccurrenceLocalTimes(occ);
      const key = toDateStr(start);
      const list = map.get(key) ?? [];
      list.push(occ);
      map.set(key, list);
    }
    return map;
  }, [occurrences]);

  return (
    <div className="relative flex flex-1 flex-col overflow-hidden bg-background select-none">
      {/* Weekday Header */}
      <div className="grid shrink-0 grid-cols-7 border-b border-border bg-card">
        {weekdayHeaders.map((label) => (
          <div
            key={label}
            className="border-r border-border py-2 text-center text-sm font-semibold text-foreground/85 last:border-r-0"
          >
            {label}
          </div>
        ))}
      </div>

      {/* 6 Week Rows */}
      <div className="grid flex-1 grid-rows-6 overflow-hidden">
        {weeks.map((weekDays, wIdx) => {
          const allDayBars = segmentAllDayRow(weekDays, occurrences);
          const visibleBars = allDayBars.filter((b) => b.lane < MAX_VISIBLE_ITEMS);

          return (
            <div
              key={wIdx}
              className="relative grid grid-cols-7 border-b border-border last:border-b-0"
            >
              {weekDays.map((day) => {
                const ds = toDateStr(day);
                const inMonth = day.getMonth() === anchorDate.getMonth();
                const today = isToday(day);
                const timed = timedByDate.get(ds) ?? [];
                const dayBarsCount = allDayBars.filter(
                  (b) =>
                    ds >= toDateStr(weekDays[b.startCol]) &&
                    ds <= toDateStr(weekDays[b.startCol + b.spanCols - 1]),
                ).length;
                const usedLanes = Math.min(dayBarsCount, MAX_VISIBLE_ITEMS);
                const timedSlots = Math.max(0, MAX_VISIBLE_ITEMS - usedLanes);
                const visibleTimed = timed.slice(0, timedSlots);
                const hiddenCount =
                  Math.max(0, dayBarsCount - MAX_VISIBLE_ITEMS) +
                  Math.max(0, timed.length - timedSlots);

                return (
                  <div
                    key={ds}
                    onClick={(e) => {
                      const next = new Date(day);
                      next.setDate(next.getDate() + 1);
                      onQuickCreate({
                        allDay: true,
                        start: day,
                        end: next,
                        anchorX: e.clientX,
                        anchorY: e.clientY,
                      });
                    }}
                    onContextMenu={(e) => {
                      if ((e.target as HTMLElement).closest("button")) return;
                      e.preventDefault();
                      e.stopPropagation();
                      const next = new Date(day);
                      next.setDate(next.getDate() + 1);
                      onQuickCreate({
                        allDay: true,
                        start: day,
                        end: next,
                        anchorX: e.clientX,
                        anchorY: e.clientY,
                      });
                    }}
                    className={`flex flex-col border-r border-border p-1 last:border-r-0 hover:bg-accent/30 cursor-pointer overflow-hidden ${
                      !inMonth ? "bg-muted/20" : ""
                    }`}
                  >
                    <div className="mb-0.5 flex items-center justify-between px-1">
                      <span
                        className={`flex h-7 w-7 items-center justify-center rounded-full text-sm font-medium ${
                          today
                            ? "bg-[#1a73e8] font-semibold text-white"
                            : inMonth
                              ? "text-foreground"
                              : "text-muted-foreground"
                        }`}
                      >
                        {day.getDate()}
                      </span>
                      {settings.showLunar && (() => {
                        const lunar = formatLunarShort(day);
                        return (
                          <span
                            className={`text-xs ${
                              lunar.isSpecial
                                ? "font-semibold text-red-600 dark:text-red-400"
                                : "text-muted-foreground"
                            }`}
                          >
                            {lunar.label}
                          </span>
                        );
                      })()}
                    </div>

                    {/* Spacer for spanning all-day bars */}
                    {usedLanes > 0 && (
                      <div style={{ height: `${usedLanes * 25}px` }} />
                    )}

                    {/* Timed items */}
                    <div className="space-y-0.5 overflow-hidden">
                      {visibleTimed.map((occ) => {
                        const { start } = getOccurrenceLocalTimes(occ);
                        const color = occ.color || occ.calendarColor;
                        return (
                          <button
                            key={`${occ.eventId}-${occ.occurrenceStart}`}
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onSelectEvent(
                                occ,
                                e.currentTarget.getBoundingClientRect(),
                              );
                            }}
                            onDoubleClick={(e) => {
                              e.stopPropagation();
                              onEditEvent(occ);
                            }}
                            onContextMenu={(e) => {
                              e.preventDefault();
                              e.stopPropagation();
                              onContextMenuEvent(occ, e.clientX, e.clientY);
                            }}
                            className="flex w-full items-center gap-1.5 rounded px-1.5 py-0.5 text-left text-[13px] hover:bg-accent"
                          >
                            <span
                              className="h-2.5 w-2.5 shrink-0 rounded-full"
                              style={{ backgroundColor: color }}
                            />
                            <span className="shrink-0 text-xs font-medium text-muted-foreground">
                              {formatTimeShort(
                                start.getHours(),
                                start.getMinutes(),
                                settings.timeFormat,
                              )}
                            </span>
                            <span className="truncate font-medium text-foreground">
                              {occ.title}
                            </span>
                          </button>
                        );
                      })}
                      {hiddenCount > 0 && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            const dayAllDay = allDayBars
                              .filter(
                                (b) =>
                                  ds >= toDateStr(weekDays[b.startCol]) &&
                                  ds <=
                                    toDateStr(
                                      weekDays[b.startCol + b.spanCols - 1],
                                    ),
                              )
                              .map((b) => b.occ);
                            setOverflowDay({
                              date: day,
                              events: [...dayAllDay, ...timed],
                            });
                          }}
                          className="w-full rounded px-1.5 py-0.5 text-left text-xs font-semibold text-foreground/80 hover:bg-accent hover:text-foreground"
                        >
                          +{hiddenCount} nữa
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}

              {/* Multi-day All-Day Bars Overlay */}
              {visibleBars.map((bar) => {
                const color = bar.occ.color || bar.occ.calendarColor;
                const leftPct = (bar.startCol / 7) * 100;
                const widthPct = (bar.spanCols / 7) * 100;
                return (
                  <button
                    key={`${bar.occ.eventId}-${bar.occ.occurrenceStart}-${wIdx}`}
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onSelectEvent(
                        bar.occ,
                        e.currentTarget.getBoundingClientRect(),
                      );
                    }}
                    onDoubleClick={(e) => {
                      e.stopPropagation();
                      onEditEvent(bar.occ);
                    }}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      onContextMenuEvent(bar.occ, e.clientX, e.clientY);
                    }}
                    style={{
                      left: `calc(${leftPct}% + 3px)`,
                      width: `calc(${widthPct}% - 6px)`,
                      top: `${34 + bar.lane * 25}px`,
                      backgroundColor: color,
                      color: getReadableTextColor(color),
                    }}
                    className="absolute z-10 flex h-6 items-center truncate rounded px-2 text-left text-xs font-semibold shadow-sm hover:brightness-95"
                  >
                    <span className="truncate">{bar.occ.title}</span>
                  </button>
                );
              })}
            </div>
          );
        })}
      </div>

      {/* "+n nữa" Day Overflow Popover */}
      {overflowDay && (
        <div
          className="fixed inset-0 z-40 flex items-center justify-center bg-black/30 p-4"
          onClick={() => setOverflowDay(null)}
        >
          <div
            className="w-full max-w-sm rounded-xl border border-border bg-popover p-4 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-3 flex items-center justify-between">
              <div className="text-sm font-semibold text-popover-foreground">
                Ngày {overflowDay.date.getDate()}/{overflowDay.date.getMonth() + 1}/
                {overflowDay.date.getFullYear()}
              </div>
              <button
                type="button"
                onClick={() => setOverflowDay(null)}
                className="rounded-full p-1 text-muted-foreground hover:bg-accent"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="max-h-72 space-y-1.5 overflow-y-auto">
              {overflowDay.events.map((occ) => {
                const color = occ.color || occ.calendarColor;
                return (
                  <button
                    key={`${occ.eventId}-${occ.occurrenceStart}`}
                    type="button"
                    onClick={(e) => {
                      setOverflowDay(null);
                      onSelectEvent(occ, e.currentTarget.getBoundingClientRect());
                    }}
                    style={{
                      backgroundColor: color,
                      color: getReadableTextColor(color),
                    }}
                    className="flex w-full items-center justify-between rounded-md px-3 py-2 text-left text-sm font-medium hover:brightness-95"
                  >
                    <span className="truncate">{occ.title}</span>
                    {!occ.allDay && occ.startLocal && (
                      <span className="ml-2 shrink-0 opacity-90">
                        {occ.startLocal.slice(11, 16)}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
