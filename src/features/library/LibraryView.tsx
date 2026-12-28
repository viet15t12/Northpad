import { useEffect, useState } from "react";
import { BookOpen, FolderPlus, Plus } from "lucide-react";
import { DeleteFileConfirmModal } from "@/components/DeleteFileConfirmModal";
import { Button } from "@/components/ui/button";
import type { Book } from "@/features/library/api";
import { BookCategoryModal } from "@/features/library/components/BookCategoryModal";
import {
  BookContextMenu,
  type BookContextMenuState,
} from "@/features/library/components/BookContextMenu";
import { BookGrid } from "@/features/library/components/BookGrid";
import { ContinueReadingCard } from "@/features/library/components/ContinueReadingCard";
import { Sidebar } from "@/features/library/components/Sidebar";
import { Toolbar } from "@/features/library/components/Toolbar";
import { useFileImportDrop } from "@/features/library/hooks/useFileImportDrop";
import { useLibraryBooks } from "@/features/library/hooks/useLibraryBooks";
import { useLibraryFilters } from "@/features/library/hooks/useLibraryFilters";

export function LibraryView() {
  const {
    books,
    categories,
    importing,
    importPaths,
    deleteBook,
    updateBookStatus,
    createCategory,
    updateCategory,
    deleteCategory,
    setBookCategories,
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

  const { isDragging } = useFileImportDrop({
    importPaths,
    onImported: showImportNotice,
  });

  const [categorizingBook, setCategorizingBook] = useState<Book | null>(null);
  const [deletingBook, setDeletingBook] = useState<Book | null>(null);
  const [menuState, setMenuState] = useState<BookContextMenuState | null>(null);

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
    const menuWidth = 210;
    const menuHeight = 230;
    const x = Math.min(e.clientX, window.innerWidth - menuWidth - 12);
    const y = Math.min(e.clientY, window.innerHeight - menuHeight - 12);
    setMenuState({ book, x: Math.max(12, x), y: Math.max(12, y) });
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

      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-2xl font-semibold tracking-tight">Thư viện</h1>
            {activeCategoryTitle && (
              <span className="rounded-md bg-sky-500/15 px-2 py-0.5 text-xs font-medium text-sky-600 dark:text-sky-400">
                {activeCategoryTitle}
              </span>
            )}
          </div>
          <p className="text-sm text-muted-foreground">
            {books.length} sách trong thư viện cục bộ
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => void handlePickFolder()}
            disabled={importing}
          >
            <FolderPlus className="h-4 w-4" />
            <span>Thêm thư mục</span>
          </Button>
          <Button size="sm" onClick={() => void handlePickFiles()} disabled={importing}>
            <Plus className="h-4 w-4" />
            <span>{importing ? "Đang nhập..." : "Thêm sách"}</span>
          </Button>
        </div>
      </div>

      {notice && (
        <div className="flex items-center justify-between rounded-lg border bg-card px-4 py-2 text-sm">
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

      {/* Unified Toolbar */}
      <Toolbar
        query={query}
        onQueryChange={setQuery}
        statusFilter={statusFilter}
        onStatusFilterChange={setStatusFilter}
        statusCounts={statusCounts}
        sortBy={sortBy}
        onSortByChange={setSortBy}
        viewMode={viewMode}
        onViewModeChange={setViewMode}
      />

      {/* Main Area: Multi-level Category Tree + Continue Reading & Book Grid/List */}
      <div className="flex flex-col gap-5 lg:flex-row">
        <Sidebar
          categories={categories}
          books={books}
          selected={selectedCategory}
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
            onOpenBook={(bookId) => void openBook(bookId)}
            onOpenMenu={openBookMenu}
          />
        </div>
      </div>

      {/* Book Context / Action Menu */}
      {menuState && (
        <BookContextMenu
          menuState={menuState}
          onUpdateStatus={(bookId, st) => void updateBookStatus(bookId, st)}
          onCategorize={setCategorizingBook}
          onRequestDelete={setDeletingBook}
          onClose={() => setMenuState(null)}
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
