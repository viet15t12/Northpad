import { useCallback, useEffect, useState } from "react";
import { save } from "@tauri-apps/plugin-dialog";
import { calendarApi } from "./api";
import { CalendarFormModal } from "./components/CalendarFormModal";
import { CalendarHeader } from "./components/CalendarHeader";
import { CalendarRightPanel } from "./components/CalendarRightPanel";
import { CalendarSearchView } from "./components/CalendarSearchView";
import { CalendarSettingsModal } from "./components/CalendarSettingsModal";
import { CalendarSidebar } from "./components/CalendarSidebar";
import { CsvImportModal } from "./components/CsvImportModal";
import { EventContextMenu } from "./components/EventContextMenu";
import { EventDetailModal } from "./components/EventDetailModal";
import { EventQuickPopover } from "./components/EventQuickPopover";
import { EventViewPopover } from "./components/EventViewPopover";
import { FindFreeTimeModal } from "./components/FindFreeTimeModal";
import { IcsImportModal } from "./components/IcsImportModal";
import { RecurrenceScopeDialog } from "./components/RecurrenceScopeDialog";
import { ShiftManagerModal } from "./components/ShiftManagerModal";
import { ShortcutsModal } from "./components/ShortcutsModal";
import { StudyManagerModal } from "./components/StudyManagerModal";
import { useCalendarShortcuts } from "./hooks/useCalendarShortcuts";
import { useCalendarStore } from "./store/useCalendarStore";
import type {
  CalCalendar,
  CalEvent,
  CalOccurrence,
  EventScope,
  IcsPreviewResponse,
  UpsertEventInput,
} from "./types";
import { parseDateStr, parseLocalIso, toLocalIso } from "./utils/dateUtils";
import { AgendaView } from "./views/AgendaView";
import { MonthView } from "./views/MonthView";
import { TimeGridView, type QuickCreateSlot } from "./views/TimeGridView";
import { YearView } from "./views/YearView";

type PendingScopeAction =
  | {
      kind: "delete";
      occ: CalOccurrence;
    }
  | {
      kind: "move";
      occ: CalOccurrence;
      nextStart: Date;
      nextEnd: Date;
    }
  | {
      kind: "edit";
      occ: CalOccurrence;
      draft: UpsertEventInput;
    };

