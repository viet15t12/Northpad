import { BookOpen, Check, Heart, Info, MoreVertical, Tag } from "lucide-react";
import type { Book } from "@/features/library/api";
import { resolveCoverUrl } from "@/lib/api";

export interface BookCardProps {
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

export function BookCard({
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
}: BookCardProps) {
  const coverUrl = resolveCoverUrl(book.coverPath);
  const pct = Math.round((book.progressPercent ?? 0) * 100);

  const handleCardClick = () => {
    if (isSelectionMode && onToggleSelect) {
      onToggleSelect();
    } else {
      onOpen();
    }
  };

  return (
    <article
      role="button"
      tabIndex={0}
      draggable={false}
      aria-label={book.title ?? "Không có tiêu đề"}
      aria-selected={selected}
      onClick={handleCardClick}
      onPointerDown={onPointerDown}
      onDragStart={(e) => e.preventDefault()}
      onContextMenu={onOpenMenu}
      onKeyDown={(e) => {
        if (e.target !== e.currentTarget) return;
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          handleCardClick();
        }
      }}
      className={`group flex cursor-pointer select-none flex-col rounded-xl p-2.5 transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
        isDragged
          ? "opacity-45"
          : selected
            ? "bg-sky-500/12 ring-2 ring-sky-500/60"
            : "hover:bg-accent/75 focus-within:bg-accent/60"
      }`}
    >
      {/* Cover */}
      <div className="relative aspect-[3/4] w-full overflow-hidden rounded-lg bg-muted shadow-xs ring-1 ring-border/60">
        {coverUrl ? (
          <img
            src={coverUrl}
            alt={book.title ?? "Bìa sách"}
            loading="lazy"
            draggable={false}
            className="h-full w-full object-cover"
          />
        ) : (
          <div className="flex h-full w-full flex-col items-center justify-center p-4 text-center">
            <BookOpen className="mb-2 h-8 w-8 text-muted-foreground" />
            <span className="line-clamp-3 text-xs font-medium text-muted-foreground">
              {book.title ?? "Không có tiêu đề"}
            </span>
          </div>
        )}

        {/* Top-left: Multi-select checkmark button */}
        {onToggleSelect && (
          <button
            type="button"
            title={selected ? "Bỏ chọn sách" : "Chọn sách"}
            aria-label={selected ? "Bỏ chọn sách" : "Chọn sách"}
            aria-pressed={selected}
            onClick={(e) => {
              e.stopPropagation();
              onToggleSelect();
            }}
            className={`absolute top-2 left-2 flex h-7 w-7 items-center justify-center rounded-full shadow-sm transition-opacity focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
              selected
                ? "bg-sky-600 text-white opacity-100"
                : isSelectionMode
                  ? "bg-background/90 text-muted-foreground ring-1 ring-border opacity-100 hover:bg-background"
                  : "bg-background/90 text-foreground ring-1 ring-border/70 opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 hover:bg-background"
            }`}
          >
            <Check className="h-3.5 w-3.5" />
          </button>
        )}

        {/* Top-right: Favorite & Info circular buttons */}
        <div className="absolute top-2 right-2 flex items-center gap-1">
          <button
            type="button"
            title={book.isFavorite ? "Bỏ yêu thích" : "Thêm vào yêu thích"}
            aria-label={book.isFavorite ? "Bỏ yêu thích" : "Thêm vào yêu thích"}
            aria-pressed={book.isFavorite}
            onClick={(e) => {
              e.stopPropagation();
              onToggleFavorite();
            }}
            className={`flex h-7 w-7 items-center justify-center rounded-full bg-background/90 shadow-sm ring-1 ring-border/70 transition-opacity hover:bg-background focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
              book.isFavorite
                ? "text-rose-500 opacity-100"
                : "text-foreground opacity-0 group-hover:opacity-100 group-focus-within:opacity-100"
            }`}
          >
            <Heart
              className={`h-3.5 w-3.5 ${book.isFavorite ? "fill-current" : ""}`}
            />
          </button>

          <button
            type="button"
            title="Thông tin sách"
            aria-label="Thông tin sách"
            onClick={(e) => {
              e.stopPropagation();
              onOpenInfo();
            }}
            className="flex h-7 w-7 items-center justify-center rounded-full bg-background/90 text-foreground shadow-sm ring-1 ring-border/70 opacity-0 transition-opacity hover:bg-background group-hover:opacity-100 group-focus-within:opacity-100 focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <Info className="h-3.5 w-3.5" />
          </button>
        </div>

        {/* Subtle progress bar at bottom of cover when started */}
        {pct > 0 && (
          <div
            className="absolute right-0 bottom-0 left-0 h-1 bg-black/35"
            title={`Tiến độ đọc: ${pct}%`}
          >
            <div
              className={`h-full transition-all ${
                book.status === "finished" ? "bg-emerald-500" : "bg-sky-500"
              }`}
              style={{ width: `${pct}%` }}
            />
          </div>
        )}
      </div>

      {/* Metadata footer */}
      <div className="flex flex-1 flex-col gap-0.5 pt-2.5">
        <div className="flex items-start justify-between gap-1">
          <p
            className="line-clamp-2 min-w-0 flex-1 text-sm font-medium leading-snug text-foreground"
            title={book.title ?? undefined}
          >
            {book.title ?? "Không có tiêu đề"}
          </p>
          <button
            type="button"
            title="Tuỳ chọn sách"
            aria-label="Tuỳ chọn sách"
            onClick={onOpenMenu}
            className="-mr-1 shrink-0 rounded-full p-1 text-muted-foreground transition-colors hover:bg-black/10 hover:text-foreground dark:hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <MoreVertical className="h-4 w-4" />
          </button>
        </div>

        <p
          className="line-clamp-1 text-xs text-muted-foreground"
          title={book.author ?? undefined}
        >
          {book.author ?? "Không rõ tác giả"}
        </p>

        {categoryLabels.length > 0 && (
          <div className="flex items-center gap-1 pt-1 text-[11px] text-muted-foreground">
            <Tag className="h-3 w-3 shrink-0 opacity-75" />
            <span className="truncate" title={categoryLabels.join(", ")}>
              {categoryLabels[0]}
              {categoryLabels.length > 1 ? ` +${categoryLabels.length - 1}` : ""}
            </span>
          </div>
        )}
      </div>
    </article>
  );
}
