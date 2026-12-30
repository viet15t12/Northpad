import { useMemo, useState } from "react";
import {
  ChevronDown,
  ChevronUp,
  Download,
  Eye,
  MoreVertical,
  Pencil,
  Plus,
  Trash2,
} from "lucide-react";
import { useCalendarStore } from "../store/useCalendarStore";
import type { CalCalendar } from "../types";
import { getReadableTextColor } from "../utils/colorContrast";
import { MiniCalendar } from "./MiniCalendar";

interface CalendarSidebarProps {
  onCreateEvent: () => void;
  onAddCalendar: () => void;
  onEditCalendar: (cal: CalCalendar) => void;
  onExportCalendar: (cal: CalCalendar) => void;
  onImportIcs: () => void;
}

export function CalendarSidebar({
  onCreateEvent,
  onAddCalendar,
  onEditCalendar,
  onExportCalendar,
  onImportIcs,
}: CalendarSidebarProps) {
  const calendars = useCalendarStore((s) => s.calendars);
  const occurrences = useCalendarStore((s) => s.occurrences);
  const anchorDate = useCalendarStore((s) => s.anchorDate);
  const setAnchorDate = useCalendarStore((s) => s.setAnchorDate);
  const settings = useCalendarStore((s) => s.settings);
  const toggleCalendarVisibility = useCalendarStore(
    (s) => s.toggleCalendarVisibility,
  );
  const showOnlyCalendar = useCalendarStore((s) => s.showOnlyCalendar);
  const deleteCalendar = useCalendarStore((s) => s.deleteCalendar);

  const [showMyCal, setShowMyCal] = useState(true);
  const [showOtherCal, setShowOtherCal] = useState(true);
  const [menuCalId, setMenuCalId] = useState<number | null>(null);

  const myCalendars = useMemo(
    () =>
      calendars.filter(
        (c) =>
          c.type === "personal" || c.type === "shift" || c.type === "study",
      ),
    [calendars],
  );

  const otherCalendars = useMemo(
    () =>
      calendars.filter(
        (c) =>
          c.type !== "personal" && c.type !== "shift" && c.type !== "study",
      ),
    [calendars],
  );

  const eventDateSet = useMemo(() => {
    const set = new Set<string>();
    for (const occ of occurrences) {
      if (occ.startDate) {
        set.add(occ.startDate);
      } else if (occ.startLocal) {
        set.add(occ.startLocal.slice(0, 10));
      }
    }
    return set;
  }, [occurrences]);

  const renderCalendarItem = (cal: CalCalendar) => (
    <li
      key={cal.id}
      className="group relative flex items-center justify-between rounded-md px-2 py-1.5 text-sm hover:bg-accent"
    >
      <button
        type="button"
        onClick={() => void toggleCalendarVisibility(cal.id)}
        className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
      >
        <span
          className="flex h-4 w-4 shrink-0 items-center justify-center rounded-sm border transition"
          style={{
            borderColor: cal.color,
            backgroundColor: cal.visible ? cal.color : "transparent",
          }}
        >
          {cal.visible && (
            <svg
              className="h-3 w-3"
              style={{ color: getReadableTextColor(cal.color) }}
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="3.5"
            >
              <path d="M5 13l4 4L19 7" />
            </svg>
          )}
        </span>
        <span className="truncate text-foreground">{cal.name}</span>
      </button>

      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          setMenuCalId((prev) => (prev === cal.id ? null : cal.id));
        }}
        className="rounded p-0.5 text-muted-foreground opacity-0 hover:bg-secondary group-hover:opacity-100"
        aria-label={`Tùy chọn lịch ${cal.name}`}
      >
        <MoreVertical className="h-4 w-4" />
      </button>

      {menuCalId === cal.id && (
        <div
          className="absolute right-1 top-full z-40 mt-0.5 w-48 rounded-lg border border-border bg-popover py-1 shadow-lg"
          onMouseLeave={() => setMenuCalId(null)}
        >
          <button
            type="button"
            onClick={() => {
              setMenuCalId(null);
              void showOnlyCalendar(cal.id);
            }}
            className="flex w-full items-center gap-2 px-3 py-2 text-sm text-popover-foreground hover:bg-accent"
          >
            <Eye className="h-4 w-4" />
            Chỉ hiển thị lịch này
          </button>
          <button
            type="button"
            onClick={() => {
              setMenuCalId(null);
              onEditCalendar(cal);
            }}
            className="flex w-full items-center gap-2 px-3 py-2 text-sm text-popover-foreground hover:bg-accent"
          >
            <Pencil className="h-4 w-4" />
            Sửa / Đổi màu
          </button>
          <button
            type="button"
            onClick={() => {
              setMenuCalId(null);
              onExportCalendar(cal);
            }}
            className="flex w-full items-center gap-2 px-3 py-2 text-sm text-popover-foreground hover:bg-accent"
          >
            <Download className="h-4 w-4" />
            Xuất ra .ics
          </button>
          {calendars.length > 1 && (
            <button
              type="button"
              onClick={() => {
                setMenuCalId(null);
                if (
                  window.confirm(
                    `Xoá lịch "${cal.name}"? Tất cả sự kiện thuộc lịch này cũng sẽ bị xoá.`,
                  )
                ) {
                  void deleteCalendar(cal.id);
                }
              }}
              className="flex w-full items-center gap-2 px-3 py-2 text-sm text-destructive hover:bg-destructive/10"
            >
              <Trash2 className="h-4 w-4" />
              Xoá lịch
            </button>
          )}
        </div>
      )}
    </li>
  );

  return (
    <aside className="flex w-64 shrink-0 flex-col border-r border-border bg-card p-3 overflow-y-auto select-none">
      <button
        type="button"
        onClick={onCreateEvent}
        className="mb-4 flex w-fit items-center gap-2.5 rounded-2xl border border-border bg-background px-4 py-2.5 text-sm font-medium text-foreground shadow-sm hover:bg-accent transition"
        title="Tạo sự kiện mới (C)"
      >
        <Plus className="h-5 w-5 text-[#1a73e8]" />
        <span>Tạo</span>
      </button>

      <MiniCalendar
        anchorDate={anchorDate}
        weekStart={settings.weekStart}
        eventDateSet={eventDateSet}
        onSelectDate={(d) => setAnchorDate(d)}
      />

      <div className="mb-3">
        <div className="flex items-center justify-between rounded px-2 py-1 text-sm font-medium text-foreground hover:bg-accent">
          <button
            type="button"
            onClick={() => setShowMyCal((v) => !v)}
            className="flex flex-1 items-center justify-between text-left"
          >
            <span>Lịch của tôi</span>
            {showMyCal ? (
              <ChevronUp className="mr-1 h-4 w-4 text-muted-foreground" />
            ) : (
              <ChevronDown className="mr-1 h-4 w-4 text-muted-foreground" />
            )}
          </button>
          <button
            type="button"
            onClick={onAddCalendar}
            className="rounded p-0.5 text-muted-foreground hover:bg-secondary hover:text-foreground"
            title="Thêm lịch mới"
          >
            <Plus className="h-4 w-4" />
          </button>
        </div>
        {showMyCal && (
          <ul className="mt-1 space-y-0.5">{myCalendars.map(renderCalendarItem)}</ul>
        )}
      </div>

      <div>
        <div className="flex items-center justify-between rounded px-2 py-1 text-sm font-medium text-foreground hover:bg-accent">
          <button
            type="button"
            onClick={() => setShowOtherCal((v) => !v)}
            className="flex flex-1 items-center justify-between text-left"
          >
            <span>Lịch khác</span>
            {showOtherCal ? (
              <ChevronUp className="mr-1 h-4 w-4 text-muted-foreground" />
            ) : (
              <ChevronDown className="mr-1 h-4 w-4 text-muted-foreground" />
            )}
          </button>
          <button
            type="button"
            onClick={onImportIcs}
            className="rounded p-0.5 text-muted-foreground hover:bg-secondary hover:text-foreground"
            title="Nhập lịch từ tệp .ics"
          >
            <Plus className="h-4 w-4" />
          </button>
        </div>
        {showOtherCal && (
          <ul className="mt-1 space-y-0.5">
            {otherCalendars.length === 0 ? (
              <li className="px-2 py-1 text-xs text-muted-foreground">
                Chưa có lịch đã nhập
              </li>
            ) : (
              otherCalendars.map(renderCalendarItem)
            )}
          </ul>
        )}
      </div>
    </aside>
  );
}
