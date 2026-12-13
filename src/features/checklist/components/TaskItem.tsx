import { useState } from "react";
import { AlarmClock, Check, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { ChecklistTask } from "../types";

interface TaskItemProps {
  task: ChecklistTask;
  onToggleDone: (task: ChecklistTask) => void;
  onUpdateTitle: (id: number, title: string) => void;
  onDelete: (id: number) => void;
}

export function TaskItem({ task, onToggleDone, onUpdateTitle, onDelete }: TaskItemProps) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(task.title);
  const isDone = task.status === "done";

  const commitEdit = () => {
    setEditing(false);
    const trimmed = draft.trim();
    if (trimmed && trimmed !== task.title) {
      onUpdateTitle(task.id, trimmed);
    } else {
      setDraft(task.title);
    }
  };

  return (
    <div
      className={`group flex items-center gap-3 rounded-lg border px-3 py-2.5 transition-colors ${
        isDone
          ? "border-transparent bg-muted/40 text-muted-foreground"
          : "border-border bg-card hover:border-primary/40"
      }`}
    >
      <button
        type="button"
        aria-label={isDone ? "Đánh dấu chưa xong" : "Đánh dấu đã xong"}
        onClick={() => onToggleDone(task)}
        className={`flex h-5 w-5 shrink-0 items-center justify-center rounded border transition-colors ${
          isDone
            ? "border-primary bg-primary text-primary-foreground"
            : "border-muted-foreground/50 hover:border-primary"
        }`}
      >
        {isDone && <Check className="h-3.5 w-3.5" />}
      </button>

      {task.remind_time && (
        <span
          className={`inline-flex shrink-0 items-center gap-1 rounded px-1.5 py-0.5 text-xs font-medium ${
            isDone
              ? "bg-muted text-muted-foreground"
              : "bg-amber-500/15 text-amber-700 dark:text-amber-300"
          }`}
        >
          <AlarmClock className="h-3 w-3" />
          {task.remind_time}
        </span>
      )}

      <div className="min-w-0 flex-1">
        {editing ? (
          <input
            type="text"
            value={draft}
            autoFocus
            maxLength={300}
            onChange={(e) => setDraft(e.target.value)}
            onBlur={commitEdit}
            onKeyDown={(e) => {
              if (e.key === "Enter") commitEdit();
              if (e.key === "Escape") {
                setDraft(task.title);
                setEditing(false);
              }
            }}
            className="w-full rounded border bg-background px-2 py-0.5 text-sm text-foreground outline-none focus:border-primary"
          />
        ) : (
          <div
            onDoubleClick={() => {
              setDraft(task.title);
              setEditing(true);
            }}
            title="Nhấp đôi để sửa tiêu đề"
            className={`truncate text-sm ${isDone ? "line-through opacity-75" : "font-medium"}`}
          >
            {task.title}
          </div>
        )}
        {task.note && (
          <div className="mt-0.5 truncate text-xs text-muted-foreground">{task.note}</div>
        )}
      </div>

      {task.snooze_count > 0 && !isDone && (
        <span className="shrink-0 text-xs text-muted-foreground">
          · hoãn {task.snooze_count} lần
        </span>
      )}

      <Button
        variant="ghost"
        size="icon"
        aria-label="Xoá việc"
        onClick={() => onDelete(task.id)}
        className="h-7 w-7 shrink-0 opacity-0 transition-opacity group-hover:opacity-100 focus:opacity-100"
      >
        <Trash2 className="h-3.5 w-3.5 text-muted-foreground hover:text-destructive" />
      </Button>
    </div>
  );
}

