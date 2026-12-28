import { BookOpen } from "lucide-react";
import type { Book, Category } from "@/features/library/api";
import { BookCard } from "@/features/library/components/BookCard";
import { BookListRow } from "@/features/library/components/BookListRow";
import type { ViewMode } from "@/features/library/hooks/useLibraryFilters";
import { getCategoryPathLabel } from "@/features/library/utils/categoryTree";

interface BookGridProps {
  books: Book[];
  totalBooksCount: number;
  categories: Category[];
  viewMode: ViewMode;
  selectedIds?: Set<string>;
  isSelectionMode?: boolean;
  draggedBookIds?: Set<string>;
  onOpenBook: (bookId: string) => void;
  onToggleSelect?: (bookId: string) => void;
  onToggleFavorite: (book: Book) => void;
  onOpenInfo: (book: Book) => void;
  onOpenMenu: (e: React.MouseEvent, book: Book) => void;
  onBookPointerDown?: (e: React.PointerEvent, book: Book) => void;
}

export function BookGrid({
  books,
  totalBooksCount,
  categories,
  viewMode,
  selectedIds,
  isSelectionMode = false,
  draggedBookIds,
  onOpenBook,
  onToggleSelect,
  onToggleFavorite,
  onOpenInfo,
  onOpenMenu,
  onBookPointerDown,
}: BookGridProps) {
  if (books.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed bg-card p-12 text-center">
        <BookOpen className="mb-3 h-10 w-10 text-muted-foreground" />
        <p className="font-medium">
          {totalBooksCount === 0
            ? "Chưa có sách nào trong thư viện"
            : "Không tìm thấy sách phù hợp"}
        </p>
        <p className="mt-1 text-sm text-muted-foreground">
          {totalBooksCount === 0
            ? 'Bấm "Tải tệp lên" hoặc kéo thả file .epub vào cửa sổ để bắt đầu đọc.'
            : "Thử thay đổi từ khoá tìm kiếm, kệ sách hoặc bộ lọc tiến độ."}
        </p>
      </div>
    );
  }

  if (viewMode === "grid-compact" || viewMode === "grid-expanded") {
    const gridClass =
      viewMode === "grid-compact"
        ? "grid grid-cols-[repeat(auto-fill,minmax(148px,1fr))] gap-2.5"
        : "grid grid-cols-[repeat(auto-fill,minmax(196px,1fr))] gap-4";
    return (
      <div className={gridClass}>
        {books.map((book) => (
          <BookCard
            key={book.id}
            book={book}
            categoryLabels={(book.categoryIds ?? []).map((cid) =>
              getCategoryPathLabel(categories, cid),
            )}
            selected={selectedIds?.has(book.id) ?? false}
            isSelectionMode={isSelectionMode}
            isDragged={draggedBookIds?.has(book.id) ?? false}
            onOpen={() => onOpenBook(book.id)}
            onToggleSelect={onToggleSelect ? () => onToggleSelect(book.id) : undefined}
            onToggleFavorite={() => onToggleFavorite(book)}
            onOpenInfo={() => onOpenInfo(book)}
            onOpenMenu={(e) => onOpenMenu(e, book)}
            onPointerDown={onBookPointerDown ? (e) => onBookPointerDown(e, book) : undefined}
          />
        ))}
      </div>
    );
  }

  return (
    <div className="divide-y rounded-xl border bg-card">
      {books.map((book) => (
        <BookListRow
          key={book.id}
          book={book}
          categoryLabels={(book.categoryIds ?? []).map((cid) =>
            getCategoryPathLabel(categories, cid),
          )}
          selected={selectedIds?.has(book.id) ?? false}
          isSelectionMode={isSelectionMode}
          isDragged={draggedBookIds?.has(book.id) ?? false}
          onOpen={() => onOpenBook(book.id)}
          onToggleSelect={onToggleSelect ? () => onToggleSelect(book.id) : undefined}
          onToggleFavorite={() => onToggleFavorite(book)}
          onOpenInfo={() => onOpenInfo(book)}
          onOpenMenu={(e) => onOpenMenu(e, book)}
          onPointerDown={onBookPointerDown ? (e) => onBookPointerDown(e, book) : undefined}
        />
      ))}
    </div>
  );
}
