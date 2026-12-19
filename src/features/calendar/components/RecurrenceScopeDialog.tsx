import { useState } from "react";
import type { EventScope } from "../types";

interface RecurrenceScopeDialogProps {
  actionLabel: string; // e.g. "Sửa sự kiện định kỳ" | "Xoá sự kiện định kỳ"
  onCancel: () => void;
  onConfirm: (scope: EventScope) => void;
}

export function RecurrenceScopeDialog({
  actionLabel,
  onCancel,
  onConfirm,
}: RecurrenceScopeDialogProps) {
  const [scope, setScope] = useState<EventScope>("this");

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/45 p-4">
      <div className="w-full max-w-sm rounded-xl border border-border bg-card p-5 shadow-xl">
        <h3 className="mb-3 text-base font-semibold text-foreground">
          {actionLabel}
        </h3>
        <div className="space-y-2.5 text-sm">
          {(
            [
              { id: "this", label: "Chỉ sự kiện này" },
              { id: "following", label: "Sự kiện này và các sự kiện sau" },
              { id: "all", label: "Tất cả sự kiện" },
            ] as const
          ).map((opt) => (
            <label
              key={opt.id}
              className="flex cursor-pointer items-center gap-2.5 text-foreground"
            >
              <input
                type="radio"
                name="recurrence-scope"
                checked={scope === opt.id}
                onChange={() => setScope(opt.id)}
                className="accent-[#1a73e8]"
              />
              <span>{opt.label}</span>
            </label>
          ))}
        </div>

        <div className="mt-5 flex justify-end gap-2">
          <button
            type="button"
            onClick={onCancel}
            className="rounded-md border border-border px-3.5 py-1.5 text-sm text-foreground hover:bg-accent"
          >
            Huỷ
          </button>
          <button
            type="button"
            onClick={() => onConfirm(scope)}
            className="rounded-md bg-[#1a73e8] px-4 py-1.5 text-sm font-medium text-white hover:bg-[#1557b0]"
          >
            Xác nhận
          </button>
        </div>
      </div>
    </div>
  );
}
