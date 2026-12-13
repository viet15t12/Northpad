import { useCallback, useEffect, useState } from "react";
import { CheckCircle2, ChevronLeft, ChevronRight, RotateCcw, XCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { checklistApi } from "../api";
import { parseChecklistError, type ChecklistTask, type DataTabKind } from "../types";

interface HistoryTabProps {
  onMutate: () => void;
}

const PAGE_SIZE = 50;

export function HistoryTab({ onMutate }: HistoryTabProps) {
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [page, setPage] = useState(0);
  const [items, setItems] = useState<ChecklistTask[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await checklistApi.getHistory({
        from: from || undefined,
        to: to || undefined,
        limit: PAGE_SIZE,
        offset: page * PAGE_SIZE,
      });
      setItems(res.items);
      setTotal(res.total);
      setErrorMsg(null);
    } catch (err) {
      setErrorMsg(parseChecklistError(err).message);
    } finally {
      setLoading(false);
    }
  }, [from, to, page]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleRestore = async (id: number, target: DataTabKind) => {
    try {
      setErrorMsg(null);
      await checklistApi.restoreTask(id, target);
      await load();
      onMutate();
    } catch (err) {
      const parsed = parseChecklistError(err);
      setErrorMsg(
        parsed.code === "LimitReached"
          ? `Ngày đích đã đạt giới hạn ${parsed.limit ?? ""} việc — thử khôi phục vào Kho chứa.`
          : parsed.message,
      );
    }
  };

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  return (
    <div className="flex h-full flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-base font-semibold tracking-tight">Lịch sử</h2>
          <p className="text-xs text-muted-foreground">
            Các việc đã xong hoặc đã bỏ — có thể khôi phục bất cứ lúc nào.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <label className="inline-flex items-center gap-1 text-muted-foreground">
            Từ:
            <input
              type="date"
              value={from}
              onChange={(e) => {
                setFrom(e.target.value);
                setPage(0);
              }}
              className="rounded border bg-card px-2 py-1 text-xs text-foreground outline-none focus:border-primary"
            />
          </label>
          <label className="inline-flex items-center gap-1 text-muted-foreground">
            Đến:
            <input
              type="date"
              value={to}
              onChange={(e) => {
                setTo(e.target.value);
                setPage(0);
              }}
              className="rounded border bg-card px-2 py-1 text-xs text-foreground outline-none focus:border-primary"
            />
          </label>
          {(from || to) && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-7 px-2 text-xs"
              onClick={() => {
                setFrom("");
                setTo("");
                setPage(0);
              }}
            >
              Xoá lọc
            </Button>
          )}
        </div>
      </div>

      {errorMsg && (
        <div className="flex items-center justify-between rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-800 dark:text-amber-200">
          <span>{errorMsg}</span>
          <button type="button" onClick={() => setErrorMsg(null)} className="underline">
            Đóng
          </button>
        </div>
      )}

      <div className="flex-1 space-y-2 overflow-y-auto pr-1">
        {loading && items.length === 0 ? (
          <div className="py-12 text-center text-sm text-muted-foreground">Đang tải…</div>
        ) : items.length === 0 ? (
          <div className="rounded-lg border border-dashed py-12 text-center text-sm text-muted-foreground">
            Chưa có mục lịch sử nào trong khoảng thời gian này.
          </div>
        ) : (
          items.map((task) => {
            const isDone = task.status === "done";
            const ts = (task.completed_at ?? task.updated_at).slice(0, 16);
            return (
              <div
                key={task.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-card/70 px-3 py-2.5 text-sm"
              >
                <div className="flex min-w-0 flex-1 items-start gap-2.5">
                  {isDone ? (
                    <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                  ) : (
                    <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-medium text-muted-foreground line-through">
                      {task.title}
                    </div>
                    <div className="mt-0.5 text-xs text-muted-foreground">
                      {isDone ? "Đã xong" : "Đã bỏ"} · {ts}
                      {task.plan_date ? ` · Ngày gốc ${task.plan_date}` : ""}
                    </div>
                  </div>
                </div>

                <div className="flex shrink-0 items-center gap-1">
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    className="h-6 gap-1 px-2 text-xs"
                    onClick={() => void handleRestore(task.id, "today")}
                  >
                    <RotateCcw className="h-3 w-3" />
                    Hôm nay
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    className="h-6 px-2 text-xs"
                    onClick={() => void handleRestore(task.id, "backlog")}
                  >
                    Kho chứa
                  </Button>
                </div>
              </div>
            );
          })
        )}
      </div>

      {totalPages > 1 && (
        <div className="flex items-center justify-between text-xs text-muted-foreground">
          <span>
            Trang {page + 1}/{totalPages} ({total} mục)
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
    </div>
  );
}

