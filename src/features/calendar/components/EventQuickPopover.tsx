import { useState } from "react";
import { X } from "lucide-react";
import { useCalendarStore } from "../store/useCalendarStore";
import type { UpsertEventInput } from "../types";
import { toDateStr, toLocalIso } from "../utils/dateUtils";
import type { QuickCreateSlot } from "../views/TimeGridView";

interface EventQuickPopoverProps {
  slot: QuickCreateSlot;
  onClose: () => void;
  onMoreOptions: (draft: UpsertEventInput) => void;
}

export function EventQuickPopover({
  slot,
  onClose,
  onMoreOptions,
}: EventQuickPopoverProps) {
  const calendars = useCalendarStore((s) => s.calendars);
  const settings = useCalendarStore((s) => s.settings);
  const saveEvent = useCalendarStore((s) => s.saveEvent);

  const writableCals = calendars.filter((c) => !c.readOnly);
  const defaultCal =
    writableCals.find((c) => c.visible) ?? writableCals[0] ?? calendars[0];
  const [title, setTitle] = useState("");
  const [allDay, setAllDay] = useState(slot.allDay);
  const [startDate, setStartDate] = useState(() => toDateStr(slot.start));
  const [endDate, setEndDate] = useState(() => toDateStr(slot.end));
  const [startTime, setStartTime] = useState(() =>
    toLocalIso(slot.start).slice(11, 16),
  );
  const [endTime, setEndTime] = useState(() =>
    toLocalIso(slot.end).slice(11, 16),
  );
  const [calendarId, setCalendarId] = useState<number>(defaultCal?.id ?? 1);
  const [saving, setSaving] = useState(false);

  const buildDraft = (): UpsertEventInput => {
    const cal = calendars.find((c) => c.id === calendarId) ?? defaultCal;
    const remMin = cal?.defaultReminderMin ?? settings.defaultReminderMin;
    if (allDay) {
      const sD = startDate;
      const eD = endDate > sD ? endDate : (() => {
        const d = new Date(`${sD}T00:00:00`);
        d.setDate(d.getDate() + 1);
        return toDateStr(d);
      })();
      return {
        calendarId,
        title: title.trim() || "(Không có tiêu đề)",
        allDay: true,
        startDate: sD,
        endDate: eD,
        tzid: settings.primaryTz,
        reminders: remMin >= 0 ? [{ minutesBefore: remMin }] : [],
      };
    }
    const sLocal = `${startDate}T${startTime}`;
    const eLocal = `${startDate}T${endTime}`;
    const sDt = new Date(`${sLocal}:00`);
    let eDt = new Date(`${eLocal}:00`);
    if (eDt.getTime() <= sDt.getTime()) {
      eDt = new Date(sDt.getTime() + settings.defaultDurationMin * 60_000);
    }
    return {
      calendarId,
      title: title.trim() || "(Không có tiêu đề)",
      allDay: false,
      tzid: settings.primaryTz,
      startUtc: Math.floor(sDt.getTime() / 1000),
      endUtc: Math.floor(eDt.getTime() / 1000),
      startLocal: toLocalIso(sDt),
      endLocal: toLocalIso(eDt),
      reminders: remMin >= 0 ? [{ minutesBefore: remMin }] : [],
    };
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    setSaving(true);
    try {
      await saveEvent(buildDraft(), "all", null);
      onClose();
    } finally {
      setSaving(false);
    }
  };

  const left = Math.min(window.innerWidth - 360, Math.max(16, slot.anchorX - 160));
  const top = Math.min(window.innerHeight - 320, Math.max(72, slot.anchorY - 20));

  return (
    <div className="fixed inset-0 z-50" onClick={onClose}>
      <form
        onSubmit={(e) => void handleSave(e)}
        onClick={(e) => e.stopPropagation()}
        style={{ left, top }}
        className="fixed w-[340px] rounded-xl border border-border bg-popover p-4 text-popover-foreground shadow-2xl"
      >
        <div className="mb-3 flex items-center justify-between">
          <span className="text-xs font-medium text-muted-foreground">
            Tạo nhanh sự kiện
          </span>
          <button
            type="button"
            onClick={onClose}
            className="rounded-full p-1 text-muted-foreground hover:bg-accent"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <input
          type="text"
          autoFocus
          required
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="Thêm tiêu đề..."
          className="mb-3 w-full border-b border-border bg-transparent pb-1.5 text-base font-medium text-foreground outline-none focus:border-[#1a73e8]"
        />

        <div className="space-y-2.5 text-xs">
          <div className="flex items-center gap-2">
            <input
              type="date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              className="rounded border border-input bg-background px-2 py-1 text-foreground"
            />
            {allDay ? (
              <>
                <span className="text-muted-foreground">đến</span>
                <input
                  type="date"
                  value={endDate}
                  onChange={(e) => setEndDate(e.target.value)}
                  className="rounded border border-input bg-background px-2 py-1 text-foreground"
                />
              </>
            ) : (
              <>
                <input
                  type="time"
                  value={startTime}
                  onChange={(e) => setStartTime(e.target.value)}
                  className="rounded border border-input bg-background px-1.5 py-1 text-foreground"
                />
                <span className="text-muted-foreground">–</span>
                <input
                  type="time"
                  value={endTime}
                  onChange={(e) => setEndTime(e.target.value)}
                  className="rounded border border-input bg-background px-1.5 py-1 text-foreground"
                />
              </>
            )}
          </div>

          <label className="flex items-center gap-2 text-foreground">
            <input
              type="checkbox"
              checked={allDay}
              onChange={(e) => setAllDay(e.target.checked)}
              className="accent-[#1a73e8]"
            />
            <span>Cả ngày</span>
          </label>

          <div className="flex items-center gap-2">
            <span className="text-muted-foreground">Lịch:</span>
            <select
              value={calendarId}
              onChange={(e) => setCalendarId(Number(e.target.value))}
              className="flex-1 rounded border border-input bg-background px-2 py-1 text-foreground"
            >
              {(writableCals.length > 0 ? writableCals : calendars).map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="mt-4 flex items-center justify-between">
          <button
            type="button"
            onClick={() => onMoreOptions(buildDraft())}
            className="rounded-md px-2.5 py-1.5 text-xs font-medium text-muted-foreground hover:bg-accent hover:text-foreground"
          >
            Tuỳ chọn khác
          </button>
          <button
            type="submit"
            disabled={saving || !title.trim()}
            className="rounded-md bg-[#1a73e8] px-4 py-1.5 text-xs font-medium text-white hover:bg-[#1557b0] disabled:opacity-50"
          >
            {saving ? "Đang lưu…" : "Lưu"}
          </button>
        </div>
      </form>
    </div>
  );
}
