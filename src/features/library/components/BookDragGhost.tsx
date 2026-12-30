import { BookOpen, FolderMinus, FolderPlus, Heart } from "lucide-react";
import type { Category } from "@/features/library/api";
import type { BookDragState } from "@/features/library/hooks/useBookDrag";
import { resolveCoverUrl } from "@/lib/api";

interface BookDragGhostProps {
  dragState: BookDragState;
  categories: Category[];
}

export function BookDragGhost({ dragState, categories }: BookDragGhostProps) {
  const { leadBook, bookIds, x, y, activeTarget } = dragState;
  const coverUrl = resolveCoverUrl(leadBook.coverPath);
  const count = bookIds.length;

  let actionHint: { icon: typeof Heart; text: string; tone: string } | null = null;
  if (activeTarget) {
    if (activeTarget.kind === "favorites") {
      actionHint = {
        icon: Heart,
        text: "Thêm vào Yêu thích",
        tone: "text-rose-600 dark:text-rose-400",
      };
    } else if (activeTarget.kind === "uncategorized") {
      actionHint = {
        icon: FolderMinus,
        text: "Gỡ khỏi mọi kệ",
        tone: "text-amber-600 dark:text-amber-400",
      };
    } else if (activeTarget.kind === "category") {
      const cat = categories.find((c) => c.id === activeTarget.categoryId);
      actionHint = {
        icon: FolderPlus,
        text: `Thêm vào kệ "${cat?.name ?? "Kệ sách"}"`,
        tone: "text-sky-600 dark:text-sky-400",
      };
    }
  }

  return (
    <div
      style={{
        left: `${x + 14}px`,
        top: `${y + 14}px`,
      }}
      className="pointer-events-none fixed z-50 flex max-w-xs items-center gap-2.5 rounded-xl border bg-popover/95 p-2 pr-3 text-popover-foreground shadow-2xl backdrop-blur-md"
    >
      <div className="relative h-12 w-9 shrink-0 overflow-hidden rounded bg-muted ring-1 ring-border/70">
        {coverUrl ? (
          <img
            src={coverUrl}
            alt=""
            draggable={false}
            className="h-full w-full object-cover"
          />
        ) : (
          <div className="flex h-full w-full items-center justify-center">
            <BookOpen className="h-4 w-4 text-muted-foreground" />
          </div>
        )}
        {count > 1 && (
          <span className="absolute -top-1 -right-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-sky-600 px-1 text-[10px] font-bold text-white shadow">
            {count}
          </span>
        )}
      </div>

      <div className="min-w-0">
        <p className="truncate text-xs font-semibold">
          {count > 1 ? `${count} sách đang kéo` : leadBook.title ?? "Không có tiêu đề"}
        </p>
        {actionHint ? (
          <p className={`mt-0.5 flex items-center gap-1 text-[11px] font-medium ${actionHint.tone}`}>
            <actionHint.icon className="h-3 w-3 shrink-0" />
            <span className="truncate">{actionHint.text}</span>
          </p>
        ) : (
          <p className="mt-0.5 truncate text-[11px] text-muted-foreground">
            Thả vào Kệ sách, Yêu thích hoặc Chưa xếp
          </p>
        )}
      </div>
    </div>
  );
}
