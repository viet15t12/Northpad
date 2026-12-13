import { useCallback, useEffect, useState } from "react";
import { Calendar, ChevronDown, ChevronUp, Plus, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { checklistApi } from "../api";
import { parseChecklistError, type ChecklistTask, type DataTabKind } from "../types";

interface PickFromBacklogProps {
  target: DataTabKind;
  tomorrowDate?: string;
  onPicked: () => void;
}

export function PickFromBacklog({ target, tomorrowDate, onPicked }: PickFromBacklogProps) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [items, setItems] = useState<ChecklistTask[]>([]);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await checklistApi.getTab("backlog", { limit: 30, search });
      setItems(res.tasks);
    } catch {
      // ignore
    } finally {
      setLoading(false);
    }
  }, [search]);

  useEffect(() => {
    if (open) {
      void load();
    }
  }, [open, load]);

  const pick = async (task: ChecklistTask) => {
    try {
      setErrorMsg(null);
      await checklistApi.moveTask({ id: task.id, target });
      setItems((prev) => prev.filter((t) => t.id !== task.id));
      onPicked();
    } catch (err) {
      const parsed = parseChecklistError(err);
      setErrorMsg(
        parsed.code === "LimitReached"
          ? `Đã đạt giới hạn ${parsed.limit ?? ""} việc cho ngày này.`
          : parsed.message,
      );
    }
  };

  return (
    <div className="rounded-lg border bg-card/60">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-center justify-between px-3 py-2 text-xs font-medium text-muted-foreground hover:text-foreground"
      >
        <span className="inline-flex items-center gap-1.5">
          <Plus className="h-3.5 w-3.5" />
          Nhặt việc từ Kho chứa
        </span>
        {open ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
      </button>

      {open && (
        <div className="space-y-2 border-t p-3">
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Lọc nhanh việc trong Kho chứa…"
              className="w-full rounded-md border bg-background py-1.5 pr-2.5 pl-8 text-xs text-foreground outline-none focus:border-primary"
            />
          </div>

          {errorMsg && (
            <div className="rounded border border-amber-500/40 bg-amber-500/10 px-2.5 py-1.5 text-xs text-amber-800 dark:text-amber-200">
              {errorMsg}
            </div>
          )}

          {loading ? (
            <div className="py-4 text-center text-xs text-muted-foreground">Đang tải…</div>
          ) : items.length === 0 ? (
            <div className="py-4 text-center text-xs text-muted-foreground">
              Không còn việc phù hợp trong Kho chứa.
            </div>
          ) : (
            <div className="max-h-52 space-y-1.5 overflow-y-auto pr-1">
              {items.map((task) => {
                const isHintDue =
                  Boolean(task.hint_date) &&
                  Boolean(tomorrowDate) &&
                  (task.hint_date as string) <= (tomorrowDate as string);
                return (
                  <div
                    key={task.id}
                    className={`flex items-center justify-between gap-2 rounded-md border px-2.5 py-1.5 text-xs ${
                      isHintDue ? "border-amber-500/40 bg-amber-500/5" : "bg-background"
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="truncate font-medium">{task.title}</div>
                      {task.hint_date && (
                        <div className="inline-flex items-center gap-1 text-[11px] text-muted-foreground">
                          <Calendar className="h-3 w-3" />
                          {task.hint_date}
                        </div>
                      )}
                    </div>
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      className="h-6 px-2 text-xs"
                      onClick={() => void pick(task)}
                    >
                      Nhặt
                    </Button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

