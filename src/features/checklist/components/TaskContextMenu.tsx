import { useEffect } from "react";
import { AlarmClock, ArrowRight, Inbox, Pencil, Trash2 } from "lucide-react";
import type { ChecklistTask, DataTabKind } from "../types";

export interface ContextMenuState {
  x: number;
  y: number;
  task: ChecklistTask;
  bucket: DataTabKind;
}

interface TaskContextMenuProps {
  menu: ContextMenuState | null;
  onClose: () => void;
  onMove: (task: ChecklistTask, from: DataTabKind, target: DataTabKind) => void;
  onEditTitle: (task: ChecklistTask) => void;
  onEditReminder: (task: ChecklistTask) => void;
  onDelete: (task: ChecklistTask, from: DataTabKind) => void;
}

export function TaskContextMenu({
  menu,
  onClose,
  onMove,
  onEditTitle,
  onEditReminder,
  onDelete,
}: TaskContextMenuProps) {
  useEffect(() => {
    if (!menu) return;
    const onDown = () => onClose();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("mousedown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [menu, onClose]);

  if (!menu) return null;

  const { x, y, task, bucket } = menu;
  const isDone = task.status === "done";

  return (
    <div
      style={{
        left: Math.min(x, window.innerWidth - 210),
        top: Math.min(y, window.innerHeight - 230),
      }}
      onMouseDown={(e) => e.stopPropagation()}
      className="fixed z-50 w-52 rounded-lg border bg-popover p-1 text-xs text-popover-foreground shadow-lg"
    >
      {!isDone && bucket !== "today" && (
        <button
          type="button"
          onClick={() => {
            onMove(task, bucket, "today");
            onClose();
          }}
          className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left hover:bg-accent"
        >
          <ArrowRight className="h-3.5 w-3.5" />
          Chuyển sang Hôm nay
        </button>
      )}
      {!isDone && bucket !== "tomorrow" && (
        <button
          type="button"
          onClick={() => {
            onMove(task, bucket, "tomorrow");
            onClose();
          }}
          className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left hover:bg-accent"
        >
          <ArrowRight className="h-3.5 w-3.5" />
          Chuyển sang Ngày mai
        </button>
      )}
      {!isDone && bucket !== "backlog" && (
        <button
          type="button"
          onClick={() => {
            onMove(task, bucket, "backlog");
            onClose();
          }}
          className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left hover:bg-accent"
        >
          <Inbox className="h-3.5 w-3.5" />
          Chuyển về Kho chứa
        </button>
      )}

      {!isDone && bucket !== "backlog" && (
        <button
          type="button"
          onClick={() => {
            onEditReminder(task);
            onClose();
          }}
          className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left hover:bg-accent"
        >
          <AlarmClock className="h-3.5 w-3.5" />
          Đặt / đổi giờ nhắc
        </button>
      )}

      <button
        type="button"
        onClick={() => {
          onEditTitle(task);
          onClose();
        }}
        className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left hover:bg-accent"
      >
        <Pencil className="h-3.5 w-3.5" />
        Sửa tiêu đề
      </button>

      <div className="my-1 border-t" />

      <button
        type="button"
        onClick={() => {
          onDelete(task, bucket);
          onClose();
        }}
        className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-destructive hover:bg-destructive/10"
      >
        <Trash2 className="h-3.5 w-3.5" />
        Xoá (có hoàn tác)
      </button>
    </div>
  );
}

