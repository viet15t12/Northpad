import { useEffect } from "react";
import { BookOpen, FolderTree, Heart, Play, Tag, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { Book } from "@/features/library/api";
import { STATUS_BADGE_STYLES, STATUS_LABELS } from "@/features/library/constants";
import { resolveCoverUrl } from "@/lib/api";

interface BookInfoModalProps {
  book: Book;
  categoryLabels: string[];
  onOpenBook: () => void;
  onToggleFavorite: () => void;
  onEditShelves: () => void;
  onClose: () => void;
}

function formatDateTime(ms: number | null): string {
  if (!ms) return "—";
  try {
    return new Date(ms).toLocaleString("vi-VN", {
      dateStyle: "medium",
      timeStyle: "short",
    });
  } catch {
    return "—";
  }
}

export function BookInfoModal({
  book,
  categoryLabels,
  onOpenBook,
  onToggleFavorite,
  onEditShelves,
  onClose,
}: BookInfoModalProps) {
  const coverUrl = resolveCoverUrl(book.coverPath);
  const pct = Math.round((book.progressPercent ?? 0) * 100);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="book-info-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
      onMouseDown={onClose}
    >
      <div
        onMouseDown={(e) => e.stopPropagation()}
        className="w-full max-w-lg rounded-2xl border bg-card p-5 text-card-foreground shadow-2xl space-y-5"
      >
        <div className="flex items-start justify-between gap-3">
          <h2 id="book-info-title" className="text-base font-semibold">
            Thông tin sách
          </h2>
          <button
            type="button"
            aria-label="Đóng"
            onClick={onClose}
            className="rounded-full p-1 text-muted-foreground hover:bg-accent hover:text-foreground"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex flex-col gap-4 sm:flex-row">
          <div className="h-44 w-32 shrink-0 overflow-hidden rounded-lg bg-muted ring-1 ring-border/70">
            {coverUrl ? (
              <img
                src={coverUrl}
                alt={book.title ?? "Bìa sách"}
                draggable={false}
                className="h-full w-full object-cover"
              />
            ) : (
              <div className="flex h-full w-full items-center justify-center">
                <BookOpen className="h-8 w-8 text-muted-foreground" />
              </div>
            )}
          </div>

          <div className="min-w-0 flex-1 space-y-2.5">
            <div>
              <p className="text-base font-semibold leading-snug">
                {book.title ?? "Không có tiêu đề"}
              </p>
              <p className="mt-0.5 text-sm text-muted-foreground">
                {book.author ?? "Không rõ tác giả"}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <span
                className={`rounded-full border px-2.5 py-0.5 text-xs font-medium ${STATUS_BADGE_STYLES[book.status]}`}
              >
                {STATUS_LABELS[book.status]}
              </span>
              <span className="text-xs font-medium tabular-nums text-muted-foreground">
                Tiến độ: {pct}%
              </span>
              {book.language && (
                <span className="rounded-full bg-secondary px-2 py-0.5 text-xs text-secondary-foreground uppercase">
                  {book.language}
                </span>
              )}
            </div>

            <div className="h-1.5 w-full overflow-hidden rounded-full bg-secondary">
              <div
                className="h-full rounded-full bg-sky-500 transition-all"
                style={{ width: `${pct}%` }}
              />
            </div>

            <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 pt-1 text-xs">
              <dt className="text-muted-foreground">Ngày thêm:</dt>
              <dd className="truncate">{formatDateTime(book.addedAt)}</dd>
              <dt className="text-muted-foreground">Mở gần nhất:</dt>
              <dd className="truncate">{formatDateTime(book.lastOpenedAt)}</dd>
              {book.filePath && (
                <>
                  <dt className="text-muted-foreground">Tệp cục bộ:</dt>
                  <dd className="truncate font-mono text-[11px]" title={book.filePath}>
                    {book.filePath}
                  </dd>
                </>
              )}
            </dl>
          </div>
        </div>

        <div className="space-y-1.5 border-t pt-3">
          <div className="flex items-center justify-between">
            <span className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
              <Tag className="h-3.5 w-3.5" />
              <span>Kệ sách</span>
            </span>
            <button
              type="button"
              onClick={onEditShelves}
              className="text-xs font-medium text-sky-600 hover:underline dark:text-sky-400"
            >
              Chỉnh sửa kệ
            </button>
          </div>
          {categoryLabels.length === 0 ? (
            <p className="text-xs text-muted-foreground">Chưa xếp vào kệ nào</p>
          ) : (
            <div className="flex flex-wrap gap-1.5">
              {categoryLabels.map((lbl) => (
                <span
                  key={lbl}
                  className="rounded-full bg-secondary px-2.5 py-0.5 text-xs text-secondary-foreground"
                >
                  {lbl}
                </span>
              ))}
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-3">
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              className="rounded-full"
              onClick={onToggleFavorite}
            >
              <Heart
                className={`h-3.5 w-3.5 ${
                  book.isFavorite ? "fill-rose-500 text-rose-500" : ""
                }`}
              />
              <span>{book.isFavorite ? "Bỏ yêu thích" : "Yêu thích"}</span>
            </Button>
            <Button
              variant="outline"
              size="sm"
              className="rounded-full"
              onClick={onEditShelves}
            >
              <FolderTree className="h-3.5 w-3.5" />
              <span>Kệ sách</span>
            </Button>
          </div>

          <Button
            size="sm"
            className="rounded-full"
            onClick={() => {
              onClose();
              onOpenBook();
            }}
          >
            <Play className="h-3.5 w-3.5" />
            <span>Đọc ngay</span>
          </Button>
        </div>
      </div>
    </div>
  );
}
