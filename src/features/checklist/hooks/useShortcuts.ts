import { useEffect } from "react";
import type { ChecklistTab } from "../types";

const TAB_ORDER: ChecklistTab[] = ["today", "tomorrow", "backlog", "history"];

function isTypingTarget(el: EventTarget | null): boolean {
  if (!(el instanceof HTMLElement)) return false;
  const tag = el.tagName.toLowerCase();
  return tag === "input" || tag === "textarea" || tag === "select" || el.isContentEditable;
}

interface UseChecklistShortcutsOptions {
  activeTab: ChecklistTab;
  modalOpen: boolean;
  onSelectTab: (tab: ChecklistTab) => void;
  onOpenQuickBacklog: () => void;
  onFocusAddInput: () => void;
  onArrow: (delta: -1 | 1) => void;
  onToggleSelectedDone: () => void;
  onOpenSelectedReminder: () => void;
  onMoveSelected: (dir: -1 | 1) => void;
  onDeleteSelected: () => void;
}

/**
 * Keyboard shortcuts per spec 4.4.
 * Only mounted while ChecklistPage is active; single-key shortcuts ignore editable targets & modals.
 */
export function useChecklistShortcuts(opts: UseChecklistShortcutsOptions) {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const ctrl = e.ctrlKey || e.metaKey;

      // Ctrl+Shift+N: quick-capture to Backlog
      if (ctrl && e.shiftKey && e.key.toLowerCase() === "n") {
        e.preventDefault();
        opts.onOpenQuickBacklog();
        return;
      }

      if (opts.modalOpen) return;

      // Ctrl+1..4: switch tabs
      if (ctrl && !e.shiftKey && !e.altKey) {
        if (e.key === "1") {
          e.preventDefault();
          opts.onSelectTab("today");
          return;
        }
        if (e.key === "2") {
          e.preventDefault();
          opts.onSelectTab("tomorrow");
          return;
        }
        if (e.key === "3") {
          e.preventDefault();
          opts.onSelectTab("backlog");
          return;
        }
        if (e.key === "4") {
          e.preventDefault();
          opts.onSelectTab("history");
          return;
        }
      }

      // Ctrl+Tab / Ctrl+Shift+Tab: next / previous tab
      if (ctrl && e.key === "Tab") {
        e.preventDefault();
        const idx = TAB_ORDER.indexOf(opts.activeTab);
        const step = e.shiftKey ? -1 : 1;
        const next = TAB_ORDER[(idx + step + TAB_ORDER.length) % TAB_ORDER.length];
        opts.onSelectTab(next);
        return;
      }

      // Skip single-key and Alt navigation while typing
      if (isTypingTarget(e.target)) return;

      if (e.altKey && e.key === "ArrowRight") {
        e.preventDefault();
        opts.onMoveSelected(1);
        return;
      }
      if (e.altKey && e.key === "ArrowLeft") {
        e.preventDefault();
        opts.onMoveSelected(-1);
        return;
      }

      if (ctrl || e.altKey) return;

      const lower = e.key.toLowerCase();
      if (lower === "n") {
        e.preventDefault();
        opts.onFocusAddInput();
      } else if (e.key === "ArrowDown") {
        e.preventDefault();
        opts.onArrow(1);
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        opts.onArrow(-1);
      } else if (e.key === " ") {
        e.preventDefault();
        opts.onToggleSelectedDone();
      } else if (lower === "t") {
        e.preventDefault();
        opts.onOpenSelectedReminder();
      } else if (e.key === "Delete") {
        e.preventDefault();
        opts.onDeleteSelected();
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [opts]);
}

