import { useEffect, useState } from "react";
import { Inbox, Settings } from "lucide-react";
import { Button } from "@/components/ui/button";
import { QuickBacklogModal } from "./components/QuickBacklogModal";
import { useChecklistSummary } from "./hooks/useChecklist";
import { BacklogTab } from "./tabs/BacklogTab";
import { TodayTab } from "./tabs/TodayTab";
import { TomorrowTab } from "./tabs/TomorrowTab";
import type { ChecklistTab } from "./types";

function formatDayBadge(n: number, limit: number): string {
  return limit > 0 ? `${n}/${limit}` : `${n}`;
}

export function ChecklistPage() {
  const [activeTab, setActiveTab] = useState<ChecklistTab>("today");
  const [quickOpen, setQuickOpen] = useState(false);
  const [backlogVersion, setBacklogVersion] = useState(0);
  const { summary, refreshSummary } = useChecklistSummary();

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
            className={`inline-flex items-center gap-2 rounded-md px-3 py-1.5 text-sm font-medium transition-colors ${
              activeTab === "today"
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
            className={`inline-flex items-center gap-2 rounded-md px-3 py-1.5 text-sm font-medium transition-colors ${
              activeTab === "tomorrow"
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
            className={`inline-flex items-center gap-2 rounded-md px-3 py-1.5 text-sm font-medium transition-colors ${
              activeTab === "backlog"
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
            title="Cài đặt Checklist"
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

      {/* Chỉ mount tab đang hiển thị để tiết kiệm RAM (mục 4.2) */}
      <div className="min-h-0 flex-1">
        {activeTab === "today" && (
          <TodayTab
            pendingReminders={summary?.pending_reminders ?? 0}
            onMutate={() => void refreshSummary()}
          />
        )}
        {activeTab === "tomorrow" && (
          <TomorrowTab
            tomorrowDate={summary?.tomorrow_date}
            onMutate={() => void refreshSummary()}
          />
        )}
        {activeTab === "backlog" && (
          <BacklogTab
            key={backlogVersion}
            tomorrowDate={summary?.tomorrow_date}
            onMutate={() => void refreshSummary()}
          />
        )}
        {activeTab === "history" && (
          <div className="rounded-lg border border-dashed py-12 text-center text-sm text-muted-foreground">
            Tab <strong>Lịch sử</strong> sẽ được hoàn thiện ở bước <strong>M7</strong>.
          </div>
        )}
        {activeTab === "settings" && (
          <div className="rounded-lg border border-dashed py-12 text-center text-sm text-muted-foreground">
            Tab <strong>Cài đặt Checklist</strong> sẽ được hoàn thiện ở bước <strong>M7</strong>.
          </div>
        )}
      </div>

      <QuickBacklogModal
        open={quickOpen}
        onClose={() => setQuickOpen(false)}
        onCreated={() => {
          void refreshSummary();
          setBacklogVersion((v) => v + 1);
        }}
      />
    </div>
  );
}
