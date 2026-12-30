import { useEffect, useState } from "react";
import { calendarApi } from "../api";
import { useCalendarStore } from "../store/useCalendarStore";
import {
  WEEKDAY_SHORT_VI,
  getMonthGridDays,
  isToday,
  toDateStr,
} from "../utils/dateUtils";

export function YearView() {
  const anchorDate = useCalendarStore((s) => s.anchorDate);
  const calendars = useCalendarStore((s) => s.calendars);
  const settings = useCalendarStore((s) => s.settings);
  const setAnchorDate = useCalendarStore((s) => s.setAnchorDate);
  const setViewMode = useCalendarStore((s) => s.setViewMode);

  const year = anchorDate.getFullYear();
  const [density, setDensity] = useState<Record<string, number>>({});

  useEffect(() => {
    const visibleIds = calendars.filter((c) => c.visible).map((c) => c.id);
    if (visibleIds.length === 0) {
      setDensity({});
      return;
    }
    void calendarApi
      .yearDensity(year, visibleIds)
      .then(setDensity)
      .catch(() => setDensity({}));
  }, [year, calendars]);

  const weekdayHeaders =
    settings.weekStart === 1
      ? [...WEEKDAY_SHORT_VI.slice(1), WEEKDAY_SHORT_VI[0]]
      : WEEKDAY_SHORT_VI;

  return (
    <div className="flex-1 overflow-y-auto bg-background p-5 select-none">
      <div className="mx-auto grid max-w-6xl grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
        {Array.from({ length: 12 }, (_, month) => {
          const days = getMonthGridDays(year, month, settings.weekStart);
          return (
            <div
              key={month}
              className="rounded-xl border border-border bg-card p-3"
            >
              <div className="mb-2.5 text-base font-semibold text-foreground">
                Tháng {month + 1}
              </div>
              <div className="grid grid-cols-7 gap-y-1 text-center text-xs text-muted-foreground">
                {weekdayHeaders.map((w) => (
                  <div key={w} className="font-semibold">
                    {w}
                  </div>
                ))}
                {days.map((d) => {
                  const inMonth = d.getMonth() === month;
                  const ds = toDateStr(d);
                  const count = inMonth ? density[ds] ?? 0 : 0;
                  const today = isToday(d);

                  let heatCls = "";
                  if (today) {
                    heatCls = "bg-[#1a73e8] font-semibold text-white";
                  } else if (count >= 4) {
                    heatCls = "bg-blue-600 font-semibold text-white";
                  } else if (count >= 2) {
                    heatCls = "bg-blue-500/35 font-semibold text-foreground";
                  } else if (count === 1) {
                    heatCls = "bg-blue-500/20 font-medium text-foreground";
                  } else if (!inMonth) {
                    heatCls = "text-muted-foreground/65";
                  } else {
                    heatCls = "text-foreground hover:bg-accent";
                  }

                  return (
                    <button
                      key={ds}
                      type="button"
                      title={count > 0 ? `${ds}: ${count} sự kiện` : ds}
                      onClick={() => {
                        setAnchorDate(d);
                        setViewMode("day");
                      }}
                      className={`mx-auto flex h-7 w-7 items-center justify-center rounded-full text-xs font-medium transition ${heatCls}`}
                    >
                      {d.getDate()}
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
