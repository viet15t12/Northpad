import { useEffect, useState } from "react";
import {
  Briefcase,
  CalendarPlus,
  CheckCircle2,
  Circle,
  Clock,
  FileCode2,
  GraduationCap,
  X,
} from "lucide-react";
import { useAppStore } from "@/store/useAppStore";
import { calendarApi } from "../api";
import { useCalendarStore } from "../store/useCalendarStore";
import type { CalendarChecklistTask } from "../types";
import { toDateStr } from "../utils/dateUtils";

interface CalendarRightPanelProps {
  onOpenShifts: () => void;
  onOpenStudy: () => void;
  onOpenFreeTime: () => void;
}

export function CalendarRightPanel({
  onOpenShifts,
  onOpenStudy,
  onOpenFreeTime,
}: CalendarRightPanelProps) {
  const anchorDate = useCalendarStore((s) => s.anchorDate);
  const showToast = useCalendarStore((s) => s.showToast);
  const setActiveSection = useAppStore((s) => s.setActiveSection);

  const [drawer, setDrawer] = useState<"tasks" | null>(null);
  const [tasks, setTasks] = useState<CalendarChecklistTask[]>([]);

  const loadTasks = async () => {
    try {
      const list = await calendarApi.listChecklistTasks();
      setTasks(list);
    } catch {
      setTasks([]);
    }
  };

  useEffect(() => {
    if (drawer === "tasks") {
      void loadTasks();
    }
  }, [drawer]);

  const anchorStr = toDateStr(anchorDate);

  return (
    <div className="flex shrink-0 border-l border-border bg-card select-none">
      {drawer === "tasks" && (
        <div className="flex w-72 flex-col border-r border-border bg-background">
          <div className="flex items-center justify-between border-b border-border px-3 py-2.5">
            <span className="text-sm font-semibold text-foreground">
              Việc cần làm (Checklist)
            </span>
            <button
              type="button"
              onClick={() => setDrawer(null)}
              className="rounded-full p-1 text-muted-foreground hover:bg-accent"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          <div className="flex-1 space-y-1.5 overflow-y-auto p-2.5 text-sm">
            {tasks.length === 0 ? (
              <div className="p-4 text-center text-muted-foreground">
                Không có việc nào trong Checklist.
              </div>
            ) : (
              tasks.map((t) => {
                const isDone = t.status === "done";
                return (
                  <div
                    key={t.id}
                    className="group flex items-start gap-2 rounded-lg border border-border/60 bg-card p-2 hover:bg-accent/50"
                  >
                    <button
                      type="button"
                      onClick={async () => {
                        await calendarApi.toggleChecklistTaskDone(t.id, !isDone);
                        await loadTasks();
                      }}
                      className="mt-0.5 shrink-0 text-muted-foreground hover:text-blue-500"
                    >
                      {isDone ? (
                        <CheckCircle2 className="h-4 w-4 text-green-500" />
                      ) : (
                        <Circle className="h-4 w-4" />
                      )}
                    </button>
                    <div className="min-w-0 flex-1">
                      <div
                        className={`truncate font-medium ${
                          isDone
                            ? "text-muted-foreground line-through"
                            : "text-foreground"
                        }`}
                      >
                        {t.title}
                      </div>
                      <div className="mt-0.5 text-xs text-muted-foreground">
                        {t.planDate ? `Ngày: ${t.planDate}` : "Kho chứa (Backlog)"}
                      </div>
                    </div>
                    {!isDone && t.planDate !== anchorStr && (
                      <button
                        type="button"
                        title={`Xếp vào ngày ${anchorStr}`}
                        onClick={async () => {
                          await calendarApi.scheduleChecklistTask(
                            t.id,
                            anchorStr,
                          );
                          await loadTasks();
                          showToast(`Đã xếp "${t.title}" vào ngày ${anchorStr}`);
                        }}
                        className="rounded p-1 text-muted-foreground opacity-0 hover:bg-secondary hover:text-foreground group-hover:opacity-100"
                      >
                        <CalendarPlus className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                );
              })
            )}
          </div>
          <div className="border-t border-border p-2">
            <button
              type="button"
              onClick={() => setActiveSection("checklist")}
              className="w-full rounded-md border border-border py-2 text-center text-sm font-medium text-foreground/85 hover:bg-accent hover:text-foreground"
            >
              Mở toàn trang Checklist
            </button>
          </div>
        </div>
      )}

      {/* Slim 56px Right Icon Rail (per Spec Section 3.4) */}
      <aside className="flex w-14 shrink-0 flex-col items-center gap-4 py-4">
        <button
          type="button"
          onClick={() => setDrawer((d) => (d === "tasks" ? null : "tasks"))}
          title="Việc cần làm (Checklist)"
          className={`rounded-full p-2 transition ${
            drawer === "tasks"
              ? "bg-blue-500/20 text-blue-500"
              : "text-muted-foreground hover:bg-accent hover:text-foreground"
          }`}
        >
          <CheckCircle2 className="h-5 w-5" />
        </button>

        <button
          type="button"
          onClick={() => setActiveSection("markdown")}
          title="Mở ghi chú Markdown"
          className="rounded-full p-2 text-muted-foreground hover:bg-accent hover:text-foreground"
        >
          <FileCode2 className="h-5 w-5" />
        </button>

        <div className="h-px w-6 bg-border" />

        <button
          type="button"
          onClick={onOpenFreeTime}
          title="Tìm khung giờ rảnh"
          className="rounded-full p-2 text-muted-foreground hover:bg-accent hover:text-foreground"
        >
          <Clock className="h-5 w-5" />
        </button>

        <button
          type="button"
          onClick={onOpenShifts}
          title="Quản lý Ca làm việc"
          className="rounded-full p-2 text-muted-foreground hover:bg-accent hover:text-foreground"
        >
          <Briefcase className="h-5 w-5" />
        </button>

        <button
          type="button"
          onClick={onOpenStudy}
          title="Quản lý Lịch học & Thời khoá biểu"
          className="rounded-full p-2 text-muted-foreground hover:bg-accent hover:text-foreground"
        >
          <GraduationCap className="h-5 w-5" />
        </button>
      </aside>
    </div>
  );
}
