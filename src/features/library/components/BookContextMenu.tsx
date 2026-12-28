import {
  BookOpen,
  Check,
  FolderMinus,
  FolderTree,
  Heart,
  Info,
  Trash2,
} from "lucide-react";
import type { Book, BookStatus } from "@/features/library/api";
import { STATUS_LABELS } from "@/features/library/constants";

export interface BookContextMenuState {
  book: Book;
  x: number;
  y: number;
}

interface BookContextMenuProps {
  menuState: BookContextMenuState;
  onOpenBook: (bookId: string) => void;
  onOpenInfo: (book: Book) => void;
  onToggleFavorite: (book: Book) => void;
  onUpdateStatus: (bookId: string, status: BookStatus) => void;
  onCategorize: (book: Book) => void;
  onRemoveAllShelves: (book: Book) => void;
  onRequestDelete: (book: Book) => void;
  onClose: () => void;
}

export function BookContextMenu({
  menuState,
  onOpenBook,
  onOpenInfo,
  onToggleFavorite,
  onUpdateStatus,
  onCategorize,
  onRemoveAllShelves,
  onRequestDelete,
  onClose,
}: BookContextMenuProps) {
  const { book } = menuState;
  const hasShelves = (book.categoryIds?.length ?? 0) > 0;

  return (
    <div
      role="menu"
      style={{ left: `${menuState.x}px`, top: `${menuState.y}px` }}
      onClick={(e) => e.stopPropagation()}
      className="fixed z-50 w-56 rounded-xl border bg-popover p-1.5 text-popover-foreground shadow-xl space-y-0.5"
    >
      <button
        type="button"
        role="menuitem"
        onClick={() => {
          onOpenBook(book.id);
          onClose();
        }}
        className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs hover:bg-accent"
      >
        <BookOpen className="h-3.5 w-3.5 text-muted-foreground" />
        <span>Đọc sách</span>
      </button>

      <button
        type="button"
        role="menuitem"
        onClick={() => {
          onOpenInfo(book);
          onClose();
        }}
        className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs hover:bg-accent"
      >
        <Info className="h-3.5 w-3.5 text-muted-foreground" />
        <span>Thông tin sách</span>
      </button>

      <button
        type="button"
        role="menuitem"
        onClick={() => {
          onToggleFavorite(book);
          onClose();
        }}
        className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs hover:bg-accent"
      >
        <Heart
          className={`h-3.5 w-3.5 ${
            book.isFavorite ? "fill-rose-500 text-rose-500" : "text-muted-foreground"
          }`}
        />
        <span>{book.isFavorite ? "Bỏ yêu thích" : "Thêm vào yêu thích"}</span>
      </button>

      <div className="my-1 border-t" />

      <p className="px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
        Trạng thái đọc
      </p>
      {(["unread", "reading", "finished"] as const).map((st) => (
        <button
          key={st}
          type="button"
          role="menuitemradio"
          aria-checked={book.status === st}
          onClick={() => {
            onUpdateStatus(book.id, st);
            onClose();
          }}
          className="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-xs hover:bg-accent"
        >
          <span>{STATUS_LABELS[st]}</span>
          {book.status === st && <Check className="h-3.5 w-3.5 text-sky-500" />}
        </button>
      ))}

      <div className="my-1 border-t" />

      <button
        type="button"
        role="menuitem"
        onClick={() => {
          onCategorize(book);
          onClose();
        }}
        className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs hover:bg-accent"
      >
        <FolderTree className="h-3.5 w-3.5 text-muted-foreground" />
        <span>Chỉnh sửa kệ sách</span>
      </button>

      {hasShelves && (
        <button
          type="button"
          role="menuitem"
          onClick={() => {
            onClose();
            onRemoveAllShelves(book);
          }}
          className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs hover:bg-accent"
        >
          <FolderMinus className="h-3.5 w-3.5 text-muted-foreground" />
          <span>Gỡ khỏi mọi kệ</span>
        </button>
      )}

      <button
        type="button"
        role="menuitem"
        onClick={() => {
          onClose();
          onRequestDelete(book);
        }}
        className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs text-destructive hover:bg-destructive/10"
      >
        <Trash2 className="h-3.5 w-3.5" />
        <span>Xoá khỏi thư viện</span>
      </button>
    </div>
  );
}
