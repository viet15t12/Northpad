import { useCallback, useEffect, useRef, useState } from "react";
import type { Book } from "@/features/library/api";

export const DRAG_THRESHOLD_PX = 6;

export type BookDropTarget =
  | { kind: "favorites" }
  | { kind: "uncategorized" }
  | { kind: "category"; categoryId: string };

export interface BookDragState {
  bookIds: string[];
  leadBook: Book;
  x: number;
  y: number;
  activeTarget: BookDropTarget | null;
}

export function resolveDraggedBookIds(
  bookId: string,
  selectedIds: Set<string>,
  selectedIdList: string[],
): string[] {
  if (selectedIds.has(bookId) && selectedIdList.length > 0) {
    return selectedIdList;
  }
  return [bookId];
}

export function hasExceededDragThreshold(
  startX: number,
  startY: number,
  currX: number,
  currY: number,
  threshold = DRAG_THRESHOLD_PX,
): boolean {
  const dx = currX - startX;
  const dy = currY - startY;
  return Math.hypot(dx, dy) >= threshold;
}

export function encodeDropTarget(target: BookDropTarget): string {
  if (target.kind === "category") return `category:${target.categoryId}`;
  return target.kind;
}

export function parseDropTargetAttr(raw: string | null | undefined): BookDropTarget | null {
  if (!raw) return null;
  if (raw === "favorites") return { kind: "favorites" };
  if (raw === "uncategorized") return { kind: "uncategorized" };
  if (raw.startsWith("category:")) {
    const categoryId = raw.slice("category:".length).trim();
    if (categoryId) return { kind: "category", categoryId };
  }
  return null;
}

export function isSameDropTarget(
  a: BookDropTarget | null,
  b: BookDropTarget | null,
): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  if (a.kind !== b.kind) return false;
  if (a.kind === "category" && b.kind === "category") {
    return a.categoryId === b.categoryId;
  }
  return true;
}

function findDropTargetAtPoint(x: number, y: number): BookDropTarget | null {
  if (typeof document === "undefined") return null;
  const elements = document.elementsFromPoint(x, y);
  for (const el of elements) {
    const match = (el as HTMLElement).closest?.("[data-drop-target]");
    if (match) {
      const parsed = parseDropTargetAttr(match.getAttribute("data-drop-target"));
      if (parsed) return parsed;
    }
  }
  return null;
}

interface UseBookDragOptions {
  selectedIds: Set<string>;
  selectedIdList: string[];
  onDrop: (bookIds: string[], target: BookDropTarget) => void;
}

export function useBookDrag({
  selectedIds,
  selectedIdList,
  onDrop,
}: UseBookDragOptions) {
  const [dragState, setDragState] = useState<BookDragState | null>(null);

  const pendingRef = useRef<{
    book: Book;
    bookIds: string[];
    pointerId: number;
    startX: number;
    startY: number;
    active: boolean;
  } | null>(null);

  const activeTargetRef = useRef<BookDropTarget | null>(null);
  const suppressClickUntilRef = useRef<number>(0);
  const onDropRef = useRef(onDrop);
  onDropRef.current = onDrop;

  const cancelDrag = useCallback(() => {
    pendingRef.current = null;
    activeTargetRef.current = null;
    setDragState(null);
  }, []);

  useEffect(() => {
    const onPointerMove = (e: PointerEvent) => {
      const pending = pendingRef.current;
      if (!pending || e.pointerId !== pending.pointerId) return;

      if (!pending.active) {
        if (!hasExceededDragThreshold(pending.startX, pending.startY, e.clientX, e.clientY)) {
          return;
        }
        pending.active = true;
      }

      const target = findDropTargetAtPoint(e.clientX, e.clientY);
      activeTargetRef.current = target;
      setDragState({
        bookIds: pending.bookIds,
        leadBook: pending.book,
        x: e.clientX,
        y: e.clientY,
        activeTarget: target,
      });
    };

    const onPointerUp = (e: PointerEvent) => {
      const pending = pendingRef.current;
      if (!pending || e.pointerId !== pending.pointerId) return;

      const wasActive = pending.active;
      const bookIds = pending.bookIds;
      const target = wasActive
        ? findDropTargetAtPoint(e.clientX, e.clientY) ?? activeTargetRef.current
        : null;

      cancelDrag();

      if (wasActive) {
        suppressClickUntilRef.current = Date.now() + 250;
        if (target) {
          onDropRef.current(bookIds, target);
        }
      }
    };

    const onPointerCancel = (e: PointerEvent) => {
      const pending = pendingRef.current;
      if (!pending || e.pointerId !== pending.pointerId) return;
      cancelDrag();
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && pendingRef.current) {
        cancelDrag();
      }
    };

    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);
    window.addEventListener("pointercancel", onPointerCancel);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerUp);
      window.removeEventListener("pointercancel", onPointerCancel);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [cancelDrag]);

  const handleBookPointerDown = useCallback(
    (e: React.PointerEvent, book: Book) => {
      if (e.button !== 0) return;
      const targetEl = e.target as HTMLElement | null;
      if (targetEl?.closest("button, input, select, textarea, a")) {
        return;
      }
      const bookIds = resolveDraggedBookIds(book.id, selectedIds, selectedIdList);
      pendingRef.current = {
        book,
        bookIds,
        pointerId: e.pointerId,
        startX: e.clientX,
        startY: e.clientY,
        active: false,
      };
    },
    [selectedIds, selectedIdList],
  );

  const shouldSuppressClick = useCallback(
    () => Date.now() < suppressClickUntilRef.current,
    [],
  );

  return {
    dragState,
    isBookDragging: dragState !== null,
    handleBookPointerDown,
    shouldSuppressClick,
    cancelDrag,
  };
}
