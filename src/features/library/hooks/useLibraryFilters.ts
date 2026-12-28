import { useMemo, useState } from "react";
import type { Book, BookStatus, Category } from "@/features/library/api";
import {
  getCategoryPathLabel,
  getDescendantIds,
  type CategorySelection,
} from "@/features/library/utils/categoryTree";

export type SortKey = "recent" | "title" | "author" | "added";
export type StatusFilter = "all" | BookStatus;
export type ViewMode = "grid" | "list";

export function useLibraryFilters(books: Book[], categories: Category[]) {
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [selectedCategory, setSelectedCategory] = useState<CategorySelection>("all");
  const [sortBy, setSortBy] = useState<SortKey>("recent");
  const [viewMode, setViewMode] = useState<ViewMode>("grid");

  // Books scoped to current category selection (used for accurate status tab counts)
  const categoryScopedBooks = useMemo(() => {
    const activeCatIds =
      selectedCategory !== "all" && selectedCategory !== "uncategorized"
        ? getDescendantIds(categories, selectedCategory)
        : null;

    return books.filter((b) => {
      if (selectedCategory === "uncategorized" && (b.categoryIds?.length ?? 0) > 0) {
        return false;
      }
      if (activeCatIds && !(b.categoryIds ?? []).some((cid) => activeCatIds.has(cid))) {
        return false;
      }
      return true;
    });
  }, [books, categories, selectedCategory]);

  const statusCounts = useMemo(() => {
    let unread = 0;
    let reading = 0;
    let finished = 0;
    for (const b of categoryScopedBooks) {
      if (b.status === "unread") unread++;
      else if (b.status === "reading") reading++;
      else if (b.status === "finished") finished++;
    }
    return {
      all: categoryScopedBooks.length,
      unread,
      reading,
      finished,
    };
  }, [categoryScopedBooks]);

  const filteredBooks = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = categoryScopedBooks.filter((b) => {
      if (statusFilter !== "all" && b.status !== statusFilter) return false;
      if (!q) return true;
      const title = (b.title ?? "").toLowerCase();
      const author = (b.author ?? "").toLowerCase();
      return title.includes(q) || author.includes(q);
    });

    return [...list].sort((a, b) => {
      switch (sortBy) {
        case "title":
          return (a.title ?? "").localeCompare(b.title ?? "", "vi");
        case "author":
          return (a.author ?? "").localeCompare(b.author ?? "", "vi");
        case "added":
          return b.addedAt - a.addedAt;
        case "recent":
        default:
          return (b.lastOpenedAt ?? b.addedAt) - (a.lastOpenedAt ?? a.addedAt);
      }
    });
  }, [categoryScopedBooks, query, statusFilter, sortBy]);

  // Most recently opened book in "reading" state for "Continue Reading" strip
  const continueReadingBook = useMemo(() => {
    if (query.trim() || statusFilter !== "all" || selectedCategory !== "all") return null;
    const readingBooks = books
      .filter((b) => b.status === "reading" && b.lastOpenedAt)
      .sort((a, b) => (b.lastOpenedAt ?? 0) - (a.lastOpenedAt ?? 0));
    return readingBooks[0] ?? null;
  }, [books, query, statusFilter, selectedCategory]);

  const activeCategoryTitle = useMemo(() => {
    if (selectedCategory === "all") return null;
    if (selectedCategory === "uncategorized") return "Chưa phân loại";
    return getCategoryPathLabel(categories, selectedCategory);
  }, [selectedCategory, categories]);

  return {
    query,
    setQuery,
    statusFilter,
    setStatusFilter,
    selectedCategory,
    setSelectedCategory,
    sortBy,
    setSortBy,
    viewMode,
    setViewMode,
    statusCounts,
    filteredBooks,
    continueReadingBook,
    activeCategoryTitle,
  };
}
