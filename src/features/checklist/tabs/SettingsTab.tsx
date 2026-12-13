import { useEffect, useState } from "react";
import { Check } from "lucide-react";
import { Button } from "@/components/ui/button";
import { checklistApi } from "../api";
import { parseChecklistError, type ChecklistSettings } from "../types";

interface SettingsTabProps {
  onSettingsChanged: () => void;
}

const PRESETS: { label: string; value: number }[] = [
  { label: "5 việc", value: 5 },
  { label: "7 việc (mặc định)", value: 7 },
  { label: "Tắt giới hạn", value: 0 },
];

export function SettingsTab({ onSettingsChanged }: SettingsTabProps) {
  const [settings, setSettings] = useState<ChecklistSettings | null>(null);
  const [customVal, setCustomVal] = useState("");
  const [savedMsg, setSavedMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    void checklistApi.getSettings().then((s) => {
      setSettings(s);
      if (s.daily_limit > 0 && s.daily_limit !== 5 && s.daily_limit !== 7) {
        setCustomVal(String(s.daily_limit));
      }
    });
  }, []);

  const saveDailyLimit = async (limit: number) => {
    setSaving(true);
    setErrorMsg(null);
    setSavedMsg(null);
    try {
      const updated = await checklistApi.setSettings({ daily_limit: limit });
      setSettings(updated);
      setSavedMsg(
        limit === 0 ? "Đã tắt giới hạn số việc mỗi ngày." : `Đã đặt giới hạn ${limit} việc/ngày.`,
      );
      onSettingsChanged();
    } catch (err) {
      setErrorMsg(parseChecklistError(err).message);
    } finally {
      setSaving(false);
    }
  };

  if (!settings) {
    return <div className="py-12 text-center text-sm text-muted-foreground">Đang tải cài đặt…</div>;
  }

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-base font-semibold tracking-tight">Cài đặt Checklist</h2>
        <p className="text-xs text-muted-foreground">
          Giới hạn số việc mỗi ngày áp dụng riêng cho Hôm nay và Ngày mai (không áp dụng cho Kho
          chứa). Hạ giới hạn không xoá việc hiện có, chỉ chặn thêm mới.
        </p>
      </div>

      <section className="space-y-3 rounded-lg border bg-card p-4">
        <div className="flex items-center justify-between">
          <div>
            <div className="text-sm font-medium">Giới hạn số việc mỗi ngày</div>
            <div className="text-xs text-muted-foreground">
              Hiện tại:{" "}
              <strong>
                {settings.daily_limit === 0 ? "Không giới hạn" : `${settings.daily_limit} việc/ngày`}
              </strong>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {PRESETS.map((p) => {
            const active = settings.daily_limit === p.value;
            return (
              <Button
                key={p.value}
                type="button"
                size="sm"
                disabled={saving}
                variant={active ? "default" : "secondary"}
                onClick={() => {
                  setCustomVal("");
                  void saveDailyLimit(p.value);
                }}
              >
                {active && <Check className="mr-1 h-3.5 w-3.5" />}
                {p.label}
              </Button>
            );
          })}
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            const n = Number.parseInt(customVal, 10);
            if (Number.isNaN(n) || n < 1 || n > 30) {
              setErrorMsg("Vui lòng nhập số nguyên từ 1 đến 30.");
              return;
            }
            void saveDailyLimit(n);
          }}
          className="flex items-center gap-2 pt-1"
        >
          <label className="text-xs text-muted-foreground">Tuỳ chỉnh (1–30):</label>
          <input
            type="number"
            min={1}
            max={30}
            value={customVal}
            onChange={(e) => setCustomVal(e.target.value)}
            placeholder="Ví dụ: 3"
            className="w-24 rounded-md border bg-background px-2.5 py-1 text-xs text-foreground outline-none focus:border-primary"
          />
          <Button type="submit" size="sm" variant="secondary" disabled={saving || !customVal.trim()}>
            Áp dụng
          </Button>
        </form>

        {savedMsg && <div className="text-xs text-emerald-600 dark:text-emerald-400">{savedMsg}</div>}
        {errorMsg && <div className="text-xs text-destructive">{errorMsg}</div>}
      </section>

      <section className="space-y-4 rounded-lg border bg-card p-4">
        <div className="text-sm font-medium">Nhắc hẹn giờ & rà soát cuối ngày</div>

        <div className="grid gap-3 sm:grid-cols-2">
          <label className="flex flex-col gap-1 text-xs text-muted-foreground">
            <span>Nhắc trước mặc định</span>
            <select
              value={settings.default_lead_min}
              disabled={saving}
              onChange={(e) => {
                const v = Number(e.target.value);
                setSaving(true);
                void checklistApi
                  .setSettings({ default_lead_min: v })
                  .then((u) => {
                    setSettings(u);
                    setSavedMsg("Đã lưu cài đặt nhắc hẹn giờ.");
                  })
                  .catch((err) => setErrorMsg(parseChecklistError(err).message))
                  .finally(() => setSaving(false));
              }}
              className="rounded-md border bg-background px-2.5 py-1.5 text-xs text-foreground outline-none focus:border-primary"
            >
              {[0, 5, 10, 15, 30, 60].map((m) => (
                <option key={m} value={m}>
                  {m === 0 ? "Đúng giờ (0 phút)" : `Trước ${m} phút`}
                </option>
              ))}
            </select>
          </label>

          <label className="flex flex-col gap-1 text-xs text-muted-foreground">
            <span>Giờ &ldquo;Tối nay&rdquo; khi hoãn</span>
            <input
              type="time"
              value={settings.evening_snooze_time}
              disabled={saving}
              onChange={(e) => {
                const v = e.target.value;
                setSettings({ ...settings, evening_snooze_time: v });
              }}
              onBlur={() => {
                setSaving(true);
                void checklistApi
                  .setSettings({ evening_snooze_time: settings.evening_snooze_time })
                  .then((u) => {
                    setSettings(u);
                    setSavedMsg("Đã lưu giờ Tối nay.");
                  })
                  .catch((err) => setErrorMsg(parseChecklistError(err).message))
                  .finally(() => setSaving(false));
              }}
              className="rounded-md border bg-background px-2.5 py-1.5 text-xs text-foreground outline-none focus:border-primary"
            />
          </label>

          <label className="flex flex-col gap-1 text-xs text-muted-foreground">
            <span>Cửa sổ nhắc bù khi lỡ (giờ)</span>
            <input
              type="number"
              min={1}
              max={72}
              value={settings.missed_window_hours}
              disabled={saving}
              onChange={(e) => {
                const v = Number.parseInt(e.target.value, 10);
                if (!Number.isNaN(v)) setSettings({ ...settings, missed_window_hours: v });
              }}
              onBlur={() => {
                setSaving(true);
                void checklistApi
                  .setSettings({ missed_window_hours: settings.missed_window_hours })
                  .then((u) => {
                    setSettings(u);
                    setSavedMsg("Đã lưu cửa sổ nhắc bù.");
                  })
                  .catch((err) => setErrorMsg(parseChecklistError(err).message))
                  .finally(() => setSaving(false));
              }}
              className="rounded-md border bg-background px-2.5 py-1.5 text-xs text-foreground outline-none focus:border-primary"
            />
          </label>

          <label className="flex flex-col gap-1 text-xs text-muted-foreground">
            <span>Nhắc rà soát cuối ngày (để trống = tắt)</span>
            <div className="flex items-center gap-1.5">
              <input
                type="time"
                value={settings.review_remind_time}
                disabled={saving}
                onChange={(e) =>
                  setSettings({ ...settings, review_remind_time: e.target.value })
                }
                onBlur={() => {
                  setSaving(true);
                  void checklistApi
                    .setSettings({ review_remind_time: settings.review_remind_time })
                    .then((u) => {
                      setSettings(u);
                      setSavedMsg("Đã lưu giờ nhắc rà soát.");
                    })
                    .catch((err) => setErrorMsg(parseChecklistError(err).message))
                    .finally(() => setSaving(false));
                }}
                className="flex-1 rounded-md border bg-background px-2.5 py-1.5 text-xs text-foreground outline-none focus:border-primary"
              />
              {settings.review_remind_time && (
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  className="h-7 px-2 text-xs"
                  onClick={() => {
                    setSaving(true);
                    void checklistApi
                      .setSettings({ review_remind_time: "" })
                      .then((u) => {
                        setSettings(u);
                        setSavedMsg("Đã tắt nhắc rà soát cuối ngày.");
                      })
                      .finally(() => setSaving(false));
                  }}
                >
                  Tắt
                </Button>
              )}
            </div>
          </label>
        </div>
      </section>

      <div className="rounded-lg border border-dashed p-4 text-xs text-muted-foreground">
        Tuỳ chọn chạy ngầm (sidecar, tự khởi động cùng hệ điều hành, trạng thái RAM) sẽ bổ sung ở
        M6.
      </div>
    </div>
  );
}

