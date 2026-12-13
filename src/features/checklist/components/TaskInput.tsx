import { useState } from "react";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { ChecklistErrorPayload, DataTabKind } from "../types";

interface TaskInputProps {
  placeholder: string;
  target: DataTabKind;
  error: ChecklistErrorPayload | null;
  onClearError: () => void;
  onSubmit: (title: string, overrideTarget?: DataTabKind) => Promise<boolean>;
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

  const handleSubmit = async (overrideTarget?: DataTabKind) => {
    const trimmed = value.trim();
    if (!trimmed || submitting) return;
    setSubmitting(true);
    const ok = await onSubmit(trimmed, overrideTarget);
    setSubmitting(false);
    if (ok) {
      setValue("");
    }
  };

  return (
    <div className="space-y-2">
      {error && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-800 dark:text-amber-200">
          <span>
            {error.code === "LimitReached"
              ? `Đã đạt giới hạn ${error.limit ?? ""} việc cho ngày này.`
              : error.message}
          </span>
          <div className="flex items-center gap-1.5">
            {error.code === "LimitReached" && target === "today" && (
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
        <Button type="submit" size="sm" disabled={!value.trim() || submitting}>
          Thêm
        </Button>
      </form>
    </div>
  );
}

