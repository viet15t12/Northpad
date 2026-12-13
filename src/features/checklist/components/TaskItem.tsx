import { useEffect, useState } from "react";
import {
  AlarmClock,
  ArrowRight,
  Calendar,
  Check,
  ChevronDown,
  ChevronUp,
  GripVertical,
  Inbox,
  Repeat,
  Trash2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { ReminderPicker } from "./ReminderPicker";
import type {
  ChecklistTask,
  DataTabKind,
  DraggedTaskInfo,
  SetReminderInput,
  SnoozeInput,
  UpdateTaskInput,
} from "../types";

interface TaskItemProps {
  task: ChecklistTask;
  bucket: DataTabKind;
  tomorrowDate?: string;
  selected?: boolean;
  editTrigger?: number;
  expandTrigger?: number;
  isDropBefore?: boolean;
  onSelect?: (task: ChecklistTask) => void;
  onContextMenuTask?: (e: React.MouseEvent, task: ChecklistTask, bucket: DataTabKind) => void;
  onDragStartTask?: (info: DraggedTaskInfo) => void;
  onDragEndTask?: () => void;
  onDragOverReorder?: (e: React.DragEvent, targetTask: ChecklistTask) => void;
  onDragLeaveReorder?: () => void;
  onDropReorder?: (e: React.DragEvent, targetTask: ChecklistTask) => void;
  onToggleDone?: (task: ChecklistTask) => void;
  onUpdateTask: (input: UpdateTaskInput) => void;
  onSetReminder?: (input: SetReminderInput) => Promise<boolean>;
  onSnooze?: (input: SnoozeInput) => Promise<boolean>;
  onMove: (id: number, target: DataTabKind) => void;
  onDelete: (id: number) => void;
}

function formatShortDate(iso: string): string {
  const [, m, d] = iso.split("-");
  return `${d}/${m}`;
}

export function TaskItem({
  task,
  bucket,
  tomorrowDate,
  selected = false,
  editTrigger = 0,
  expandTrigger = 0,
  isDropBefore = false,
  onSelect,
  onContextMenuTask,
  onDragStartTask,
  onDragEndTask,
  onDragOverReorder,
  onDragLeaveReorder,
  onDropReorder,
  onToggleDone,
  onUpdateTask,
  onSetReminder,
  onSnooze,
  onMove,
  onDelete,
}: TaskItemProps) {
  const [editing, setEditing] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [draftTitle, setDraftTitle] = useState(task.title);
  const [draftNote, setDraftNote] = useState(task.note);
  const [draftHint, setDraftHint] = useState(task.hint_date ?? "");

  useEffect(() => {
    if (editTrigger > 0) {
      setDraftTitle(task.title);
      setEditing(true);
    }
  }, [editTrigger, task.title]);

  useEffect(() => {
    if (expandTrigger > 0) {
      setDraftNote(task.note);
      setDraftHint(task.hint_date ?? "");
      setExpanded(true);
    }
  }, [expandTrigger, task.note, task.hint_date]);

  const isDone = task.status === "done";
  const isBacklog = bucket === "backlog";
  const isTimed = !isBacklog && Boolean(task.remind_time);
  const canDrag = !isDone && !editing && Boolean(onDragStartTask);
  const isHintDue =
    isBacklog &&
    Boolean(task.hint_date) &&
    Boolean(tomorrowDate) &&
    (task.hint_date as string) <= (tomorrowDate as string);

  const commitTitle = () => {
    setEditing(false);
    const trimmed = draftTitle.trim();
    if (trimmed && trimmed !== task.title) {
      onUpdateTask({ id: task.id, title: trimmed });
    } else {
      setDraftTitle(task.title);
    }
  };

  const saveDetails = () => {
    onUpdateTask({
      id: task.id,
      note: draftNote,
      hint_date: isBacklog ? (draftHint.trim() ? draftHint.trim() : null) : undefined,
    });
    setExpanded(false);
  };

  return (
    <div
      draggable={canDrag}
      onClick={() => onSelect?.(task)}
      onContextMenu={(e) => {
        e.preventDefault();
        e.stopPropagation();
        onSelect?.(task);
        onContextMenuTask?.(e, task, bucket);
      }}
      onDragStart={(e) => {
        if (!canDrag) return;
        const info: DraggedTaskInfo = {
          id: task.id,
          title: task.title,
          from: bucket,
          timed: isTimed,
        };
        e.dataTransfer.effectAllowed = "move";
        e.dataTransfer.setData("text/plain", String(task.id));
        onDragStartTask?.(info);
      }}
      onDragEnd={() => onDragEndTask?.()}
      onDragOver={(e) => onDragOverReorder?.(e, task)}
      onDragLeave={() => onDragLeaveReorder?.()}
      onDrop={(e) => onDropReorder?.(e, task)}
      className={`group rounded-lg border px-3 py-2.5 transition-colors ${
        isDropBefore ? "border-t-2 border-t-primary" : ""
      } ${selected ? "ring-1 ring-primary" : ""} ${
        isDone
          ? "border-transparent bg-muted/40 text-muted-foreground"
          : isHintDue
            ? "border-amber-500/50 bg-amber-500/5 hover:border-amber-500"
            : "border-border bg-card hover:border-primary/40"
      }`}
    >
      <div className="flex items-center gap-2">
        {canDrag && (
          <span
            title={
              isTimed
                ? "Kéo lên tiêu đề tab để chuyển vùng"
                : "Kéo để sắp xếp thứ tự hoặc thả lên tiêu đề tab"
            }
            className="cursor-grab text-muted-foreground/40 transition-colors group-hover:text-muted-foreground active:cursor-grabbing"
          >
            <GripVertical className="h-4 w-4" />
          </span>
        )}

        {!isBacklog && onToggleDone && (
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
        )}

        {task.remind_time && (
          <button
            type="button"
            onClick={() => {
              setDraftNote(task.note);
              setDraftHint(task.hint_date ?? "");
              setExpanded((v) => !v);
            }}
            title={
              isBacklog
                ? "Giờ nhắc tạm vô hiệu khi ở Kho chứa"
                : task.reminder_fired_at
                  ? `Đã nhắc lúc ${task.remind_time}`
                  : !task.fire_at && !isDone
                    ? "Giờ nhắc đã qua — nhấp để sửa"
                    : `Nhắc lúc ${task.remind_time}${task.remind_lead_min > 0 ? ` (trước ${task.remind_lead_min}p)` : ""}`
            }
            className={`inline-flex shrink-0 items-center gap-1 rounded px-1.5 py-0.5 text-xs font-medium ${
              isDone || isBacklog || task.reminder_fired_at
                ? "bg-muted text-muted-foreground opacity-75"
                : !task.fire_at
                  ? "bg-destructive/15 text-destructive"
                  : "bg-amber-500/15 text-amber-700 dark:text-amber-300"
            }`}
          >
            <AlarmClock className="h-3 w-3" />
            <span>{task.remind_time}</span>
            {task.remind_lead_min > 0 && !isBacklog && !isDone && !task.reminder_fired_at && (
              <span className="text-[10px] opacity-80">-{task.remind_lead_min}p</span>
            )}
            {!isBacklog && !isDone && task.reminder_fired_at && (
              <span className="text-[10px]">· đã nhắc</span>
            )}
            {!isBacklog && !isDone && !task.fire_at && !task.reminder_fired_at && (
              <span className="text-[10px]">· đã qua</span>
            )}
          </button>
        )}

        <div className="min-w-0 flex-1">
          {editing ? (
            <input
              type="text"
              value={draftTitle}
              autoFocus
              maxLength={300}
              onChange={(e) => setDraftTitle(e.target.value)}
              onBlur={commitTitle}
              onKeyDown={(e) => {
                if (e.key === "Enter") commitTitle();
                if (e.key === "Escape") {
                  setDraftTitle(task.title);
                  setEditing(false);
                }
              }}
              className="w-full rounded border bg-background px-2 py-0.5 text-sm text-foreground outline-none focus:border-primary"
            />
          ) : (
            <div
              onDoubleClick={() => {
                setDraftTitle(task.title);
                setEditing(true);
              }}
              title="Nhấp đôi để sửa tiêu đề"
              className={`truncate text-sm ${isDone ? "line-through opacity-75" : "font-medium"}`}
            >
              {task.title}
            </div>
          )}

          <div className="mt-0.5 flex flex-wrap items-center gap-2">
            {isBacklog && task.hint_date && (
              <span
                className={`inline-flex items-center gap-1 text-xs ${
                  isHintDue
                    ? "font-medium text-amber-700 dark:text-amber-300"
                    : "text-muted-foreground"
                }`}
              >
                <Calendar className="h-3 w-3" />
                {isHintDue
                  ? `Nên nhặt · ${formatShortDate(task.hint_date)}`
                  : `Gợi ý ${formatShortDate(task.hint_date)}`}
              </span>
            )}
            {!isBacklog && !isDone && task.rollover_count >= 3 && (
              <span
                title="Việc này đã lùi nhiều lần – cân nhắc chia nhỏ hoặc đưa về Kho chứa"
                className="inline-flex items-center gap-1 text-xs text-amber-700 dark:text-amber-300"
              >
                <Repeat className="h-3 w-3" />
                Đã lùi {task.rollover_count} lần – chia nhỏ hoặc để vào Kho chứa?
              </span>
            )}
            {task.note && !expanded && (
              <span className="truncate text-xs text-muted-foreground">{task.note}</span>
            )}
          </div>
        </div>

        {task.snooze_count > 0 && !isDone && !isBacklog && (
          <span className="shrink-0 text-xs text-muted-foreground">
            · hoãn {task.snooze_count} lần
            {task.snoozed_until ? ` (→ ${task.snoozed_until.slice(11, 16)})` : ""}
          </span>
        )}

        {/* Quick move buttons */}
        {!isDone && (
          <div className="flex shrink-0 items-center gap-1">
            {isBacklog ? (
              <>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  className="h-6 px-2 text-xs"
                  onClick={() => onMove(task.id, "today")}
                >
                  → Hôm nay
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="h-6 px-2 text-xs"
                  onClick={() => onMove(task.id, "tomorrow")}
                >
                  → Ngày mai
                </Button>
              </>
            ) : (
              <div className="flex items-center gap-0.5 opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="h-6 px-1.5 text-xs text-muted-foreground"
                  title={bucket === "today" ? "Chuyển sang Ngày mai" : "Chuyển sang Hôm nay"}
                  onClick={() => onMove(task.id, bucket === "today" ? "tomorrow" : "today")}
                >
                  <ArrowRight className="mr-0.5 h-3 w-3" />
                  {bucket === "today" ? "Mai" : "Hôm nay"}
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="h-6 w-6 text-muted-foreground"
                  title="Đưa về Kho chứa"
                  onClick={() => onMove(task.id, "backlog")}
                >
                  <Inbox className="h-3.5 w-3.5" />
                </Button>
              </div>
            )}
          </div>
        )}

        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label="Mở chi tiết"
          onClick={() => {
            setDraftNote(task.note);
            setDraftHint(task.hint_date ?? "");
            setExpanded((v) => !v);
          }}
          className="h-7 w-7 shrink-0 text-muted-foreground opacity-60 hover:opacity-100"
        >
          {expanded ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
        </Button>

        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label="Xoá việc"
          onClick={() => onDelete(task.id)}
          className="h-7 w-7 shrink-0 opacity-0 transition-opacity group-hover:opacity-100 focus:opacity-100"
        >
          <Trash2 className="h-3.5 w-3.5 text-muted-foreground hover:text-destructive" />
        </Button>
      </div>

      {expanded && (
        <div className="mt-2.5 space-y-2.5 border-t pt-2.5 pl-1 text-xs">
          {!isBacklog && !isDone && onSetReminder && (
            <ReminderPicker task={task} onSetReminder={onSetReminder} onSnooze={onSnooze} />
          )}
          <div className="space-y-1">
            <label className="text-muted-foreground">Ghi chú</label>
            <textarea
              rows={2}
              value={draftNote}
              onChange={(e) => setDraftNote(e.target.value)}
              placeholder="Ghi chú ngắn cho việc này…"
              className="w-full resize-none rounded-md border bg-background px-2.5 py-1.5 text-xs text-foreground outline-none focus:border-primary"
            />
          </div>
          {isBacklog && (
            <div className="flex items-center gap-2">
              <label className="text-muted-foreground">Ngày gợi ý:</label>
              <input
                type="date"
                value={draftHint}
                onChange={(e) => setDraftHint(e.target.value)}
                className="rounded-md border bg-background px-2 py-1 text-xs text-foreground outline-none focus:border-primary"
              />
              {draftHint && (
                <button
                  type="button"
                  onClick={() => setDraftHint("")}
                  className="text-muted-foreground underline hover:text-foreground"
                >
                  Xoá ngày
                </button>
              )}
            </div>
          )}
          <div className="flex justify-end gap-1.5">
            <Button type="button" variant="ghost" size="sm" className="h-7 text-xs" onClick={() => setExpanded(false)}>
              Huỷ
            </Button>
            <Button type="button" size="sm" className="h-7 text-xs" onClick={saveDetails}>
              Lưu
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
