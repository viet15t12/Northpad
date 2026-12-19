import { useEffect, useState } from "react";
import { save } from "@tauri-apps/plugin-dialog";
import { calendarApi } from "./api";
import { CalendarFormModal } from "./components/CalendarFormModal";
import { CalendarHeader } from "./components/CalendarHeader";
import { CalendarSidebar } from "./components/CalendarSidebar";
import { useCalendarStore } from "./store/useCalendarStore";
import type { CalCalendar } from "./types";

export default function CalendarWorkspace() {
  const initialized = useCalendarStore((s) => s.initialized);
  const bootstrap = useCalendarStore((s) => s.bootstrap);
  const sidebarOpen = useCalendarStore((s) => s.sidebarOpen);
  const viewMode = useCalendarStore((s) => s.viewMode);
  const upsertCalendar = useCalendarStore((s) => s.upsertCalendar);
  const error = useCalendarStore((s) => s.error);
  const clearError = useCalendarStore((s) => s.clearError);
  const toast = useCalendarStore((s) => s.toast);
  const dismissToast = useCalendarStore((s) => s.dismissToast);
  const undo = useCalendarStore((s) => s.undo);
  const showToast = useCalendarStore((s) => s.showToast);

  const [calendarModal, setCalendarModal] = useState<{
    open: boolean;
    editing: CalCalendar | null;
  }>({ open: false, editing: null });

  useEffect(() => {
    if (!initialized) {
      void bootstrap();
    }
  }, [initialized, bootstrap]);

  const handleExportCalendar = async (cal: CalCalendar) => {
    const targetPath = await save({
      defaultPath: `${cal.name}.ics`,
      filters: [{ name: "iCalendar", extensions: ["ics"] }],
    });
    if (!targetPath) return;
    await calendarApi.exportIcs(
      { type: "calendar", calendarId: cal.id },
      targetPath,
    );
    showToast(`Đã xuất lịch "${cal.name}" ra .ics`);
  };

  return (
    <div className="flex h-full w-full flex-col overflow-hidden bg-background text-foreground">
      <CalendarHeader
        onOpenSettings={() => {}}
        onOpenShortcuts={() => {}}
        onOpenImport={() => {}}
      />

      {error && (
        <div className="flex items-center justify-between border-b border-destructive/30 bg-destructive/10 px-4 py-2 text-xs text-destructive">
          <span>{error}</span>
          <button type="button" onClick={clearError} className="underline">
            Đóng
          </button>
        </div>
      )}

      <div className="flex flex-1 overflow-hidden">
        {sidebarOpen && (
          <CalendarSidebar
            onCreateEvent={() => {}}
            onAddCalendar={() => setCalendarModal({ open: true, editing: null })}
            onEditCalendar={(cal) =>
              setCalendarModal({ open: true, editing: cal })
            }
            onExportCalendar={(cal) => void handleExportCalendar(cal)}
            onImportIcs={() => {}}
          />
        )}

        <main className="flex flex-1 flex-col overflow-hidden bg-background">
          <div className="flex flex-1 items-center justify-center text-sm text-muted-foreground">
            Chế độ xem: {viewMode}
          </div>
        </main>
      </div>

      {calendarModal.open && (
        <CalendarFormModal
          initial={calendarModal.editing}
          onClose={() => setCalendarModal({ open: false, editing: null })}
          onSave={async (input) => {
            await upsertCalendar(input);
          }}
        />
      )}

      {toast && (
        <div className="fixed bottom-5 left-1/2 z-50 flex -translate-x-1/2 items-center gap-3 rounded-lg border border-border bg-popover px-4 py-2.5 text-sm text-popover-foreground shadow-lg">
          <span>{toast.message}</span>
          {toast.canUndo && (
            <button
              type="button"
              onClick={() => {
                dismissToast();
                void undo();
              }}
              className="font-semibold text-blue-500 hover:underline"
            >
              Hoàn tác
            </button>
          )}
          <button
            type="button"
            onClick={dismissToast}
            className="text-xs text-muted-foreground hover:text-foreground"
          >
            ✕
          </button>
        </div>
      )}
    </div>
  );
}
