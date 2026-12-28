import type { BookStatus } from "@/features/library/api";

export const STATUS_LABELS: Record<BookStatus, string> = {
  unread: "Chưa đọc",
  reading: "Đang đọc",
  finished: "Đã đọc",
};

export const STATUS_BADGE_STYLES: Record<BookStatus, string> = {
  unread: "bg-secondary text-secondary-foreground border-border",
  reading: "bg-sky-500/15 text-sky-600 dark:text-sky-400 border-sky-500/30",
  finished: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border-emerald-500/30",
};
