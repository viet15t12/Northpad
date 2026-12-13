import { useEffect, useRef, useState } from "react";
import { Calendar, Inbox, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { checklistApi } from "../api";
import { parseChecklistError } from "../types";

interface QuickBacklogModalProps {
  open: boolean;
  onClose: () => void;
  onCreated: () => void;
}

export function QuickBacklogModal({ open, onClose, onCreated }: QuickBacklogModalProps) {
  const [title, setTitle] = useState("");
  const [hintDate, setHintDate] = useState("");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) {
      setTitle("");
      setHintDate("");
      setErrorMsg(null);
      setTimeout(() => inputRef.current?.focus(), 0);
    }
  }, [open]);

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = title.trim();
    if (!trimmed || saving) return;
    setSaving(true);
    try {
      await checklistApi.addTask({
        title: trimmed,
        target: "backlog",
        hint_date: hintDate.trim() ? hintDate.trim() : null,
      });
      onCreated();
      onClose();
    } catch (err) {
      setErrorMsg(parseChecklistError(err).message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
      onClick={onClose}
      onKeyDown={(e) => {
        if (e.key === "Escape") onClose();
      }}
    >
      <div
        className="w-full max-w-md rounded-xl border bg-card p-4 shadow-lg"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-3 flex items-center justify-between">
          <div className="inline-flex items-center gap-2 text-sm font-semibold">
            <Inbox className="h-4 w-4 text-primary" />
            Ghi nhanh vào Kho chứa
          </div>
          <Button type="button" variant="ghost" size="icon" className="h-7 w-7" onClick={onClose}>
            <X className="h-4 w-4" />
          </Button>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-3">
          <input
            ref={inputRef}
            type="text"
            value={title}
            maxLength={300}
            disabled={saving}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Nghĩ ra việc gì ghi ngay tại đây…"
            className="w-full rounded-md border bg-background px-3 py-2 text-sm text-foreground outline-none focus:border-primary"
          />

          <div className="flex items-center justify-between gap-2">
            <label className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
              <Calendar className="h-3.5 w-3.5" />
              Ngày gợi ý:
              <input
                type="date"
                value={hintDate}
                onChange={(e) => setHintDate(e.target.value)}
                className="rounded border bg-background px-2 py-1 text-xs text-foreground outline-none focus:border-primary"
              />
            </label>
            <div className="flex items-center gap-1.5">
              <Button type="button" variant="ghost" size="sm" onClick={onClose}>
                Huỷ
              </Button>
              <Button type="submit" size="sm" disabled={!title.trim() || saving}>
                Lưu vào Kho
              </Button>
            </div>
          </div>

          {errorMsg && <div className="text-xs text-destructive">{errorMsg}</div>}
        </form>
      </div>
    </div>
  );
}

