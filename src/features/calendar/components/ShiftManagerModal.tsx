import { useEffect, useState } from "react";
import { save } from "@tauri-apps/plugin-dialog";
import { Download, Plus, Trash2, X } from "lucide-react";
import { calendarApi } from "../api";
import { useCalendarStore } from "../store/useCalendarStore";
import {
  CALENDAR_COLORS,
  type ShiftStatsReport,
  type ShiftTemplate,
} from "../types";
import { toDateStr } from "../utils/dateUtils";

interface ShiftManagerModalProps {
  onClose: () => void;
}

export function ShiftManagerModal({ onClose }: ShiftManagerModalProps) {
  const calendars = useCalendarStore((s) => s.calendars);
  const bootstrap = useCalendarStore((s) => s.bootstrap);
  const refreshRange = useCalendarStore((s) => s.refreshRange);
  const showToast = useCalendarStore((s) => s.showToast);

  const shiftCals = calendars.filter((c) => c.type === "shift");
  const [calendarId, setCalendarId] = useState<number>(
    shiftCals[0]?.id ?? calendars[0]?.id ?? 1,
  );
  const [tab, setTab] = useState<"templates" | "cycle" | "stats">("templates");
  const [templates, setTemplates] = useState<ShiftTemplate[]>([]);

  // New template form
  const [tplName, setTplName] = useState("");
  const [tplStart, setTplStart] = useState("07:00");
  const [tplEnd, setTplEnd] = useState("15:00");
  const [tplColor, setTplColor] = useState(CALENDAR_COLORS[5].hex);
  const [tplReminder, setTplReminder] = useState(60);

  // Cycle generator
  const [cycle, setCycle] = useState<(number | null)[]>([]);
  const [startDate, setStartDate] = useState(() => toDateStr(new Date()));
  const [endDate, setEndDate] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() + 28);
    return toDateStr(d);
  });

  // Stats
  const [stats, setStats] = useState<ShiftStatsReport | null>(null);

  const loadTemplates = async (cid: number) => {
    const rows = await calendarApi.listShiftTemplates(cid);
    setTemplates(rows);
  };

  useEffect(() => {
    void loadTemplates(calendarId);
  }, [calendarId]);

  const loadStats = async () => {
    const s = Math.floor(new Date(`${startDate}T00:00:00`).getTime() / 1000);
    const e = Math.floor(new Date(`${endDate}T23:59:59`).getTime() / 1000);
    const rep = await calendarApi.shiftStats(calendarId, s, e);
    setStats(rep);
  };

  useEffect(() => {
    if (tab === "stats") {
      void loadStats();
    }
  }, [tab, calendarId, startDate, endDate]);

  const ensureShiftCalendar = async () => {
    const created = await calendarApi.upsertCalendar({
      name: "Ca làm việc",
      type: "shift",
      color: "#f4511e",
      defaultReminderMin: 60,
    });
    await bootstrap();
    setCalendarId(created.id);
    showToast("Đã tạo lịch Ca làm việc");
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4">
      <div className="flex max-h-[88vh] w-full max-w-2xl flex-col overflow-hidden rounded-xl border border-border bg-card shadow-2xl">
        <div className="flex items-center justify-between border-b border-border px-5 py-3.5">
          <h2 className="text-base font-semibold text-foreground">
            Quản lý Ca làm việc (Cá nhân)
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="rounded-full p-1 text-muted-foreground hover:bg-accent"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex items-center justify-between border-b border-border bg-muted/20 px-5 py-2.5 text-xs">
          <div className="flex items-center gap-2">
            <span className="text-muted-foreground">Lịch áp dụng:</span>
            <select
              value={calendarId}
              onChange={(e) => setCalendarId(Number(e.target.value))}
              className="rounded border border-input bg-background px-2 py-1"
            >
              {calendars.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
            {shiftCals.length === 0 && (
              <button
                type="button"
                onClick={() => void ensureShiftCalendar()}
                className="text-blue-500 hover:underline"
              >
                + Tạo lịch Ca làm riêng
              </button>
            )}
          </div>

          <div className="flex gap-1">
            {(
              [
                { id: "templates", label: "Mẫu ca" },
                { id: "cycle", label: "Xếp chu kỳ" },
                { id: "stats", label: "Thống kê giờ" },
              ] as const
            ).map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                className={`rounded-md px-2.5 py-1 font-medium ${
                  tab === t.id
                    ? "bg-[#1a73e8] text-white"
                    : "text-muted-foreground hover:bg-accent"
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto p-5 text-xs">
          {tab === "templates" && (
            <>
              <div className="grid grid-cols-2 gap-2 rounded-lg border border-border bg-muted/20 p-3 sm:grid-cols-6">
                <input
                  type="text"
                  placeholder="Tên ca (Sáng/Đêm...)"
                  value={tplName}
                  onChange={(e) => setTplName(e.target.value)}
                  className="col-span-2 rounded border border-input bg-background px-2 py-1"
                />
                <input
                  type="time"
                  value={tplStart}
                  onChange={(e) => setTplStart(e.target.value)}
                  className="rounded border border-input bg-background px-1.5 py-1"
                />
                <input
                  type="time"
                  value={tplEnd}
                  onChange={(e) => setTplEnd(e.target.value)}
                  title="Nếu nhỏ hơn giờ bắt đầu sẽ tính là ca qua đêm"
                  className="rounded border border-input bg-background px-1.5 py-1"
                />
                <input
                  type="color"
                  value={tplColor}
                  onChange={(e) => setTplColor(e.target.value)}
                  className="h-7 w-full cursor-pointer rounded border border-input bg-background"
                />
                <button
                  type="button"
                  onClick={async () => {
                    if (!tplName.trim()) return;
                    await calendarApi.upsertShiftTemplate({
                      calendarId,
                      name: tplName.trim(),
                      startTime: tplStart,
                      endTime: tplEnd,
                      color: tplColor,
                      reminderMin: tplReminder,
                    });
                    setTplName("");
                    await loadTemplates(calendarId);
                  }}
                  className="flex items-center justify-center gap-1 rounded bg-[#1a73e8] px-2 py-1 font-medium text-white hover:bg-[#1557b0]"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Thêm
                </button>
                <div className="col-span-full flex items-center gap-2 text-[11px] text-muted-foreground">
                  <span>Nhắc trước (phút):</span>
                  <input
                    type="number"
                    min={0}
                    value={tplReminder}
                    onChange={(e) => setTplReminder(Number(e.target.value) || 0)}
                    className="w-20 rounded border border-input bg-background px-1.5 py-0.5 text-foreground"
                  />
                  <span>(Hỗ trợ ca qua đêm, ví dụ 22:00 → 06:00)</span>
                </div>
              </div>

              <div className="divide-y divide-border rounded-lg border border-border">
                {templates.length === 0 ? (
                  <div className="p-4 text-center text-muted-foreground">
                    Chưa có mẫu ca nào.
                  </div>
                ) : (
                  templates.map((t) => (
                    <div
                      key={t.id}
                      className="flex items-center justify-between px-3 py-2"
                    >
                      <div className="flex items-center gap-2.5">
                        <span
                          className="h-3.5 w-3.5 rounded-full"
                          style={{ backgroundColor: t.color || "#f4511e" }}
                        />
                        <span className="font-medium text-foreground">
                          {t.name}
                        </span>
                        <span className="text-muted-foreground">
                          {t.startTime} – {t.endTime}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={async () => {
                          await calendarApi.deleteShiftTemplate(t.id);
                          await loadTemplates(calendarId);
                        }}
                        className="rounded p-1 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))
                )}
              </div>
            </>
          )}

          {tab === "cycle" && (
            <div className="space-y-4">
              <div>
                <div className="mb-1.5 font-medium text-muted-foreground">
                  Bấm để thêm ngày vào chu kỳ lặp:
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {templates.map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setCycle((prev) => [...prev, t.id])}
                      style={{ backgroundColor: t.color || "#f4511e" }}
                      className="rounded-full px-3 py-1 text-xs font-medium text-white hover:brightness-95"
                    >
                      + {t.name}
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={() => setCycle((prev) => [...prev, null])}
                    className="rounded-full border border-border bg-secondary px-3 py-1 text-xs font-medium text-secondary-foreground hover:bg-accent"
                  >
                    + Ngày nghỉ
                  </button>
                </div>
              </div>

              <div className="rounded-lg border border-border bg-muted/20 p-3">
                <div className="mb-2 flex items-center justify-between">
                  <span className="font-medium">
                    Chu kỳ hiện tại ({cycle.length} ngày)
                  </span>
                  {cycle.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setCycle([])}
                      className="text-destructive hover:underline"
                    >
                      Xoá chu kỳ
                    </button>
                  )}
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {cycle.map((cid, idx) => {
                    const tpl = templates.find((t) => t.id === cid);
                    return (
                      <button
                        key={idx}
                        type="button"
                        onClick={() =>
                          setCycle((prev) => prev.filter((_, i) => i !== idx))
                        }
                        title="Bấm để gỡ khỏi chu kỳ"
                        className="rounded border border-border bg-background px-2 py-1 text-[11px]"
                      >
                        N{idx + 1}: {tpl ? tpl.name : "Nghỉ"} ×
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <div>
                  <label className="mb-1 block text-muted-foreground">
                    Từ ngày
                  </label>
                  <input
                    type="date"
                    value={startDate}
                    onChange={(e) => setStartDate(e.target.value)}
                    className="rounded border border-input bg-background px-2 py-1"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-muted-foreground">
                    Đến ngày
                  </label>
                  <input
                    type="date"
                    value={endDate}
                    onChange={(e) => setEndDate(e.target.value)}
                    className="rounded border border-input bg-background px-2 py-1"
                  />
                </div>
                <button
                  type="button"
                  disabled={cycle.length === 0}
                  onClick={async () => {
                    const n = await calendarApi.generateShifts({
                      calendarId,
                      name: `Chu kỳ ${cycle.length} ngày`,
                      cycle,
                      startDate,
                      endDate,
                    });
                    await refreshRange();
                    showToast(`Đã sinh ${n} ca làm việc vào lịch`);
                  }}
                  className="mt-4 rounded-md bg-[#1a73e8] px-4 py-1.5 font-medium text-white hover:bg-[#1557b0] disabled:opacity-50"
                >
                  Sinh ca vào lịch
                </button>
              </div>
            </div>
          )}

          {tab === "stats" && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <input
                    type="date"
                    value={startDate}
                    onChange={(e) => setStartDate(e.target.value)}
                    className="rounded border border-input bg-background px-2 py-1"
                  />
                  <span>→</span>
                  <input
                    type="date"
                    value={endDate}
                    onChange={(e) => setEndDate(e.target.value)}
                    className="rounded border border-input bg-background px-2 py-1"
                  />
                </div>
                <button
                  type="button"
                  onClick={async () => {
                    const p = await save({
                      defaultPath: `thong-ke-ca-${startDate}.csv`,
                      filters: [{ name: "CSV", extensions: ["csv"] }],
                    });
                    if (!p) return;
                    const s = Math.floor(
                      new Date(`${startDate}T00:00:00`).getTime() / 1000,
                    );
                    const e = Math.floor(
                      new Date(`${endDate}T23:59:59`).getTime() / 1000,
                    );
                    await calendarApi.exportShiftStatsCsv(calendarId, s, e, p);
                    showToast("Đã xuất bảng thống kê ca ra CSV");
                  }}
                  className="flex items-center gap-1 rounded border border-border px-3 py-1 hover:bg-accent"
                >
                  <Download className="h-3.5 w-3.5" />
                  Xuất CSV
                </button>
              </div>

              {stats && (
                <>
                  <div className="grid grid-cols-3 gap-3">
                    <div className="rounded-lg border border-border bg-muted/20 p-3">
                      <div className="text-muted-foreground">Tổng số ca</div>
                      <div className="mt-1 text-xl font-semibold text-foreground">
                        {stats.totalShifts}
                      </div>
                    </div>
                    <div className="rounded-lg border border-border bg-muted/20 p-3">
                      <div className="text-muted-foreground">Tổng giờ làm</div>
                      <div className="mt-1 text-xl font-semibold text-foreground">
                        {stats.totalHours}h
                      </div>
                    </div>
                    <div className="rounded-lg border border-border bg-muted/20 p-3">
                      <div className="text-muted-foreground">Giờ làm đêm</div>
                      <div className="mt-1 text-xl font-semibold text-foreground">
                        {stats.nightHours}h
                      </div>
                    </div>
                  </div>

                  <div className="divide-y divide-border rounded-lg border border-border">
                    {stats.byType.map((row) => (
                      <div
                        key={row.name}
                        className="flex items-center justify-between px-3 py-2"
                      >
                        <span className="font-medium text-foreground">
                          {row.name}
                        </span>
                        <span className="text-muted-foreground">
                          {row.count} ca · {row.totalHours} giờ
                        </span>
                      </div>
                    ))}
                  </div>
                </>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
