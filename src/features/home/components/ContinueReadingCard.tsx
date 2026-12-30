import { BookOpen, FileText } from "lucide-react";
import { formatRelativeTime } from "@/features/home/utils/homeFormat";

export interface ContinueItem {
  id: string;
  kind: "epub" | "pdf";
  title: string;
  subtitle: string;
  progress: number;
  progressLabel: string;
  coverUrl: string | null;
  ts: number;
  onOpen: () => void;
}

export function ContinueReadingCard({ item }: { item: ContinueItem }) {
  const FallbackIcon = item.kind === "pdf" ? FileText : BookOpen;
  const kindLabel = item.kind === "pdf" ? "PDF" : "EPUB";
  return (
    <button
      type="button"
      onClick={item.onOpen}
      className="group flex gap-4 rounded-2xl border border-border bg-card p-4 text-left shadow-xs transition-all hover:-translate-y-0.5 hover:border-sky-500/40 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <div className="h-24 w-[68px] shrink-0 overflow-hidden rounded-lg bg-muted shadow-sm ring-1 ring-border/70">
        {item.coverUrl ? (
          <img
            src={item.coverUrl}
            alt=""
            loading="lazy"
            draggable={false}
            className="h-full w-full object-cover"
          />
        ) : (
          <div className="flex h-full w-full items-center justify-center">
            <FallbackIcon className="h-6 w-6 text-muted-foreground" />
          </div>
        )}
      </div>

      <div className="flex min-w-0 flex-1 flex-col justify-between">
        <div>
          <span className="rounded-md bg-muted px-1.5 py-0.5 text-xs font-medium text-muted-foreground">
            {kindLabel}
          </span>
          <p className="mt-1.5 line-clamp-2 text-sm font-semibold leading-snug group-hover:text-sky-600 dark:group-hover:text-sky-400">
            {item.title}
          </p>
          <p className="mt-0.5 truncate text-xs text-muted-foreground">{item.subtitle}</p>
        </div>
        <div className="mt-3 space-y-1.5">
          <div className="flex items-center justify-between text-xs tabular-nums text-muted-foreground">
            <span className="font-medium text-foreground/80">{item.progressLabel}</span>
            <span>{formatRelativeTime(item.ts)}</span>
          </div>
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
            <div
              className="h-full rounded-full bg-sky-500 transition-all"
              style={{ width: `${Math.max(item.progress, 2)}%` }}
            />
          </div>
        </div>
      </div>
    </button>
  );
}
