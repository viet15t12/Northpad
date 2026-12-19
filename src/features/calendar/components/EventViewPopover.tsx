import {
  Bell,
  Calendar,
  Clock,
  Copy,
  ExternalLink,
  MapPin,
  Pencil,
  Repeat,
  Trash2,
  Video,
  X,
} from "lucide-react";
import { useCalendarStore } from "../store/useCalendarStore";
import type { CalOccurrence } from "../types";
import { formatTimeShort } from "../utils/dateUtils";
import { getOccurrenceLocalTimes } from "../utils/overlapLayout";

interface EventViewPopoverProps {
  occ: CalOccurrence;
  anchorRect: DOMRect;
  onClose: () => void;
  onEdit: (occ: CalOccurrence) => void;
  onDelete: (occ: CalOccurrence) => void;
  onDuplicate: (occ: CalOccurrence) => void;
}

export function EventViewPopover({
  occ,
  anchorRect,
  onClose,
  onEdit,
  onDelete,
  onDuplicate,
}: EventViewPopoverProps) {
  const calendars = useCalendarStore((s) => s.calendars);
  const settings = useCalendarStore((s) => s.settings);

  const cal = calendars.find((c) => c.id === occ.calendarId);
  const color = occ.color || occ.calendarColor;
  const { start, end } = getOccurrenceLocalTimes(occ);

  const left = Math.min(
    window.innerWidth - 360,
    Math.max(16, anchorRect.right + 8 > window.innerWidth - 360 ? anchorRect.left - 352 : anchorRect.right + 8),
  );
  const top = Math.min(window.innerHeight - 300, Math.max(72, anchorRect.top));

  return (
    <div className="fixed inset-0 z-50" onClick={onClose}>
      <div
        onClick={(e) => e.stopPropagation()}
        style={{ left, top }}
        className="fixed w-[340px] rounded-xl border border-border bg-popover p-4 text-popover-foreground shadow-2xl"
      >
        <div className="mb-3 flex items-center justify-end gap-1">
          <button
            type="button"
            onClick={() => onEdit(occ)}
            className="rounded-full p-1.5 text-muted-foreground hover:bg-accent hover:text-foreground"
            title="Chỉnh sửa"
          >
            <Pencil className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => onDuplicate(occ)}
            className="rounded-full p-1.5 text-muted-foreground hover:bg-accent hover:text-foreground"
            title="Nhân bản"
          >
            <Copy className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => onDelete(occ)}
            className="rounded-full p-1.5 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
            title="Xoá (Delete)"
          >
            <Trash2 className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={onClose}
            className="rounded-full p-1.5 text-muted-foreground hover:bg-accent hover:text-foreground"
            title="Đóng (Esc)"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mb-3 flex items-start gap-3">
          <span
            className="mt-1 h-3.5 w-3.5 shrink-0 rounded-sm"
            style={{ backgroundColor: color }}
          />
          <div>
            <h3 className="text-base font-semibold leading-snug text-foreground">
              {occ.title}
            </h3>
            <div className="mt-1 flex items-center gap-1.5 text-xs text-muted-foreground">
              <Clock className="h-3.5 w-3.5 shrink-0" />
              {occ.allDay ? (
                <span>
                  Cả ngày ({occ.startDate}
                  {occ.endDate && occ.endDate !== occ.startDate ? ` → ${occ.endDate}` : ""})
                </span>
              ) : (
                <span>
                  {start.getDate()}/{start.getMonth() + 1}/{start.getFullYear()} ·{" "}
                  {formatTimeShort(start.getHours(), start.getMinutes(), settings.timeFormat)}{" "}
                  – {formatTimeShort(end.getHours(), end.getMinutes(), settings.timeFormat)}
                </span>
              )}
            </div>
          </div>
        </div>

        <div className="space-y-2 text-xs text-muted-foreground">
          {occ.isRecurring && (
            <div className="flex items-center gap-2">
              <Repeat className="h-3.5 w-3.5 shrink-0" />
              <span>Sự kiện lặp lại {occ.rrule ? `(${occ.rrule})` : ""}</span>
            </div>
          )}

          {occ.location && (
            <div className="flex items-center gap-2">
              <MapPin className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate text-foreground">{occ.location}</span>
            </div>
          )}

          {occ.meetUrl && (
            <div className="flex items-center gap-2">
              <Video className="h-3.5 w-3.5 shrink-0 text-blue-500" />
              <a
                href={occ.meetUrl}
                target="_blank"
                rel="noreferrer"
                className="flex items-center gap-1 truncate text-blue-500 hover:underline"
              >
                <span className="truncate">{occ.meetUrl}</span>
                <ExternalLink className="h-3 w-3 shrink-0" />
              </a>
            </div>
          )}

          {occ.reminders.length > 0 && (
            <div className="flex items-center gap-2">
              <Bell className="h-3.5 w-3.5 shrink-0" />
              <span>
                Nhắc trước{" "}
                {occ.reminders.map((r) => `${r.minutesBefore} phút`).join(", ")}
              </span>
            </div>
          )}

          {cal && (
            <div className="flex items-center gap-2">
              <Calendar className="h-3.5 w-3.5 shrink-0" />
              <span>{cal.name}</span>
            </div>
          )}

          {occ.description && (
            <div className="mt-2 whitespace-pre-wrap rounded-md bg-muted/50 p-2 text-foreground">
              {occ.description}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
