import { AlarmClock, AlertTriangle } from "lucide-react";
import { TaskInput } from "../components/TaskInput";
import { TaskItem } from "../components/TaskItem";
import { useChecklistTab } from "../hooks/useChecklist";

interface TodayTabProps {
  pendingReminders: number;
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

export function TodayTab({ pendingReminders, onMutate }: TodayTabProps) {
  const {
    data,
    loading,
    error,
    clearError,
    addTask,
    toggleDone,
    updateTask,
    moveTask,
    deleteTask,
  } = useChecklistTab("today", onMutate);

  const tasks = data?.tasks ?? [];
  const overdue = data?.overdue ?? [];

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

      {overdue.length > 0 && (
        <div className="flex items-center justify-between rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-800 dark:text-amber-200">
          <span className="inline-flex items-center gap-1.5 font-medium">
            <AlertTriangle className="h-3.5 w-3.5" />
            Quá hạn ({overdue.length} việc chưa xong từ hôm trước)
          </span>
          <span className="text-muted-foreground">Hộp thoại rollover sẽ bổ sung ở M4</span>
        </div>
      )}

      <div className="flex-1 space-y-2 overflow-y-auto pr-1">
        {loading && !data ? (
          <div className="py-12 text-center text-sm text-muted-foreground">Đang tải…</div>
        ) : tasks.length === 0 ? (
          <div className="rounded-lg border border-dashed py-12 text-center text-sm text-muted-foreground">
            Hôm nay chưa có việc nào. Thêm 1–3 việc quan trọng nhất bên dưới.
          </div>
        ) : (
          tasks.map((task) => (
            <TaskItem
              key={task.id}
              task={task}
              bucket="today"
              onToggleDone={(t) => void toggleDone(t)}
              onUpdateTask={(input) => void updateTask(input)}
              onMove={(id, target) => void moveTask(id, target)}
              onDelete={(id) => void deleteTask(id)}
            />
          ))
        )}
      </div>

      <TaskInput
        placeholder="Thêm việc cho Hôm nay…"
        target="today"
        error={error}
        onClearError={clearError}
        onSubmit={async (title, overrideTarget) => {
          const created = await addTask({ title }, overrideTarget);
          return created !== null;
        }}
      />
    </div>
  );
}
