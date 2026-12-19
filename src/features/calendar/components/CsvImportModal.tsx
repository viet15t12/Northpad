import { useState } from "react";
import { open, save } from "@tauri-apps/plugin-dialog";
import { Download, FileSpreadsheet, X } from "lucide-react";
import { calendarApi } from "../api";
import { useCalendarStore } from "../store/useCalendarStore";
import type { CsvPreviewResponse } from "../types";

interface CsvImportModalProps {
  onClose: () => void;
}

export function CsvImportModal({ onClose }: CsvImportModalProps) {
  const calendars = useCalendarStore((s) => s.calendars);
  const refreshRange = useCalendarStore((s) => s.refreshRange);
  const showToast = useCalendarStore((s) => s.showToast);

  const writableCals = calendars.filter((c) => !c.readOnly);
  const [filePath, setFilePath] = useState<string | null>(null);
  const [preview, setPreview] = useState<CsvPreviewResponse | null>(null);
  const [calendarId, setCalendarId] = useState<number>(
    writableCals[0]?.id ?? calendars[0]?.id ?? 1,
  );
  const [colTitle, setColTitle] = useState(0);
  const [colStartDate, setColStartDate] = useState(1);
  const [colStartTime, setColStartTime] = useState<number | "">(2);
  const [colEndDate, setColEndDate] = useState<number | "">(3);
  const [colEndTime, setColEndTime] = useState<number | "">(4);
  const [colLocation, setColLocation] = useState<number | "">("");
  const [colDescription, setColDescription] = useState<number | "">("");
  const [error, setError] = useState<string | null>(null);

  const handlePick = async () => {
    setError(null);
    const chosen = await open({
      multiple: false,
      filters: [{ name: "CSV", extensions: ["csv"] }],
    });
    if (!chosen || typeof chosen !== "string") return;
    try {
      const res = await calendarApi.previewCsv(chosen);
      setFilePath(chosen);
      setPreview(res);
      // Auto-map common Google Calendar CSV column names
      const lower = res.headers.map((h) => h.toLowerCase());
      const find = (keys: string[]) =>
        lower.findIndex((h) => keys.some((k) => h.includes(k)));
      const ti = find(["subject", "title", "tiêu đề"]);
      const sd = find(["start date", "ngày bắt đầu"]);
      const st = find(["start time", "giờ bắt đầu"]);
      const ed = find(["end date", "ngày kết thúc"]);
      const et = find(["end time", "giờ kết thúc"]);
      const loc = find(["location", "địa điểm"]);
      const desc = find(["description", "mô tả"]);
      if (ti >= 0) setColTitle(ti);
      if (sd >= 0) setColStartDate(sd);
      setColStartTime(st >= 0 ? st : "");
      setColEndDate(ed >= 0 ? ed : "");
      setColEndTime(et >= 0 ? et : "");
      setColLocation(loc >= 0 ? loc : "");
      setColDescription(desc >= 0 ? desc : "");
    } catch (err) {
      setError(String(err));
    }
  };

  const handleExportCsv = async () => {
    const out = await save({
      defaultPath: "northpad-calendar.csv",
      filters: [{ name: "CSV", extensions: ["csv"] }],
    });
    if (!out) return;
    const visibleIds = calendars.filter((c) => c.visible).map((c) => c.id);
    await calendarApi.exportCsv(visibleIds, out);
    showToast("Đã xuất lịch ra tệp CSV");
  };

  const handleImport = async () => {
    if (!filePath) return;
    try {
      const n = await calendarApi.importCsv(filePath, calendarId, {
        title: colTitle,
        startDate: colStartDate,
        startTime: colStartTime === "" ? null : colStartTime,
        endDate: colEndDate === "" ? null : colEndDate,
        endTime: colEndTime === "" ? null : colEndTime,
        location: colLocation === "" ? null : colLocation,
        description: colDescription === "" ? null : colDescription,
      });
      await refreshRange();
      showToast(`Đã nhập ${n} sự kiện từ CSV`);
      onClose();
    } catch (err) {
      setError(String(err));
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4">
      <div className="flex max-h-[85vh] w-full max-w-xl flex-col overflow-hidden rounded-xl border border-border bg-card shadow-2xl">
        <div className="flex items-center justify-between border-b border-border px-5 py-3.5">
          <h2 className="text-base font-semibold text-foreground">
            Nhập / Xuất CSV
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="rounded-full p-1 text-muted-foreground hover:bg-accent"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto p-5 text-xs">
          {error && (
            <div className="rounded border border-destructive/40 bg-destructive/10 px-3 py-2 text-destructive">
              {error}
            </div>
          )}

          <div className="flex items-center justify-between rounded-lg border border-border bg-muted/20 p-3">
            <span>Xuất các lịch đang hiển thị ra chuẩn CSV Google Calendar:</span>
            <button
              type="button"
              onClick={() => void handleExportCsv()}
              className="flex items-center gap-1 rounded border border-border bg-background px-3 py-1.5 font-medium hover:bg-accent"
            >
              <Download className="h-3.5 w-3.5" />
              Xuất CSV
            </button>
          </div>

          {!preview ? (
            <div className="flex flex-col items-center justify-center gap-3 rounded-xl border-2 border-dashed border-border p-8 text-center">
              <FileSpreadsheet className="h-8 w-8 text-muted-foreground" />
              <p className="text-muted-foreground">
                Chọn tệp CSV để ánh xạ cột và nhập vào lịch
              </p>
              <button
                type="button"
                onClick={() => void handlePick()}
                className="rounded-md bg-[#1a73e8] px-4 py-1.5 font-medium text-white hover:bg-[#1557b0]"
              >
                Chọn tệp .csv
              </button>
            </div>
          ) : (
            <div className="space-y-3">
              <div className="text-muted-foreground">
                Tìm thấy <strong>{preview.totalRows}</strong> dòng dữ liệu. Ánh xạ cột:
              </div>
              <div className="grid grid-cols-2 gap-2">
                {[
                  { label: "Tiêu đề *", val: colTitle, set: (v: number) => setColTitle(v), req: true },
                  { label: "Ngày bắt đầu *", val: colStartDate, set: (v: number) => setColStartDate(v), req: true },
                ].map((f) => (
                  <div key={f.label}>
                    <label className="mb-1 block text-muted-foreground">{f.label}</label>
                    <select
                      value={f.val}
                      onChange={(e) => f.set(Number(e.target.value))}
                      className="w-full rounded border border-input bg-background px-2 py-1"
                    >
                      {preview.headers.map((h, i) => (
                        <option key={i} value={i}>
                          {h}
                        </option>
                      ))}
                    </select>
                  </div>
                ))}

                {[
                  { label: "Giờ bắt đầu", val: colStartTime, set: setColStartTime },
                  { label: "Ngày kết thúc", val: colEndDate, set: setColEndDate },
                  { label: "Giờ kết thúc", val: colEndTime, set: setColEndTime },
                  { label: "Địa điểm", val: colLocation, set: setColLocation },
                  { label: "Mô tả", val: colDescription, set: setColDescription },
                ].map((f) => (
                  <div key={f.label}>
                    <label className="mb-1 block text-muted-foreground">{f.label}</label>
                    <select
                      value={f.val}
                      onChange={(e) =>
                        f.set(e.target.value === "" ? "" : Number(e.target.value))
                      }
                      className="w-full rounded border border-input bg-background px-2 py-1"
                    >
                      <option value="">-- Không dùng --</option>
                      {preview.headers.map((h, i) => (
                        <option key={i} value={i}>
                          {h}
                        </option>
                      ))}
                    </select>
                  </div>
                ))}

                <div>
                  <label className="mb-1 block text-muted-foreground">
                    Lịch đích
                  </label>
                  <select
                    value={calendarId}
                    onChange={(e) => setCalendarId(Number(e.target.value))}
                    className="w-full rounded border border-input bg-background px-2 py-1"
                  >
                    {(writableCals.length > 0 ? writableCals : calendars).map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            </div>
          )}
        </div>

        <div className="flex justify-end gap-2 border-t border-border px-5 py-3">
          <button
            type="button"
            onClick={onClose}
            className="rounded-md border border-border px-4 py-1.5 text-sm hover:bg-accent"
          >
            Đóng
          </button>
          {preview && (
            <button
              type="button"
              onClick={() => void handleImport()}
              className="rounded-md bg-[#1a73e8] px-4 py-1.5 text-sm font-medium text-white hover:bg-[#1557b0]"
            >
              Nhập {preview.totalRows} dòng
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
