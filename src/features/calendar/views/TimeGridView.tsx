import { useEffect, useMemo, useRef, useState } from "react";
import { useCalendarStore } from "../store/useCalendarStore";
import type { CalOccurrence } from "../types";
import {
  WEEKDAY_SHORT_VI,
  formatGmtOffset,
  formatHourLabel,
  formatTimeShort,
  getWeekDays,
  isToday,
  snapMinutes,
  toDateStr,
  toLocalIso,
} from "../utils/dateUtils";
import { getReadableTextColor } from "../utils/colorContrast";
import {
  computeOverlapColumns,
  getOccurrenceLocalTimes,
  segmentAllDayRow,
} from "../utils/overlapLayout";

export interface QuickCreateSlot {
  allDay: boolean;
  start: Date;
  end: Date;
  anchorX: number;
  anchorY: number;
}

interface TimeGridViewProps {
  mode: "day" | "week" | "ndays";
  onQuickCreate: (slot: QuickCreateSlot) => void;
  onSelectEvent: (occ: CalOccurrence, rect: DOMRect) => void;
  onEditEvent: (occ: CalOccurrence) => void;
  onContextMenuEvent: (occ: CalOccurrence, x: number, y: number) => void;
  onMoveOrResize: (
    occ: CalOccurrence,
    nextStart: Date,
    nextEnd: Date,
    duplicate: boolean,
  ) => void;
}

const HOURS = Array.from({ length: 24 }, (_, i) => i);

interface DragState {
  kind: "move" | "resize-bottom" | "resize-top" | "create";
  occ?: CalOccurrence;
  dayIdx: number;
  origStartMin: number;
  origEndMin: number;
  startClientX: number;
  startClientY: number;
  curDayIdx: number;
  curStartMin: number;
  curEndMin: number;
  moved: boolean;
}

