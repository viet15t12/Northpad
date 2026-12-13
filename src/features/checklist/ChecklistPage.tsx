import { useCallback, useEffect, useRef, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { Inbox, RotateCcw, Settings } from "lucide-react";
import { Button } from "@/components/ui/button";
import { isTauriRuntime } from "@/lib/api";
import { useAppStore } from "@/store/useAppStore";
import { checklistApi } from "./api";
import { QuickBacklogModal } from "./components/QuickBacklogModal";
import { RolloverDialog } from "./components/RolloverDialog";
import { TaskContextMenu, type ContextMenuState } from "./components/TaskContextMenu";
import { useChecklistSummary } from "./hooks/useChecklist";
import { useChecklistShortcuts } from "./hooks/useShortcuts";
import { useToday } from "./hooks/useToday";
import { BacklogTab } from "./tabs/BacklogTab";
import { HistoryTab } from "./tabs/HistoryTab";
import { TodayTab } from "./tabs/TodayTab";
import { TomorrowTab } from "./tabs/TomorrowTab";
import {
  parseChecklistError,
  type ChecklistTab,
  type ChecklistTask,
  type DataTabKind,
  type DraggedTaskInfo,
} from "./types";

function formatDayBadge(n: number, limit: number): string {
  return limit > 0 ? `${n}/${limit}` : `${n}`;
}

function bucketLabel(b: DataTabKind): string {
  return b === "today" ? "Hôm nay" : b === "tomorrow" ? "Ngày mai" : "Kho chứa";
}

interface LimitToast {
  taskId: number;
  taskTitle: string;
  from: DataTabKind;
  attemptedTarget: DataTabKind;
  limit?: number;
}

interface UndoToast {
  message: string;
  onUndo: () => Promise<void>;
}

const BUCKET_ORDER: DataTabKind[] = ["today", "tomorrow", "backlog"];

export function ChecklistPage() {
  const setActiveSection = useAppStore((s) => s.setActiveSection);
  const [activeTab, setActiveTab] = useState<ChecklistTab>("today");
  const [quickOpen, setQuickOpen] = useState(false);
  const [rolloverOpen, setRolloverOpen] = useState(false);
  const rolloverDismissedRef = useRef(false);
  const [tabVersion, setTabVersion] = useState(0);
  const [draggingTask, setDraggingTask] = useState<DraggedTaskInfo | null>(null);
  const [dropTab, setDropTab] = useState<DataTabKind | null>(null);
  const [limitToast, setLimitToast] = useState<LimitToast | null>(null);
  const [undoToast, setUndoToast] = useState<UndoToast | null>(null);
  const undoTimerRef = useRef<number | undefined>(undefined);

  const [visibleTasks, setVisibleTasks] = useState<ChecklistTask[]>([]);
  const [selectedTaskId, setSelectedTaskId] = useState<number | null>(null);
  const [editTrigger, setEditTrigger] = useState<{ id: number; seq: number }>({ id: 0, seq: 0 });
  const [expandTrigger, setExpandTrigger] = useState<{ id: number; seq: number }>({
    id: 0,
    seq: 0,
  });
  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null);

  const { summary, refreshSummary } = useChecklistSummary();

  const showUndo = useCallback((message: string, onUndo: () => Promise<void>) => {
    window.clearTimeout(undoTimerRef.current);
    setUndoToast({ message, onUndo });
    undoTimerRef.current = window.setTimeout(() => {
      setUndoToast(null);
    }, 5000);
  }, []);

  useEffect(() => () => window.clearTimeout(undoTimerRef.current), []);

  const handleDayChanged = useCallback(() => {
    rolloverDismissedRef.current = false;
    setTabVersion((v) => v + 1);
    void refreshSummary();
  }, [refreshSummary]);

  useToday(handleDayChanged);

  // Lắng nghe sự kiện realtime từ sidecar checklist-reminderd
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

  // Tự mở RolloverDialog khi phát hiện việc quá hạn (không hỏi lặp trong cùng phiên)
  useEffect(() => {
    if (summary && summary.overdue_count > 0 && !rolloverDismissedRef.current) {
      setRolloverOpen(true);
    }
  }, [summary]);

  const handleMovedWithUndo = useCallback(
    (task: ChecklistTask, from: DataTabKind, to: DataTabKind) => {
      showUndo(`Đã chuyển "${task.title}" sang ${bucketLabel(to)}.`, async () => {
        await checklistApi.moveTask({ id: task.id, target: from });
        await refreshSummary();
        setTabVersion((v) => v + 1);
      });
    },
    [showUndo, refreshSummary],
  );

  const handleDeletedWithUndo = useCallback(
    (task: ChecklistTask, from: DataTabKind) => {
      showUndo(`Đã xoá "${task.title}".`, async () => {
        await checklistApi.restoreTask(task.id, from);
        await refreshSummary();
        setTabVersion((v) => v + 1);
      });
    },
    [showUndo, refreshSummary],
  );

  const moveTaskAndSync = useCallback(
    async (task: { id: number; title: string }, from: DataTabKind, target: DataTabKind) => {
      if (from === target) return;
      try {
        setLimitToast(null);
        await checklistApi.moveTask({ id: task.id, target });
        await refreshSummary();
        setTabVersion((v) => v + 1);
        showUndo(`Đã chuyển "${task.title}" sang ${bucketLabel(target)}.`, async () => {
          await checklistApi.moveTask({ id: task.id, target: from });
          await refreshSummary();
          setTabVersion((v) => v + 1);
        });
      } catch (err) {
        const parsed = parseChecklistError(err);
        if (parsed.code === "LimitReached") {
          setLimitToast({
            taskId: task.id,
            taskTitle: task.title,
            from,
            attemptedTarget: target,
            limit: parsed.limit,
          });
        }
      }
    },
    [refreshSummary, showUndo],
  );

  // Phím tắt mục 4.4
  useChecklistShortcuts({
    activeTab,
    modalOpen: quickOpen || rolloverOpen,
    onSelectTab: (tab) => {
      setActiveTab(tab);
      setSelectedTaskId(null);
      setVisibleTasks([]);
    },
    onOpenQuickBacklog: () => setQuickOpen(true),
    onFocusAddInput: () => {
      const el = document.querySelector<HTMLInputElement>('[data-checklist-add-input="true"]');
      el?.focus();
    },
    onArrow: (delta) => {
      if (visibleTasks.length === 0) return;
      const idx = visibleTasks.findIndex((t) => t.id === selectedTaskId);
      const nextIdx =
        idx === -1
          ? delta > 0
            ? 0
            : visibleTasks.length - 1
          : (idx + delta + visibleTasks.length) % visibleTasks.length;
      setSelectedTaskId(visibleTasks[nextIdx].id);
    },
    onToggleSelectedDone: () => {
      if (activeTab !== "today" && activeTab !== "tomorrow") return;
      const task = visibleTasks.find((t) => t.id === selectedTaskId);
      if (!task) return;
      void checklistApi.setDone(task.id, task.status !== "done").then(() => {
        setTabVersion((v) => v + 1);
        void refreshSummary();
      });
    },
    onOpenSelectedReminder: () => {
      if (activeTab !== "today" && activeTab !== "tomorrow") return;
      if (selectedTaskId !== null) {
        setExpandTrigger((prev) => ({ id: selectedTaskId, seq: prev.seq + 1 }));
      }
    },
    onMoveSelected: (dir) => {
      if (activeTab !== "today" && activeTab !== "tomorrow" && activeTab !== "backlog") return;
      const task = visibleTasks.find((t) => t.id === selectedTaskId);
      if (!task || task.status === "done") return;
      const curIdx = BUCKET_ORDER.indexOf(activeTab);
      const nextIdx = curIdx + dir;
      if (nextIdx < 0 || nextIdx >= BUCKET_ORDER.length) return;
      void moveTaskAndSync(task, activeTab, BUCKET_ORDER[nextIdx]);
    },
    onDeleteSelected: () => {
      if (activeTab !== "today" && activeTab !== "tomorrow" && activeTab !== "backlog") return;
      const task = visibleTasks.find((t) => t.id === selectedTaskId);
      if (!task) return;
      void checklistApi.deleteTask(task.id).then(() => {
        setTabVersion((v) => v + 1);
        void refreshSummary();
        handleDeletedWithUndo(task, activeTab);
      });
    },
  });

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
      void moveTaskAndSync(task, task.from, target);
    },
  });

  const handleContextMenuTask = useCallback(
    (e: React.MouseEvent, task: ChecklistTask, bucket: DataTabKind) => {
      setContextMenu({ x: e.clientX, y: e.clientY, task, bucket });
    },
    [],
  );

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
            aria-label="Mở cài đặt Checklist"
            title="Mở cài đặt Checklist trong trang Cài đặt"
            onClick={() => setActiveSection("settings")}
            className="rounded-md p-2 text-muted-foreground transition-colors hover:bg-muted/60 hover:text-foreground"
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
            {limitToast.attemptedTarget === "today" && limitToast.from !== "tomorrow" && (
              <Button
                type="button"
                size="sm"
                variant="secondary"
                className="h-6 px-2 text-xs"
                onClick={() =>
                  void moveTaskAndSync(
                    { id: limitToast.taskId, title: limitToast.taskTitle },
                    limitToast.from,
                    "tomorrow",
                  )
                }
              >
                Đẩy sang Ngày mai
              </Button>
            )}
            {limitToast.from !== "backlog" && (
              <Button
                type="button"
                size="sm"
                variant="secondary"
                className="h-6 px-2 text-xs"
                onClick={() =>
                  void moveTaskAndSync(
                    { id: limitToast.taskId, title: limitToast.taskTitle },
                    limitToast.from,
                    "backlog",
                  )
                }
              >
                Để vào Kho chứa
              </Button>
            )}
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
            selectedTaskId={selectedTaskId}
            editTrigger={editTrigger}
            expandTrigger={expandTrigger}
            draggingTask={draggingTask}
            onTasksLoaded={setVisibleTasks}
            onSelectTask={setSelectedTaskId}
            onContextMenuTask={handleContextMenuTask}
            onMovedWithUndo={handleMovedWithUndo}
            onDeletedWithUndo={handleDeletedWithUndo}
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
            selectedTaskId={selectedTaskId}
            editTrigger={editTrigger}
            expandTrigger={expandTrigger}
            draggingTask={draggingTask}
            onTasksLoaded={setVisibleTasks}
            onSelectTask={setSelectedTaskId}
            onContextMenuTask={handleContextMenuTask}
            onMovedWithUndo={handleMovedWithUndo}
            onDeletedWithUndo={handleDeletedWithUndo}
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
            selectedTaskId={selectedTaskId}
            editTrigger={editTrigger}
            expandTrigger={expandTrigger}
            draggingTask={draggingTask}
            onTasksLoaded={setVisibleTasks}
            onSelectTask={setSelectedTaskId}
            onContextMenuTask={handleContextMenuTask}
            onMovedWithUndo={handleMovedWithUndo}
            onDeletedWithUndo={handleDeletedWithUndo}
            onDragStartTask={setDraggingTask}
            onDragEndTask={() => {
              setDraggingTask(null);
              setDropTab(null);
            }}
            onMutate={() => void refreshSummary()}
          />
        )}
        {activeTab === "history" && (
          <HistoryTab key={`history-${tabVersion}`} onMutate={() => void refreshSummary()} />
        )}
      </div>

      {/* Undo toast 5 giây cho xoá và chuyển vùng (mục 4.3) */}
      {undoToast && (
        <div className="fixed right-6 bottom-6 z-50 flex items-center gap-3 rounded-lg border bg-popover px-4 py-2.5 text-xs text-popover-foreground shadow-lg">
          <span>{undoToast.message}</span>
          <Button
            type="button"
            size="sm"
            variant="secondary"
            className="h-6 gap-1 px-2 text-xs"
            onClick={() => {
              const fn = undoToast.onUndo;
              setUndoToast(null);
              window.clearTimeout(undoTimerRef.current);
              void fn();
            }}
          >
            <RotateCcw className="h-3 w-3" />
            Hoàn tác
          </Button>
        </div>
      )}

      <TaskContextMenu
        menu={contextMenu}
        onClose={() => setContextMenu(null)}
        onMove={(task, from, target) => void moveTaskAndSync(task, from, target)}
        onEditTitle={(task) => setEditTrigger((prev) => ({ id: task.id, seq: prev.seq + 1 }))}
        onEditReminder={(task) =>
          setExpandTrigger((prev) => ({ id: task.id, seq: prev.seq + 1 }))
        }
        onDelete={(task, from) => {
          void checklistApi.deleteTask(task.id).then(() => {
            setTabVersion((v) => v + 1);
            void refreshSummary();
            handleDeletedWithUndo(task, from);
          });
        }}
      />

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
