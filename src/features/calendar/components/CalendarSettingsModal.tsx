import { useEffect, useState } from "react";
import { RotateCcw, Trash2, X } from "lucide-react";
import { calendarApi } from "../api";
import { useCalendarStore } from "../store/useCalendarStore";
import type { CalEvent } from "../types";

interface CalendarSettingsModalProps {
  onClose: () => void;
}

export function CalendarSettingsModal({ onClose }: CalendarSettingsModalProps) {
  const settings = useCalendarStore((s) => s.settings);
  const updateSetting = useCalendarStore((s) => s.updateSetting);
  const refreshRange = useCalendarStore((s) => s.refreshRange);
  const showToast = useCalendarStore((s) => s.showToast);

  const [trash, setTrash] = useState<CalEvent[]>([]);

  const loadTrash = async () => {
    const items = await calendarApi.trashList();
    setTrash(items);
  };

  useEffect(() => {
    void loadTrash();
  }, []);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4">
      <div className="flex max-h-[85vh] w-full max-w-lg flex-col overflow-hidden rounded-xl border border-border bg-card shadow-2xl">
        <div className="flex items-center justify-between border-b border-border px-5 py-3.5">
          <h2 className="text-base font-semibold text-foreground">
            Cài đặt Lịch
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
          <div className="grid grid-cols-2 gap-3 text-xs">
            <div>
              <label className="mb-1 block text-muted-foreground">
                Tuần bắt đầu từ
              </label>
              <select
                value={settings.weekStart}
                onChange={(e) =>
                  void updateSetting("weekStart", Number(e.target.value) as 0 | 1)
                }
                className="w-full rounded border border-input bg-background px-2 py-1.5"
              >
                <option value={1}>Thứ 2</option>
                <option value={0}>Chủ nhật</option>
              </select>
            </div>

            <div>
              <label className="mb-1 block text-muted-foreground">
                Định dạng giờ
              </label>
              <select
                value={settings.timeFormat}
                onChange={(e) =>
                  void updateSetting(
                    "timeFormat",
                    e.target.value as "24h" | "12h",
                  )
                }
                className="w-full rounded border border-input bg-background px-2 py-1.5"
              >
                <option value="24h">24 giờ (14:00)</option>
                <option value="12h">12 giờ (2:00 PM)</option>
              </select>
            </div>

            <div>
              <label className="mb-1 block text-muted-foreground">
                Thời lượng mặc định (phút)
              </label>
              <select
                value={settings.defaultDurationMin}
                onChange={(e) =>
                  void updateSetting("defaultDurationMin", Number(e.target.value))
                }
                className="w-full rounded border border-input bg-background px-2 py-1.5"
              >
                <option value={30}>30 phút</option>
                <option value={45}>45 phút</option>
                <option value={60}>60 phút</option>
              </select>
            </div>

            <div>
              <label className="mb-1 block text-muted-foreground">
                Bám lưới kéo thả
              </label>
              <select
                value={settings.snapMinutes}
                onChange={(e) =>
                  void updateSetting("snapMinutes", Number(e.target.value))
                }
                className="w-full rounded border border-input bg-background px-2 py-1.5"
              >
                <option value={5}>5 phút</option>
                <option value={10}>10 phút</option>
                <option value={15}>15 phút</option>
                <option value={30}>30 phút</option>
              </select>
            </div>

            <div>
              <label className="mb-1 block text-muted-foreground">
                Múi giờ chính
              </label>
              <select
                value={settings.primaryTz}
                onChange={(e) => void updateSetting("primaryTz", e.target.value)}
                className="w-full rounded border border-input bg-background px-2 py-1.5"
              >
                <option value="Asia/Ho_Chi_Minh">Asia/Ho_Chi_Minh</option>
                <option value="UTC">UTC</option>
                <option value="Asia/Tokyo">Asia/Tokyo</option>
                <option value="America/New_York">America/New_York</option>
              </select>
            </div>

            <div>
              <label className="mb-1 block text-muted-foreground">
                Múi giờ phụ (trục giờ)
              </label>
              <select
                value={settings.secondaryTz}
                onChange={(e) =>
                  void updateSetting("secondaryTz", e.target.value)
                }
                className="w-full rounded border border-input bg-background px-2 py-1.5"
              >
                <option value="">Không hiển thị</option>
                <option value="UTC">UTC</option>
                <option value="Asia/Tokyo">Asia/Tokyo</option>
                <option value="Europe/London">Europe/London</option>
                <option value="America/New_York">America/New_York</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-muted-foreground">
                Số ngày chế độ N ngày
              </label>
              <select
                value={settings.nDaysCount}
                onChange={(e) =>
                  void updateSetting("nDaysCount", Number(e.target.value))
                }
                className="w-full rounded border border-input bg-background px-2 py-1.5"
              >
                {[2, 3, 4, 5, 6, 7].map((n) => (
                  <option key={n} value={n}>
                    {n} ngày
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-muted-foreground">
                Giờ làm việc
              </label>
              <div className="flex items-center gap-1">
                <input
                  type="time"
                  value={settings.workStart}
                  onChange={(e) => void updateSetting("workStart", e.target.value)}
                  className="w-full rounded border border-input bg-background px-1.5 py-1"
                />
                <span>–</span>
                <input
                  type="time"
                  value={settings.workEnd}
                  onChange={(e) => void updateSetting("workEnd", e.target.value)}
                  className="w-full rounded border border-input bg-background px-1.5 py-1"
                />
              </div>
            </div>
          </div>

          <div className="space-y-2 text-xs">
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={settings.showLunar}
                onChange={(e) =>
                  void updateSetting("showLunar", e.target.checked)
                }
                className="accent-[#1a73e8]"
              />
              <span>Hiển thị ngày âm lịch (chế độ Tháng)</span>
            </label>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={settings.hideWeekends}
                onChange={(e) =>
                  void updateSetting("hideWeekends", e.target.checked)
                }
                className="accent-[#1a73e8]"
              />
              <span>Ẩn cuối tuần (chế độ Tuần)</span>
            </label>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={settings.dimPastEvents}
                onChange={(e) =>
                  void updateSetting("dimPastEvents", e.target.checked)
                }
                className="accent-[#1a73e8]"
              />
              <span>Làm mờ nhẹ sự kiện đã qua</span>
            </label>
          </div>

          {/* Trash */}
          <div className="border-t border-border pt-3">
            <div className="mb-2 flex items-center justify-between text-xs">
              <span className="font-semibold text-foreground">
                Thùng rác ({trash.length})
              </span>
              {trash.length > 0 && (
                <button
                  type="button"
                  onClick={async () => {
                    await calendarApi.trashPurge(null);
                    await loadTrash();
                    showToast("Đã dọn sạch thùng rác");
                  }}
                  className="flex items-center gap-1 text-destructive hover:underline"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Xoá vĩnh viễn tất cả
                </button>
              )}
            </div>
            {trash.length === 0 ? (
              <div className="text-xs text-muted-foreground">
                Thùng rác trống.
              </div>
            ) : (
              <div className="max-h-36 divide-y divide-border overflow-y-auto rounded-lg border border-border">
                {trash.map((ev) => (
                  <div
                    key={ev.id}
                    className="flex items-center justify-between px-3 py-1.5 text-xs"
                  >
                    <span className="truncate text-foreground">{ev.title}</span>
                    <button
                      type="button"
                      onClick={async () => {
                        await calendarApi.trashRestore(ev.id);
                        await loadTrash();
                        await refreshRange();
                        showToast(`Đã khôi phục "${ev.title}"`);
                      }}
                      className="flex items-center gap-1 text-blue-500 hover:underline"
                    >
                      <RotateCcw className="h-3 w-3" />
                      Khôi phục
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        <div className="flex justify-end border-t border-border px-5 py-3">
          <button
            type="button"
            onClick={onClose}
            className="rounded-md bg-[#1a73e8] px-4 py-1.5 text-sm font-medium text-white hover:bg-[#1557b0]"
          >
            Xong
          </button>
        </div>
      </div>
    </div>
  );
}
