import { useEffect, useMemo, useState } from "react";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import {
  BookOpen,
  Check,
  FolderPlus,
  FolderTree,
  LayoutGrid,
  List,
  MoreHorizontal,
  Play,
  Plus,
  Search,
  Trash2,
} from "lucide-react";
import { DeleteFileConfirmModal } from "@/components/DeleteFileConfirmModal";
import { Button } from "@/components/ui/button";
import { BookCategoryModal } from "@/features/library/BookCategoryModal";
import {
  CategoryTree,
  getCategoryPathLabel,
  getDescendantIds,
  type CategorySelection,
} from "@/features/library/CategoryTree";
import {
  api,
  isTauriRuntime,
  resolveCoverUrl,
  type Book,
  type BookStatus,
  type ImportResult,
} from "@/lib/api";
import { useAppStore } from "@/store/useAppStore";

type SortKey = "recent" | "title" | "author" | "added";
type StatusFilter = "all" | BookStatus;
type ViewMode = "grid" | "list";

const STATUS_LABELS: Record<BookStatus, string> = {
  unread: "Chưa đọc",
  reading: "Đang đọc",
  finished: "Đã đọc",
};

const STATUS_BADGE_STYLES: Record<BookStatus, string> = {
  unread:
    "bg-secondary text-secondary-foreground border-border",
  reading:
    "bg-orange-500/15 text-orange-600 dark:text-orange-400 border-orange-500/30",
  finished:
    "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border-emerald-500/30",
};

interface ContextMenuState {
  book: Book;
  x: number;
  y: number;
}

