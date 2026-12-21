import { useEffect, useRef, useState } from "react";
import { Bookmark, Trash2, X } from "lucide-react";
import type { FoliateTocItem } from "@/features/reader/foliate";
import { ReaderPopover } from "@/features/reader/ReaderPopover";
import type { ReaderThemePalette } from "@/features/reader/readerStyles";
import type { Note } from "@/lib/api";

export interface TocPopoverProps {
  toc: FoliateTocItem[];
  activeHref: string | null;
  bookmarks: Note[];
  currentCfi: string | null;
  currentChapter: string;
  initialTab?: "toc" | "bookmarks";
  palette: ReaderThemePalette;
  onSelectToc: (href: string) => void;
  onJump: (cfi: string) => void;
  onCreateBookmark: (title: string) => Promise<void>;
  onDeleteBookmark: (id: string) => Promise<void>;
  onClose: () => void;
  returnFocusTo?: HTMLElement | null;
}

export function TocPopover({
  toc,
  activeHref,
  bookmarks,
  currentCfi,
  currentChapter,
  initialTab = "toc",
  palette,
  onSelectToc,
  onJump,
  onCreateBookmark,
  onDeleteBookmark,
  onClose,
  returnFocusTo,
}: TocPopoverProps) {
  const [tab, setTab] = useState<"toc" | "bookmarks">(initialTab);
  const [bookmarkTitle, setBookmarkTitle] = useState("");
  const activeRowRef = useRef<HTMLButtonElement | null>(null);
  const isBookDark = palette.colorScheme === "dark";
  const hoverBtn = isBookDark ? "hover:bg-white/10" : "hover:bg-black/5";
  const hoverRow = isBookDark ? "hover:bg-white/5" : "hover:bg-black/5";

  useEffect(() => {
    if (tab === "toc") {
      activeRowRef.current?.scrollIntoView({ block: "center" });
    }
  }, [tab, activeHref]);

  const handleSubmitBookmark = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentCfi) return;
    const label = bookmarkTitle.trim() || currentChapter || "Trang đánh dấu";
    await onCreateBookmark(label);
    setBookmarkTitle("");
  };

  return (
    <ReaderPopover
      label="Mục lục và dấu trang"
      onClose={onClose}
      returnFocusTo={returnFocusTo}
      palette={palette}
      className="flex w-84 sm:w-96 max-h-[75vh] flex-col overflow-hidden"
    >
      {/* Header with 2 tabs + close button */}
      <div
        style={{ borderColor: palette.border }}
        className="flex shrink-0 items-center justify-between border-b px-3"
      >
        <div role="tablist" aria-label="Mục lục và dấu trang" className="flex items-center gap-1">
          <button
            type="button"
            role="tab"
            aria-selected={tab === "toc"}
            onClick={() => setTab("toc")}
            style={
              tab === "toc"
                ? { borderColor: palette.accent, color: palette.accent }
                : { borderColor: "transparent", color: palette.muted }
            }
            className="border-b-2 px-2.5 py-3 text-xs font-semibold transition-colors hover:opacity-100"
          >
            Mục lục
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === "bookmarks"}
            onClick={() => setTab("bookmarks")}
            style={
              tab === "bookmarks"
                ? { borderColor: palette.accent, color: palette.accent }
                : { borderColor: "transparent", color: palette.muted }
            }
            className="border-b-2 px-2.5 py-3 text-xs font-semibold transition-colors hover:opacity-100"
          >
            Dấu trang ({bookmarks.length})
          </button>
        </div>

        <button
          type="button"
          aria-label="Đóng mục lục"
          onClick={onClose}
          style={{ color: palette.muted }}
          className={`rounded-lg p-1.5 transition-colors ${hoverBtn}`}
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* TAB 1: TOC */}
      {tab === "toc" && (
        <div className="flex-1 overflow-y-auto p-2">
          {toc.length === 0 ? (
            <p
              style={{ color: palette.muted }}
              className="px-3 py-8 text-center text-xs"
            >
              Sách này không có mục lục.
            </p>
          ) : (
            <TocList
              items={toc}
              activeHref={activeHref}
              depth={0}
              palette={palette}
              activeRowRef={activeRowRef}
              onSelect={onSelectToc}
            />
          )}
        </div>
      )}

      {/* TAB 2: BOOKMARKS */}
      {tab === "bookmarks" && (
        <div className="flex flex-1 flex-col overflow-hidden">
          <form
            onSubmit={(e) => void handleSubmitBookmark(e)}
            style={{ borderColor: palette.border }}
            className="shrink-0 space-y-2 border-b p-3"
          >
            <input
              type="text"
              value={bookmarkTitle}
              onChange={(e) => setBookmarkTitle(e.target.value)}
              placeholder={
                currentChapter
                  ? `Tên bookmark (${currentChapter})...`
                  : "Tên bookmark (tuỳ chọn)..."
              }
              style={{ borderColor: palette.border }}
              className="h-8 w-full rounded-lg border bg-transparent px-2.5 text-xs outline-none focus:ring-1"
            />
            <button
              type="submit"
              disabled={!currentCfi}
              style={{ borderColor: palette.border }}
              className={`flex w-full items-center justify-center gap-1.5 rounded-lg border py-1.5 text-xs font-medium transition-colors disabled:opacity-50 ${hoverBtn}`}
            >
              <Bookmark className="h-3.5 w-3.5" />
              <span>Đánh dấu vị trí hiện tại</span>
            </button>
          </form>

          <div className="flex-1 overflow-y-auto p-3 space-y-2">
            {bookmarks.length === 0 ? (
              <p
                style={{ color: palette.muted }}
                className="px-2 py-8 text-center text-xs leading-relaxed"
              >
                Chưa có dấu trang nào. Bấm biểu tượng dấu trang trên thanh công cụ hoặc nhấn B để lưu vị trí đang đọc.
              </p>
            ) : (
              bookmarks.map((bm) => (
                <div
                  key={bm.id}
                  style={{ borderColor: palette.border }}
                  className={`group flex items-start justify-between gap-2 rounded-xl border p-3 transition-colors ${hoverRow}`}
                >
                  <button
                    type="button"
                    onClick={() => bm.cfi && onJump(bm.cfi)}
                    className="min-w-0 flex-1 text-left"
                  >
                    <p className="truncate text-xs font-medium">
                      {bm.title || "Trang đánh dấu"}
                    </p>
                    {bm.chapter && (
                      <p
                        style={{ color: palette.muted }}
                        className="mt-0.5 truncate text-[11px]"
                      >
                        {bm.chapter}
                      </p>
                    )}
                  </button>
                  <button
                    type="button"
                    aria-label="Xoá bookmark"
                    onClick={() => void onDeleteBookmark(bm.id)}
                    className="rounded p-1 text-red-500 opacity-0 transition-opacity group-hover:opacity-100 focus:opacity-100"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </ReaderPopover>
  );
}

function TocList({
  items,
  activeHref,
  depth,
  palette,
  activeRowRef,
  onSelect,
}: {
  items: FoliateTocItem[];
  activeHref: string | null;
  depth: number;
  palette: ReaderThemePalette;
  activeRowRef: React.MutableRefObject<HTMLButtonElement | null>;
  onSelect: (href: string) => void;
}) {
  const hoverRow = palette.colorScheme === "dark" ? "hover:bg-white/5" : "hover:bg-black/5";
  return (
    <ul className="space-y-0.5">
      {items.map((item, idx) => {
        const isActive = Boolean(activeHref && item.href === activeHref);
        return (
          <li key={`${item.href}-${idx}`}>
            <button
              ref={isActive ? activeRowRef : undefined}
              type="button"
              aria-current={isActive ? "location" : undefined}
              onClick={() => onSelect(item.href)}
              style={{
                paddingLeft: `${12 + depth * 14}px`,
                backgroundColor: isActive ? palette.accentSoft : undefined,
                color: isActive ? palette.accent : undefined,
              }}
              className={`flex w-full items-center gap-2 rounded-lg pr-3 py-2 text-left text-sm transition-colors ${
                isActive
                  ? "font-semibold"
                  : `opacity-85 ${hoverRow} hover:opacity-100`
              }`}
            >
              {isActive && (
                <span
                  aria-hidden
                  style={{ backgroundColor: palette.accent }}
                  className="h-1.5 w-1.5 shrink-0 rounded-full"
                />
              )}
              <span className="line-clamp-2">{item.label.trim() || "Chương"}</span>
            </button>
            {item.subitems && item.subitems.length > 0 && (
              <TocList
                items={item.subitems}
                activeHref={activeHref}
                depth={depth + 1}
                palette={palette}
                activeRowRef={activeRowRef}
                onSelect={onSelect}
              />
            )}
          </li>
        );
      })}
    </ul>
  );
}
