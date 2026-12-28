import { useMemo, useState } from "react";
import type { Book, BookStatus, Category } from "@/features/library/api";
import {
  getCategoryPathLabel,
  getDescendantIds,
  type CategorySelection,
} from "@/features/library/utils/categoryTree";

export type SortKey = "recent" | "title" | "author" | "added";
export type StatusFilter = "all" | BookStatus;
export type ViewMode = "grid-compact" | "grid-expanded" | "list";

export function scopeBooksBySelection(
  books: Book[],
  categories: Category[],
  selectedCategory: CategorySelection,
): Book[] {
  if (selectedCategory === "all") return books;
  if (selectedCategory === "favorites") {
    return books.filter((b) => b.isFavorite);
  }
  if (selectedCategory === "uncategorized") {
    return books.filter((b) => (b.categoryIds?.length ?? 0) === 0);
  }
  const activeCatIds = getDescendantIds(categories, selectedCategory);
  return books.filter((b) =>
    (b.categoryIds ?? []).some((cid) => activeCatIds.has(cid)),
  );
}

export function computeStatusCounts(scopedBooks: Book[]): Record<StatusFilter, number> {
  let unread = 0;
  let reading = 0;
  let finished = 0;
  for (const b of scopedBooks) {
    if (b.status === "unread") unread++;
    else if (b.status === "reading") reading++;
    else if (b.status === "finished") finished++;
  }
  return {
    all: scopedBooks.length,
    unread,
    reading,
    finished,
  };
}

export function filterAndSortBooks(
  scopedBooks: Book[],
  statusFilter: StatusFilter,
  query: string,
  sortBy: SortKey,
): Book[] {
  const q = query.trim().toLowerCase();
  const list = scopedBooks.filter((b) => {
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
}

export function getContinueReadingBook(
  books: Book[],
  selectedCategory: CategorySelection,
  statusFilter: StatusFilter,
  query: string,
): Book | null {
  if (query.trim() || statusFilter !== "all" || selectedCategory !== "all") return null;
  const readingBooks = books
    .filter((b) => b.status === "reading" && b.lastOpenedAt)
    .sort((a, b) => (b.lastOpenedAt ?? 0) - (a.lastOpenedAt ?? 0));
  return readingBooks[0] ?? null;
}

export function useLibraryFilters(books: Book[], categories: Category[]) {
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [selectedCategory, setSelectedCategory] = useState<CategorySelection>("all");
  const [sortBy, setSortBy] = useState<SortKey>("recent");
  const [viewMode, setViewMode] = useState<ViewMode>("grid-compact");

  const categoryScopedBooks = useMemo(
    () => scopeBooksBySelection(books, categories, selectedCategory),
    [books, categories, selectedCategory],
  );

  const statusCounts = useMemo(
    () => computeStatusCounts(categoryScopedBooks),
    [categoryScopedBooks],
  );

  const filteredBooks = useMemo(
    () => filterAndSortBooks(categoryScopedBooks, statusFilter, query, sortBy),
    [categoryScopedBooks, statusFilter, query, sortBy],
  );

  const continueReadingBook = useMemo(
    () => getContinueReadingBook(books, selectedCategory, statusFilter, query),
    [books, selectedCategory, statusFilter, query],
  );

  const activeCategoryTitle = useMemo(() => {
    if (selectedCategory === "all") return "Sách";
    if (selectedCategory === "favorites") return "Yêu thích";
    if (selectedCategory === "uncategorized") return "Chưa xếp vào kệ";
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