export function LibraryView() {
  const books = useAppStore((s) => s.books);
  const categories = useAppStore((s) => s.categories);
  const importing = useAppStore((s) => s.importing);
  const importPaths = useAppStore((s) => s.importPaths);
  const deleteBook = useAppStore((s) => s.deleteBook);
  const updateBookStatus = useAppStore((s) => s.updateBookStatus);
  const createCategory = useAppStore((s) => s.createCategory);
  const updateCategory = useAppStore((s) => s.updateCategory);
  const deleteCategory = useAppStore((s) => s.deleteCategory);
  const setBookCategories = useAppStore((s) => s.setBookCategories);
  const openBook = useAppStore((s) => s.openBook);

  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [selectedCategory, setSelectedCategory] = useState<CategorySelection>("all");
  const [sortBy, setSortBy] = useState<SortKey>("recent");
  const [viewMode, setViewMode] = useState<ViewMode>("grid");
  const [isDragging, setIsDragging] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [categorizingBook, setCategorizingBook] = useState<Book | null>(null);
  const [deletingBook, setDeletingBook] = useState<Book | null>(null);
  const [menuState, setMenuState] = useState<ContextMenuState | null>(null);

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

  // Listen for native Tauri drag-and-drop of .epub files or folders
  useEffect(() => {
    if (!isTauriRuntime()) return;
    let unlisten: (() => void) | undefined;

    void getCurrentWebview()
      .onDragDropEvent(async (event) => {
        if (event.payload.type === "over") {
          setIsDragging(true);
        } else if (event.payload.type === "drop") {
          setIsDragging(false);
          const paths = event.payload.paths;
          if (paths.length > 0) {
            const res = await importPaths(paths);
            if (res) showImportNotice(res);
          }
        } else {
          setIsDragging(false);
        }
      })
      .then((fn) => {
        unlisten = fn;
      });

    return () => {
      unlisten?.();
    };
  }, [importPaths]);

  const showImportNotice = (res: ImportResult) => {
    const parts: string[] = [];
    if (res.added.length > 0) parts.push(`Đã thêm ${res.added.length} sách`);
    if (res.skipped > 0) parts.push(`bỏ qua ${res.skipped} sách đã có`);
    if (res.errors.length > 0) parts.push(`${res.errors.length} lỗi`);
    if (parts.length === 0) parts.push("Không tìm thấy file .epub hợp lệ");
    setNotice(parts.join(" · "));
  };

  const handlePickFiles = async () => {
    if (!isTauriRuntime()) {
      setNotice("Chức năng thêm sách cần chạy trong ứng dụng Tauri desktop.");
      return;
    }
    const paths = await api.pickEpubFiles();
    if (paths.length === 0) return;
    const res = await importPaths(paths);
    if (res) showImportNotice(res);
  };

  const handlePickFolder = async () => {
    if (!isTauriRuntime()) {
      setNotice("Chức năng thêm thư mục cần chạy trong ứng dụng Tauri desktop.");
      return;
    }
    const paths = await api.pickFolder();
    if (paths.length === 0) return;
    const res = await importPaths(paths);
    if (res) showImportNotice(res);
  };

  const requestDelete = (book: Book) => {
    setDeletingBook(book);
  };

  const openBookMenu = (e: React.MouseEvent, book: Book) => {
    e.preventDefault();
    e.stopPropagation();
    const menuWidth = 210;
    const menuHeight = 230;
    const x = Math.min(e.clientX, window.innerWidth - menuWidth - 12);
    const y = Math.min(e.clientY, window.innerHeight - menuHeight - 12);
    setMenuState({ book, x: Math.max(12, x), y: Math.max(12, y) });
  };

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

  return (
    <section className="relative space-y-5">
      {isDragging && (
        <div className="pointer-events-none fixed inset-0 z-50 flex items-center justify-center bg-background/80 backdrop-blur-xs">
          <div className="rounded-xl border-2 border-dashed border-orange-500 bg-card px-10 py-8 text-center shadow-lg">
            <BookOpen className="mx-auto mb-2 h-10 w-10 text-orange-500" />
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
              <span className="rounded-md bg-orange-500/15 px-2 py-0.5 text-xs font-medium text-orange-600 dark:text-orange-400">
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

      {/* Unified Toolbar: consistent h-9 & rounded-lg */}
      <div className="flex flex-wrap items-center gap-2.5">
        <div className="relative min-w-[220px] flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Tìm theo tên sách hoặc tác giả..."
            className="h-9 w-full rounded-lg border border-input bg-card pr-3 pl-9 text-sm outline-none focus:ring-2 focus:ring-ring"
          />
        </div>

        <div className="flex h-9 items-center rounded-lg border border-input bg-card p-1 text-xs">
          {(["all", "unread", "reading", "finished"] as const).map((st) => {
            const count = statusCounts[st];
            const active = statusFilter === st;
            return (
              <button
                key={st}
                type="button"
                onClick={() => setStatusFilter(st)}
                className={`flex h-full items-center gap-1.5 rounded-md px-2.5 font-medium transition-colors ${
                  active
                    ? "bg-primary text-primary-foreground"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                <span>{st === "all" ? "Tất cả" : STATUS_LABELS[st]}</span>
                <span
                  className={`tabular-nums text-[11px] ${
                    active ? "opacity-80" : "opacity-70"
                  }`}
                >
                  {count}
                </span>
              </button>
            );
          })}
        </div>

        <select
          value={sortBy}
          onChange={(e) => setSortBy(e.target.value as SortKey)}
          aria-label="Sắp xếp sách"
          className="h-9 rounded-lg border border-input bg-card px-3 text-xs font-medium outline-none focus:ring-2 focus:ring-ring"
        >
          <option value="recent">Gần đọc nhất</option>
          <option value="title">Tên sách (A–Z)</option>
          <option value="author">Tác giả (A–Z)</option>
          <option value="added">Ngày thêm mới nhất</option>
        </select>

        <div className="flex h-9 items-center rounded-lg border border-input bg-card p-1">
          <button
            type="button"
            aria-label="Dạng lưới"
            onClick={() => setViewMode("grid")}
            className={`flex h-full items-center rounded-md px-2 transition-colors ${
              viewMode === "grid"
                ? "bg-secondary text-foreground"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            <LayoutGrid className="h-4 w-4" />
          </button>
          <button
            type="button"
            aria-label="Dạng danh sách"
            onClick={() => setViewMode("list")}
            className={`flex h-full items-center rounded-md px-2 transition-colors ${
              viewMode === "list"
                ? "bg-secondary text-foreground"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            <List className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Main Area: Multi-level Category Tree + Continue Reading & Book Grid/List */}
      <div className="flex flex-col gap-5 lg:flex-row">
        <CategoryTree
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
          {/* Continue Reading Strip */}
          {continueReadingBook && (
            <ContinueReadingCard
              book={continueReadingBook}
              onOpen={() => void openBook(continueReadingBook.id)}
            />
          )}

          {filteredBooks.length === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-xl border border-dashed bg-card p-12 text-center">
              <BookOpen className="mb-3 h-10 w-10 text-muted-foreground" />
              <p className="font-medium">
                {books.length === 0
                  ? "Chưa có sách nào trong thư viện"
                  : "Không tìm thấy sách phù hợp"}
              </p>
              <p className="mt-1 text-sm text-muted-foreground">
                {books.length === 0
                  ? 'Bấm "Thêm sách" hoặc kéo thả file .epub vào cửa sổ để bắt đầu đọc.'
                  : "Thử thay đổi từ khoá tìm kiếm, danh mục hoặc bộ lọc trạng thái."}
              </p>
            </div>
          ) : viewMode === "grid" ? (
            <div className="grid grid-cols-[repeat(auto-fill,minmax(172px,196px))] gap-4">
              {filteredBooks.map((book) => (
                <BookGridCard
                  key={book.id}
                  book={book}
                  categoryLabels={(book.categoryIds ?? []).map((cid) =>
                    getCategoryPathLabel(categories, cid),
                  )}
                  onOpen={() => void openBook(book.id)}
                  onOpenMenu={(e) => openBookMenu(e, book)}
                />
              ))}
            </div>
          ) : (
            <div className="divide-y rounded-xl border bg-card">
              {filteredBooks.map((book) => (
                <BookListRow
                  key={book.id}
                  book={book}
                  categoryLabels={(book.categoryIds ?? []).map((cid) =>
                    getCategoryPathLabel(categories, cid),
                  )}
                  onOpen={() => void openBook(book.id)}
                  onOpenMenu={(e) => openBookMenu(e, book)}
                />
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Book Context / Action Menu (status, categorize, delete) */}
      {menuState && (
        <div
          style={{ left: `${menuState.x}px`, top: `${menuState.y}px` }}
          onClick={(e) => e.stopPropagation()}
          className="fixed z-50 w-52 rounded-xl border bg-popover p-1.5 text-popover-foreground shadow-xl space-y-1"
        >
          <p className="px-2 py-1 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
            Trạng thái đọc
          </p>
          {(["unread", "reading", "finished"] as const).map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => {
                void updateBookStatus(menuState.book.id, st);
                setMenuState(null);
              }}
              className="flex w-full items-center justify-between rounded-md px-2 py-1.5 text-left text-xs hover:bg-accent"
            >
              <span>{STATUS_LABELS[st]}</span>
              {menuState.book.status === st && <Check className="h-3.5 w-3.5 text-orange-500" />}
            </button>
          ))}

          <div className="my-1 border-t" />

          <button
            type="button"
            onClick={() => {
              setCategorizingBook(menuState.book);
              setMenuState(null);
            }}
            className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs hover:bg-accent"
          >
            <FolderTree className="h-3.5 w-3.5 text-muted-foreground" />
            <span>Phân loại sách</span>
          </button>

          <button
            type="button"
            onClick={() => {
              const target = menuState.book;
              setMenuState(null);
              requestDelete(target);
            }}
            className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs text-destructive hover:bg-destructive/10"
          >
            <Trash2 className="h-3.5 w-3.5" />
            <span>Xoá khỏi thư viện</span>
          </button>
        </div>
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

function ContinueReadingCard({ book, onOpen }: { book: Book; onOpen: () => void }) {
  const coverUrl = resolveCoverUrl(book.coverPath);
  const pct = Math.round((book.progressPercent ?? 0) * 100);

  return (
    <div
      role="button"
      tabIndex={0}
      onClick={onOpen}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onOpen();
        }
      }}
      className="flex cursor-pointer items-center gap-4 rounded-xl border bg-card p-3.5 transition-shadow hover:shadow-md"
    >
      <div className="h-20 w-14 shrink-0 overflow-hidden rounded-md bg-muted">
        {coverUrl ? (
          <img
            src={coverUrl}
            alt={book.title ?? "Bìa sách"}
            className="h-full w-full object-cover"
          />
        ) : (
          <div className="flex h-full w-full items-center justify-center">
            <BookOpen className="h-5 w-5 text-muted-foreground" />
          </div>
        )}
      </div>

      <div className="min-w-0 flex-1 space-y-1.5">
        <p className="text-xs font-semibold uppercase tracking-wide text-orange-600 dark:text-orange-400">
          Tiếp tục đọc
        </p>
        <p className="truncate text-base font-semibold" title={book.title ?? undefined}>
          {book.title ?? "Không có tiêu đề"}
        </p>
        <p className="truncate text-xs text-muted-foreground" title={book.author ?? undefined}>
          {book.author ?? "Không rõ tác giả"}
        </p>
        <div className="flex items-center gap-2.5 pt-0.5">
          <div className="h-1.5 max-w-xs flex-1 overflow-hidden rounded-full bg-secondary">
            <div
              className="h-full rounded-full bg-orange-500 transition-all"
              style={{ width: `${pct}%` }}
            />
          </div>
          <span className="text-xs font-medium tabular-nums text-muted-foreground">{pct}%</span>
        </div>
      </div>

      <Button size="sm" className="shrink-0">
        <Play className="h-3.5 w-3.5" />
        <span>Đọc tiếp</span>
      </Button>
    </div>
  );
}

function BookGridCard({
  book,
  categoryLabels,
  onOpen,
  onOpenMenu,
}: {
  book: Book;
  categoryLabels: string[];
  onOpen: () => void;
  onOpenMenu: (e: React.MouseEvent) => void;
}) {
  const coverUrl = resolveCoverUrl(book.coverPath);
  const pct = Math.round((book.progressPercent ?? 0) * 100);

  return (
    <div
      role="button"
      tabIndex={0}
      onClick={onOpen}
      onContextMenu={onOpenMenu}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onOpen();
        }
      }}
      className="group flex cursor-pointer flex-col overflow-hidden rounded-xl border bg-card transition-shadow hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <div className="relative aspect-[2/3] w-full overflow-hidden bg-muted">
        {coverUrl ? (
          <img
            src={coverUrl}
            alt={book.title ?? "Bìa sách"}
            loading="lazy"
            className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-[1.02]"
          />
        ) : (
          <div className="flex h-full w-full flex-col items-center justify-center p-4 text-center">
            <BookOpen className="mb-2 h-8 w-8 text-muted-foreground" />
            <span className="line-clamp-3 text-xs font-medium text-muted-foreground">
              {book.title ?? "Không có tiêu đề"}
            </span>
          </div>
        )}

        <button
          type="button"
          title="Tuỳ chọn sách"
          aria-label="Tuỳ chọn sách"
          onClick={onOpenMenu}
          className="absolute top-2 right-2 rounded-md bg-background/90 p-1.5 text-foreground shadow-sm opacity-0 transition-opacity hover:bg-background group-hover:opacity-100"
        >
          <MoreHorizontal className="h-4 w-4" />
        </button>

        {/* Visible 4px orange progress bar at bottom of cover */}
        <div className="absolute right-0 bottom-0 left-0 h-1 bg-black/45">
          <div
            className="h-full bg-orange-500 transition-all"
            style={{ width: `${pct}%` }}
          />
        </div>
      </div>

      <div className="flex flex-1 flex-col gap-1 p-3">
        <p
          className="line-clamp-2 text-[13px] font-semibold leading-snug"
          title={book.title ?? undefined}
        >
          {book.title ?? "Không có tiêu đề"}
        </p>
        <p
          className="line-clamp-1 text-xs text-muted-foreground"
          title={book.author ?? undefined}
        >
          {book.author ?? "Không rõ tác giả"}
        </p>

        {categoryLabels.length > 0 && (
          <div className="flex flex-wrap gap-1 pt-0.5">
            {categoryLabels.slice(0, 2).map((lbl) => (
              <span
                key={lbl}
                title={lbl}
                className="max-w-full truncate rounded bg-orange-500/15 px-1.5 py-0.5 text-[11px] font-medium text-orange-600 dark:text-orange-400"
              >
                {lbl}
              </span>
            ))}
            {categoryLabels.length > 2 && (
              <span className="text-[11px] text-muted-foreground">
                +{categoryLabels.length - 2}
              </span>
            )}
          </div>
        )}

        <div className="mt-auto flex items-center justify-between pt-2">
          <button
            type="button"
            title="Bấm để đổi trạng thái hoặc phân loại"
            onClick={onOpenMenu}
            className={`rounded-md border px-2 py-0.5 text-xs font-medium transition-opacity hover:opacity-85 ${STATUS_BADGE_STYLES[book.status]}`}
          >
            {STATUS_LABELS[book.status]}
          </button>
          <span className="text-xs font-medium tabular-nums text-muted-foreground">{pct}%</span>
        </div>
      </div>
    </div>
  );
}

function BookListRow({
  book,
  categoryLabels,
  onOpen,
  onOpenMenu,
}: {
  book: Book;
  categoryLabels: string[];
  onOpen: () => void;
  onOpenMenu: (e: React.MouseEvent) => void;
}) {
  const coverUrl = resolveCoverUrl(book.coverPath);
  const pct = Math.round((book.progressPercent ?? 0) * 100);

  return (
    <div
      role="button"
      tabIndex={0}
      onClick={onOpen}
      onContextMenu={onOpenMenu}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onOpen();
        }
      }}
      className="flex cursor-pointer items-center gap-4 p-3 transition-colors hover:bg-accent/50"
    >
      <div className="h-14 w-10 shrink-0 overflow-hidden rounded bg-muted">
        {coverUrl ? (
          <img
            src={coverUrl}
            alt={book.title ?? "Bìa sách"}
            loading="lazy"
            className="h-full w-full object-cover"
          />
        ) : (
          <div className="flex h-full w-full items-center justify-center">
            <BookOpen className="h-4 w-4 text-muted-foreground" />
          </div>
        )}
      </div>

      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium" title={book.title ?? undefined}>
          {book.title ?? "Không có tiêu đề"}
        </p>
        <p className="truncate text-xs text-muted-foreground" title={book.author ?? undefined}>
          {book.author ?? "Không rõ tác giả"}
        </p>
        {categoryLabels.length > 0 && (
          <div className="mt-1 flex flex-wrap gap-1">
            {categoryLabels.map((lbl) => (
              <span
                key={lbl}
                className="rounded bg-orange-500/15 px-1.5 py-0.5 text-[11px] font-medium text-orange-600 dark:text-orange-400"
              >
                {lbl}
              </span>
            ))}
          </div>
        )}
      </div>

      <div className="flex items-center gap-3 text-xs text-muted-foreground">
        <button
          type="button"
          onClick={onOpenMenu}
          className={`hidden sm:inline rounded-md border px-2 py-0.5 text-xs font-medium ${STATUS_BADGE_STYLES[book.status]}`}
        >
          {STATUS_LABELS[book.status]}
        </button>

        <div className="flex items-center gap-2">
          <div className="h-1.5 w-20 overflow-hidden rounded-full bg-secondary">
            <div className="h-full rounded-full bg-orange-500" style={{ width: `${pct}%` }} />
          </div>
          <span className="w-8 text-right font-medium tabular-nums">{pct}%</span>
        </div>

        <Button
          variant="ghost"
          size="icon"
          title="Tuỳ chọn sách"
          aria-label="Tuỳ chọn sách"
          onClick={onOpenMenu}
        >
          <MoreHorizontal className="h-4 w-4" />
        </Button>
      </div>
    </div>
  );
}
