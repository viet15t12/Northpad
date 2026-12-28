import { BookOpen, MoreHorizontal } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { Book } from "@/features/library/api";
import { STATUS_BADGE_STYLES, STATUS_LABELS } from "@/features/library/constants";
import { resolveCoverUrl } from "@/lib/api";

export function BookListRow({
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
                className="rounded bg-sky-500/15 px-1.5 py-0.5 text-[11px] font-medium text-sky-600 dark:text-sky-400"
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
            <div className="h-full rounded-full bg-sky-500" style={{ width: `${pct}%` }} />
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
