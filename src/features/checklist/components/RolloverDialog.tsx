import { useEffect, useMemo, useState } from "react";
import { AlertTriangle, Repeat, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { checklistApi } from "../api";
import {
  parseChecklistError,
  type ChecklistSummary,
  type ChecklistTask,
  type RolloverAction,
} from "../types";

interface RolloverDialogProps {
  open: boolean;
  summary: ChecklistSummary | null;
  onDefer: () => void;
  onResolved: () => void;
}

const ACTION_OPTIONS: { value: RolloverAction; label: string }[] = [
  { value: "today", label: "Hôm nay" },
  { value: "tomorrow", label: "Ngày mai" },
  { value: "backlog", label: "Kho chứa" },
  { value: "drop", label: "Bỏ" },
];

function buildSmartAllToday(
  tasks: ChecklistTask[],
  summary: ChecklistSummary | null,
): { map: Record<number, RolloverAction>; overflowCount: number } {
  const limit = summary?.today.limit ?? 0;
  let todayRemain = limit > 0 ? Math.max(0, limit - (summary?.today.n ?? 0)) : Infinity;
  let tomorrowRemain = limit > 0 ? Math.max(0, limit - (summary?.tomorrow.n ?? 0)) : Infinity;

  const map: Record<number, RolloverAction> = {};
  let overflowCount = 0;
  for (const t of tasks) {
    if (todayRemain > 0) {
      map[t.id] = "today";
      if (todayRemain !== Infinity) todayRemain -= 1;
    } else if (tomorrowRemain > 0) {
      map[t.id] = "tomorrow";
      if (tomorrowRemain !== Infinity) tomorrowRemain -= 1;
      overflowCount += 1;
    } else {
      map[t.id] = "backlog";
      overflowCount += 1;
    }
  }
  return { map, overflowCount };
}

export function RolloverDialog({ open, summary, onDefer, onResolved }: RolloverDialogProps) {
  const [tasks, setTasks] = useState<ChecklistTask[]>([]);
  const [decisions, setDecisions] = useState<Record<number, RolloverAction>>({});
  const [overflowNote, setOverflowNote] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setLoading(true);
    setErrorMsg(null);
    setOverflowNote(null);
    void checklistApi
      .getPendingRollover()
      .then((list) => {
        setTasks(list);
        const { map, overflowCount } = buildSmartAllToday(list, summary);
        setDecisions(map);
        if (overflowCount > 0) {
          setOverflowNote(
            `Hôm nay sắp đầy giới hạn — ${overflowCount} việc dư đã được đề xuất sang Ngày mai / Kho chứa.`,
          );
        }
      })
      .catch((err) => setErrorMsg(parseChecklistError(err).message))
      .finally(() => setLoading(false));
  }, [open, summary]);

  const counts = useMemo(() => {
    let addToday = 0;
    let addTomorrow = 0;
    for (const t of tasks) {
      const a = decisions[t.id];
      if (a === "today") addToday += 1;
      if (a === "tomorrow") addTomorrow += 1;
    }
    return { addToday, addTomorrow };
  }, [tasks, decisions]);

  if (!open) return null;

  const limit = summary?.today.limit ?? 0;
  const todayAfter = (summary?.today.n ?? 0) + counts.addToday;
  const tomorrowAfter = (summary?.tomorrow.n ?? 0) + counts.addTomorrow;
  const todayOver = limit > 0 && todayAfter > limit;
  const tomorrowOver = limit > 0 && tomorrowAfter > limit;

  const applyAllToday = () => {
    const { map, overflowCount } = buildSmartAllToday(tasks, summary);
    setDecisions(map);
    setErrorMsg(null);
    setOverflowNote(
      overflowCount > 0
        ? `Vượt giới hạn Hôm nay (${limit} việc) — ${overflowCount} việc dư đã tự đề xuất sang Ngày mai / Kho chứa.`
        : null,
    );
  };

  const applyAllBacklog = () => {
    const next: Record<number, RolloverAction> = {};
    for (const t of tasks) next[t.id] = "backlog";
    setDecisions(next);
    setErrorMsg(null);
    setOverflowNote(null);
  };

  const handleConfirm = async () => {
    if (submitting || tasks.length === 0) return;
    setSubmitting(true);
    setErrorMsg(null);
    try {
      await checklistApi.resolveRollover(
        tasks.map((t) => ({ id: t.id, action: decisions[t.id] ?? "backlog" })),
      );
      onResolved();
    } catch (err) {
      const parsed = parseChecklistError(err);
      setErrorMsg(
        parsed.code === "LimitReached"
          ? `Vượt giới hạn ${parsed.limit ?? ""} việc cho ngày ${parsed.day ?? "đích"}. Vui lòng đẩy bớt sang Ngày mai hoặc Kho chứa.`
          : parsed.message,
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
      onKeyDown={(e) => {
        if (e.key === "Escape") onDefer();
      }}
    >
      <div className="flex max-h-[85vh] w-full max-w-2xl flex-col rounded-xl border bg-card shadow-xl">
        <div className="flex items-center justify-between border-b px-5 py-3.5">
          <div>
            <h3 className="text-base font-semibold">
              Còn {tasks.length} việc chưa xong từ hôm trước
            </h3>
            <p className="text-xs text-muted-foreground">
              Việc chưa xong không tự động trôi sang hôm nay — bạn quyết định từng việc.
            </p>
          </div>
          <Button type="button" variant="ghost" size="icon" onClick={onDefer} aria-label="Để sau">
            <X className="h-4 w-4" />
          </Button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-b bg-muted/30 px-5 py-2.5 text-xs">
          <div className="flex items-center gap-2">
            <Button type="button" size="sm" variant="secondary" className="h-7 text-xs" onClick={applyAllToday}>
              Tất cả → Hôm nay
            </Button>
            <Button type="button" size="sm" variant="ghost" className="h-7 text-xs" onClick={applyAllBacklog}>
              Tất cả → Kho chứa
            </Button>
          </div>
          <div className="flex items-center gap-3 text-muted-foreground">
            <span className={todayOver ? "font-semibold text-destructive" : ""}>
              Hôm nay: {todayAfter}
              {limit > 0 ? `/${limit}` : ""}
            </span>
            <span className={tomorrowOver ? "font-semibold text-destructive" : ""}>
              Ngày mai: {tomorrowAfter}
              {limit > 0 ? `/${limit}` : ""}
            </span>
          </div>
        </div>

        <div className="flex-1 space-y-2.5 overflow-y-auto px-5 py-4">
          {overflowNote && (
            <div className="flex items-center gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-800 dark:text-amber-200">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              <span>{overflowNote}</span>
            </div>
          )}

          {errorMsg && (
            <div className="rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive">
              {errorMsg}
            </div>
          )}

          {loading ? (
            <div className="py-10 text-center text-sm text-muted-foreground">Đang tải…</div>
          ) : (
            tasks.map((task) => {
              const selected = decisions[task.id] ?? "backlog";
              const nextRollover = task.rollover_count + 1;
              const showNudge =
                task.rollover_count >= 3 ||
                (nextRollover >= 3 && (selected === "today" || selected === "tomorrow"));

              return (
                <div key={task.id} className="space-y-2 rounded-lg border bg-background p-3">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="text-sm font-medium">{task.title}</div>
                      <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                        {task.plan_date && <span>Ngày cũ: {task.plan_date}</span>}
                        {task.remind_time && <span>· ⏰ {task.remind_time}</span>}
                        {task.rollover_count > 0 && (
                          <span className="inline-flex items-center gap-1">
                            · <Repeat className="h-3 w-3" /> đã lùi {task.rollover_count} lần
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="flex shrink-0 flex-wrap items-center gap-1">
                      {ACTION_OPTIONS.map((opt) => (
                        <button
                          key={opt.value}
                          type="button"
                          onClick={() => {
                            setDecisions((prev) => ({ ...prev, [task.id]: opt.value }));
                            setErrorMsg(null);
                          }}
                          className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                            selected === opt.value
                              ? opt.value === "drop"
                                ? "bg-destructive text-destructive-foreground"
                                : "bg-primary text-primary-foreground"
                              : "bg-muted text-muted-foreground hover:text-foreground"
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {showNudge && (
                    <div className="rounded bg-amber-500/10 px-2.5 py-1.5 text-xs text-amber-800 dark:text-amber-200">
                      Việc này đã lùi {Math.max(task.rollover_count, 3)} lần – chia nhỏ hoặc để vào
                      Kho chứa?
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>

        <div className="flex items-center justify-end gap-2 border-t px-5 py-3">
          <Button type="button" variant="ghost" size="sm" onClick={onDefer} disabled={submitting}>
            Để sau
          </Button>
          <Button
            type="button"
            size="sm"
            onClick={() => void handleConfirm()}
            disabled={submitting || loading || tasks.length === 0 || todayOver || tomorrowOver}
          >
            {submitting ? "Đang lưu…" : "Xác nhận"}
          </Button>
        </div>
      </div>
    </div>
  );
}

