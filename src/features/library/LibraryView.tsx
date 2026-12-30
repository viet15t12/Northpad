import { useCallback, useEffect, useMemo, useState } from "react";
import { BookOpen } from "lucide-react";
import { DeleteFileConfirmModal } from "@/components/DeleteFileConfirmModal";
import type { Book } from "@/features/library/api";
import { BookCategoryModal } from "@/features/library/components/BookCategoryModal";
import {
  BookContextMenu,
  type BookContextMenuState,
} from "@/features/library/components/BookContextMenu";
import { BookDragGhost } from "@/features/library/components/BookDragGhost";
import { BookGrid } from "@/features/library/components/BookGrid";
import { BookInfoModal } from "@/features/library/components/BookInfoModal";
import { ContinueReadingCard } from "@/features/library/components/ContinueReadingCard";
import { SelectionBar } from "@/features/library/components/SelectionBar";
import { Sidebar } from "@/features/library/components/Sidebar";
import {
  LibrarySearchHeader,
  Toolbar,
} from "@/features/library/components/Toolbar";
import {
  useBookDrag,
  type BookDropTarget,
} from "@/features/library/hooks/useBookDrag";
import { useFileImportDrop } from "@/features/library/hooks/useFileImportDrop";
import { useLibraryBooks } from "@/features/library/hooks/useLibraryBooks";
import { useLibraryFilters } from "@/features/library/hooks/useLibraryFilters";
import {
  buildSelectionResetKey,
  useSelection,
} from "@/features/library/hooks/useSelection";
import { getCategoryPathLabel } from "@/features/library/utils/categoryTree";

