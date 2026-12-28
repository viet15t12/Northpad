import { BookOpen, MoreHorizontal } from "lucide-react";
import type { Book } from "@/features/library/api";
import { STATUS_BADGE_STYLES, STATUS_LABELS } from "@/features/library/constants";
import { resolveCoverUrl } from "@/lib/api";

export function BookCard({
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

        {/* Visible 4px progress bar at bottom of cover */}
        <div className="absolute right-0 bottom-0 left-0 h-1 bg-black/45">
          <div
            className="h-full bg-sky-500 transition-all"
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
                className="max-w-full truncate rounded bg-sky-500/15 px-1.5 py-0.5 text-[11px] font-medium text-sky-600 dark:text-sky-400"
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
