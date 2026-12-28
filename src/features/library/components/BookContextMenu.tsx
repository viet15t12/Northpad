import { Check, FolderTree, Trash2 } from "lucide-react";
import type { Book, BookStatus } from "@/features/library/api";
import { STATUS_LABELS } from "@/features/library/constants";

export interface BookContextMenuState {
  book: Book;
  x: number;
  y: number;
}

interface BookContextMenuProps {
  menuState: BookContextMenuState;
  onUpdateStatus: (bookId: string, status: BookStatus) => void;
  onCategorize: (book: Book) => void;
  onRequestDelete: (book: Book) => void;
  onClose: () => void;
}

export function BookContextMenu({
  menuState,
  onUpdateStatus,
  onCategorize,
  onRequestDelete,
  onClose,
}: BookContextMenuProps) {
  return (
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
            onUpdateStatus(menuState.book.id, st);
            onClose();
          }}
          className="flex w-full items-center justify-between rounded-md px-2 py-1.5 text-left text-xs hover:bg-accent"
        >
          <span>{STATUS_LABELS[st]}</span>
          {menuState.book.status === st && <Check className="h-3.5 w-3.5 text-sky-500" />}
        </button>
      ))}

      <div className="my-1 border-t" />

      <button
        type="button"
        onClick={() => {
          onCategorize(menuState.book);
          onClose();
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
          onClose();
          onRequestDelete(target);
        }}
        className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs text-destructive hover:bg-destructive/10"
      >
        <Trash2 className="h-3.5 w-3.5" />
        <span>Xoá khỏi thư viện</span>
      </button>
    </div>
  );
}
