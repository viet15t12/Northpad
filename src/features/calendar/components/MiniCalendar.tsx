import { useEffect, useMemo, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import {
  WEEKDAY_SHORT_VI,
  formatMonthYearVi,
  getMonthGridDays,
  isSameDay,
  isToday,
  startOfWeek,
  toDateStr,
} from "../utils/dateUtils";

interface MiniCalendarProps {
  anchorDate: Date;
  weekStart: 0 | 1;
  eventDateSet?: Set<string>;
  onSelectDate: (date: Date) => void;
}

export function MiniCalendar({
  anchorDate,
  weekStart,
  eventDateSet,
  onSelectDate,
}: MiniCalendarProps) {
  const [displayMonth, setDisplayMonth] = useState(
    () => new Date(anchorDate.getFullYear(), anchorDate.getMonth(), 1),
  );

  useEffect(() => {
    setDisplayMonth(new Date(anchorDate.getFullYear(), anchorDate.getMonth(), 1));
  }, [anchorDate]);

  const days = useMemo(
    () =>
      getMonthGridDays(
        displayMonth.getFullYear(),
        displayMonth.getMonth(),
        weekStart,
      ),
    [displayMonth, weekStart],
  );

  const weekdayHeaders = useMemo(() => {
    if (weekStart === 1) {
      return [...WEEKDAY_SHORT_VI.slice(1), WEEKDAY_SHORT_VI[0]];
    }
    return WEEKDAY_SHORT_VI;
  }, [weekStart]);

  const activeWeekStart = startOfWeek(anchorDate, weekStart);

  return (
    <div className="mb-4 px-1">
      <div className="mb-2 flex items-center justify-between">
        <span className="text-sm font-medium text-foreground">
          {formatMonthYearVi(displayMonth)}
        </span>
        <div className="flex items-center">
          <button
            type="button"
            onClick={() =>
              setDisplayMonth(
                (prev) => new Date(prev.getFullYear(), prev.getMonth() - 1, 1),
              )
            }
            className="rounded-full p-1 text-muted-foreground hover:bg-accent hover:text-foreground"
            aria-label="Tháng trước"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() =>
              setDisplayMonth(
                (prev) => new Date(prev.getFullYear(), prev.getMonth() + 1, 1),
              )
            }
            className="rounded-full p-1 text-muted-foreground hover:bg-accent hover:text-foreground"
            aria-label="Tháng sau"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>
      </div>

      <div className="grid grid-cols-7 gap-y-1 text-center text-xs text-muted-foreground">
        {weekdayHeaders.map((d) => (
          <div key={d} className="py-0.5 font-semibold">
            {d}
          </div>
        ))}
        {days.map((day) => {
          const inCurrentMonth = day.getMonth() === displayMonth.getMonth();
          const today = isToday(day);
          const selected = isSameDay(day, anchorDate);
          const inActiveWeek = isSameDay(
            startOfWeek(day, weekStart),
            activeWeekStart,
          );
          const hasEvents = eventDateSet?.has(toDateStr(day)) ?? false;

          return (
            <button
              key={toDateStr(day)}
              type="button"
              onClick={() => onSelectDate(day)}
              className={`relative mx-auto flex h-8 w-8 flex-col items-center justify-center rounded-full text-xs font-medium transition ${
                today
                  ? "bg-blue-600 font-semibold text-white"
                  : selected
                    ? "bg-blue-500/20 font-semibold text-blue-700 dark:text-blue-300"
                    : inActiveWeek
                      ? "bg-accent/70 text-foreground hover:bg-accent"
                      : inCurrentMonth
                        ? "text-foreground hover:bg-accent"
                        : "text-muted-foreground/70 hover:bg-accent"
              }`}
            >
              <span>{day.getDate()}</span>
              {hasEvents && !today && (
                <span className="absolute bottom-0.5 h-1 w-1 rounded-full bg-blue-500" />
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}