export function LibraryView() {
  const {
    books,
    categories,
    importing,
    importPaths,
    refreshBooks,
    deleteBook,
    updateBookStatus,
    setBookFavorite,
    createCategory,
    updateCategory,
    deleteCategory,
    setBookCategories,
    addBooksToCategory,
    removeBooksFromAllCategories,
    openBook,
    notice,
    setNotice,
    showImportNotice,
    handlePickFiles,
    handlePickFolder,
  } = useLibraryBooks();

  const {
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
  } = useLibraryFilters(books, categories);

  const selectionResetKey = buildSelectionResetKey(
    selectedCategory,
    statusFilter,
    query,
  );
  const {
    selectedIds,
    selectedIdList,
    selectedCount,
    isSelectionMode,
    allVisibleSelected,
    favoriteAction,
    toggleSelect,
    selectAll,
    clearSelection,
  } = useSelection({
    visibleBooks: filteredBooks,
    resetKey: selectionResetKey,
  });

  const handleDropBooks = useCallback(
    (bookIds: string[], target: BookDropTarget) => {
      if (bookIds.length === 0) return;
      if (target.kind === "favorites") {
        void setBookFavorite(bookIds, true).then(() => {
          setNotice(
            bookIds.length > 1
              ? `Đã thêm ${bookIds.length} sách vào Yêu thích`
              : "Đã thêm sách vào Yêu thích",
          );
          if (selectedIds.size > 0) clearSelection();
        });
        return;
      }
      if (target.kind === "category") {
        const shelfName =
          categories.find((c) => c.id === target.categoryId)?.name ?? "kệ sách";
        void addBooksToCategory(bookIds, target.categoryId).then(() => {
          setNotice(
            bookIds.length > 1
              ? `Đã thêm ${bookIds.length} sách vào kệ "${shelfName}"`
              : `Đã thêm sách vào kệ "${shelfName}"`,
          );
          if (selectedIds.size > 0) clearSelection();
        });
        return;
      }
      if (target.kind === "uncategorized") {
        const msg =
          bookIds.length > 1
            ? `Gỡ ${bookIds.length} sách khỏi tất cả kệ sách? (Sách vẫn nằm trong Thư viện)`
            : "Gỡ sách này khỏi tất cả kệ sách? (Sách vẫn nằm trong Thư viện)";
        if (!window.confirm(msg)) return;
        void removeBooksFromAllCategories(bookIds).then(() => {
          setNotice(
            bookIds.length > 1
              ? `Đã gỡ ${bookIds.length} sách khỏi mọi kệ`
              : "Đã gỡ sách khỏi mọi kệ",
          );
          if (selectedIds.size > 0) clearSelection();
        });
      }
    },
    [
      addBooksToCategory,
      categories,
      clearSelection,
      removeBooksFromAllCategories,
      selectedIds.size,
      setBookFavorite,
      setNotice,
    ],
  );

  const {
    dragState,
    isBookDragging,
    handleBookPointerDown,
    shouldSuppressClick,
  } = useBookDrag({
    selectedIds,
    selectedIdList,
    onDrop: handleDropBooks,
  });

  const draggedBookIds = useMemo(
    () => (dragState ? new Set(dragState.bookIds) : undefined),
    [dragState],
  );

  const { isDragging } = useFileImportDrop({
    importPaths,
    onImported: showImportNotice,
    disabled: isBookDragging,
  });

  const [categorizingBook, setCategorizingBook] = useState<Book | null>(null);
  const [infoBookId, setInfoBookId] = useState<string | null>(null);
  const [deletingBook, setDeletingBook] = useState<Book | null>(null);
  const [menuState, setMenuState] = useState<BookContextMenuState | null>(null);

  const infoBook = infoBookId ? books.find((b) => b.id === infoBookId) ?? null : null;

  // Close context/action menu on global click or Escape
  useEffect(() => {
    if (!menuState) return;
    const close = () => setMenuState(null);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
    };
    window.addEventListener("click", close);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("click", close);
      window.removeEventListener("keydown", onKey);
    };
  }, [menuState]);

  const openBookMenu = (e: React.MouseEvent, book: Book) => {
    e.preventDefault();
    e.stopPropagation();
    const menuWidth = 230;
    const menuHeight = 320;
    const x = Math.min(e.clientX, window.innerWidth - menuWidth - 12);
    const y = Math.min(e.clientY, window.innerHeight - menuHeight - 12);
    setMenuState({ book, x: Math.max(12, x), y: Math.max(12, y) });
  };

  const handleRemoveBookFromAllShelves = (book: Book) => {
    const title = book.title ?? "Không có tiêu đề";
    if (!window.confirm(`Gỡ "${title}" khỏi tất cả kệ sách? (Sách vẫn nằm trong Thư viện)`)) {
      return;
    }
    void removeBooksFromAllCategories([book.id]);
  };

  const handleBatchAddToCategory = async (categoryId: string) => {
    if (selectedIdList.length === 0) return;
    await addBooksToCategory(selectedIdList, categoryId);
    clearSelection();
  };

  const handleBatchToggleFavorite = async () => {
    if (selectedIdList.length === 0) return;
    await setBookFavorite(selectedIdList, favoriteAction === "favorite");
    clearSelection();
  };

  const handleBatchRemoveFromAllShelves = async () => {
    if (selectedIdList.length === 0) return;
    if (
      !window.confirm(
        `Gỡ ${selectedIdList.length} sách đã chọn khỏi tất cả kệ sách? (Sách vẫn nằm trong Thư viện)`,
      )
    ) {
      return;
    }
    await removeBooksFromAllCategories(selectedIdList);
    clearSelection();
  };

  return (
    <section className="relative space-y-5">
      {isDragging && (
        <div className="pointer-events-none fixed inset-0 z-50 flex items-center justify-center bg-background/80 backdrop-blur-xs">
          <div className="rounded-xl border-2 border-dashed border-sky-500 bg-card px-10 py-8 text-center shadow-lg">
            <BookOpen className="mx-auto mb-2 h-10 w-10 text-sky-500" />
            <p className="text-base font-semibold">Thả file .epub hoặc thư mục vào đây</p>
          </div>
        </div>
      )}

      {/* Top Pill Search + Upload / Refresh Header */}
      <LibrarySearchHeader
        query={query}
        onQueryChange={setQuery}
        scopeTitle={activeCategoryTitle}
        importing={importing}
        onPickFiles={() => void handlePickFiles()}
        onPickFolder={() => void handlePickFolder()}
        onRefresh={() => void refreshBooks()}
      />

      {notice && (
        <div className="flex items-center justify-between rounded-xl border bg-card px-4 py-2 text-sm">
          <span>{notice}</span>
          <button
            type="button"
            className="text-xs text-muted-foreground hover:text-foreground"
            onClick={() => setNotice(null)}
          >
            Đóng
          </button>
        </div>
      )}

      {/* Main Area: Play Books Sidebar + Section Toolbar & Book Grid/List */}
      <div className="flex flex-col gap-6 lg:flex-row">
        <Sidebar
          categories={categories}
          books={books}
          selected={selectedCategory}
          isBookDragging={isBookDragging}
          activeDropTarget={dragState?.activeTarget ?? null}
          onSelect={setSelectedCategory}
          onCreateCategory={async (name, parentId) => {
            await createCategory({ name, parentId });
          }}
          onRenameCategory={async (id, name) => {
            await updateCategory({ id, name });
          }}
          onDeleteCategory={deleteCategory}
        />

        <div className="min-w-0 flex-1 space-y-5">
          <Toolbar
            sectionTitle={activeCategoryTitle}
            shownCount={filteredBooks.length}
            statusFilter={statusFilter}
            onStatusFilterChange={setStatusFilter}
            statusCounts={statusCounts}
            sortBy={sortBy}
            onSortByChange={setSortBy}
            viewMode={viewMode}
            onViewModeChange={setViewMode}
          />

          <SelectionBar
            selectedCount={selectedCount}
            allVisibleSelected={allVisibleSelected}
            favoriteAction={favoriteAction}
            categories={categories}
            onSelectAll={selectAll}
            onClearSelection={clearSelection}
            onAddToCategory={(cid) => void handleBatchAddToCategory(cid)}
            onToggleFavoriteBatch={() => void handleBatchToggleFavorite()}
            onRemoveFromAllShelves={() => void handleBatchRemoveFromAllShelves()}
          />

          {continueReadingBook && (
            <ContinueReadingCard
              book={continueReadingBook}
              onOpen={() => void openBook(continueReadingBook.id)}
            />
          )}

          <BookGrid
            books={filteredBooks}
            totalBooksCount={books.length}
            categories={categories}
            viewMode={viewMode}
            selectedIds={selectedIds}
            isSelectionMode={isSelectionMode}
            draggedBookIds={draggedBookIds}
            onOpenBook={(bookId) => {
              if (shouldSuppressClick()) return;
              void openBook(bookId);
            }}
            onToggleSelect={(bookId) => {
              if (shouldSuppressClick()) return;
              toggleSelect(bookId);
            }}
            onToggleFavorite={(book) => void setBookFavorite([book.id], !book.isFavorite)}
            onOpenInfo={(book) => setInfoBookId(book.id)}
            onOpenMenu={openBookMenu}
            onBookPointerDown={handleBookPointerDown}
          />
        </div>
      </div>

      {dragState && (
        <BookDragGhost dragState={dragState} categories={categories} />
      )}

      {/* Book Context / Action Menu */}
      {menuState && (
        <BookContextMenu
          menuState={menuState}
          onOpenBook={(bookId) => void openBook(bookId)}
          onOpenInfo={(book) => setInfoBookId(book.id)}
          onToggleFavorite={(book) => void setBookFavorite([book.id], !book.isFavorite)}
          onUpdateStatus={(bookId, st) => void updateBookStatus(bookId, st)}
          onCategorize={setCategorizingBook}
          onRemoveAllShelves={handleRemoveBookFromAllShelves}
          onRequestDelete={setDeletingBook}
          onClose={() => setMenuState(null)}
        />
      )}

      {infoBook && (
        <BookInfoModal
          book={infoBook}
          categoryLabels={(infoBook.categoryIds ?? []).map((cid) =>
            getCategoryPathLabel(categories, cid),
          )}
          onOpenBook={() => void openBook(infoBook.id)}
          onToggleFavorite={() => void setBookFavorite([infoBook.id], !infoBook.isFavorite)}
          onEditShelves={() => {
            setCategorizingBook(infoBook);
            setInfoBookId(null);
          }}
          onClose={() => setInfoBookId(null)}
        />
      )}

      {categorizingBook && (
        <BookCategoryModal
          book={categorizingBook}
          categories={categories}
          onSave={(cids) => setBookCategories(categorizingBook.id, cids)}
          onCreateCategory={(name, parentId) => createCategory({ name, parentId })}
          onClose={() => setCategorizingBook(null)}
        />
      )}

      {deletingBook && (
        <DeleteFileConfirmModal
          title={deletingBook.title ?? "Không có tiêu đề"}
          fileType="EPUB"
          filePath={deletingBook.filePath}
          fileExists={Boolean(deletingBook.filePath)}
          onUnlink={() => deleteBook(deletingBook.id, false)}
          onDeleteFile={() => deleteBook(deletingBook.id, true)}
          onCancel={() => setDeletingBook(null)}
        />
      )}
    </section>
  );
}
