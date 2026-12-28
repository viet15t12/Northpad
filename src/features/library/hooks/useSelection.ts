import { useCallback, useEffect, useMemo, useState } from "react";
import type { Book } from "@/features/library/api";

export function toggleSelectionId(prev: Set<string>, id: string): Set<string> {
  const next = new Set(prev);
  if (next.has(id)) next.delete(id);
  else next.add(id);
  return next;
}

export function pruneSelectionToVisible(
  prev: Set<string>,
  visibleIds: Iterable<string>,
): Set<string> {
  if (prev.size === 0) return prev;
  const visibleSet = new Set(visibleIds);
  let changed = false;
  const next = new Set<string>();
  for (const id of prev) {
    if (visibleSet.has(id)) {
      next.add(id);
    } else {
      changed = true;
    }
  }
  return changed ? next : prev;
}

export function getSelectionFavoriteAction(
  selectedBooks: Book[],
): "favorite" | "unfavorite" {
  if (selectedBooks.length > 0 && selectedBooks.every((b) => b.isFavorite)) {
    return "unfavorite";
  }
  return "favorite";
}

export function buildSelectionResetKey(
  selectedCategory: string,
  statusFilter: string,
  query: string,
): string {
  return `${selectedCategory}::${statusFilter}::${query.trim().toLowerCase()}`;
}

interface UseSelectionOptions {
  visibleBooks: Book[];
  resetKey: string;
}

export function useSelection({ visibleBooks, resetKey }: UseSelectionOptions) {
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());

  // Clear selection whenever scope, status filter, or search query changes
  // so batch actions never affect hidden books.
  useEffect(() => {
    setSelectedIds((prev) => (prev.size === 0 ? prev : new Set()));
  }, [resetKey]);

  // Also prune any selected IDs that are no longer visible (e.g., deleted or moved out)
  useEffect(() => {
    setSelectedIds((prev) =>
      pruneSelectionToVisible(
        prev,
        visibleBooks.map((b) => b.id),
      ),
    );
  }, [visibleBooks]);

  const toggleSelect = useCallback((id: string) => {
    setSelectedIds((prev) => toggleSelectionId(prev, id));
  }, []);

  const selectAll = useCallback(() => {
    setSelectedIds(new Set(visibleBooks.map((b) => b.id)));
  }, [visibleBooks]);

  const clearSelection = useCallback(() => {
    setSelectedIds((prev) => (prev.size === 0 ? prev : new Set()));
  }, []);

  const selectedBooks = useMemo(
    () => visibleBooks.filter((b) => selectedIds.has(b.id)),
    [visibleBooks, selectedIds],
  );

  const selectedIdList = useMemo(
    () => selectedBooks.map((b) => b.id),
    [selectedBooks],
  );

  const favoriteAction = useMemo(
    () => getSelectionFavoriteAction(selectedBooks),
    [selectedBooks],
  );

  return {
    selectedIds,
    selectedBooks,
    selectedIdList,
    selectedCount: selectedBooks.length,
    isSelectionMode: selectedBooks.length > 0,
    allVisibleSelected:
      visibleBooks.length > 0 && selectedBooks.length === visibleBooks.length,
    favoriteAction,
    toggleSelect,
    selectAll,
    clearSelection,
  };
}
