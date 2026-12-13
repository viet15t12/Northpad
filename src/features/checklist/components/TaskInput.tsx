import { useMemo, useState } from "react";
import { AlarmClock, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { ChecklistErrorPayload, DataTabKind } from "../types";
import { parseReminderFromTitle } from "../utils/parseReminder";

interface TaskInputProps {
  placeholder: string;
  target: DataTabKind;
  error: ChecklistErrorPayload | null;
  onClearError: () => void;
  onSubmit: (
    payload: { title: string; remind_time?: string | null },
    overrideTarget?: DataTabKind,
  ) => Promise<boolean>;
}

export function TaskInput({
  placeholder,
  target,
  error,
  onClearError,
  onSubmit,
}: TaskInputProps) {
  const [value, setValue] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const parsed = useMemo(() => parseReminderFromTitle(value), [value]);

  const handleSubmit = async (overrideTarget?: DataTabKind) => {
    const trimmed = parsed.title.trim();
    if (!trimmed || submitting) return;
    setSubmitting(true);
    const ok = await onSubmit(
      {
        title: trimmed,
        remind_time: parsed.remindTime,
      },
      overrideTarget,
    );
    setSubmitting(false);
    if (ok) {
      setValue("");
    }
  };

  return (
    <div className="space-y-2">
      {parsed.invalidToken && (
        <div className="rounded-md border border-amber-500/30 bg-amber-500/10 px-3 py-1.5 text-xs text-amber-800 dark:text-amber-200">
          Giờ <code>{parsed.invalidToken}</code> không hợp lệ (dùng 00:00–23:59) — sẽ được giữ
          nguyên trong tiêu đề.
        </div>
      )}

      {error && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-800 dark:text-amber-200">
          <span>
            {error.code === "LimitReached"
              ? `Đã đạt giới hạn ${error.limit ?? ""} việc cho ngày này.`
              : error.code === "ReminderInPast"
                ? "Giờ nhắc đã qua — hãy đổi sang giờ khác hoặc đẩy sang Ngày mai."
                : error.code === "SnoozeLimit"
                  ? "Việc này đã hoãn tối đa 5 lần."
                  : error.message}
          </span>
          <div className="flex items-center gap-1.5">
            {(error.code === "LimitReached" || error.code === "ReminderInPast") &&
              target === "today" && (
                <Button
                  size="sm"
                  variant="secondary"
                  className="h-6 px-2 text-xs"
                  onClick={() => void handleSubmit("tomorrow")}
                >
                  Đẩy sang Ngày mai
                </Button>
              )}
            {error.code === "LimitReached" && (
              <Button
                size="sm"
                variant="secondary"
                className="h-6 px-2 text-xs"
                onClick={() => void handleSubmit("backlog")}
              >
                Để vào Kho chứa
              </Button>
            )}
            <button
              type="button"
              onClick={onClearError}
              className="ml-1 underline opacity-80 hover:opacity-100"
            >
              Đóng
            </button>
          </div>
        </div>
      )}

      <form
        onSubmit={(e) => {
          e.preventDefault();
          void handleSubmit();
        }}
        className="flex items-center gap-2 rounded-lg border bg-card px-3 py-2 focus-within:border-primary"
      >
        <Plus className="h-4 w-4 shrink-0 text-muted-foreground" />
        <input
          type="text"
          data-checklist-add-input="true"
          value={value}
          maxLength={300}
          disabled={submitting}
          onChange={(e) => {
            setValue(e.target.value);
            if (error) onClearError();
          }}
          placeholder={placeholder}
          className="flex-1 bg-transparent text-sm text-foreground outline-none placeholder:text-muted-foreground"
        />
        {parsed.remindTime && (
          <span className="inline-flex shrink-0 items-center gap-1 rounded bg-amber-500/15 px-2 py-0.5 text-xs font-medium text-amber-700 dark:text-amber-300">
            <AlarmClock className="h-3 w-3" />
            {parsed.remindTime}
          </span>
        )}
        <Button type="submit" size="sm" disabled={!parsed.title.trim() || submitting}>
          Thêm
        </Button>
      </form>
    </div>
  );
}