export default function CalendarWorkspace() {
  const initialized = useCalendarStore((s) => s.initialized);
  const bootstrap = useCalendarStore((s) => s.bootstrap);
  const sidebarOpen = useCalendarStore((s) => s.sidebarOpen);
  const viewMode = useCalendarStore((s) => s.viewMode);
  const calendars = useCalendarStore((s) => s.calendars);
  const settings = useCalendarStore((s) => s.settings);
  const searchActive = useCalendarStore((s) => s.searchActive);
  const setSearchActive = useCalendarStore((s) => s.setSearchActive);
  const setAnchorDate = useCalendarStore((s) => s.setAnchorDate);
  const setSelectedOccurrence = useCalendarStore((s) => s.setSelectedOccurrence);
  const selectedOccurrence = useCalendarStore((s) => s.selectedOccurrence);
  const upsertCalendar = useCalendarStore((s) => s.upsertCalendar);
  const saveEvent = useCalendarStore((s) => s.saveEvent);
  const moveEvent = useCalendarStore((s) => s.moveEvent);
  const deleteEvent = useCalendarStore((s) => s.deleteEvent);
  const duplicateEvent = useCalendarStore((s) => s.duplicateEvent);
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
  const [quickSlot, setQuickSlot] = useState<QuickCreateSlot | null>(null);
  const [viewPopover, setViewPopover] = useState<{
    occ: CalOccurrence;
    rect: DOMRect;
  } | null>(null);
  const [detailModal, setDetailModal] = useState<{
    draft: UpsertEventInput;
    editingOcc: CalOccurrence | null;
  } | null>(null);
  const [contextMenu, setContextMenu] = useState<{
    occ: CalOccurrence;
    x: number;
    y: number;
  } | null>(null);
  const [pendingScope, setPendingScope] = useState<PendingScopeAction | null>(
    null,
  );
  const [importModal, setImportModal] = useState<{
    open: boolean;
    preview: IcsPreviewResponse | null;
  }>({ open: false, preview: null });
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [shiftsOpen, setShiftsOpen] = useState(false);
  const [studyOpen, setStudyOpen] = useState(false);
  const [freeTimeOpen, setFreeTimeOpen] = useState(false);
  const [csvOpen, setCsvOpen] = useState(false);

  useEffect(() => {
    if (!initialized) {
      void bootstrap();
    }
  }, [initialized, bootstrap]);

  const openNewEventModal = useCallback(() => {
    const now = new Date();
    now.setMinutes(0, 0, 0);
    now.setHours(now.getHours() + 1);
    const end = new Date(now.getTime() + settings.defaultDurationMin * 60_000);
    const writableCals = calendars.filter((c) => !c.readOnly);
    const defaultCal =
      writableCals.find((c) => c.visible) ?? writableCals[0] ?? calendars[0];
    setDetailModal({
      editingOcc: null,
      draft: {
        calendarId: defaultCal?.id ?? 1,
        title: "",
        allDay: false,
        tzid: settings.primaryTz,
        startUtc: Math.floor(now.getTime() / 1000),
        endUtc: Math.floor(end.getTime() / 1000),
        startLocal: toLocalIso(now),
        endLocal: toLocalIso(end),
        reminders: [{ minutesBefore: settings.defaultReminderMin }],
      },
    });
  }, [calendars, settings.defaultDurationMin, settings.defaultReminderMin, settings.primaryTz]);

  const openEditOccurrence = useCallback((occ: CalOccurrence) => {
    setViewPopover(null);
    setDetailModal({
      editingOcc: occ,
      draft: {
        id: occ.eventId,
        calendarId: occ.calendarId,
        uid: occ.uid,
        kind: occ.kind,
        title: occ.title,
        description: occ.description,
        location: occ.location,
        meetUrl: occ.meetUrl,
        allDay: occ.allDay,
        tzid: occ.tzid,
        startUtc: occ.startUtc,
        endUtc: occ.endUtc,
        startLocal: occ.startLocal,
        endLocal: occ.endLocal,
        startDate: occ.startDate,
        endDate: occ.endDate,
        rrule: occ.rrule,
        status: occ.status,
        busy: occ.busy,
        visibility: occ.visibility,
        color: occ.color,
        reminders: occ.reminders.map((r) => ({
          minutesBefore: r.minutesBefore,
          method: r.method,
        })),
      },
    });
  }, []);

  const requestDeleteOccurrence = useCallback(
    (occ: CalOccurrence) => {
      setViewPopover(null);
      if (occ.isRecurring && !occ.isException) {
        setPendingScope({ kind: "delete", occ });
      } else {
        void deleteEvent(occ.eventId, "all", null);
      }
    },
    [deleteEvent],
  );

  const handleMoveOrResize = useCallback(
    (
      occ: CalOccurrence,
      nextStart: Date,
      nextEnd: Date,
      duplicate: boolean,
    ) => {
      if (duplicate) {
        void saveEvent(
          {
            calendarId: occ.calendarId,
            title: occ.title,
            description: occ.description,
            location: occ.location,
            meetUrl: occ.meetUrl,
            allDay: false,
            tzid: occ.tzid ?? settings.primaryTz,
            startUtc: Math.floor(nextStart.getTime() / 1000),
            endUtc: Math.floor(nextEnd.getTime() / 1000),
            startLocal: toLocalIso(nextStart),
            endLocal: toLocalIso(nextEnd),
            color: occ.color,
            reminders: occ.reminders.map((r) => ({
              minutesBefore: r.minutesBefore,
              method: r.method,
            })),
          },
          "all",
          null,
        ).then(() => showToast("Đã sao chép sự kiện"));
        return;
      }

      if (occ.isRecurring && !occ.isException) {
        setPendingScope({ kind: "move", occ, nextStart, nextEnd });
        return;
      }

      void moveEvent({
        id: occ.eventId,
        allDay: false,
        newStartUtc: Math.floor(nextStart.getTime() / 1000),
        newEndUtc: Math.floor(nextEnd.getTime() / 1000),
        newStartLocal: toLocalIso(nextStart),
        newEndLocal: toLocalIso(nextEnd),
        scope: "all",
        occurrenceStart: null,
      });
    },
    [moveEvent, saveEvent, settings.primaryTz, showToast],
  );

  const handleConfirmScope = async (scope: EventScope) => {
    const action = pendingScope;
    setPendingScope(null);
    if (!action) return;

    if (action.kind === "delete") {
      await deleteEvent(
        action.occ.masterId,
        scope,
        action.occ.occurrenceStart,
      );
    } else if (action.kind === "move") {
      await moveEvent({
        id: action.occ.masterId,
        allDay: false,
        newStartUtc: Math.floor(action.nextStart.getTime() / 1000),
        newEndUtc: Math.floor(action.nextEnd.getTime() / 1000),
        newStartLocal: toLocalIso(action.nextStart),
        newEndLocal: toLocalIso(action.nextEnd),
        scope,
        occurrenceStart: action.occ.occurrenceStart,
      });
    } else if (action.kind === "edit") {
      await saveEvent(
        { ...action.draft, id: action.occ.masterId },
        scope,
        action.occ.occurrenceStart,
      );
    }
  };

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

  const handleExportEvent = async (occ: CalOccurrence) => {
    const targetPath = await save({
      defaultPath: `${occ.title}.ics`,
      filters: [{ name: "iCalendar", extensions: ["ics"] }],
    });
    if (!targetPath) return;
    await calendarApi.exportIcs(
      { type: "event", eventId: occ.eventId },
      targetPath,
    );
    showToast(`Đã xuất sự kiện "${occ.title}" ra .ics`);
  };

  const handleDropIcs = async (e: React.DragEvent) => {
    e.preventDefault();
    const file = Array.from(e.dataTransfer.files).find(
      (f) => f.name.endsWith(".ics") || f.name.endsWith(".ical"),
    );
    if (!file) return;
    const rawContent = await file.text();
    const preview = await calendarApi.importPreview({ rawContent });
    setImportModal({ open: true, preview });
  };

  const hasModalOpen = Boolean(
    calendarModal.open ||
      quickSlot ||
      detailModal ||
      pendingScope ||
      importModal.open ||
      settingsOpen ||
      shortcutsOpen ||
      shiftsOpen ||
      studyOpen ||
      freeTimeOpen ||
      csvOpen,
  );

  useCalendarShortcuts({
    hasModalOpen,
    onCreateEvent: openNewEventModal,
    onOpenSettings: () => setSettingsOpen(true),
    onOpenShortcuts: () => setShortcutsOpen(true),
    onEscape: () => {
      setQuickSlot(null);
      setViewPopover(null);
      setContextMenu(null);
      setDetailModal(null);
      setPendingScope(null);
      setSettingsOpen(false);
      setShortcutsOpen(false);
      setShiftsOpen(false);
      setStudyOpen(false);
      setFreeTimeOpen(false);
      setCsvOpen(false);
      setImportModal({ open: false, preview: null });
      setCalendarModal({ open: false, editing: null });
      if (searchActive) setSearchActive(false);
    },
    onDeleteSelected: () => {
      if (selectedOccurrence) requestDeleteOccurrence(selectedOccurrence);
    },
    onEditSelected: () => {
      if (selectedOccurrence) openEditOccurrence(selectedOccurrence);
    },
  });

  const handleJumpFromSearch = (ev: CalEvent) => {
    setSearchActive(false);
    if (ev.allDay && ev.startDate) {
      setAnchorDate(parseDateStr(ev.startDate));
    } else if (ev.startLocal) {
      setAnchorDate(parseLocalIso(ev.startLocal));
    }
  };

  return (
    <div
      className="flex h-full w-full flex-col overflow-hidden bg-background text-foreground"
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => void handleDropIcs(e)}
    >
      <CalendarHeader
        onOpenSettings={() => setSettingsOpen(true)}
        onOpenShortcuts={() => setShortcutsOpen(true)}
        onOpenImport={() => setImportModal({ open: true, preview: null })}
        onOpenCsv={() => setCsvOpen(true)}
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
            onCreateEvent={openNewEventModal}
            onAddCalendar={() => setCalendarModal({ open: true, editing: null })}
            onEditCalendar={(cal) =>
              setCalendarModal({ open: true, editing: cal })
            }
            onExportCalendar={(cal) => void handleExportCalendar(cal)}
            onImportIcs={() => setImportModal({ open: true, preview: null })}
          />
        )}

        <main className="flex flex-1 flex-col overflow-hidden bg-background">
          {searchActive ? (
            <CalendarSearchView onJumpToEvent={handleJumpFromSearch} />
          ) : viewMode === "day" || viewMode === "week" || viewMode === "ndays" ? (
            <TimeGridView
              mode={viewMode}
              onQuickCreate={(slot) => {
                setViewPopover(null);
                setQuickSlot(slot);
              }}
              onSelectEvent={(occ, rect) => {
                setSelectedOccurrence(occ);
                setViewPopover({ occ, rect });
              }}
              onEditEvent={openEditOccurrence}
              onContextMenuEvent={(occ, x, y) => {
                setSelectedOccurrence(occ);
                setContextMenu({ occ, x, y });
              }}
              onMoveOrResize={handleMoveOrResize}
            />
          ) : viewMode === "month" ? (
            <MonthView
              onQuickCreate={(slot) => {
                setViewPopover(null);
                setQuickSlot(slot);
              }}
              onSelectEvent={(occ, rect) => {
                setSelectedOccurrence(occ);
                setViewPopover({ occ, rect });
              }}
              onEditEvent={openEditOccurrence}
              onContextMenuEvent={(occ, x, y) => {
                setSelectedOccurrence(occ);
                setContextMenu({ occ, x, y });
              }}
            />
          ) : viewMode === "year" ? (
            <YearView />
          ) : (
            <AgendaView
              onSelectEvent={(occ, rect) => {
                setSelectedOccurrence(occ);
                setViewPopover({ occ, rect });
              }}
              onEditEvent={openEditOccurrence}
              onContextMenuEvent={(occ, x, y) => {
                setSelectedOccurrence(occ);
                setContextMenu({ occ, x, y });
              }}
            />
          )}
        </main>

        <CalendarRightPanel
          onOpenShifts={() => setShiftsOpen(true)}
          onOpenStudy={() => setStudyOpen(true)}
          onOpenFreeTime={() => setFreeTimeOpen(true)}
        />
      </div>

      {/* Popovers & Modals */}
      {quickSlot && (
        <EventQuickPopover
          slot={quickSlot}
          onClose={() => setQuickSlot(null)}
          onMoreOptions={(draft) => {
            setQuickSlot(null);
            setDetailModal({ draft, editingOcc: null });
          }}
        />
      )}

      {viewPopover && (
        <EventViewPopover
          occ={viewPopover.occ}
          anchorRect={viewPopover.rect}
          onClose={() => setViewPopover(null)}
          onEdit={openEditOccurrence}
          onDelete={requestDeleteOccurrence}
          onDuplicate={(occ) => {
            setViewPopover(null);
            void duplicateEvent(occ);
          }}
        />
      )}

      {detailModal && (
        <EventDetailModal
          initial={detailModal.draft}
          isEditing={Boolean(detailModal.editingOcc)}
          onClose={() => setDetailModal(null)}
          onSubmit={async (payload) => {
            const occ = detailModal.editingOcc;
            if (occ && occ.isRecurring && !occ.isException) {
              setPendingScope({ kind: "edit", occ, draft: payload });
            } else {
              await saveEvent(payload, "all", null);
            }
          }}
        />
      )}

      {contextMenu && (
        <EventContextMenu
          occ={contextMenu.occ}
          x={contextMenu.x}
          y={contextMenu.y}
          onClose={() => setContextMenu(null)}
          onEdit={openEditOccurrence}
          onDuplicate={(occ) => void duplicateEvent(occ)}
          onDelete={requestDeleteOccurrence}
          onExportIcs={(occ) => void handleExportEvent(occ)}
          onChangeColor={(occ, hex) => {
            void saveEvent(
              {
                id: occ.eventId,
                calendarId: occ.calendarId,
                title: occ.title,
                description: occ.description,
                location: occ.location,
                meetUrl: occ.meetUrl,
                allDay: occ.allDay,
                tzid: occ.tzid,
                startUtc: occ.startUtc,
                endUtc: occ.endUtc,
                startLocal: occ.startLocal,
                endLocal: occ.endLocal,
                startDate: occ.startDate,
                endDate: occ.endDate,
                rrule: occ.rrule,
                color: hex,
                reminders: occ.reminders.map((r) => ({
                  minutesBefore: r.minutesBefore,
                  method: r.method,
                })),
              },
              "all",
              null,
            );
          }}
        />
      )}

      {pendingScope && (
        <RecurrenceScopeDialog
          actionLabel={
            pendingScope.kind === "delete"
              ? "Xoá sự kiện định kỳ"
              : "Cập nhật sự kiện định kỳ"
          }
          onCancel={() => setPendingScope(null)}
          onConfirm={(scope) => void handleConfirmScope(scope)}
        />
      )}

      {calendarModal.open && (
        <CalendarFormModal
          initial={calendarModal.editing}
          onClose={() => setCalendarModal({ open: false, editing: null })}
          onSave={async (input) => {
            await upsertCalendar(input);
          }}
        />
      )}

      {importModal.open && (
        <IcsImportModal
          initialPreview={importModal.preview}
          onClose={() => setImportModal({ open: false, preview: null })}
        />
      )}

      {settingsOpen && (
        <CalendarSettingsModal onClose={() => setSettingsOpen(false)} />
      )}

      {shortcutsOpen && (
        <ShortcutsModal onClose={() => setShortcutsOpen(false)} />
      )}

      {shiftsOpen && (
        <ShiftManagerModal onClose={() => setShiftsOpen(false)} />
      )}

      {studyOpen && <StudyManagerModal onClose={() => setStudyOpen(false)} />}

      {freeTimeOpen && (
        <FindFreeTimeModal
          onClose={() => setFreeTimeOpen(false)}
          onPickSlot={(start, end) => {
            const writableCals = calendars.filter((c) => !c.readOnly);
    const defaultCal =
      writableCals.find((c) => c.visible) ?? writableCals[0] ?? calendars[0];
            setDetailModal({
              editingOcc: null,
              draft: {
                calendarId: defaultCal?.id ?? 1,
                title: "",
                allDay: false,
                tzid: settings.primaryTz,
                startUtc: Math.floor(start.getTime() / 1000),
                endUtc: Math.floor(end.getTime() / 1000),
                startLocal: toLocalIso(start),
                endLocal: toLocalIso(end),
                reminders: [{ minutesBefore: settings.defaultReminderMin }],
              },
            });
          }}
        />
      )}

      {csvOpen && <CsvImportModal onClose={() => setCsvOpen(false)} />}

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