export function TimeGridView({
  mode,
  onQuickCreate,
  onSelectEvent,
  onEditEvent,
  onContextMenuEvent,
  onMoveOrResize,
}: TimeGridViewProps) {
  const anchorDate = useCalendarStore((s) => s.anchorDate);
  const occurrences = useCalendarStore((s) => s.occurrences);
  const settings = useCalendarStore((s) => s.settings);
  const hourHeight = useCalendarStore((s) => s.hourHeight);
  const setHourHeight = useCalendarStore((s) => s.setHourHeight);
  const selectedOccurrence = useCalendarStore((s) => s.selectedOccurrence);

  const scrollRef = useRef<HTMLDivElement | null>(null);
  const gridRef = useRef<HTMLDivElement | null>(null);
  const [nowTick, setNowTick] = useState(() => new Date());
  const [drag, setDrag] = useState<DragState | null>(null);

  const days = useMemo(() => {
    const base = new Date(
      anchorDate.getFullYear(),
      anchorDate.getMonth(),
      anchorDate.getDate(),
    );
    if (mode === "day") {
      return [base];
    }
    if (mode === "ndays") {
      return Array.from({ length: settings.nDaysCount }, (_, i) => {
        const d = new Date(base);
        d.setDate(d.getDate() + i);
        return d;
      });
    }
    return getWeekDays(anchorDate, settings.weekStart, settings.hideWeekends);
  }, [mode, anchorDate, settings.weekStart, settings.hideWeekends, settings.nDaysCount]);

  const workStartHour = Number(settings.workStart.split(":")[0]) || 8;
  const workEndHour = Number(settings.workEnd.split(":")[0]) || 17;

  useEffect(() => {
    const id = window.setInterval(() => setNowTick(new Date()), 60_000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    if (!scrollRef.current) return;
    const now = new Date();
    const targetTop = Math.max(0, (now.getHours() - 1) * hourHeight);
    scrollRef.current.scrollTop = targetTop;
  }, [mode]);

  const allDayBars = useMemo(
    () => segmentAllDayRow(days, occurrences),
    [days, occurrences],
  );
  const allDayLaneCount = useMemo(
    () =>
      allDayBars.length === 0
        ? 0
        : Math.max(...allDayBars.map((b) => b.lane)) + 1,
    [allDayBars],
  );

  const positionedByDay = useMemo(
    () => days.map((d) => computeOverlapColumns(d, occurrences)),
    [days, occurrences],
  );

  const pxPerMin = hourHeight / 60;
  const nowMin = nowTick.getHours() * 60 + nowTick.getMinutes();

  useEffect(() => {
    if (!drag) return;
    const onPointerMove = (e: PointerEvent) => {
      const deltaY = e.clientY - drag.startClientY;
      const deltaMin = snapMinutes(deltaY / pxPerMin, settings.snapMinutes);
      let nextDayIdx = drag.dayIdx;

      if (gridRef.current && (drag.kind === "move" || drag.kind === "create")) {
        const rect = gridRef.current.getBoundingClientRect();
        const colW = rect.width / days.length;
        const idx = Math.floor((e.clientX - rect.left) / colW);
        if (drag.kind === "move") {
          nextDayIdx = Math.max(0, Math.min(days.length - 1, idx));
        }
      }

      const moved =
        drag.moved ||
        Math.abs(e.clientX - drag.startClientX) > 4 ||
        Math.abs(e.clientY - drag.startClientY) > 4;

      setDrag((prev) => {
        if (!prev) return null;
        if (prev.kind === "move") {
          const dur = prev.origEndMin - prev.origStartMin;
          const s = Math.max(0, Math.min(24 * 60 - dur, prev.origStartMin + deltaMin));
          return { ...prev, curDayIdx: nextDayIdx, curStartMin: s, curEndMin: s + dur, moved };
        }
        if (prev.kind === "resize-bottom") {
          const eMin = Math.max(
            prev.origStartMin + settings.snapMinutes,
            Math.min(24 * 60, prev.origEndMin + deltaMin),
          );
          return { ...prev, curEndMin: eMin, moved };
        }
        if (prev.kind === "resize-top") {
          const sMin = Math.max(
            0,
            Math.min(prev.origEndMin - settings.snapMinutes, prev.origStartMin + deltaMin),
          );
          return { ...prev, curStartMin: sMin, moved };
        }
        // create
        const endMin = Math.max(
          0,
          Math.min(24 * 60, prev.origStartMin + deltaMin),
        );
        const s = Math.min(prev.origStartMin, endMin);
        const en = Math.max(
          Math.max(prev.origStartMin, endMin),
          s + settings.snapMinutes,
        );
        return { ...prev, curStartMin: s, curEndMin: en, moved };
      });
    };

    const onPointerUp = (e: PointerEvent) => {
      const current = drag;
      setDrag(null);
      if (current.kind === "create") {
        const day = days[current.dayIdx];
        const sMin = current.curStartMin;
        const eMin = current.moved
          ? current.curEndMin
          : Math.min(24 * 60, sMin + settings.defaultDurationMin);
        const start = new Date(
          day.getFullYear(),
          day.getMonth(),
          day.getDate(),
          Math.floor(sMin / 60),
          sMin % 60,
        );
        const end = new Date(
          day.getFullYear(),
          day.getMonth(),
          day.getDate(),
          Math.floor(eMin / 60),
          eMin % 60,
        );
        onQuickCreate({
          allDay: false,
          start,
          end,
          anchorX: e.clientX,
          anchorY: e.clientY,
        });
        return;
      }

      if (current.occ && current.moved) {
        const targetDay = days[current.curDayIdx];
        const nextStart = new Date(
          targetDay.getFullYear(),
          targetDay.getMonth(),
          targetDay.getDate(),
          Math.floor(current.curStartMin / 60),
          current.curStartMin % 60,
        );
        const nextEnd = new Date(
          targetDay.getFullYear(),
          targetDay.getMonth(),
          targetDay.getDate(),
          Math.floor(current.curEndMin / 60),
          current.curEndMin % 60,
        );
        onMoveOrResize(
          current.occ,
          nextStart,
          nextEnd,
          current.kind === "move" && (e.ctrlKey || e.metaKey),
        );
      }
    };

    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp, { once: true });
    return () => {
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerUp);
    };
  }, [drag, days, pxPerMin, settings.snapMinutes, settings.defaultDurationMin, onQuickCreate, onMoveOrResize]);

  const handleWheelZoom = (e: React.WheelEvent) => {
    if (!e.ctrlKey && !e.metaKey) return;
    e.preventDefault();
    setHourHeight(hourHeight + (e.deltaY < 0 ? 6 : -6));
  };

  return (
    <div
      className="flex flex-1 flex-col overflow-hidden bg-background select-none"
      onWheel={handleWheelZoom}
    >
      {/* Day Header Row */}
      <div className="flex shrink-0 border-b border-border bg-card">
        <div className="flex w-20 shrink-0 flex-col items-end justify-end pr-2 pb-1 text-xs font-medium text-muted-foreground">
          <span>{formatGmtOffset(settings.primaryTz)}</span>
          {settings.secondaryTz && (
            <span>
              {formatGmtOffset(settings.secondaryTz)}
            </span>
          )}
        </div>
        <div
          className="grid flex-1"
          style={{ gridTemplateColumns: `repeat(${days.length}, minmax(0, 1fr))` }}
        >
          {days.map((d) => {
            const today = isToday(d);
            return (
              <div
                key={toDateStr(d)}
                className="flex flex-col items-center border-l border-border py-2"
              >
                <span
                  className={`text-xs font-semibold uppercase ${
                    today ? "text-blue-600 dark:text-blue-400" : "text-muted-foreground"
                  }`}
                >
                  {WEEKDAY_SHORT_VI[d.getDay()]}
                </span>
                <div
                  className={`mt-1 flex h-10 w-10 items-center justify-center rounded-full text-xl font-medium ${
                    today
                      ? "bg-[#1a73e8] font-semibold text-white"
                      : "text-foreground"
                  }`}
                >
                  {d.getDate()}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* All-day Strip */}
      <div className="flex shrink-0 border-b border-border bg-card/60">
        <div className="flex w-20 shrink-0 items-center justify-end pr-2 text-xs font-medium text-muted-foreground">
          Cả ngày
        </div>
        <div
          className="relative flex-1 border-l border-border"
          style={{ minHeight: `${Math.max(32, allDayLaneCount * 26 + 6)}px` }}
        >
          <div
            className="grid h-full"
            style={{
              gridTemplateColumns: `repeat(${days.length}, minmax(0, 1fr))`,
            }}
          >
            {days.map((d) => (
              <div
                key={toDateStr(d)}
                onClick={(e) => {
                  const next = new Date(d);
                  next.setDate(next.getDate() + 1);
                  onQuickCreate({
                    allDay: true,
                    start: d,
                    end: next,
                    anchorX: e.clientX,
                    anchorY: e.clientY,
                  });
                }}
                onContextMenu={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  const next = new Date(d);
                  next.setDate(next.getDate() + 1);
                  onQuickCreate({
                    allDay: true,
                    start: d,
                    end: next,
                    anchorX: e.clientX,
                    anchorY: e.clientY,
                  });
                }}
                className="min-h-[28px] cursor-pointer border-r border-border/50 last:border-r-0 hover:bg-accent/40"
              />
            ))}
          </div>
          {allDayBars.map((bar) => {
            const color = bar.occ.color || bar.occ.calendarColor;
            const leftPct = (bar.startCol / days.length) * 100;
            const widthPct = (bar.spanCols / days.length) * 100;
            return (
              <button
                key={`${bar.occ.eventId}-${bar.occ.occurrenceStart}-${bar.startCol}`}
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onSelectEvent(bar.occ, e.currentTarget.getBoundingClientRect());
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
                  left: `calc(${leftPct}% + 2px)`,
                  width: `calc(${widthPct}% - 4px)`,
                  top: `${bar.lane * 26 + 3}px`,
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
      </div>

      {/* Scrollable 24-hour Time Grid */}
      <div ref={scrollRef} className="relative flex flex-1 overflow-y-auto">
        {/* Hours Axis */}
        <div
          className="w-20 shrink-0 border-r border-border bg-card/30"
          style={{ height: `${24 * hourHeight}px` }}
        >
          {HOURS.map((h) => (
            <div
              key={h}
              style={{ height: `${hourHeight}px` }}
              className="relative pr-2 text-right"
            >
              {h > 0 && (
                <span className="absolute -top-2.5 right-2 text-xs font-medium text-muted-foreground">
                  {formatHourLabel(h, settings.timeFormat)}
                </span>
              )}
            </div>
          ))}
        </div>

        {/* Day Columns */}
        <div
          ref={gridRef}
          className="relative grid flex-1"
          style={{
            gridTemplateColumns: `repeat(${days.length}, minmax(0, 1fr))`,
            height: `${24 * hourHeight}px`,
          }}
        >
          {days.map((d, dayIdx) => {
            const dayEvents = positionedByDay[dayIdx] ?? [];
            const today = isToday(d);

            return (
              <div
                key={toDateStr(d)}
                className="relative border-r border-border last:border-r-0"
                onContextMenu={(e) => {
                  if ((e.target as HTMLElement).closest("[data-cal-event]")) return;
                  e.preventDefault();
                  e.stopPropagation();
                  const rect = e.currentTarget.getBoundingClientRect();
                  const y = e.clientY - rect.top;
                  const sMin = snapMinutes(
                    Math.max(0, Math.min(24 * 60 - settings.snapMinutes, y / pxPerMin)),
                    settings.snapMinutes,
                  );
                  const eMin = Math.min(24 * 60, sMin + settings.defaultDurationMin);
                  onQuickCreate({
                    allDay: false,
                    start: new Date(
                      d.getFullYear(),
                      d.getMonth(),
                      d.getDate(),
                      Math.floor(sMin / 60),
                      sMin % 60,
                    ),
                    end: new Date(
                      d.getFullYear(),
                      d.getMonth(),
                      d.getDate(),
                      Math.floor(eMin / 60),
                      eMin % 60,
                    ),
                    anchorX: e.clientX,
                    anchorY: e.clientY,
                  });
                }}
                onPointerDown={(e) => {
                  if (e.button !== 0) return;
                  if ((e.target as HTMLElement).closest("[data-cal-event]")) return;
                  const rect = e.currentTarget.getBoundingClientRect();
                  const y = e.clientY - rect.top;
                  const startMin = snapMinutes(
                    Math.max(0, Math.min(24 * 60 - settings.snapMinutes, y / pxPerMin)),
                    settings.snapMinutes,
                  );
                  setDrag({
                    kind: "create",
                    dayIdx,
                    origStartMin: startMin,
                    origEndMin: Math.min(24 * 60, startMin + settings.defaultDurationMin),
                    startClientX: e.clientX,
                    startClientY: e.clientY,
                    curDayIdx: dayIdx,
                    curStartMin: startMin,
                    curEndMin: Math.min(24 * 60, startMin + settings.defaultDurationMin),
                    moved: false,
                  });
                }}
              >
                {HOURS.map((h) => {
                  const outsideWork = h < workStartHour || h >= workEndHour;
                  return (
                    <div
                      key={h}
                      style={{ height: `${hourHeight}px` }}
                      className={`border-b border-border/50 ${
                        outsideWork ? "bg-muted/25" : ""
                      }`}
                    />
                  );
                })}

                {/* Current Time Indicator */}
                {today && (
                  <div
                    className="pointer-events-none absolute left-0 right-0 z-30 flex items-center"
                    style={{ top: `${nowMin * pxPerMin}px` }}
                  >
                    <div className="-ml-1.5 h-3 w-3 rounded-full bg-red-500" />
                    <div className="h-[2px] flex-1 bg-red-500" />
                  </div>
                )}

                {/* Drag-Create Preview */}
                {drag && drag.kind === "create" && drag.curDayIdx === dayIdx && (
                  <div
                    style={{
                      top: `${drag.curStartMin * pxPerMin}px`,
                      height: `${Math.max(18, (drag.curEndMin - drag.curStartMin) * pxPerMin)}px`,
                    }}
                    className="pointer-events-none absolute left-1 right-1 z-30 rounded-md border-2 border-dashed border-[#1a73e8] bg-[#1a73e8]/20 px-2 py-0.5 text-xs font-medium text-[#1a73e8]"
                  >
                    {formatTimeShort(
                      Math.floor(drag.curStartMin / 60),
                      drag.curStartMin % 60,
                      settings.timeFormat,
                    )}{" "}
                    –{" "}
                    {formatTimeShort(
                      Math.floor(drag.curEndMin / 60),
                      drag.curEndMin % 60,
                      settings.timeFormat,
                    )}
                  </div>
                )}

                {/* Timed Events */}
                {dayEvents.map((item) => {
                  const isDraggingThis =
                    drag?.occ?.eventId === item.occ.eventId &&
                    drag?.occ?.occurrenceStart === item.occ.occurrenceStart;
                  const displayStart =
                    isDraggingThis && drag.curDayIdx === dayIdx
                      ? drag.curStartMin
                      : item.startMin;
                  const displayEnd =
                    isDraggingThis && drag.curDayIdx === dayIdx
                      ? drag.curEndMin
                      : item.endMin;

                  if (isDraggingThis && drag.curDayIdx !== dayIdx) {
                    return null;
                  }

                  const bg = item.occ.color || item.occ.calendarColor;
                  const widthPct = 100 / item.colCount;
                  const leftPct = item.colIndex * widthPct;
                  const { end: endDt } = getOccurrenceLocalTimes(item.occ);
                  const isPast =
                    settings.dimPastEvents && endDt.getTime() < nowTick.getTime();
                  const isSelected =
                    selectedOccurrence?.eventId === item.occ.eventId &&
                    selectedOccurrence?.occurrenceStart === item.occ.occurrenceStart;

                  return (
                    <div
                      key={`${item.occ.eventId}-${item.occ.occurrenceStart}`}
                      data-cal-event="true"
                      style={{
                        top: `${displayStart * pxPerMin + 1}px`,
                        height: `${Math.max(24, (displayEnd - displayStart) * pxPerMin - 2)}px`,
                        left: `calc(${leftPct}% + 2px)`,
                        width: `calc(${widthPct}% - 4px)`,
                        backgroundColor: bg,
                        color: getReadableTextColor(bg),
                        backgroundImage:
                          item.occ.kind === "ooo"
                            ? "repeating-linear-gradient(45deg, rgba(255,255,255,0.18) 0, rgba(255,255,255,0.18) 6px, transparent 6px, transparent 12px)"
                            : undefined,
                      }}
                      onPointerDown={(e) => {
                        if (e.button !== 0) return;
                        e.stopPropagation();
                        setDrag({
                          kind: "move",
                          occ: item.occ,
                          dayIdx,
                          origStartMin: item.startMin,
                          origEndMin: item.endMin,
                          startClientX: e.clientX,
                          startClientY: e.clientY,
                          curDayIdx: dayIdx,
                          curStartMin: item.startMin,
                          curEndMin: item.endMin,
                          moved: false,
                        });
                      }}
                      onClick={(e) => {
                        e.stopPropagation();
                        onSelectEvent(
                          item.occ,
                          e.currentTarget.getBoundingClientRect(),
                        );
                      }}
                      onDoubleClick={(e) => {
                        e.stopPropagation();
                        onEditEvent(item.occ);
                      }}
                      onContextMenu={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        onContextMenuEvent(item.occ, e.clientX, e.clientY);
                      }}
                      className={`group absolute z-20 cursor-pointer overflow-hidden rounded-md px-2 py-1 text-[13px] shadow-sm transition-shadow ${
                        isPast ? "opacity-85" : ""
                      } ${isSelected ? "ring-2 ring-foreground" : "hover:brightness-95"}`}
                    >
                      {/* Top Resize Handle */}
                      <div
                        onPointerDown={(e) => {
                          if (e.button !== 0) return;
                          e.stopPropagation();
                          setDrag({
                            kind: "resize-top",
                            occ: item.occ,
                            dayIdx,
                            origStartMin: item.startMin,
                            origEndMin: item.endMin,
                            startClientX: e.clientX,
                            startClientY: e.clientY,
                            curDayIdx: dayIdx,
                            curStartMin: item.startMin,
                            curEndMin: item.endMin,
                            moved: false,
                          });
                        }}
                        className="absolute inset-x-0 top-0 h-1.5 cursor-ns-resize"
                      />

                      <div className="truncate font-semibold leading-snug">
                        {item.occ.kind === "focus"
                          ? "🎯 "
                          : item.occ.kind === "ooo"
                            ? "🚫 "
                            : item.occ.kind === "workloc"
                              ? "📍 "
                              : item.occ.kind === "task"
                                ? "☑ "
                                : ""}
                        {item.occ.title}
                      </div>
                      <div className="truncate text-xs opacity-90">
                        {formatTimeShort(
                          Math.floor(displayStart / 60),
                          Math.round(displayStart % 60),
                          settings.timeFormat,
                        )}{" "}
                        –{" "}
                        {formatTimeShort(
                          Math.floor(displayEnd / 60),
                          Math.round(displayEnd % 60),
                          settings.timeFormat,
                        )}
                      </div>

                      {/* Bottom Resize Handle */}
                      <div
                        onPointerDown={(e) => {
                          if (e.button !== 0) return;
                          e.stopPropagation();
                          setDrag({
                            kind: "resize-bottom",
                            occ: item.occ,
                            dayIdx,
                            origStartMin: item.startMin,
                            origEndMin: item.endMin,
                            startClientX: e.clientX,
                            startClientY: e.clientY,
                            curDayIdx: dayIdx,
                            curStartMin: item.startMin,
                            curEndMin: item.endMin,
                            moved: false,
                          });
                        }}
                        className="absolute inset-x-0 bottom-0 h-1.5 cursor-ns-resize"
                      />
                    </div>
                  );
                })}

                {/* Cross-day Drag Preview */}
                {drag &&
                  drag.kind === "move" &&
                  drag.occ &&
                  drag.curDayIdx === dayIdx &&
                  drag.dayIdx !== dayIdx && (
                    <div
                      style={{
                        top: `${drag.curStartMin * pxPerMin + 1}px`,
                        height: `${Math.max(24, (drag.curEndMin - drag.curStartMin) * pxPerMin - 2)}px`,
                        backgroundColor: drag.occ.color || drag.occ.calendarColor,
                        color: getReadableTextColor(drag.occ.color || drag.occ.calendarColor),
                      }}
                      className="pointer-events-none absolute left-1 right-1 z-30 rounded-md px-2 py-1 text-[13px] opacity-90 shadow-lg"
                    >
                      <div className="truncate font-semibold">{drag.occ.title}</div>
                      <div className="text-xs">
                        {toLocalIso(
                          new Date(
                            d.getFullYear(),
                            d.getMonth(),
                            d.getDate(),
                            Math.floor(drag.curStartMin / 60),
                            drag.curStartMin % 60,
                          ),
                        ).slice(11)}
                      </div>
                    </div>
                  )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
