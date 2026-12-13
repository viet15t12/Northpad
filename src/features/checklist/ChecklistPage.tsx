import { useCallback, useEffect, useRef, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { Inbox, Settings } from "lucide-react";
import { Button } from "@/components/ui/button";
import { isTauriRuntime } from "@/lib/api";
import { checklistApi } from "./api";
import { QuickBacklogModal } from "./components/QuickBacklogModal";
import { RolloverDialog } from "./components/RolloverDialog";
import { useChecklistSummary } from "./hooks/useChecklist";
import { useToday } from "./hooks/useToday";
import { BacklogTab } from "./tabs/BacklogTab";
import { SettingsTab } from "./tabs/SettingsTab";
import { TodayTab } from "./tabs/TodayTab";
import { TomorrowTab } from "./tabs/TomorrowTab";
import {
  parseChecklistError,
  type ChecklistTab,
  type DataTabKind,
  type DraggedTaskInfo,
} from "./types";

function formatDayBadge(n: number, limit: number): string {
  return limit > 0 ? `${n}/${limit}` : `${n}`;
}

interface LimitToast {
  taskId: number;
  taskTitle: string;
  attemptedTarget: DataTabKind;
  limit?: number;
}

export function ChecklistPage() {
  const [activeTab, setActiveTab] = useState<ChecklistTab>("today");
  const [quickOpen, setQuickOpen] = useState(false);
  const [rolloverOpen, setRolloverOpen] = useState(false);
  const rolloverDismissedRef = useRef(false);
  const [tabVersion, setTabVersion] = useState(0);
  const [draggingTask, setDraggingTask] = useState<DraggedTaskInfo | null>(null);
  const [dropTab, setDropTab] = useState<DataTabKind | null>(null);
  const [limitToast, setLimitToast] = useState<LimitToast | null>(null);

  const { summary, refreshSummary } = useChecklistSummary();

  const handleDayChanged = useCallback(() => {
    // Ngày vừa đổi (qua 00:00 hoặc sau khi máy ngủ): cho phép hỏi rollover lại và tải mới tab
    rolloverDismissedRef.current = false;
    setTabVersion((v) => v + 1);
    void refreshSummary();
  }, [refreshSummary]);

  useToday(handleDayChanged);

  // Lắng nghe sự kiện realtime từ sidecar checklist-reminderd (Xong / Hoãn từ thông báo, đổi ngày)
  useEffect(() => {
    if (!isTauriRuntime()) return;
    let active = true;
    const unlisteners: (() => void)[] = [];

    const setup = async () => {
      const u1 = await listen("checklist://changed", () => {
        if (!active) return;
        setTabVersion((v) => v + 1);
        void refreshSummary();
      });
      const u2 = await listen("checklist://day-changed", () => {
        if (!active) return;
        handleDayChanged();
      });
      unlisteners.push(u1, u2);
    };
    void setup();

    return () => {
      active = false;
      for (const u of unlisteners) u();
    };
  }, [refreshSummary, handleDayChanged]);

  // Tự mở RolloverDialog khi phát hiện việc quá hạn (không hỏi lặp trong cùng phiên sau khi bấm "Để sau")
  useEffect(() => {
    if (summary && summary.overdue_count > 0 && !rolloverDismissedRef.current) {
      setRolloverOpen(true);
    }
  }, [summary]);

  // Ctrl+Shift+N: ghi nhanh vào Kho chứa từ mọi tab (mục 3.4 & 4.4)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === "n") {
        e.preventDefault();
        setQuickOpen(true);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const moveDraggedToTab = async (task: DraggedTaskInfo, target: DataTabKind) => {
    if (task.from === target) return;
    try {
      setLimitToast(null);
      await checklistApi.moveTask({ id: task.id, target });
      await refreshSummary();
      setTabVersion((v) => v + 1);
    } catch (err) {
      const parsed = parseChecklistError(err);
      if (parsed.code === "LimitReached") {
        setLimitToast({
          taskId: task.id,
          taskTitle: task.title,
          attemptedTarget: target,
          limit: parsed.limit,
        });
      }
    }
  };

  const tabDropHandlers = (target: DataTabKind) => ({
    onDragOver: (e: React.DragEvent) => {
      if (!draggingTask || draggingTask.from === target) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = "move";
      if (dropTab !== target) setDropTab(target);
    },
    onDragLeave: () => {
      if (dropTab === target) setDropTab(null);
    },
    onDrop: (e: React.DragEvent) => {
      e.preventDefault();
      setDropTab(null);
      if (!draggingTask || draggingTask.from === target) return;
      const task = draggingTask;
      setDraggingTask(null);
      void moveDraggedToTab(task, target);
    },
  });

  const todayFull =
    summary !== null && summary.today.limit > 0 && summary.today.n >= summary.today.limit;
  const tomorrowFull =
    summary !== null && summary.tomorrow.limit > 0 && summary.tomorrow.n >= summary.tomorrow.limit;

  return (
    <div className="mx-auto flex h-full max-w-3xl flex-col gap-5">
      <header className="flex flex-wrap items-center justify-between gap-2 border-b pb-3">
        <div role="tablist" aria-label="Phân hệ Checklist" className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "today"}
            onClick={() => setActiveTab("today")}
            {...tabDropHandlers("today")}
            className={`inline-flex items-center gap-2 rounded-md px-3 py-1.5 text-sm font-medium transition-all ${
              dropTab === "today"
                ? "bg-primary/15 text-primary ring-2 ring-primary"
                : activeTab === "today"
                  ? "bg-secondary text-secondary-foreground"
                  : "text-muted-foreground hover:bg-muted/60 hover:text-foreground"
            }`}
          >
            <span>Hôm nay</span>
            {summary && (
              <span
                className={`rounded px-1.5 py-0.5 text-xs ${
                  todayFull
                    ? "bg-amber-500/20 text-amber-700 dark:text-amber-300"
                    : "bg-background/70 text-muted-foreground"
                }`}
              >
                {formatDayBadge(summary.today.n, summary.today.limit)}
              </span>
            )}
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "tomorrow"}
            onClick={() => setActiveTab("tomorrow")}
            {...tabDropHandlers("tomorrow")}
            className={`inline-flex items-center gap-2 rounded-md px-3 py-1.5 text-sm font-medium transition-all ${
              dropTab === "tomorrow"
                ? "bg-primary/15 text-primary ring-2 ring-primary"
                : activeTab === "tomorrow"
                  ? "bg-secondary text-secondary-foreground"
                  : "text-muted-foreground hover:bg-muted/60 hover:text-foreground"
            }`}
          >
            <span>Ngày mai</span>
            {summary && (
              <span
                className={`rounded px-1.5 py-0.5 text-xs ${
                  tomorrowFull
                    ? "bg-amber-500/20 text-amber-700 dark:text-amber-300"
                    : "bg-background/70 text-muted-foreground"
                }`}
              >
                {formatDayBadge(summary.tomorrow.n, summary.tomorrow.limit)}
              </span>
            )}
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "backlog"}
            onClick={() => setActiveTab("backlog")}
            {...tabDropHandlers("backlog")}
            className={`inline-flex items-center gap-2 rounded-md px-3 py-1.5 text-sm font-medium transition-all ${
              dropTab === "backlog"
                ? "bg-primary/15 text-primary ring-2 ring-primary"
                : activeTab === "backlog"
                  ? "bg-secondary text-secondary-foreground"
                  : "text-muted-foreground hover:bg-muted/60 hover:text-foreground"
            }`}
          >
            <span>Kho chứa</span>
            {summary && (
              <span className="inline-flex items-center gap-1 rounded bg-background/70 px-1.5 py-0.5 text-xs text-muted-foreground">
                {summary.backlog_count}
                {summary.hint_count > 0 && (
                  <span
                    className="h-1.5 w-1.5 rounded-full bg-amber-500"
                    title={`${summary.hint_count} việc đến ngày gợi ý`}
                  />
                )}
              </span>
            )}
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "history"}
            onClick={() => setActiveTab("history")}
            className={`inline-flex items-center gap-2 rounded-md px-3 py-1.5 text-sm font-medium transition-colors ${
              activeTab === "history"
                ? "bg-secondary text-secondary-foreground"
                : "text-muted-foreground hover:bg-muted/60 hover:text-foreground"
            }`}
          >
            <span>Lịch sử</span>
          </button>
        </div>

        <div className="flex items-center gap-1">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => setQuickOpen(true)}
            title="Ghi nhanh vào Kho chứa (Ctrl+Shift+N)"
            className="h-8 gap-1.5 text-xs text-muted-foreground hover:text-foreground"
          >
            <Inbox className="h-3.5 w-3.5" />
            Ghi nhanh
          </Button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "settings"}
            aria-label="Cài đặt Checklist"
            title="Cài đặt Checklist (giới hạn ngày…)"
            onClick={() => setActiveTab("settings")}
            className={`rounded-md p-2 transition-colors ${
              activeTab === "settings"
                ? "bg-secondary text-secondary-foreground"
                : "text-muted-foreground hover:bg-muted/60 hover:text-foreground"
            }`}
          >
            <Settings className="h-4 w-4" />
          </button>
        </div>
      </header>

      {limitToast && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-800 dark:text-amber-200">
          <span>
            {limitToast.attemptedTarget === "today" ? "Hôm nay" : "Ngày mai"} đã đạt giới hạn{" "}
            <strong>{limitToast.limit}</strong> việc — không thể chuyển &ldquo;{limitToast.taskTitle}
            &rdquo;.
          </span>
          <div className="flex items-center gap-1.5">
            {limitToast.attemptedTarget === "today" && (
              <Button
                type="button"
                size="sm"
                variant="secondary"
                className="h-6 px-2 text-xs"
                onClick={() =>
                  void moveDraggedToTab(
                    {
                      id: limitToast.taskId,
                      title: limitToast.taskTitle,
                      from: "backlog",
                      timed: false,
                    },
                    "tomorrow",
                  )
                }
              >
                Đẩy sang Ngày mai
              </Button>
            )}
            <Button
              type="button"
              size="sm"
              variant="secondary"
              className="h-6 px-2 text-xs"
              onClick={() =>
                void moveDraggedToTab(
                  {
                    id: limitToast.taskId,
                    title: limitToast.taskTitle,
                    from: "today",
                    timed: false,
                  },
                  "backlog",
                )
              }
            >
              Để vào Kho chứa
            </Button>
            <button
              type="button"
              onClick={() => setLimitToast(null)}
              className="ml-1 underline opacity-80 hover:opacity-100"
            >
              Đóng
            </button>
          </div>
        </div>
      )}

      {/* Chỉ mount tab đang hiển thị để tiết kiệm RAM (mục 4.2) */}
      <div className="min-h-0 flex-1">
        {activeTab === "today" && (
          <TodayTab
            key={`today-${tabVersion}`}
            pendingReminders={summary?.pending_reminders ?? 0}
            draggingTask={draggingTask}
            onDragStartTask={setDraggingTask}
            onDragEndTask={() => {
              setDraggingTask(null);
              setDropTab(null);
            }}
            onOpenRollover={() => setRolloverOpen(true)}
            onMutate={() => void refreshSummary()}
          />
        )}
        {activeTab === "tomorrow" && (
          <TomorrowTab
            key={`tomorrow-${tabVersion}`}
            tomorrowDate={summary?.tomorrow_date}
            draggingTask={draggingTask}
            onDragStartTask={setDraggingTask}
            onDragEndTask={() => {
              setDraggingTask(null);
              setDropTab(null);
            }}
            onMutate={() => void refreshSummary()}
          />
        )}
        {activeTab === "backlog" && (
          <BacklogTab
            key={`backlog-${tabVersion}`}
            tomorrowDate={summary?.tomorrow_date}
            draggingTask={draggingTask}
            onDragStartTask={setDraggingTask}
            onDragEndTask={() => {
              setDraggingTask(null);
              setDropTab(null);
            }}
            onMutate={() => void refreshSummary()}
          />
        )}
        {activeTab === "history" && (
          <div className="rounded-lg border border-dashed py-12 text-center text-sm text-muted-foreground">
            Tab <strong>Lịch sử</strong> sẽ được hoàn thiện ở bước <strong>M7</strong>.
          </div>
        )}
        {activeTab === "settings" && (
          <SettingsTab onSettingsChanged={() => void refreshSummary()} />
        )}
      </div>

      <QuickBacklogModal
        open={quickOpen}
        onClose={() => setQuickOpen(false)}
        onCreated={() => {
          void refreshSummary();
          setTabVersion((v) => v + 1);
        }}
      />

      <RolloverDialog
        open={rolloverOpen}
        summary={summary}
        onDefer={() => {
          rolloverDismissedRef.current = true;
          setRolloverOpen(false);
        }}
        onResolved={() => {
          setRolloverOpen(false);
          void refreshSummary();
          setTabVersion((v) => v + 1);
        }}
      />
    </div>
  );
}
