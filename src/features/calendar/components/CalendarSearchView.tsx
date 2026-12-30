import { useMemo, useState } from "react";
import { MapPin, Search, Video } from "lucide-react";
import { useCalendarStore } from "../store/useCalendarStore";
import type { CalEvent } from "../types";

interface CalendarSearchViewProps {
  onJumpToEvent: (ev: CalEvent) => void;
}

export function CalendarSearchView({ onJumpToEvent }: CalendarSearchViewProps) {
  const searchQuery = useCalendarStore((s) => s.searchQuery);
  const searchResults = useCalendarStore((s) => s.searchResults);
  const calendars = useCalendarStore((s) => s.calendars);

  const [filterCalId, setFilterCalId] = useState<string>("");
  const [filterKind, setFilterKind] = useState<string>("");
  const [onlyWithMeet, setOnlyWithMeet] = useState(false);

  const calMap = useMemo(
    () => new Map(calendars.map((c) => [c.id, c])),
    [calendars],
  );

  const filtered = useMemo(() => {
    return searchResults.filter((ev) => {
      if (filterCalId && ev.calendarId !== Number(filterCalId)) return false;
      if (filterKind && ev.kind !== filterKind) return false;
      if (onlyWithMeet && !ev.meetUrl) return false;
      return true;
    });
  }, [searchResults, filterCalId, filterKind, onlyWithMeet]);

  return (
    <div className="flex-1 overflow-y-auto bg-background p-4">
      <div className="mx-auto max-w-3xl space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
          <div className="flex items-center gap-2">
            <Search className="h-4 w-4" />
            <span>
              {searchQuery.trim()
                ? `Kết quả tìm kiếm cho "${searchQuery}" (${filtered.length})`
                : "Nhập từ khoá để tìm sự kiện (hỗ trợ tiếng Việt không dấu)"}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={filterCalId}
              onChange={(e) => setFilterCalId(e.target.value)}
              className="rounded border border-input bg-card px-2 py-1 text-foreground"
            >
              <option value="">Tất cả lịch</option>
              {calendars.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>

            <select
              value={filterKind}
              onChange={(e) => setFilterKind(e.target.value)}
              className="rounded border border-input bg-card px-2 py-1 text-foreground"
            >
              <option value="">Tất cả loại</option>
              <option value="event">Sự kiện</option>
              <option value="task">Việc cần làm</option>
              <option value="ooo">Vắng mặt</option>
              <option value="focus">Tập trung</option>
              <option value="workloc">Địa điểm làm việc</option>
            </select>

            <label className="flex items-center gap-1 text-foreground">
              <input
                type="checkbox"
                checked={onlyWithMeet}
                onChange={(e) => setOnlyWithMeet(e.target.checked)}
                className="accent-[#1a73e8]"
              />
              <span>Có link họp</span>
            </label>
          </div>
        </div>

        {filtered.length === 0 && searchQuery.trim() ? (
          <div className="rounded-xl border border-border bg-card p-8 text-center text-sm text-muted-foreground">
            Không tìm thấy sự kiện phù hợp.
          </div>
        ) : (
          <div className="divide-y divide-border rounded-xl border border-border bg-card">
            {filtered.map((ev) => {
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
                  onClick={() => onJumpToEvent(ev)}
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
                      {ev.meetUrl && (
                        <span className="flex items-center gap-1 text-blue-500">
                          <Video className="h-3 w-3" />
                          Link họp
                        </span>
                      )}
                    </div>
                  </div>
                  {cal && (
                    <span className="shrink-0 rounded-full bg-secondary px-2.5 py-0.5 text-xs font-medium text-secondary-foreground">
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
