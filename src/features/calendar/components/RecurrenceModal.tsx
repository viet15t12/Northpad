import { useState } from "react";
import { X } from "lucide-react";

interface RecurrenceModalProps {
  initialRrule: string | null;
  anchorDate: Date;
  onClose: () => void;
  onApply: (rrule: string) => void;
}

const WEEKDAYS = [
  { code: "MO", label: "T2" },
  { code: "TU", label: "T3" },
  { code: "WE", label: "T4" },
  { code: "TH", label: "T5" },
  { code: "FR", label: "T6" },
  { code: "SA", label: "T7" },
  { code: "SU", label: "CN" },
];

const JS_DAY_TO_CODE = ["SU", "MO", "TU", "WE", "TH", "FR", "SA"];

export function RecurrenceModal({
  initialRrule,
  anchorDate,
  onClose,
  onApply,
}: RecurrenceModalProps) {
  const [freq, setFreq] = useState<"DAILY" | "WEEKLY" | "MONTHLY" | "YEARLY">(
    () => {
      if (initialRrule?.includes("FREQ=DAILY")) return "DAILY";
      if (initialRrule?.includes("FREQ=MONTHLY")) return "MONTHLY";
      if (initialRrule?.includes("FREQ=YEARLY")) return "YEARLY";
      return "WEEKLY";
    },
  );
  const [interval, setInterval] = useState<number>(() => {
    const m = initialRrule?.match(/INTERVAL=(\d+)/);
    return m ? Math.max(1, Number(m[1])) : 1;
  });
  const [byday, setByday] = useState<string[]>(() => {
    const m = initialRrule?.match(/BYDAY=([A-Z0-9,-]+)/);
    if (m) return m[1].split(",").map((s) => s.slice(-2));
    return [JS_DAY_TO_CODE[anchorDate.getDay()]];
  });
  const [monthMode, setMonthMode] = useState<"day" | "nth">("day");
  const [endMode, setEndMode] = useState<"never" | "until" | "count">(() => {
    if (initialRrule?.includes("UNTIL=")) return "until";
    if (initialRrule?.includes("COUNT=")) return "count";
    return "never";
  });
  const [untilDate, setUntilDate] = useState(() => {
    const d = new Date(anchorDate);
    d.setMonth(d.getMonth() + 3);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  });
  const [count, setCount] = useState(10);

  const nthInMonth = Math.ceil(anchorDate.getDate() / 7);
  const anchorCode = JS_DAY_TO_CODE[anchorDate.getDay()];

  const toggleDay = (code: string) => {
    setByday((prev) =>
      prev.includes(code)
        ? prev.length > 1
          ? prev.filter((c) => c !== code)
          : prev
        : [...prev, code],
    );
  };

  const buildRule = (): string => {
    const parts = [`FREQ=${freq}`];
    if (interval > 1) parts.push(`INTERVAL=${interval}`);
    if (freq === "WEEKLY" && byday.length > 0) {
      parts.push(`BYDAY=${byday.join(",")}`);
    }
    if (freq === "MONTHLY") {
      if (monthMode === "nth") {
        parts.push(`BYDAY=${nthInMonth}${anchorCode}`);
      } else {
        parts.push(`BYMONTHDAY=${anchorDate.getDate()}`);
      }
    }
    if (endMode === "count" && count > 0) {
      parts.push(`COUNT=${count}`);
    } else if (endMode === "until" && untilDate) {
      parts.push(`UNTIL=${untilDate.replaceAll("-", "")}T235959`);
    }
    return parts.join(";");
  };

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/45 p-4">
      <div className="w-full max-w-md rounded-xl border border-border bg-card p-5 shadow-xl">
        <div className="mb-4 flex items-center justify-between">
          <h3 className="text-base font-semibold text-foreground">
            Lặp lại tùy chỉnh
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="rounded-full p-1 text-muted-foreground hover:bg-accent"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-4 text-sm">
          <div className="flex items-center gap-2">
            <span className="text-muted-foreground">Lặp mỗi</span>
            <input
              type="number"
              min={1}
              max={99}
              value={interval}
              onChange={(e) => setInterval(Math.max(1, Number(e.target.value) || 1))}
              className="w-16 rounded-md border border-input bg-background px-2 py-1 text-center"
            />
            <select
              value={freq}
              onChange={(e) =>
                setFreq(e.target.value as "DAILY" | "WEEKLY" | "MONTHLY" | "YEARLY")
              }
              className="rounded-md border border-input bg-background px-2.5 py-1"
            >
              <option value="DAILY">ngày</option>
              <option value="WEEKLY">tuần</option>
              <option value="MONTHLY">tháng</option>
              <option value="YEARLY">năm</option>
            </select>
          </div>

          {freq === "WEEKLY" && (
            <div>
              <div className="mb-1.5 text-xs text-muted-foreground">
                Lặp vào các ngày
              </div>
              <div className="flex gap-1.5">
                {WEEKDAYS.map((w) => {
                  const active = byday.includes(w.code);
                  return (
                    <button
                      key={w.code}
                      type="button"
                      onClick={() => toggleDay(w.code)}
                      className={`h-8 w-8 rounded-full text-xs font-medium transition ${
                        active
                          ? "bg-[#1a73e8] text-white"
                          : "border border-border bg-background text-foreground hover:bg-accent"
                      }`}
                    >
                      {w.label}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {freq === "MONTHLY" && (
            <div className="space-y-2">
              <label className="flex items-center gap-2">
                <input
                  type="radio"
                  checked={monthMode === "day"}
                  onChange={() => setMonthMode("day")}
                  className="accent-[#1a73e8]"
                />
                <span>Hằng tháng vào ngày {anchorDate.getDate()}</span>
              </label>
              <label className="flex items-center gap-2">
                <input
                  type="radio"
                  checked={monthMode === "nth"}
                  onChange={() => setMonthMode("nth")}
                  className="accent-[#1a73e8]"
                />
                <span>
                  Hằng tháng vào tuần thứ {nthInMonth} ({anchorCode})
                </span>
              </label>
            </div>
          )}

          <div className="space-y-2 border-t border-border pt-3">
            <div className="text-xs font-medium text-muted-foreground">
              Kết thúc
            </div>
            <label className="flex items-center gap-2">
              <input
                type="radio"
                checked={endMode === "never"}
                onChange={() => setEndMode("never")}
                className="accent-[#1a73e8]"
              />
              <span>Không bao giờ</span>
            </label>
            <label className="flex items-center gap-2">
              <input
                type="radio"
                checked={endMode === "until"}
                onChange={() => setEndMode("until")}
                className="accent-[#1a73e8]"
              />
              <span>Vào ngày</span>
              <input
                type="date"
                value={untilDate}
                disabled={endMode !== "until"}
                onChange={(e) => setUntilDate(e.target.value)}
                className="rounded border border-input bg-background px-2 py-0.5 text-xs disabled:opacity-40"
              />
            </label>
            <label className="flex items-center gap-2">
              <input
                type="radio"
                checked={endMode === "count"}
                onChange={() => setEndMode("count")}
                className="accent-[#1a73e8]"
              />
              <span>Sau</span>
              <input
                type="number"
                min={1}
                max={999}
                value={count}
                disabled={endMode !== "count"}
                onChange={(e) => setCount(Math.max(1, Number(e.target.value) || 1))}
                className="w-16 rounded border border-input bg-background px-2 py-0.5 text-center text-xs disabled:opacity-40"
              />
              <span>lần</span>
            </label>
          </div>
        </div>

        <div className="mt-5 flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="rounded-md border border-border px-3.5 py-1.5 text-sm hover:bg-accent"
          >
            Huỷ
          </button>
          <button
            type="button"
            onClick={() => {
              onApply(buildRule());
              onClose();
            }}
            className="rounded-md bg-[#1a73e8] px-4 py-1.5 text-sm font-medium text-white hover:bg-[#1557b0]"
          >
            Xong
          </button>
        </div>
      </div>
    </div>
  );
}
