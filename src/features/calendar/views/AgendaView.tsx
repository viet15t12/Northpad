import { useMemo } from "react";
import { MapPin, Repeat } from "lucide-react";
import { useCalendarStore } from "../store/useCalendarStore";
import type { CalOccurrence } from "../types";
import {
  WEEKDAY_FULL_VI,
  formatTimeShort,
  isToday,
  parseDateStr,
  toDateStr,
} from "../utils/dateUtils";
import { getOccurrenceLocalTimes } from "../utils/overlapLayout";

interface AgendaViewProps {
  onSelectEvent: (occ: CalOccurrence, rect: DOMRect) => void;
  onEditEvent: (occ: CalOccurrence) => void;
  onContextMenuEvent: (occ: CalOccurrence, x: number, y: number) => void;
}

export function AgendaView({
  onSelectEvent,
  onEditEvent,
  onContextMenuEvent,
}: AgendaViewProps) {
  const occurrences = useCalendarStore((s) => s.occurrences);
  const settings = useCalendarStore((s) => s.settings);

  const grouped = useMemo(() => {
    const map = new Map<string, CalOccurrence[]>();
    for (const occ of occurrences) {
      const key = occ.allDay
        ? occ.startDate ?? toDateStr(new Date())
        : toDateStr(getOccurrenceLocalTimes(occ).start);
      const list = map.get(key) ?? [];
      list.push(occ);
      map.set(key, list);
    }
    return Array.from(map.entries()).sort(([a], [b]) => a.localeCompare(b));
  }, [occurrences]);

  if (grouped.length === 0) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-2 text-sm text-muted-foreground">
        <p>Không có sự kiện nào trong khoảng thời gian này.</p>
      </div>
    );
  }

  return (
    <div className="flex-1 overflow-y-auto bg-background p-4">
      <div className="mx-auto max-w-4xl divide-y divide-border rounded-xl border border-border bg-card">
        {grouped.map(([dateStr, items]) => {
          const d = parseDateStr(dateStr);
          const today = isToday(d);
          return (
            <div key={dateStr} className="flex gap-4 px-5 py-3.5">
              <div className="flex w-40 shrink-0 items-start gap-3">
                <div
                  className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-lg font-semibold ${
                    today
                      ? "bg-[#1a73e8] text-white"
                      : "text-foreground"
                  }`}
                >
                  {d.getDate()}
                </div>
                <div className="pt-0.5 text-sm">
                  <div
                    className={`font-semibold ${
                      today ? "text-blue-600 dark:text-blue-400" : "text-foreground"
                    }`}
                  >
                    {WEEKDAY_FULL_VI[d.getDay()]}
                  </div>
                  <div className="text-xs text-muted-foreground">
                    Thg {d.getMonth() + 1}, {d.getFullYear()}
                  </div>
                </div>
              </div>

              <div className="flex-1 space-y-1.5">
                {items.map((occ) => {
                  const color = occ.color || occ.calendarColor;
                  const { start, end } = getOccurrenceLocalTimes(occ);
                  return (
                    <button
                      key={`${occ.eventId}-${occ.occurrenceStart}`}
                      type="button"
                      onClick={(e) =>
                        onSelectEvent(occ, e.currentTarget.getBoundingClientRect())
                      }
                      onDoubleClick={() => onEditEvent(occ)}
                      onContextMenu={(e) => {
                        e.preventDefault();
                        onContextMenuEvent(occ, e.clientX, e.clientY);
                      }}
                      className="flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left hover:bg-accent transition"
                    >
                      <span
                        className="h-3 w-3 shrink-0 rounded-full"
                        style={{ backgroundColor: color }}
                      />
                      <span className="w-32 shrink-0 text-sm font-medium text-muted-foreground">
                        {occ.allDay
                          ? "Cả ngày"
                          : `${formatTimeShort(start.getHours(), start.getMinutes(), settings.timeFormat)} – ${formatTimeShort(end.getHours(), end.getMinutes(), settings.timeFormat)}`}
                      </span>
                      <span className="min-w-0 flex-1 truncate text-[15px] font-medium text-foreground">
                        {occ.title}
                      </span>
                      {occ.isRecurring && (
                        <Repeat className="h-4 w-4 shrink-0 text-muted-foreground" />
                      )}
                      {occ.location && (
                        <span className="hidden items-center gap-1 text-sm text-muted-foreground sm:flex">
                          <MapPin className="h-3.5 w-3.5" />
                          <span className="max-w-[180px] truncate">
                            {occ.location}
                          </span>
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
