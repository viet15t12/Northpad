import { MapPin, Search } from "lucide-react";
import { useCalendarStore } from "../store/useCalendarStore";
import type { CalEvent } from "../types";
import { parseDateStr, parseLocalIso } from "../utils/dateUtils";

interface CalendarSearchViewProps {
  onJumpToEvent: (ev: CalEvent) => void;
}

export function CalendarSearchView({ onJumpToEvent }: CalendarSearchViewProps) {
  const searchQuery = useCalendarStore((s) => s.searchQuery);
  const searchResults = useCalendarStore((s) => s.searchResults);
  const calendars = useCalendarStore((s) => s.calendars);

  const calMap = new Map(calendars.map((c) => [c.id, c]));

  return (
    <div className="flex-1 overflow-y-auto bg-background p-4">
      <div className="mx-auto max-w-3xl">
        <div className="mb-3 flex items-center gap-2 text-xs text-muted-foreground">
          <Search className="h-4 w-4" />
          <span>
            {searchQuery.trim()
              ? `Kết quả tìm kiếm cho "${searchQuery}" (${searchResults.length})`
              : "Nhập từ khoá để tìm sự kiện (hỗ trợ tiếng Việt không dấu)"}
          </span>
        </div>

        {searchResults.length === 0 && searchQuery.trim() ? (
          <div className="rounded-xl border border-border bg-card p-8 text-center text-sm text-muted-foreground">
            Không tìm thấy sự kiện phù hợp.
          </div>
        ) : (
          <div className="divide-y divide-border rounded-xl border border-border bg-card">
            {searchResults.map((ev) => {
              const cal = calMap.get(ev.calendarId);
              const color = ev.color || cal?.color || "#1a73e8";
              const dateLabel = ev.allDay
                ? ev.startDate ?? ""
                : ev.startLocal
                  ? ev.startLocal.replace("T", " ")
                  : "";
              return (
                <button
                  key={ev.id}
                  type="button"
                  onClick={() => {
                    if (ev.allDay && ev.startDate) {
                      onJumpToEvent(ev);
                    } else if (ev.startLocal) {
                      parseLocalIso(ev.startLocal);
                      onJumpToEvent(ev);
                    } else if (ev.startDate) {
                      parseDateStr(ev.startDate);
                      onJumpToEvent(ev);
                    }
                  }}
                  className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-accent transition"
                >
                  <span
                    className="h-3 w-3 shrink-0 rounded-full"
                    style={{ backgroundColor: color }}
                  />
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-medium text-foreground">
                      {ev.title}
                    </div>
                    <div className="mt-0.5 flex items-center gap-3 text-xs text-muted-foreground">
                      <span>{dateLabel}</span>
                      {ev.location && (
                        <span className="flex items-center gap-1 truncate">
                          <MapPin className="h-3 w-3" />
                          {ev.location}
                        </span>
                      )}
                    </div>
                  </div>
                  {cal && (
                    <span className="shrink-0 rounded-full bg-secondary px-2 py-0.5 text-[11px] text-secondary-foreground">
                      {cal.name}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
