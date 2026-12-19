import { useState } from "react";
import { X } from "lucide-react";
import { CALENDAR_COLORS, type CalCalendar, type UpsertCalendarInput } from "../types";

interface CalendarFormModalProps {
  initial?: CalCalendar | null;
  onClose: () => void;
  onSave: (input: UpsertCalendarInput) => Promise<void>;
}

export function CalendarFormModal({
  initial,
  onClose,
  onSave,
}: CalendarFormModalProps) {
  const [name, setName] = useState(initial?.name ?? "");
  const [description, setDescription] = useState(initial?.description ?? "");
  const [color, setColor] = useState(initial?.color ?? CALENDAR_COLORS[0].hex);
  const [defaultReminderMin, setDefaultReminderMin] = useState(
    initial?.defaultReminderMin ?? 10,
  );
  const [saving, setSaving] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    setSaving(true);
    try {
      await onSave({
        id: initial?.id,
        name: name.trim(),
        description: description.trim() || null,
        color,
        defaultReminderMin,
      });
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
      <form
        onSubmit={(e) => void handleSubmit(e)}
        className="w-full max-w-md rounded-xl border border-border bg-card p-5 shadow-xl"
      >
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-base font-semibold text-foreground">
            {initial ? "Chỉnh sửa lịch" : "Tạo lịch mới"}
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="rounded-full p-1 text-muted-foreground hover:bg-accent"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-3">
          <div>
            <label className="mb-1 block text-xs font-medium text-muted-foreground">
              Tên lịch
            </label>
            <input
              type="text"
              required
              autoFocus
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Ví dụ: Công việc, Học tập..."
              className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground outline-none focus:ring-2 focus:ring-ring"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-muted-foreground">
              Mô tả
            </label>
            <textarea
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground outline-none focus:ring-2 focus:ring-ring"
            />
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-muted-foreground">
              Màu sắc
            </label>
            <div className="flex flex-wrap items-center gap-2">
              {CALENDAR_COLORS.map((c) => (
                <button
                  key={c.hex}
                  type="button"
                  title={c.name}
                  onClick={() => setColor(c.hex)}
                  className={`h-6 w-6 rounded-full transition ${
                    color.toLowerCase() === c.hex.toLowerCase()
                      ? "ring-2 ring-foreground ring-offset-2 ring-offset-card"
                      : "hover:scale-110"
                  }`}
                  style={{ backgroundColor: c.hex }}
                />
              ))}
              <input
                type="color"
                value={color}
                onChange={(e) => setColor(e.target.value)}
                title="Chọn màu tùy ý"
                className="h-6 w-6 cursor-pointer rounded border border-border bg-transparent"
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-muted-foreground">
              Nhắc mặc định (phút trước)
            </label>
            <input
              type="number"
              min={0}
              max={10080}
              value={defaultReminderMin}
              onChange={(e) => setDefaultReminderMin(Number(e.target.value) || 0)}
              className="w-32 rounded-md border border-input bg-background px-3 py-1.5 text-sm text-foreground"
            />
          </div>
        </div>

        <div className="mt-5 flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="rounded-md border border-border px-3.5 py-1.5 text-sm text-foreground hover:bg-accent"
          >
            Huỷ
          </button>
          <button
            type="submit"
            disabled={saving || !name.trim()}
            className="rounded-md bg-[#1a73e8] px-4 py-1.5 text-sm font-medium text-white hover:bg-[#1557b0] disabled:opacity-50"
          >
            {saving ? "Đang lưu…" : "Lưu"}
          </button>
        </div>
      </form>
    </div>
  );
}
