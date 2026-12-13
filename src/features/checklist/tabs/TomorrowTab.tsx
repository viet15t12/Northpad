import { TaskInput } from "../components/TaskInput";
import { TaskItem } from "../components/TaskItem";
import { useChecklistTab } from "../hooks/useChecklist";

interface TomorrowTabProps {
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

export function TomorrowTab({ onMutate }: TomorrowTabProps) {
  const { data, loading, error, clearError, addTask, toggleDone, updateTitle, deleteTask } =
    useChecklistTab("tomorrow", onMutate);

  const tasks = data?.tasks ?? [];

  return (
    <div className="flex h-full flex-col gap-4">
      <div className="flex items-center justify-between">
        <h2 className="text-base font-semibold tracking-tight">
          {formatViDate(data?.date ?? null)}
        </h2>
      </div>

      <div className="flex-1 space-y-2 overflow-y-auto pr-1">
        {loading && !data ? (
          <div className="py-12 text-center text-sm text-muted-foreground">Đang tải…</div>
        ) : tasks.length === 0 ? (
          <div className="rounded-lg border border-dashed py-12 text-center text-sm text-muted-foreground">
            Ngày mai đang trống. Chuẩn bị trước vài việc quan trọng nếu cần.
          </div>
        ) : (
          tasks.map((task) => (
            <TaskItem
              key={task.id}
              task={task}
              onToggleDone={(t) => void toggleDone(t)}
              onUpdateTitle={(id, title) => void updateTitle(id, title)}
              onDelete={(id) => void deleteTask(id)}
            />
          ))
        )}
      </div>

      <TaskInput
        placeholder="Thêm việc cho Ngày mai…"
        target="tomorrow"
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

