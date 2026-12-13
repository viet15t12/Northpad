import { useEffect, useState } from "react";
import { PickFromBacklog } from "../components/PickFromBacklog";
import { TaskInput } from "../components/TaskInput";
import { TaskItem } from "../components/TaskItem";
import { useChecklistTab } from "../hooks/useChecklist";
import type { ChecklistTask, DataTabKind, DraggedTaskInfo } from "../types";

interface TomorrowTabProps {
  tomorrowDate?: string;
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
  onMutate: () => void;
}

function formatViDate(isoDate: string | null): string {
  if (!isoDate) return "Ngày mai";
  const [y, m, d] = isoDate.split("-").map(Number);
  const dt = new Date(y, (m ?? 1) - 1, d ?? 1);
  const weekday = new Intl.DateTimeFormat("vi-VN", { weekday: "long" }).format(dt);
  const cap = weekday.charAt(0).toUpperCase() + weekday.slice(1);
  return `${cap}, ${String(d).padStart(2, "0")}/${String(m).padStart(2, "0")}`;
}

export function TomorrowTab({
  tomorrowDate,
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
  onMutate,
}: TomorrowTabProps) {
  const {
    data,
    loading,
    error,
    clearError,
    reload,
    addTask,
    toggleDone,
    updateTask,
    moveTask,
    setReminder,
    snoozeTask,
    deleteTask,
  } = useChecklistTab("tomorrow", onMutate);
  const [dropBeforeId, setDropBeforeId] = useState<number | "end" | null>(null);

  const tasks = data?.tasks ?? [];
  const hasUntimedTodo = tasks.some((t) => t.status === "todo" && !t.remind_time);

  useEffect(() => {
    onTasksLoaded(tasks);
  }, [tasks, onTasksLoaded]);

  const canReorderOnto = (target: ChecklistTask) =>
    Boolean(
      draggingTask &&
        draggingTask.from === "tomorrow" &&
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
      </div>

      <PickFromBacklog
        target="tomorrow"
        tomorrowDate={tomorrowDate}
        onPicked={() => {
          void reload();
          onMutate();
        }}
      />

      <div className="flex-1 space-y-2 overflow-y-auto pr-1">
        {loading && !data ? (
          <div className="py-12 text-center text-sm text-muted-foreground">Đang tải…</div>
        ) : tasks.length === 0 ? (
          <div className="rounded-lg border border-dashed py-12 text-center text-sm text-muted-foreground">
            Ngày mai đang trống. Chuẩn bị trước vài việc hoặc nhặt từ Kho chứa.
          </div>
        ) : (
          <>
            {tasks.map((task) => (
              <TaskItem
                key={task.id}
                task={task}
                bucket="tomorrow"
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
                  void moveTask(id, "tomorrow", target.id);
                }}
                onToggleDone={(t) => void toggleDone(t)}
                onUpdateTask={(input) => void updateTask(input)}
                onSetReminder={setReminder}
                onSnooze={snoozeTask}
                onMove={(id, target) => {
                  void moveTask(id, target).then((ok) => {
                    if (ok && target !== "tomorrow") onMovedWithUndo(task, "tomorrow", target);
                  });
                }}
                onDelete={(id) => {
                  void deleteTask(id).then(() => onDeletedWithUndo(task, "tomorrow"));
                }}
              />
            ))}
            {draggingTask &&
              draggingTask.from === "tomorrow" &&
              !draggingTask.timed &&
              hasUntimedTodo && (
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
                    void moveTask(id, "tomorrow", null);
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
        placeholder="Thêm việc cho Ngày mai… (gõ @09:00 để hẹn giờ)"
        target="tomorrow"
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
