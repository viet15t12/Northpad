import { useState } from "react";
import { Clock, Search, X } from "lucide-react";
import { calendarApi } from "../api";
import { useCalendarStore } from "../store/useCalendarStore";
import type { FreeSlot } from "../types";
import { parseLocalIso, toDateStr } from "../utils/dateUtils";

interface FindFreeTimeModalProps {
  onClose: () => void;
  onPickSlot: (start: Date, end: Date) => void;
}

export function FindFreeTimeModal({
  onClose,
  onPickSlot,
}: FindFreeTimeModalProps) {
  const calendars = useCalendarStore((s) => s.calendars);
  const settings = useCalendarStore((s) => s.settings);

  const [fromDate, setFromDate] = useState(() => toDateStr(new Date()));
  const [toDate, setToDate] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() + 7);
    return toDateStr(d);
  });
  const [durationMin, setDurationMin] = useState(60);
  const [workStart, setWorkStart] = useState(settings.workStart);
  const [workEnd, setWorkEnd] = useState(settings.workEnd);
  const [slots, setSlots] = useState<FreeSlot[]>([]);
  const [searched, setSearched] = useState(false);

  const handleFind = async () => {
    const visibleIds = calendars.filter((c) => c.visible).map((c) => c.id);
    const res = await calendarApi.findFreeSlots({
      fromDate,
      toDate,
      durationMin,
      workStart,
      workEnd,
      tzid: settings.primaryTz,
      calendarIds: visibleIds,
    });
    setSlots(res);
    setSearched(true);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4">
      <div className="flex max-h-[85vh] w-full max-w-lg flex-col overflow-hidden rounded-xl border border-border bg-card shadow-2xl">
        <div className="flex items-center justify-between border-b border-border px-5 py-3.5">
          <h2 className="text-base font-semibold text-foreground">
            Tìm khung giờ rảnh
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="rounded-full p-1 text-muted-foreground hover:bg-accent"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-3 border-b border-border p-5 text-xs">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-muted-foreground">Từ ngày</label>
              <input
                type="date"
                value={fromDate}
                onChange={(e) => setFromDate(e.target.value)}
                className="w-full rounded border border-input bg-background px-2 py-1"
              />
            </div>
            <div>
              <label className="mb-1 block text-muted-foreground">Đến ngày</label>
              <input
                type="date"
                value={toDate}
                onChange={(e) => setToDate(e.target.value)}
                className="w-full rounded border border-input bg-background px-2 py-1"
              />
            </div>
            <div>
              <label className="mb-1 block text-muted-foreground">
                Thời lượng cần (phút)
              </label>
              <select
                value={durationMin}
                onChange={(e) => setDurationMin(Number(e.target.value))}
                className="w-full rounded border border-input bg-background px-2 py-1"
              >
                <option value={30}>30 phút</option>
                <option value={45}>45 phút</option>
                <option value={60}>1 giờ</option>
                <option value={90}>1 giờ 30 phút</option>
                <option value={120}>2 giờ</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-muted-foreground">
                Khung giờ làm việc
              </label>
              <div className="flex items-center gap-1">
                <input
                  type="time"
                  value={workStart}
                  onChange={(e) => setWorkStart(e.target.value)}
                  className="w-full rounded border border-input bg-background px-1.5 py-1"
                />
                <span>–</span>
                <input
                  type="time"
                  value={workEnd}
                  onChange={(e) => setWorkEnd(e.target.value)}
                  className="w-full rounded border border-input bg-background px-1.5 py-1"
                />
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={() => void handleFind()}
            className="flex items-center gap-1.5 rounded-md bg-[#1a73e8] px-4 py-1.5 font-medium text-white hover:bg-[#1557b0]"
          >
            <Search className="h-3.5 w-3.5" />
            Tìm giờ rảnh
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4 text-xs">
          {!searched ? (
            <div className="py-6 text-center text-muted-foreground">
              Chọn khoảng ngày và bấm "Tìm giờ rảnh".
            </div>
          ) : slots.length === 0 ? (
            <div className="py-6 text-center text-muted-foreground">
              Không tìm thấy khung giờ rảnh phù hợp.
            </div>
          ) : (
            <div className="divide-y divide-border rounded-lg border border-border">
              {slots.slice(0, 40).map((slot, idx) => (
                <button
                  key={idx}
                  type="button"
                  onClick={() => {
                    const s = parseLocalIso(slot.startLocal);
                    const e = new Date(s.getTime() + durationMin * 60_000);
                    onPickSlot(s, e);
                    onClose();
                  }}
                  className="flex w-full items-center justify-between px-3 py-2 text-left hover:bg-accent"
                >
                  <div className="flex items-center gap-2">
                    <Clock className="h-3.5 w-3.5 text-blue-500" />
                    <span className="font-medium text-foreground">
                      {slot.startLocal.replace("T", " ")} →{" "}
                      {slot.endLocal.slice(11, 16)}
                    </span>
                  </div>
                  <span className="text-muted-foreground">
                    Trống {slot.durationMin} phút
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
