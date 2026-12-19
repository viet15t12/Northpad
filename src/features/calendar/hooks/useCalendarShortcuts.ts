import { useEffect } from "react";
import { useCalendarStore } from "../store/useCalendarStore";

interface UseCalendarShortcutsOptions {
  hasModalOpen: boolean;
  onCreateEvent: () => void;
  onOpenSettings: () => void;
  onOpenShortcuts: () => void;
  onEscape: () => void;
  onDeleteSelected: () => void;
  onEditSelected: () => void;
}

export function useCalendarShortcuts({
  hasModalOpen,
  onCreateEvent,
  onOpenSettings,
  onOpenShortcuts,
  onEscape,
  onDeleteSelected,
  onEditSelected,
}: UseCalendarShortcutsOptions) {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      const inInput =
        tag === "input" ||
        tag === "textarea" ||
        tag === "select" ||
        Boolean(target?.isContentEditable);

      if (e.key === "Escape") {
        onEscape();
        return;
      }

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") {
        if (inInput) return;
        e.preventDefault();
        if (e.shiftKey) {
          void useCalendarStore.getState().redo();
        } else {
          void useCalendarStore.getState().undo();
        }
        return;
      }

      if (inInput || hasModalOpen || e.ctrlKey || e.metaKey || e.altKey) {
        return;
      }

      const store = useCalendarStore.getState();
      const k = e.key.toLowerCase();

      if (k === "c") {
        e.preventDefault();
        onCreateEvent();
      } else if (k === "t") {
        e.preventDefault();
        store.goToday();
      } else if (k === "j" || k === "p" || e.key === "ArrowLeft") {
        e.preventDefault();
        store.navigate(-1);
      } else if (k === "k" || k === "n" || e.key === "ArrowRight") {
        e.preventDefault();
        store.navigate(1);
      } else if (k === "d" || k === "1") {
        e.preventDefault();
        store.setViewMode("day");
      } else if (k === "w" || k === "2") {
        e.preventDefault();
        store.setViewMode("week");
      } else if (k === "m" || k === "3") {
        e.preventDefault();
        store.setViewMode("month");
      } else if (k === "x" || k === "4") {
        e.preventDefault();
        store.setViewMode("ndays");
      } else if (k === "y" || k === "5") {
        e.preventDefault();
        store.setViewMode("year");
      } else if (k === "a" || k === "6") {
        e.preventDefault();
        store.setViewMode("agenda");
      } else if (e.key === "/") {
        e.preventDefault();
        store.setSearchActive(true);
      } else if (k === "s") {
        e.preventDefault();
        onOpenSettings();
      } else if (e.key === "?") {
        e.preventDefault();
        onOpenShortcuts();
      } else if (e.key === "Delete" && store.selectedOccurrence) {
        e.preventDefault();
        onDeleteSelected();
      } else if (e.key === "Enter" && store.selectedOccurrence) {
        e.preventDefault();
        onEditSelected();
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    hasModalOpen,
    onCreateEvent,
    onOpenSettings,
    onOpenShortcuts,
    onEscape,
    onDeleteSelected,
    onEditSelected,
  ]);
}
