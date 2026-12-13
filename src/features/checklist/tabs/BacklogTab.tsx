import { useState } from "react";
import { Calendar, ChevronLeft, ChevronRight, Plus, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { TaskItem } from "../components/TaskItem";
import { useChecklistTab } from "../hooks/useChecklist";

interface BacklogTabProps {
  tomorrowDate?: string;
  onMutate: () => void;
}

const PAGE_SIZE = 50;

export function BacklogTab({ tomorrowDate, onMutate }: BacklogTabProps) {
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(0);
  const [title, setTitle] = useState("");
  const [hintDate, setHintDate] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const {
    data,
    loading,
    error,
    clearError,
    addTask,
    updateTask,
    moveTask,
    deleteTask,
  } = useChecklistTab("backlog", onMutate, {
    offset: page * PAGE_SIZE,
    limit: PAGE_SIZE,
    search,
  });

  const tasks = data?.tasks ?? [];
  const total = data?.total ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = title.trim();
    if (!trimmed || submitting) return;
    setSubmitting(true);
    const created = await addTask({
      title: trimmed,
      hint_date: hintDate.trim() ? hintDate.trim() : null,
    });
    setSubmitting(false);
    if (created) {
      setTitle("");
      setHintDate("");
    }
  };

  return (
    <div className="flex h-full flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-base font-semibold tracking-tight">Kho chứa</h2>
          <p className="text-xs text-muted-foreground">
            Việc chưa xếp lịch hoặc dài hạn — không giới hạn số lượng.
          </p>
        </div>
        <div className="relative w-56">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
          <input
            type="text"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(0);
            }}
            placeholder="Tìm trong Kho chứa…"
            className="w-full rounded-md border bg-card py-1.5 pr-2.5 pl-8 text-xs text-foreground outline-none focus:border-primary"
          />
        </div>
      </div>

      {error && (
        <div className="flex items-center justify-between rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-800 dark:text-amber-200">
          <span>
            {error.code === "LimitReached"
              ? `Ngày đích đã đạt giới hạn ${error.limit ?? ""} việc.`
              : error.message}
          </span>
          <button type="button" onClick={clearError} className="underline">
            Đóng
          </button>
        </div>
      )}

      <div className="flex-1 space-y-2 overflow-y-auto pr-1">
        {loading && !data ? (
          <div className="py-12 text-center text-sm text-muted-foreground">Đang tải…</div>
        ) : tasks.length === 0 ? (
          <div className="rounded-lg border border-dashed py-12 text-center text-sm text-muted-foreground">
            {search.trim()
              ? "Không tìm thấy việc phù hợp trong Kho chứa."
              : "Kho chứa đang trống. Nghĩ ra việc gì cứ ghi nhanh vào đây (Ctrl+Shift+N)."}
          </div>
        ) : (
          tasks.map((task) => (
            <TaskItem
              key={task.id}
              task={task}
              bucket="backlog"
              tomorrowDate={tomorrowDate}
              onUpdateTask={(input) => void updateTask(input)}
              onMove={(id, target) => void moveTask(id, target)}
              onDelete={(id) => void deleteTask(id)}
            />
          ))
        )}
      </div>

      {totalPages > 1 && (
        <div className="flex items-center justify-between text-xs text-muted-foreground">
          <span>
            Trang {page + 1}/{totalPages} ({total} việc)
          </span>
          <div className="flex items-center gap-1">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={page === 0}
              onClick={() => setPage((p) => Math.max(0, p - 1))}
            >
              <ChevronLeft className="h-3.5 w-3.5" />
              Trước
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={page + 1 >= totalPages}
              onClick={() => setPage((p) => p + 1)}
            >
              Sau
              <ChevronRight className="h-3.5 w-3.5" />
            </Button>
          </div>
        </div>
      )}

      <form
        onSubmit={(e) => void handleAdd(e)}
        className="flex flex-wrap items-center gap-2 rounded-lg border bg-card px-3 py-2 focus-within:border-primary"
      >
        <Plus className="h-4 w-4 shrink-0 text-muted-foreground" />
        <input
          type="text"
          value={title}
          maxLength={300}
          disabled={submitting}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="Ghi nhanh việc vào Kho chứa…"
          className="min-w-[180px] flex-1 bg-transparent text-sm text-foreground outline-none placeholder:text-muted-foreground"
        />
        <label
          className="inline-flex items-center gap-1 rounded border bg-background px-2 py-1 text-xs text-muted-foreground"
          title="Ngày gợi ý (tuỳ chọn)"
        >
          <Calendar className="h-3 w-3" />
          <input
            type="date"
            value={hintDate}
            onChange={(e) => setHintDate(e.target.value)}
            className="bg-transparent text-xs text-foreground outline-none"
          />
        </label>
        <Button type="submit" size="sm" disabled={!title.trim() || submitting}>
          Lưu kho
        </Button>
      </form>
    </div>
  );
}
