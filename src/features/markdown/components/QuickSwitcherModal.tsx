// Quick Switcher (Ctrl+O): mở nhanh bất kỳ tài liệu .md nào xuyên Vault & tất cả Repo bằng fuzzy search,
// có bộ lọc nguồn và cho phép tạo nhanh ghi chú mới nếu chưa có.

import { useEffect, useMemo, useRef, useState } from "react";
import { FilePlus2, FileText, FolderGit2, Search, X } from "lucide-react";
import type { MdIndexedNote } from "@/lib/markdownApi";
import { useMarkdownStore } from "@/store/useMarkdownStore";
import { fuzzyScore } from "../knowledge/wikilink";

export interface QuickSwitcherModalProps {
  open: boolean;
  onClose: () => void;
  onSelectNote: (note: MdIndexedNote) => void;
  onCreateNote: (rawName: string) => void;
}

export function QuickSwitcherModal({
  open,
  onClose,
  onSelectNote,
  onCreateNote,
}: QuickSwitcherModalProps) {
  const { knowledgeNotesByKey, repos } = useMarkdownStore();
  const [query, setQuery] = useState("");
  const [sourceFilter, setSourceFilter] = useState<string>("all"); // "all" | "standalone" | repoId
  const [selectedIdx, setSelectedIdx] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (open) {
      setQuery("");
      setSelectedIdx(0);
      setTimeout(() => inputRef.current?.focus(), 10);
    }
  }, [open]);

  const results = useMemo(() => {
    const all = Object.values(knowledgeNotesByKey);
    const filtered = all.filter((n) => {
      if (sourceFilter === "all") return true;
      if (sourceFilter === "standalone") return n.sourceKind === "standalone";
      return n.sourceKind === "repo" && n.repoId === sourceFilter;
    });

    const q = query.trim();
    if (!q) {
      return filtered
        .sort((a, b) => b.mtimeMs - a.mtimeMs || a.title.localeCompare(b.title))
        .slice(0, 60);
    }

    return filtered
      .map((note) => {
        const titleScore = fuzzyScore(q, note.title) * 1.4;
        const pathScore = note.relPath ? fuzzyScore(q, note.relPath) : -1;
        const best = Math.max(titleScore, pathScore);
        return { note, score: best };
      })
      .filter((x) => x.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, 60)
      .map((x) => x.note);
  }, [knowledgeNotesByKey, sourceFilter, query]);

  const trimmedQuery = query.trim();
  const hasExactMatch = useMemo(() => {
    if (!trimmedQuery) return true;
    const lower = trimmedQuery.toLowerCase().replace(/\.(md|mdx)$/i, "");
    return results.some((n) => n.stem === lower || n.title.toLowerCase() === lower);
  }, [results, trimmedQuery]);

  const showCreateOption = trimmedQuery.length > 0 && !hasExactMatch;
  const totalItems = results.length + (showCreateOption ? 1 : 0);

  useEffect(() => {
    setSelectedIdx(0);
  }, [query, sourceFilter]);

  if (!open) return null;

  const activateIndex = (idx: number) => {
    if (idx < results.length) {
      const note = results[idx];
      if (note) {
        onSelectNote(note);
        onClose();
      }
      return;
    }
    if (showCreateOption) {
      onCreateNote(trimmedQuery);
      onClose();
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") {
      e.preventDefault();
      onClose();
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      if (totalItems > 0) setSelectedIdx((i) => (i + 1) % totalItems);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      if (totalItems > 0) setSelectedIdx((i) => (i - 1 + totalItems) % totalItems);
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (totalItems > 0) activateIndex(selectedIdx);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/45 pt-[12vh] backdrop-blur-[1px]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="flex w-full max-w-xl flex-col overflow-hidden rounded-xl border bg-popover text-popover-foreground shadow-2xl"
        onKeyDown={handleKeyDown}
      >
        {/* Thanh tìm kiếm */}
        <div className="flex items-center gap-2 border-b px-3 py-2.5">
          <Search className="h-4 w-4 shrink-0 text-muted-foreground" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Mở nhanh ghi chú (nhập tên hoặc đường dẫn)..."
            className="min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground"
          />
          <kbd className="hidden rounded border bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground sm:inline">
            Esc
          </kbd>
          <button
            type="button"
            onClick={onClose}
            className="rounded p-1 text-muted-foreground hover:bg-accent hover:text-foreground"
            title="Đóng"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Bộ lọc nguồn */}
        <div className="flex flex-wrap items-center gap-1 border-b bg-muted/25 px-3 py-1.5 text-[11px]">
          <button
            type="button"
            onClick={() => setSourceFilter("all")}
            className={`rounded-full px-2 py-0.5 transition-colors ${
              sourceFilter === "all"
                ? "bg-primary text-primary-foreground"
                : "text-muted-foreground hover:bg-accent hover:text-foreground"
            }`}
          >
            Tất cả
          </button>
          <button
            type="button"
            onClick={() => setSourceFilter("standalone")}
            className={`rounded-full px-2 py-0.5 transition-colors ${
              sourceFilter === "standalone"
                ? "bg-primary text-primary-foreground"
                : "text-muted-foreground hover:bg-accent hover:text-foreground"
            }`}
          >
            Vault / Link
          </button>
          {repos.map((r) => (
            <button
              key={r.id}
              type="button"
              onClick={() => setSourceFilter(r.id)}
              className={`max-w-[140px] truncate rounded-full px-2 py-0.5 transition-colors ${
                sourceFilter === r.id
                  ? "bg-primary text-primary-foreground"
                  : "text-muted-foreground hover:bg-accent hover:text-foreground"
              }`}
              title={r.name}
            >
              {r.name}
            </button>
          ))}
        </div>

        {/* Danh sách kết quả */}
        <div className="max-h-[52vh] overflow-y-auto p-1.5">
          {results.length === 0 && !showCreateOption ? (
            <div className="px-4 py-8 text-center text-xs text-muted-foreground">
              Không tìm thấy ghi chú phù hợp.
            </div>
          ) : (
            <>
              {results.map((note, idx) => {
                const active = idx === selectedIdx;
                return (
                  <button
                    key={note.key}
                    type="button"
                    onMouseEnter={() => setSelectedIdx(idx)}
                    onClick={() => activateIndex(idx)}
                    className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left transition-colors ${
                      active ? "bg-accent text-accent-foreground" : "hover:bg-accent/50"
                    }`}
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      {note.sourceKind === "repo" ? (
                        <FolderGit2 className="h-4 w-4 shrink-0 text-sky-500" />
                      ) : (
                        <FileText className="h-4 w-4 shrink-0 text-amber-500" />
                      )}
                      <div className="min-w-0">
                        <div className="truncate text-sm font-medium">{note.title}</div>
                        {note.relPath && (
                          <div className="truncate text-[11px] text-muted-foreground">
                            {note.relPath}
                          </div>
                        )}
                      </div>
                    </div>
                    <span className="shrink-0 rounded bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground">
                      {note.sourceLabel}
                    </span>
                  </button>
                );
              })}

              {showCreateOption && (
                <button
                  type="button"
                  onMouseEnter={() => setSelectedIdx(results.length)}
                  onClick={() => activateIndex(results.length)}
                  className={`mt-1 flex w-full items-center gap-2 rounded-lg border border-dashed px-2.5 py-2 text-left text-sm transition-colors ${
                    selectedIdx === results.length
                      ? "border-primary bg-primary/10 text-primary"
                      : "border-border text-muted-foreground hover:bg-accent/50"
                  }`}
                >
                  <FilePlus2 className="h-4 w-4 shrink-0" />
                  <span className="truncate">
                    Tạo ghi chú mới: <strong className="font-semibold">{trimmedQuery}</strong>
                  </span>
                </button>
              )}
            </>
          )}
        </div>

        {/* Gợi ý phím tắt */}
        <div className="flex items-center justify-between border-t bg-muted/20 px-3 py-1.5 text-[11px] text-muted-foreground">
          <span>↑↓ để chọn · Enter để mở</span>
          <span>{results.length} tài liệu</span>
        </div>
      </div>
    </div>
  );
}
