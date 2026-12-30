import { AlertTriangle, BookOpen, CalendarDays, CheckSquare, FilePlus2, FileText } from "lucide-react";
import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";

interface HomeHeroProps {
  greeting: string;
  dateLabel: string;
  todayCount: number;
  overdueCount: number;
  readingCount: number;
  onNewNote: () => void;
  onOpenLibrary: () => void;
  onOpenPdf: () => void;
  children: ReactNode;
}

/** Khối đầu trang: lời chào, tóm tắt ngày, hành động nhanh và ô tìm kiếm hợp nhất. */
export function HomeHero({
  greeting,
  dateLabel,
  todayCount,
  overdueCount,
  readingCount,
  onNewNote,
  onOpenLibrary,
  onOpenPdf,
  children,
}: HomeHeroProps) {
  return (
    <div className="relative overflow-hidden rounded-3xl border border-border bg-gradient-to-br from-sky-500/10 via-card to-card p-6 shadow-xs sm:p-8">
      <div
        aria-hidden
        className="pointer-events-none absolute -top-24 -right-24 h-64 w-64 rounded-full bg-sky-500/10 blur-3xl"
      />

      <div className="relative flex flex-wrap items-start justify-between gap-5">
        <div className="flex items-center gap-4">
          <img
            src="/logo.svg"
            alt="Northpad"
            className="h-14 w-14 rounded-2xl shadow-md ring-1 ring-border/60"
          />
          <div>
            <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">{greeting}</h1>
            <p className="mt-1 flex items-center gap-1.5 text-sm text-muted-foreground">
              <CalendarDays className="h-4 w-4 text-sky-600 dark:text-sky-400" />
              <span>{dateLabel}</span>
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            className="gap-1.5 bg-sky-600 text-white shadow-sm hover:bg-sky-700 dark:bg-sky-500 dark:hover:bg-sky-600"
            onClick={onNewNote}
          >
            <FilePlus2 className="h-4 w-4" />
            Ghi chú mới
          </Button>
          <Button variant="outline" className="gap-1.5 bg-card/80" onClick={onOpenLibrary}>
            <BookOpen className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
            Thư viện EPUB
          </Button>
          <Button variant="outline" className="gap-1.5 bg-card/80" onClick={onOpenPdf}>
            <FileText className="h-4 w-4 text-rose-600 dark:text-rose-400" />
            Kho PDF
          </Button>
        </div>
      </div>

      <div className="relative mt-5 flex flex-wrap items-center gap-2">
        <span className="inline-flex items-center gap-1.5 rounded-full bg-card/80 px-3 py-1 text-sm font-medium ring-1 ring-border/70">
          <CheckSquare className="h-4 w-4 text-amber-600 dark:text-amber-400" />
          {todayCount} việc hôm nay
        </span>
        {overdueCount > 0 && (
          <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-500/15 px-3 py-1 text-sm font-medium text-amber-700 ring-1 ring-amber-500/30 dark:text-amber-300">
            <AlertTriangle className="h-4 w-4" />
            {overdueCount} việc quá hạn
          </span>
        )}
        <span className="inline-flex items-center gap-1.5 rounded-full bg-card/80 px-3 py-1 text-sm font-medium ring-1 ring-border/70">
          <BookOpen className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
          {readingCount} sách đang đọc
        </span>
      </div>

      <div className="relative mt-6">{children}</div>
    </div>
  );
}
