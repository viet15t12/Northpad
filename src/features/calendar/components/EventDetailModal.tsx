import { useState } from "react";
import { Bell, Plus, Repeat, Trash2, X } from "lucide-react";
import { useCalendarStore } from "../store/useCalendarStore";
import {
  CALENDAR_COLORS,
  type ReminderInput,
  type UpsertEventInput,
} from "../types";
import { parseDateStr, toDateStr, toLocalIso } from "../utils/dateUtils";
import { RecurrenceModal } from "./RecurrenceModal";

interface EventDetailModalProps {
  initial: UpsertEventInput;
  isEditing: boolean;
  onClose: () => void;
  onSubmit: (input: UpsertEventInput) => Promise<void>;
}

const JS_DAY_TO_CODE = ["SU", "MO", "TU", "WE", "TH", "FR", "SA"];

export function EventDetailModal({
  initial,
  isEditing,
  onClose,
  onSubmit,
}: EventDetailModalProps) {
  const calendars = useCalendarStore((s) => s.calendars);
  const settings = useCalendarStore((s) => s.settings);

  const [title, setTitle] = useState(initial.title || "");
  const [calendarId, setCalendarId] = useState(
    initial.calendarId || calendars[0]?.id || 1,
  );
  const [allDay, setAllDay] = useState(initial.allDay);
  const [startDate, setStartDate] = useState(
    initial.startDate ??
      initial.startLocal?.slice(0, 10) ??
      toDateStr(new Date()),
  );
  const [endDate, setEndDate] = useState(() => {
    if (initial.endDate) return initial.endDate;
    if (initial.endLocal) return initial.endLocal.slice(0, 10);
    const d = parseDateStr(
      initial.startDate ?? initial.startLocal?.slice(0, 10) ?? toDateStr(new Date()),
    );
    if (initial.allDay) d.setDate(d.getDate() + 1);
    return toDateStr(d);
  });
  const [startTime, setStartTime] = useState(
    initial.startLocal?.slice(11, 16) ?? "09:00",
  );
  const [endTime, setEndTime] = useState(
    initial.endLocal?.slice(11, 16) ?? "10:00",
  );
  const [tzid, setTzid] = useState(initial.tzid || settings.primaryTz);
  const [rrule, setRrule] = useState<string>(initial.rrule || "");
  const [customRecOpen, setCustomRecOpen] = useState(false);
  const [location, setLocation] = useState(initial.location || "");
  const [meetUrl, setMeetUrl] = useState(initial.meetUrl || "");
  const [description, setDescription] = useState(initial.description || "");
  const [busy, setBusy] = useState(initial.busy ?? true);
  const [visibility, setVisibility] = useState(initial.visibility || "default");
  const [color, setColor] = useState<string>(initial.color || "");
  const [reminders, setReminders] = useState<ReminderInput[]>(
    initial.reminders ?? [{ minutesBefore: settings.defaultReminderMin }],
  );
  const [saving, setSaving] = useState(false);

  const anchorDate = parseDateStr(startDate);
  const anchorCode = JS_DAY_TO_CODE[anchorDate.getDay()];

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    setSaving(true);
    try {
      let payload: UpsertEventInput;
      if (allDay) {
        const sD = startDate;
        const eD =
          endDate > sD
            ? endDate
            : (() => {
                const d = parseDateStr(sD);
                d.setDate(d.getDate() + 1);
                return toDateStr(d);
              })();
        payload = {
          ...initial,
          calendarId,
          title: title.trim(),
          allDay: true,
          tzid,
          startUtc: null,
          endUtc: null,
          startLocal: null,
          endLocal: null,
          startDate: sD,
          endDate: eD,
          rrule: rrule.trim() || null,
          location: location.trim() || null,
          meetUrl: meetUrl.trim() || null,
          description: description.trim() || null,
          busy,
          visibility,
          color: color || null,
          reminders,
        };
      } else {
        const sDt = new Date(`${startDate}T${startTime}:00`);
        let eDt = new Date(`${endDate}T${endTime}:00`);
        if (eDt.getTime() <= sDt.getTime()) {
          eDt = new Date(sDt.getTime() + settings.defaultDurationMin * 60_000);
        }
        payload = {
          ...initial,
          calendarId,
          title: title.trim(),
          allDay: false,
          tzid,
          startUtc: Math.floor(sDt.getTime() / 1000),
          endUtc: Math.floor(eDt.getTime() / 1000),
          startLocal: toLocalIso(sDt),
          endLocal: toLocalIso(eDt),
          startDate: null,
          endDate: null,
          rrule: rrule.trim() || null,
          location: location.trim() || null,
          meetUrl: meetUrl.trim() || null,
          description: description.trim() || null,
          busy,
          visibility,
          color: color || null,
          reminders,
        };
      }
      await onSubmit(payload);
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4">
      <form
        onSubmit={(e) => void handleSave(e)}
        className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-xl border border-border bg-card shadow-2xl"
      >
        <div className="flex items-center justify-between border-b border-border px-5 py-3.5">
          <h2 className="text-base font-semibold text-foreground">
            {isEditing ? "Chỉnh sửa sự kiện" : "Tạo sự kiện mới"}
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="rounded-full p-1 text-muted-foreground hover:bg-accent"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto p-5 text-sm">
          <input
            type="text"
            required
            autoFocus
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Thêm tiêu đề sự kiện"
            className="w-full border-b border-border bg-transparent pb-2 text-xl font-medium text-foreground outline-none focus:border-[#1a73e8]"
          />

          {/* Date & Time */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="flex items-center gap-2">
              <span className="w-16 text-xs text-muted-foreground">Bắt đầu</span>
              <input
                type="date"
                value={startDate}
                onChange={(e) => {
                  setStartDate(e.target.value);
                  if (endDate < e.target.value) setEndDate(e.target.value);
                }}
                className="rounded-md border border-input bg-background px-2 py-1 text-xs"
              />
              {!allDay && (
                <input
                  type="time"
                  value={startTime}
                  onChange={(e) => setStartTime(e.target.value)}
                  className="rounded-md border border-input bg-background px-2 py-1 text-xs"
                />
              )}
            </div>
            <div className="flex items-center gap-2">
              <span className="w-16 text-xs text-muted-foreground">Kết thúc</span>
              <input
                type="date"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                className="rounded-md border border-input bg-background px-2 py-1 text-xs"
              />
              {!allDay && (
                <input
                  type="time"
                  value={endTime}
                  onChange={(e) => setEndTime(e.target.value)}
                  className="rounded-md border border-input bg-background px-2 py-1 text-xs"
                />
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-4 text-xs">
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={allDay}
                onChange={(e) => setAllDay(e.target.checked)}
                className="accent-[#1a73e8]"
              />
              <span>Cả ngày</span>
            </label>

            <div className="flex items-center gap-1.5">
              <span className="text-muted-foreground">Múi giờ:</span>
              <select
                value={tzid}
                onChange={(e) => setTzid(e.target.value)}
                className="rounded border border-input bg-background px-2 py-1 text-xs"
              >
                <option value="Asia/Ho_Chi_Minh">Asia/Ho_Chi_Minh (GMT+7)</option>
                <option value="UTC">UTC (GMT+0)</option>
                <option value="Asia/Tokyo">Asia/Tokyo (GMT+9)</option>
                <option value="Asia/Singapore">Asia/Singapore (GMT+8)</option>
                <option value="Europe/London">Europe/London</option>
                <option value="America/New_York">America/New_York</option>
              </select>
            </div>
          </div>

          {/* Recurrence */}
          <div className="flex items-center gap-2">
            <Repeat className="h-4 w-4 shrink-0 text-muted-foreground" />
            <select
              value={
                [
                  "",
                  "FREQ=DAILY",
                  `FREQ=WEEKLY;BYDAY=${anchorCode}`,
                  "FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR",
                  `FREQ=MONTHLY;BYMONTHDAY=${anchorDate.getDate()}`,
                  "FREQ=YEARLY",
                ].includes(rrule)
                  ? rrule
                  : "__custom__"
              }
              onChange={(e) => {
                if (e.target.value === "__custom__") {
                  setCustomRecOpen(true);
                } else {
                  setRrule(e.target.value);
                }
              }}
              className="rounded-md border border-input bg-background px-2.5 py-1.5 text-xs"
            >
              <option value="">Không lặp lại</option>
              <option value="FREQ=DAILY">Hằng ngày</option>
              <option value={`FREQ=WEEKLY;BYDAY=${anchorCode}`}>
                Hằng tuần ({anchorCode})
              </option>
              <option value="FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR">
                Mọi ngày trong tuần (T2–T6)
              </option>
              <option value={`FREQ=MONTHLY;BYMONTHDAY=${anchorDate.getDate()}`}>
                Hằng tháng vào ngày {anchorDate.getDate()}
              </option>
              <option value="FREQ=YEARLY">Hằng năm</option>
              <option value="__custom__">
                {rrule ? `Tuỳ chỉnh (${rrule})` : "Tuỳ chỉnh…"}
              </option>
            </select>
            {rrule && (
              <button
                type="button"
                onClick={() => setCustomRecOpen(true)}
                className="text-xs text-blue-500 hover:underline"
              >
                Chỉnh quy tắc
              </button>
            )}
          </div>

          {/* Location & Meet URL */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs text-muted-foreground">
                Địa điểm
              </label>
              <input
                type="text"
                value={location}
                onChange={(e) => setLocation(e.target.value)}
                placeholder="Phòng họp, địa chỉ..."
                className="w-full rounded-md border border-input bg-background px-3 py-1.5 text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs text-muted-foreground">
                Link cuộc họp
              </label>
              <input
                type="url"
                value={meetUrl}
                onChange={(e) => setMeetUrl(e.target.value)}
                placeholder="https://meet.google.com/..."
                className="w-full rounded-md border border-input bg-background px-3 py-1.5 text-xs"
              />
            </div>
          </div>

          {/* Reminders */}
          <div>
            <div className="mb-1.5 flex items-center justify-between">
              <span className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                <Bell className="h-3.5 w-3.5" />
                Nhắc nhở
              </span>
              <button
                type="button"
                onClick={() =>
                  setReminders((prev) => [...prev, { minutesBefore: 10 }])
                }
                className="flex items-center gap-1 text-xs text-blue-500 hover:underline"
              >
                <Plus className="h-3 w-3" />
                Thêm nhắc nhở
              </button>
            </div>
            <div className="space-y-1.5">
              {reminders.map((r, idx) => (
                <div key={idx} className="flex items-center gap-2 text-xs">
                  <select
                    value={r.minutesBefore}
                    onChange={(e) => {
                      const val = Number(e.target.value);
                      setReminders((prev) =>
                        prev.map((item, i) =>
                          i === idx ? { ...item, minutesBefore: val } : item,
                        ),
                      );
                    }}
                    className="rounded border border-input bg-background px-2 py-1"
                  >
                    <option value={0}>Đúng giờ</option>
                    <option value={5}>5 phút trước</option>
                    <option value={10}>10 phút trước</option>
                    <option value={15}>15 phút trước</option>
                    <option value={30}>30 phút trước</option>
                    <option value={60}>1 giờ trước</option>
                    <option value={1440}>1 ngày trước</option>
                    <option value={10080}>1 tuần trước</option>
                  </select>
                  <button
                    type="button"
                    onClick={() =>
                      setReminders((prev) => prev.filter((_, i) => i !== idx))
                    }
                    className="rounded p-1 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>
          </div>

          {/* Calendar, Color, Busy, Visibility */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs text-muted-foreground">
                Lịch
              </label>
              <select
                value={calendarId}
                onChange={(e) => setCalendarId(Number(e.target.value))}
                className="w-full rounded-md border border-input bg-background px-2 py-1.5 text-xs"
              >
                {calendars.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs text-muted-foreground">
                Trạng thái
              </label>
              <select
                value={busy ? "busy" : "free"}
                onChange={(e) => setBusy(e.target.value === "busy")}
                className="w-full rounded-md border border-input bg-background px-2 py-1.5 text-xs"
              >
                <option value="busy">Bận</option>
                <option value="free">Rảnh</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs text-muted-foreground">
                Hiển thị
              </label>
              <select
                value={visibility}
                onChange={(e) => setVisibility(e.target.value)}
                className="w-full rounded-md border border-input bg-background px-2 py-1.5 text-xs"
              >
                <option value="default">Mặc định</option>
                <option value="public">Công khai</option>
                <option value="private">Riêng tư</option>
              </select>
            </div>
          </div>

          <div>
            <label className="mb-1.5 block text-xs text-muted-foreground">
              Màu riêng (để trống = theo màu lịch)
            </label>
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => setColor("")}
                className={`rounded-full border px-2 py-0.5 text-[11px] ${
                  !color
                    ? "border-foreground font-semibold"
                    : "border-border text-muted-foreground"
                }`}
              >
                Theo lịch
              </button>
              {CALENDAR_COLORS.map((c) => (
                <button
                  key={c.hex}
                  type="button"
                  title={c.name}
                  onClick={() => setColor(c.hex)}
                  className={`h-5 w-5 rounded-full ${
                    color.toLowerCase() === c.hex.toLowerCase()
                      ? "ring-2 ring-foreground ring-offset-2 ring-offset-card"
                      : ""
                  }`}
                  style={{ backgroundColor: c.hex }}
                />
              ))}
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs text-muted-foreground">
              Mô tả
            </label>
            <textarea
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Ghi chú chi tiết về sự kiện..."
              className="w-full rounded-md border border-input bg-background px-3 py-2 text-xs"
            />
          </div>
        </div>

        <div className="flex justify-end gap-2 border-t border-border px-5 py-3">
          <button
            type="button"
            onClick={onClose}
            className="rounded-md border border-border px-3.5 py-1.5 text-sm hover:bg-accent"
          >
            Huỷ
          </button>
          <button
            type="submit"
            disabled={saving || !title.trim()}
            className="rounded-md bg-[#1a73e8] px-5 py-1.5 text-sm font-medium text-white hover:bg-[#1557b0] disabled:opacity-50"
          >
            {saving ? "Đang lưu…" : "Lưu"}
          </button>
        </div>
      </form>

      {customRecOpen && (
        <RecurrenceModal
          initialRrule={rrule || null}
          anchorDate={anchorDate}
          onClose={() => setCustomRecOpen(false)}
          onApply={(rule) => setRrule(rule)}
        />
      )}
    </div>
  );
}
