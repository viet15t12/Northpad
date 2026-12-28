import { BookOpen, Play } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { Book } from "@/features/library/api";
import { resolveCoverUrl } from "@/lib/api";

export function ContinueReadingCard({
  book,
  onOpen,
}: {
  book: Book;
  onOpen: () => void;
}) {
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
        <p className="text-xs font-semibold uppercase tracking-wide text-sky-600 dark:text-sky-400">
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
              className="h-full rounded-full bg-sky-500 transition-all"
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
