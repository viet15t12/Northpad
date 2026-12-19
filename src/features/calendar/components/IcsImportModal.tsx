import { useState } from "react";
import { open } from "@tauri-apps/plugin-dialog";
import { FileUp, X } from "lucide-react";
import { calendarApi } from "../api";
import { useCalendarStore } from "../store/useCalendarStore";
import {
  CALENDAR_COLORS,
  type DuplicatePolicy,
  type IcsImportReport,
  type IcsPreviewResponse,
} from "../types";

interface IcsImportModalProps {
  initialPreview?: IcsPreviewResponse | null;
  onClose: () => void;
}

export function IcsImportModal({
  initialPreview = null,
  onClose,
}: IcsImportModalProps) {
  const calendars = useCalendarStore((s) => s.calendars);
  const bootstrap = useCalendarStore((s) => s.bootstrap);
  const showToast = useCalendarStore((s) => s.showToast);

  const writableCals = calendars.filter((c) => !c.readOnly);
  const [preview, setPreview] = useState<IcsPreviewResponse | null>(
    initialPreview,
  );
  const [selected, setSelected] = useState<Set<number>>(
    () => new Set(initialPreview?.events.map((e) => e.index) ?? []),
  );
  // Default to creating a dedicated new calendar so users never accidentally mix into "Cá nhân" or "Ngày lễ"
  const [targetMode, setTargetMode] = useState<"new" | "existing">("new");
  const [calendarId, setCalendarId] = useState<number>(
    writableCals[0]?.id ?? calendars[0]?.id ?? 1,
  );
  const [newCalName, setNewCalName] = useState(
    initialPreview?.calendarName || "Lịch đã nhập",
  );
  const [newCalColor, setNewCalColor] = useState(CALENDAR_COLORS[0].hex);
  const [duplicatePolicy, setDuplicatePolicy] =
    useState<DuplicatePolicy>("skip");
  const [loading, setLoading] = useState(false);
  const [report, setReport] = useState<IcsImportReport | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handlePickFile = async () => {
    setError(null);
    const chosen = await open({
      multiple: false,
      filters: [{ name: "iCalendar", extensions: ["ics", "ical"] }],
    });
    if (!chosen || typeof chosen !== "string") return;
    setLoading(true);
    try {
      const res = await calendarApi.importPreview({ path: chosen });
      setPreview(res);
      setSelected(new Set(res.events.map((e) => e.index)));
      const fileBase = chosen
        .split(/[\\/]/)
        .pop()
        ?.replace(/\.(ics|ical)$/i, "");
      setNewCalName(res.calendarName || fileBase || "Lịch đã nhập");
    } catch (err) {
      setError(String(err));
    } finally {
      setLoading(false);
    }
  };

  const handleCommit = async () => {
    if (!preview) return;
    setLoading(true);
    setError(null);
    try {
      const res = await calendarApi.importCommit({
        sessionId: preview.sessionId,
        calendarId: targetMode === "existing" ? calendarId : null,
        newCalendarName: targetMode === "new" ? newCalName : null,
        newCalendarColor: targetMode === "new" ? newCalColor : null,
        duplicatePolicy,
        selectedIndices: Array.from(selected),
      });
      setReport(res);
      await bootstrap();
      showToast(
        `Đã nhập ${res.imported} sự kiện (ghi đè ${res.overwritten}, bỏ qua ${res.skipped})`,
      );
    } catch (err) {
      setError(String(err));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4">
      <div className="flex max-h-[85vh] w-full max-w-xl flex-col overflow-hidden rounded-xl border border-border bg-card shadow-2xl">
        <div className="flex items-center justify-between border-b border-border px-5 py-3.5">
          <h2 className="text-base font-semibold text-foreground">
            Nhập lịch từ tệp .ics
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
          {error && (
            <div className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive">
              {error}
            </div>
          )}

          {report ? (
            <div className="space-y-2 rounded-lg border border-border bg-muted/30 p-4 text-xs">
              <div className="text-sm font-semibold text-foreground">
                Hoàn tất nhập lịch
              </div>
              <div>• Đã nhập mới: <strong>{report.imported}</strong></div>
              <div>• Ghi đè: <strong>{report.overwritten}</strong></div>
              <div>• Bỏ qua trùng: <strong>{report.skipped}</strong></div>
              {report.errors.length > 0 && (
                <div className="mt-2 text-destructive">
                  Lỗi ({report.errors.length}): {report.errors.join("; ")}
                </div>
              )}
            </div>
          ) : !preview ? (
            <div className="flex flex-col items-center justify-center gap-3 rounded-xl border-2 border-dashed border-border p-10 text-center">
              <FileUp className="h-8 w-8 text-muted-foreground" />
              <p className="text-xs text-muted-foreground">
                Chọn tệp chuẩn iCalendar (.ics) từ máy tính (tối đa 10 MB)
              </p>
              <button
                type="button"
                disabled={loading}
                onClick={() => void handlePickFile()}
                className="rounded-md bg-[#1a73e8] px-4 py-2 text-xs font-medium text-white hover:bg-[#1557b0]"
              >
                {loading ? "Đang đọc tệp…" : "Chọn tệp .ics"}
              </button>
            </div>
          ) : (
            <>
              <div className="flex items-center justify-between text-xs text-muted-foreground">
                <span>
                  Tìm thấy <strong>{preview.totalEvents}</strong> sự kiện (đã chọn{" "}
                  <strong>{selected.size}</strong>)
                </span>
                <button
                  type="button"
                  onClick={() => {
                    if (selected.size === preview.events.length) {
                      setSelected(new Set());
                    } else {
                      setSelected(new Set(preview.events.map((e) => e.index)));
                    }
                  }}
                  className="text-blue-500 hover:underline"
                >
                  {selected.size === preview.events.length
                    ? "Bỏ chọn tất cả"
                    : "Chọn tất cả"}
                </button>
              </div>

              {preview.errors.length > 0 && (
                <div className="rounded-md bg-amber-500/10 px-3 py-2 text-xs text-amber-600 dark:text-amber-400">
                  Cảnh báo đọc tệp ({preview.errors.length}):{" "}
                  {preview.errors.slice(0, 3).join(" | ")}
                </div>
              )}

              <div className="max-h-48 divide-y divide-border overflow-y-auto rounded-lg border border-border">
                {preview.events.map((ev) => (
                  <label
                    key={ev.index}
                    className="flex cursor-pointer items-center gap-2.5 px-3 py-2 text-xs hover:bg-accent/50"
                  >
                    <input
                      type="checkbox"
                      checked={selected.has(ev.index)}
                      onChange={() => {
                        setSelected((prev) => {
                          const next = new Set(prev);
                          if (next.has(ev.index)) next.delete(ev.index);
                          else next.add(ev.index);
                          return next;
                        });
                      }}
                      className="accent-[#1a73e8]"
                    />
                    <span className="min-w-0 flex-1 truncate font-medium text-foreground">
                      {ev.title}
                    </span>
                    <span className="shrink-0 text-muted-foreground">
                      {ev.allDay
                        ? ev.startDate
                        : ev.startLocal?.replace("T", " ")}
                    </span>
                  </label>
                ))}
              </div>

              <div className="grid grid-cols-1 gap-3 text-xs sm:grid-cols-2">
                <div className="space-y-1.5">
                  <div className="font-medium text-muted-foreground">
                    Lịch đích
                  </div>
                  <label className="flex items-center gap-2 font-medium text-foreground">
                    <input
                      type="radio"
                      checked={targetMode === "new"}
                      onChange={() => setTargetMode("new")}
                      className="accent-[#1a73e8]"
                    />
                    <span>Tạo lịch mới (khuyên dùng)</span>
                  </label>
                  {targetMode === "new" && (
                    <div className="space-y-2 pl-5">
                      <input
                        type="text"
                        value={newCalName}
                        onChange={(e) => setNewCalName(e.target.value)}
                        placeholder="Tên lịch mới (VD: PTIT)"
                        className="w-full rounded border border-input bg-background px-2 py-1"
                      />
                      <div className="flex flex-wrap items-center gap-1.5">
                        {CALENDAR_COLORS.slice(0, 8).map((c) => (
                          <button
                            key={c.hex}
                            type="button"
                            title={c.name}
                            onClick={() => setNewCalColor(c.hex)}
                            className={`h-4 w-4 rounded-full ${
                              newCalColor === c.hex
                                ? "ring-2 ring-foreground ring-offset-1 ring-offset-card"
                                : ""
                            }`}
                            style={{ backgroundColor: c.hex }}
                          />
                        ))}
                      </div>
                    </div>
                  )}
                  <label className="flex items-center gap-2">
                    <input
                      type="radio"
                      checked={targetMode === "existing"}
                      onChange={() => setTargetMode("existing")}
                      className="accent-[#1a73e8]"
                    />
                    <span>Gộp vào lịch có sẵn</span>
                  </label>
                  {targetMode === "existing" && (
                    <div className="pl-5">
                      <select
                        value={calendarId}
                        onChange={(e) => setCalendarId(Number(e.target.value))}
                        className="w-full rounded border border-input bg-background px-2 py-1"
                      >
                        {writableCals.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                </div>

                <div className="space-y-1.5">
                  <div className="font-medium text-muted-foreground">
                    Xử lý sự kiện trùng UID
                  </div>
                  <select
                    value={duplicatePolicy}
                    onChange={(e) =>
                      setDuplicatePolicy(e.target.value as DuplicatePolicy)
                    }
                    className="w-full rounded border border-input bg-background px-2 py-1.5"
                  >
                    <option value="skip">Bỏ qua</option>
                    <option value="overwrite">Ghi đè</option>
                    <option value="keep_both">Giữ cả hai</option>
                  </select>
                </div>
              </div>
            </>
          )}
        </div>

        <div className="flex justify-end gap-2 border-t border-border px-5 py-3">
          <button
            type="button"
            onClick={onClose}
            className="rounded-md border border-border px-4 py-1.5 text-sm hover:bg-accent"
          >
            {report ? "Đóng" : "Huỷ"}
          </button>
          {preview && !report && (
            <button
              type="button"
              disabled={loading || selected.size === 0}
              onClick={() => void handleCommit()}
              className="rounded-md bg-[#1a73e8] px-4 py-1.5 text-sm font-medium text-white hover:bg-[#1557b0] disabled:opacity-50"
            >
              {loading ? "Đang nhập…" : `Nhập ${selected.size} sự kiện`}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
