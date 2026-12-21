import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronDown, ChevronUp, Loader2, Search, X } from "lucide-react";
import type { FoliateSearchSubitem } from "@/features/reader/foliate";
import { ReaderPopover } from "@/features/reader/ReaderPopover";
import type { ReaderThemePalette } from "@/features/reader/readerStyles";

export interface SearchGroup {
  label: string;
  subitems: FoliateSearchSubitem[];
}

export interface SearchPopoverProps {
  query: string;
  matchCase: boolean;
  matchWholeWords: boolean;
  searching: boolean;
  progress: number;
  groups: SearchGroup[];
  activeCfi: string | null;
  palette: ReaderThemePalette;
  returnFocusTo?: HTMLElement | null;
  autoRunToken?: number;
  onQueryChange: (q: string) => void;
  onToggleMatchCase: () => void;
  onToggleMatchWholeWords: () => void;
  onSubmitSearch: () => void;
  onClearSearch: () => void;
  onSelectMatch: (cfi: string) => void;
  onClose: () => void;
}

export function SearchPopover({
  query,
  matchCase,
  matchWholeWords,
  searching,
  progress,
  groups,
  activeCfi,
  palette,
  returnFocusTo,
  autoRunToken,
  onQueryChange,
  onToggleMatchCase,
  onToggleMatchWholeWords,
  onSubmitSearch,
  onClearSearch,
  onSelectMatch,
  onClose,
}: SearchPopoverProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [hasSearched, setHasSearched] = useState(false);
  const [inputFocused, setInputFocused] = useState(false);

  const queryRef = useRef(query);
  queryRef.current = query;
  const onSubmitRef = useRef(onSubmitSearch);
  onSubmitRef.current = onSubmitSearch;

  useEffect(() => {
    const rafId = window.requestAnimationFrame(() => {
      inputRef.current?.focus();
      inputRef.current?.select();
    });
    return () => window.cancelAnimationFrame(rafId);
  }, []);

  useEffect(() => {
    if (!autoRunToken || !queryRef.current.trim()) return;
    setHasSearched(true);
    onSubmitRef.current();
  }, [autoRunToken]);

  const flatMatches = useMemo(() => {
    const out: FoliateSearchSubitem[] = [];
    for (const g of groups) {
      for (const item of g.subitems) out.push(item);
    }
    return out;
  }, [groups]);

  const activeIndex = useMemo(
    () => (activeCfi ? flatMatches.findIndex((m) => m.cfi === activeCfi) : -1),
    [flatMatches, activeCfi],
  );

  const stepMatch = (delta: 1 | -1) => {
    if (flatMatches.length === 0) return;
    const nextIdx =
      activeIndex < 0
        ? delta > 0
          ? 0
          : flatMatches.length - 1
        : (activeIndex + delta + flatMatches.length) % flatMatches.length;
    onSelectMatch(flatMatches[nextIdx].cfi);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!query.trim()) return;
    setHasSearched(true);
    onSubmitSearch();
  };

  const showResultCount = flatMatches.length > 0 || (hasSearched && !searching);
  const isBookDark = palette.colorScheme === "dark";
  const hoverBtn = isBookDark ? "hover:bg-white/10" : "hover:bg-black/5";
  const hoverRow = isBookDark ? "hover:bg-white/5" : "hover:bg-black/5";

  return (
    <ReaderPopover
      label="Tìm kiếm trong sách"
      onClose={onClose}
      returnFocusTo={returnFocusTo}
      palette={palette}
      className="flex w-88 sm:w-96 max-h-[75vh] flex-col overflow-hidden"
    >
      {/* Header */}
      <div
        style={{ borderColor: palette.border }}
        className="flex shrink-0 items-center justify-between border-b px-3 py-2.5"
      >
        <div className="flex items-center gap-1.5 min-w-0">
          <Search className="h-4 w-4 shrink-0" style={{ color: palette.muted }} />
          <span className="truncate text-sm font-semibold">
            {showResultCount
              ? `${flatMatches.length} kết quả trong sách`
              : "Tìm trong sách"}
          </span>
        </div>
        <button
          type="button"
          aria-label="Đóng tìm kiếm"
          onClick={onClose}
          style={{ color: palette.muted }}
          className={`rounded-lg p-1.5 transition-colors ${hoverBtn}`}
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Search Form */}
      <form
        onSubmit={handleSubmit}
        style={{ borderColor: palette.border }}
        className="shrink-0 space-y-2.5 border-b p-3"
      >
        <div className="relative flex items-center">
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => onQueryChange(e.target.value)}
            onFocus={() => setInputFocused(true)}
            onBlur={() => setInputFocused(false)}
            placeholder="Nhập từ khoá rồi nhấn Enter..."
            style={{
              borderBottomColor: inputFocused ? palette.accent : palette.border,
            }}
            className="h-9 w-full border-b-2 bg-transparent pr-14 pl-1 text-sm outline-none transition-colors"
          />
          {query && (
            <button
              type="button"
              aria-label="Xoá từ khoá"
              onClick={() => {
                setHasSearched(false);
                onClearSearch();
                inputRef.current?.focus();
              }}
              style={{ color: palette.muted }}
              className="absolute right-8 rounded p-1 hover:opacity-100"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
          <button
            type="submit"
            aria-label="Tìm kiếm"
            style={{ color: palette.accent }}
            className={`absolute right-1 rounded p-1.5 ${hoverBtn}`}
          >
            {searching ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Search className="h-4 w-4" />
            )}
          </button>
        </div>

        {/* Options & Prev/Next */}
        <div className="flex items-center justify-between gap-2 text-[11px]">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              title="Phân biệt chữ hoa / thường"
              aria-pressed={matchCase}
              onClick={onToggleMatchCase}
              style={
                matchCase
                  ? {
                      borderColor: palette.accent,
                      backgroundColor: palette.accentSoft,
                      color: palette.accent,
                    }
                  : { borderColor: palette.border, color: palette.muted }
              }
              className="rounded-md border px-2 py-0.5 font-mono font-medium transition-colors"
            >
              Aa
            </button>
            <button
              type="button"
              title="Khớp nguyên từ"
              aria-pressed={matchWholeWords}
              onClick={onToggleMatchWholeWords}
              style={
                matchWholeWords
                  ? {
                      borderColor: palette.accent,
                      backgroundColor: palette.accentSoft,
                      color: palette.accent,
                    }
                  : { borderColor: palette.border, color: palette.muted }
              }
              className="rounded-md border px-2 py-0.5 font-medium transition-colors"
            >
              Nguyên từ
            </button>
          </div>

          {flatMatches.length > 0 && (
            <div className="flex items-center gap-1">
              <span
                style={{ color: palette.muted }}
                className="tabular-nums"
              >
                {activeIndex >= 0 ? `${activeIndex + 1}/` : ""}
                {flatMatches.length}
              </span>
              <button
                type="button"
                aria-label="Kết quả trước"
                onClick={() => stepMatch(-1)}
                style={{ borderColor: palette.border }}
                className={`rounded-md border p-0.5 transition-colors ${hoverBtn}`}
              >
                <ChevronUp className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                aria-label="Kết quả tiếp theo"
                onClick={() => stepMatch(1)}
                style={{ borderColor: palette.border }}
                className={`rounded-md border p-0.5 transition-colors ${hoverBtn}`}
              >
                <ChevronDown className="h-3.5 w-3.5" />
              </button>
            </div>
          )}
        </div>

        {searching && (
          <div className="h-1 w-full overflow-hidden rounded-full bg-current/10">
            <div
              style={{
                width: `${Math.round(progress * 100)}%`,
                backgroundColor: palette.accent,
              }}
              className="h-full transition-all"
            />
          </div>
        )}
      </form>

      {/* Results */}
      <div className="flex-1 overflow-y-auto p-2.5 space-y-3">
        {flatMatches.length === 0 ? (
          <p
            style={{ color: palette.muted }}
            className="py-8 text-center text-xs"
          >
            {searching
              ? "Đang tìm kiếm trong toàn bộ sách..."
              : hasSearched && query.trim()
                ? "Không tìm thấy kết quả nào."
                : "Nhập từ khoá để tìm kiếm toàn văn trong cuốn sách này."}
          </p>
        ) : (
          groups.map((group, gIdx) => (
            <div key={`${group.label}-${gIdx}`} className="space-y-1">
              {group.label && (
                <p
                  style={{ color: palette.muted }}
                  className="px-1.5 text-[11px] font-semibold truncate"
                >
                  {group.label} ({group.subitems.length})
                </p>
              )}
              {group.subitems.map((item, idx) => {
                const isActive = activeCfi === item.cfi;
                return (
                  <button
                    key={`${item.cfi}-${idx}`}
                    type="button"
                    onClick={() => onSelectMatch(item.cfi)}
                    style={
                      isActive
                        ? {
                            borderColor: palette.accent,
                            backgroundColor: palette.accentSoft,
                          }
                        : { borderColor: palette.border }
                    }
                    className={`w-full rounded-xl border p-2.5 text-left text-xs leading-relaxed transition-colors ${hoverRow}`}
                  >
                    <span className="opacity-80">{item.excerpt.pre}</span>
                    <mark
                      style={{
                        backgroundColor: palette.accentSoft,
                        color: palette.accent,
                      }}
                      className="rounded px-1 py-0.5 font-semibold"
                    >
                      {item.excerpt.match}
                    </mark>
                    <span className="opacity-80">{item.excerpt.post}</span>
                  </button>
                );
              })}
            </div>
          ))
        )}
      </div>
    </ReaderPopover>
  );
}
