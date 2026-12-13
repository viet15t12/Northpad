import { useEffect, useState } from "react";
import { AlarmClock } from "lucide-react";
import { OverdueBlock } from "../components/OverdueBlock";
import { TaskInput } from "../components/TaskInput";
import { TaskItem } from "../components/TaskItem";
import { useChecklistTab } from "../hooks/useChecklist";
import type { ChecklistTask, DataTabKind, DraggedTaskInfo } from "../types";

interface TodayTabProps {
  pendingReminders: number;
  selectedTaskId: number | null;
  editTrigger: { id: number; seq: number };
  expandTrigger: { id: number; seq: number };
  draggingTask: DraggedTaskInfo | null;
  onTasksLoaded: (tasks: ChecklistTask[]) => void;
  onSelectTask: (id: number) => void;
  onContextMenuTask: (e: React.MouseEvent, task: ChecklistTask, bucket: DataTabKind) => void;
  onMovedWithUndo: (task: ChecklistTask, from: DataTabKind, to: DataTabKind) => void;
  onDeletedWithUndo: (task: ChecklistTask, from: DataTabKind) => void;
  onDragStartTask: (info: DraggedTaskInfo) => void;
  onDragEndTask: () => void;
  onOpenRollover: () => void;
  onMutate: () => void;
}

function formatViDate(isoDate: string | null): string {
  if (!isoDate) return "Hôm nay";
  const [y, m, d] = isoDate.split("-").map(Number);
  const dt = new Date(y, (m ?? 1) - 1, d ?? 1);
  const weekday = new Intl.DateTimeFormat("vi-VN", { weekday: "long" }).format(dt);
  const cap = weekday.charAt(0).toUpperCase() + weekday.slice(1);
  return `${cap}, ${String(d).padStart(2, "0")}/${String(m).padStart(2, "0")}`;
}

export function TodayTab({
  pendingReminders,
  selectedTaskId,
  editTrigger,
  expandTrigger,
  draggingTask,
  onTasksLoaded,
  onSelectTask,
  onContextMenuTask,
  onMovedWithUndo,
  onDeletedWithUndo,
  onDragStartTask,
  onDragEndTask,
  onOpenRollover,
  onMutate,
}: TodayTabProps) {
  const {
    data,
    loading,
    error,
    clearError,
    addTask,
    toggleDone,
    updateTask,
    moveTask,
    setReminder,
    snoozeTask,
    deleteTask,
  } = useChecklistTab("today", onMutate);
  const [dropBeforeId, setDropBeforeId] = useState<number | "end" | null>(null);

  const tasks = data?.tasks ?? [];
  const overdue = data?.overdue ?? [];
  const hasUntimedTodo = tasks.some((t) => t.status === "todo" && !t.remind_time);

  useEffect(() => {
    onTasksLoaded(tasks);
  }, [tasks, onTasksLoaded]);

  const canReorderOnto = (target: ChecklistTask) =>
    Boolean(
      draggingTask &&
        draggingTask.from === "today" &&
        !draggingTask.timed &&
        draggingTask.id !== target.id &&
        target.status === "todo" &&
        !target.remind_time,
    );

  return (
    <div className="flex h-full flex-col gap-4">
      <div className="flex items-center justify-between">
        <h2 className="text-base font-semibold tracking-tight">
          {formatViDate(data?.date ?? null)}
        </h2>
        {pendingReminders > 0 && (
          <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-500/15 px-2.5 py-0.5 text-xs font-medium text-amber-700 dark:text-amber-300">
            <AlarmClock className="h-3.5 w-3.5" />
            {pendingReminders} nhắc
          </span>
        )}
      </div>

      <OverdueBlock count={overdue.length} onOpenRollover={onOpenRollover} />

      <div className="flex-1 space-y-2 overflow-y-auto pr-1">
        {loading && !data ? (
          <div className="py-12 text-center text-sm text-muted-foreground">Đang tải…</div>
        ) : tasks.length === 0 ? (
          <div className="rounded-lg border border-dashed py-12 text-center text-sm text-muted-foreground">
            Hôm nay chưa có việc nào. Thêm 1–3 việc quan trọng nhất bên dưới.
          </div>
        ) : (
          <>
            {tasks.map((task) => (
              <TaskItem
                key={task.id}
                task={task}
                bucket="today"
                selected={selectedTaskId === task.id}
                editTrigger={editTrigger.id === task.id ? editTrigger.seq : 0}
                expandTrigger={expandTrigger.id === task.id ? expandTrigger.seq : 0}
                isDropBefore={dropBeforeId === task.id}
                onSelect={(t) => onSelectTask(t.id)}
                onContextMenuTask={onContextMenuTask}
                onDragStartTask={onDragStartTask}
                onDragEndTask={() => {
                  setDropBeforeId(null);
                  onDragEndTask();
                }}
                onDragOverReorder={(e, target) => {
                  if (!canReorderOnto(target)) return;
                  e.preventDefault();
                  e.dataTransfer.dropEffect = "move";
                  if (dropBeforeId !== target.id) setDropBeforeId(target.id);
                }}
                onDragLeaveReorder={() => {
                  if (dropBeforeId === task.id) setDropBeforeId(null);
                }}
                onDropReorder={(e, target) => {
                  if (!canReorderOnto(target) || !draggingTask) return;
                  e.preventDefault();
                  const id = draggingTask.id;
                  setDropBeforeId(null);
                  onDragEndTask();
                  void moveTask(id, "today", target.id);
                }}
                onToggleDone={(t) => void toggleDone(t)}
                onUpdateTask={(input) => void updateTask(input)}
                onSetReminder={setReminder}
                onSnooze={snoozeTask}
                onMove={(id, target) => {
                  void moveTask(id, target).then((ok) => {
                    if (ok && target !== "today") onMovedWithUndo(task, "today", target);
                  });
                }}
                onDelete={(id) => {
                  void deleteTask(id).then(() => onDeletedWithUndo(task, "today"));
                }}
              />
            ))}
            {draggingTask && draggingTask.from === "today" && !draggingTask.timed && hasUntimedTodo && (
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  e.dataTransfer.dropEffect = "move";
                  if (dropBeforeId !== "end") setDropBeforeId("end");
                }}
                onDragLeave={() => {
                  if (dropBeforeId === "end") setDropBeforeId(null);
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  const id = draggingTask.id;
                  setDropBeforeId(null);
                  onDragEndTask();
                  void moveTask(id, "today", null);
                }}
                className={`rounded-md border border-dashed py-2 text-center text-xs transition-colors ${
                  dropBeforeId === "end"
                    ? "border-primary bg-primary/10 text-primary"
                    : "border-muted-foreground/30 text-muted-foreground"
                }`}
              >
                Thả vào đây để đưa xuống cuối nhóm
              </div>
            )}
          </>
        )}
      </div>

      <TaskInput
        placeholder="Thêm việc cho Hôm nay… (gõ @14:30 để hẹn giờ)"
        target="today"
        error={error}
        onClearError={clearError}
        onSubmit={async (payload, overrideTarget) => {
          const created = await addTask(payload, overrideTarget);
          return created !== null;
        }}
      />
    </div>
  );
}
