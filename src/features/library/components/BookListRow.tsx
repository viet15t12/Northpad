import { BookOpen, Check, Heart, Info, MoreVertical } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { Book } from "@/features/library/api";
import { STATUS_BADGE_STYLES, STATUS_LABELS } from "@/features/library/constants";
import { resolveCoverUrl } from "@/lib/api";

export interface BookListRowProps {
  book: Book;
  categoryLabels: string[];
  selected?: boolean;
  isSelectionMode?: boolean;
  isDragged?: boolean;
  onOpen: () => void;
  onToggleSelect?: () => void;
  onToggleFavorite: () => void;
  onOpenInfo: () => void;
  onOpenMenu: (e: React.MouseEvent) => void;
  onPointerDown?: (e: React.PointerEvent) => void;
}

export function BookListRow({
  book,
  categoryLabels,
  selected = false,
  isSelectionMode = false,
  isDragged = false,
  onOpen,
  onToggleSelect,
  onToggleFavorite,
  onOpenInfo,
  onOpenMenu,
  onPointerDown,
}: BookListRowProps) {
  const coverUrl = resolveCoverUrl(book.coverPath);
  const pct = Math.round((book.progressPercent ?? 0) * 100);

  const handleRowClick = () => {
    if (isSelectionMode && onToggleSelect) {
      onToggleSelect();
    } else {
      onOpen();
    }
  };

  return (
    <div
      role="button"
      tabIndex={0}
      draggable={false}
      aria-selected={selected}
      onClick={handleRowClick}
      onPointerDown={onPointerDown}
      onDragStart={(e) => e.preventDefault()}
      onContextMenu={onOpenMenu}
      onKeyDown={(e) => {
        if (e.target !== e.currentTarget) return;
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          handleRowClick();
        }
      }}
      className={`group flex cursor-pointer select-none items-center gap-3 p-3 transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring ${
        isDragged
          ? "opacity-45"
          : selected
            ? "bg-sky-500/12"
            : "hover:bg-accent/55"
      }`}
    >
      {onToggleSelect && (
        <button
          type="button"
          title={selected ? "Bỏ chọn" : "Chọn sách"}
          aria-label={selected ? "Bỏ chọn" : "Chọn sách"}
          aria-pressed={selected}
          onClick={(e) => {
            e.stopPropagation();
            onToggleSelect();
          }}
          className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border transition-colors ${
            selected
              ? "border-sky-600 bg-sky-600 text-white"
              : "border-border bg-background text-transparent hover:border-sky-500"
          }`}
        >
          <Check className="h-3 w-3" />
        </button>
      )}

      <div className="h-14 w-10 shrink-0 overflow-hidden rounded bg-muted ring-1 ring-border/60">
        {coverUrl ? (
          <img
            src={coverUrl}
            alt={book.title ?? "Bìa sách"}
            loading="lazy"
            draggable={false}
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
                className="rounded-full bg-secondary px-2 py-0.5 text-[11px] font-medium text-secondary-foreground"
              >
                {lbl}
              </span>
            ))}
          </div>
        )}
      </div>

      <div className="flex items-center gap-2 text-xs text-muted-foreground">
        <button
          type="button"
          onClick={onOpenMenu}
          className={`hidden md:inline rounded-full border px-2.5 py-0.5 text-xs font-medium ${STATUS_BADGE_STYLES[book.status]}`}
        >
          {STATUS_LABELS[book.status]}
        </button>

        <div className="hidden sm:flex items-center gap-2">
          <div className="h-1.5 w-16 overflow-hidden rounded-full bg-secondary">
            <div className="h-full rounded-full bg-sky-500" style={{ width: `${pct}%` }} />
          </div>
          <span className="w-8 text-right font-medium tabular-nums">{pct}%</span>
        </div>

        <Button
          variant="ghost"
          size="icon"
          className="h-8 w-8 rounded-full"
          title={book.isFavorite ? "Bỏ yêu thích" : "Thêm vào yêu thích"}
          aria-label={book.isFavorite ? "Bỏ yêu thích" : "Thêm vào yêu thích"}
          onClick={(e) => {
            e.stopPropagation();
            onToggleFavorite();
          }}
        >
          <Heart
            className={`h-4 w-4 ${
              book.isFavorite ? "fill-rose-500 text-rose-500" : ""
            }`}
          />
        </Button>

        <Button
          variant="ghost"
          size="icon"
          className="hidden sm:inline-flex h-8 w-8 rounded-full"
          title="Thông tin sách"
          aria-label="Thông tin sách"
          onClick={(e) => {
            e.stopPropagation();
            onOpenInfo();
          }}
        >
          <Info className="h-4 w-4" />
        </Button>

        <Button
          variant="ghost"
          size="icon"
          className="h-8 w-8 rounded-full"
          title="Tuỳ chọn sách"
          aria-label="Tuỳ chọn sách"
          onClick={onOpenMenu}
        >
          <MoreVertical className="h-4 w-4" />
        </Button>
      </div>
    </div>
  );
}
