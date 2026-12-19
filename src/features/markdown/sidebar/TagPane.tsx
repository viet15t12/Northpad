// Tag Pane ở Sidebar trái: liệt kê toàn bộ `#tag` (bao gồm nested `#a/b` và frontmatter `tags:`)
// kèm bộ lọc nguồn (Tất cả / Vault / từng Repo), bấm tag để xem và mở nhanh các ghi chú chứa tag.

import { useMemo, useState } from "react";
import { ChevronDown, ChevronRight, FileText, FolderGit2, Hash, RefreshCw, Search, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { MdIndexedNote } from "@/lib/markdownApi";
import { useMarkdownStore } from "@/store/useMarkdownStore";
import { fuzzyScore } from "../knowledge/wikilink";

interface TagGroup {
  tag: string;
  notes: MdIndexedNote[];
}

export function TagPane() {
  const {
    knowledgeNotesByKey,
    repos,
    openStandaloneDoc,
    openRepoFile,
    refreshKnowledgeIndex,
  } = useMarkdownStore();

  const [sourceFilter, setSourceFilter] = useState<string>("all"); // "all" | "standalone" | repoId
  const [query, setQuery] = useState("");
  const [sortBy, setSortBy] = useState<"count" | "alpha">("count");
  const [expandedTags, setExpandedTags] = useState<Record<string, boolean>>({});
  const [refreshing, setRefreshing] = useState(false);

  const tagGroups = useMemo<TagGroup[]>(() => {
    const map = new Map<string, { label: string; notes: MdIndexedNote[] }>();
    for (const note of Object.values(knowledgeNotesByKey)) {
      if (sourceFilter === "standalone" && note.sourceKind !== "standalone") continue;
      if (sourceFilter !== "all" && sourceFilter !== "standalone") {
        if (note.sourceKind !== "repo" || note.repoId !== sourceFilter) continue;
      }
      for (const rawTag of note.tags) {
        const lower = rawTag.toLowerCase();
        let entry = map.get(lower);
        if (!entry) {
          entry = { label: rawTag, notes: [] };
          map.set(lower, entry);
        }
        entry.notes.push(note);
      }
    }

    const q = query.trim();
    let list: TagGroup[] = Array.from(map.values()).map((e) => ({
      tag: e.label,
      notes: e.notes.sort((a, b) => a.title.localeCompare(b.title)),
    }));

    if (q) {
      list = list.filter((g) => fuzzyScore(q, g.tag) > 0);
    }

    list.sort((a, b) => {
      if (sortBy === "count") {
        return b.notes.length - a.notes.length || a.tag.localeCompare(b.tag);
      }
      return a.tag.localeCompare(b.tag);
    });
    return list;
  }, [knowledgeNotesByKey, sourceFilter, query, sortBy]);

  const toggleTag = (tag: string) => {
    setExpandedTags((prev) => ({ ...prev, [tag]: !prev[tag] }));
  };

  const openNote = (note: MdIndexedNote) => {
    if (note.sourceKind === "standalone" && note.docId) {
      void openStandaloneDoc(note.docId);
    } else if (note.sourceKind === "repo" && note.repoId && note.relPath) {
      void openRepoFile(note.repoId, note.relPath);
    }
  };

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      await refreshKnowledgeIndex({ full: true });
    } finally {
      setRefreshing(false);
    }
  };

  return (
    <div className="flex h-full flex-col text-xs">
      {/* Thanh tìm tag & làm mới */}
      <div className="space-y-1.5 border-b p-2">
        <div className="flex items-center gap-1">
          <div className="flex min-w-0 flex-1 items-center gap-1.5 rounded-md border bg-background px-2 py-1">
            <Search className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Lọc #tag..."
              className="min-w-0 flex-1 bg-transparent text-xs outline-none placeholder:text-muted-foreground"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery("")}
                className="text-muted-foreground hover:text-foreground"
              >
                <X className="h-3 w-3" />
              </button>
            )}
          </div>
          <Button
            variant="ghost"
            size="icon"
            className="h-7 w-7 shrink-0"
            onClick={() => void handleRefresh()}
            title="Quét lại toàn bộ #tag & liên kết"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? "animate-spin" : ""}`} />
          </Button>
        </div>

        {/* Bộ lọc nguồn & sắp xếp */}
        <div className="flex items-center justify-between gap-1">
          <select
            value={sourceFilter}
            onChange={(e) => setSourceFilter(e.target.value)}
            className="min-w-0 flex-1 rounded border bg-background px-1.5 py-1 text-[11px] outline-none"
          >
            <option value="all">Tất cả nguồn</option>
            <option value="standalone">Vault / Link</option>
            {repos.map((r) => (
              <option key={r.id} value={r.id}>
                Repo: {r.name}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={() => setSortBy((s) => (s === "count" ? "alpha" : "count"))}
            className="shrink-0 rounded border px-1.5 py-1 text-[10px] text-muted-foreground hover:bg-accent hover:text-foreground"
            title="Đổi thứ tự sắp xếp"
          >
            {sortBy === "count" ? "Nhiều nhất" : "A → Z"}
          </button>
        </div>
      </div>

      {/* Danh sách tag */}
      <div className="flex-1 overflow-y-auto p-1.5">
        {tagGroups.length === 0 ? (
          <div className="px-3 py-8 text-center text-[11px] text-muted-foreground">
            Chưa tìm thấy <code>#tag</code> nào trong phạm vi này.
          </div>
        ) : (
          <div className="space-y-0.5">
            {tagGroups.map((group) => {
              const isOpen = Boolean(expandedTags[group.tag]);
              const depth = group.tag.split("/").length - 1;
              return (
                <div key={group.tag}>
                  <button
                    type="button"
                    onClick={() => toggleTag(group.tag)}
                    className="flex w-full items-center justify-between gap-1 rounded-md px-1.5 py-1 text-left transition-colors hover:bg-accent/60"
                    style={{ paddingLeft: `${6 + Math.min(depth, 3) * 10}px` }}
                  >
                    <span className="inline-flex min-w-0 items-center gap-1">
                      {isOpen ? (
                        <ChevronDown className="h-3 w-3 shrink-0 text-muted-foreground" />
                      ) : (
                        <ChevronRight className="h-3 w-3 shrink-0 text-muted-foreground" />
                      )}
                      <Hash className="h-3 w-3 shrink-0 text-primary/80" />
                      <span className="truncate font-medium">{group.tag}</span>
                    </span>
                    <span className="shrink-0 rounded bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground">
                      {group.notes.length}
                    </span>
                  </button>

                  {isOpen && (
                    <div className="ml-4 mt-0.5 space-y-0.5 border-l pl-2">
                      {group.notes.map((note) => (
                        <button
                          key={note.key}
                          type="button"
                          onClick={() => openNote(note)}
                          className="flex w-full items-center justify-between gap-1.5 rounded px-1.5 py-1 text-left text-[11px] hover:bg-accent/60"
                          title={note.relPath ?? note.title}
                        >
                          <span className="inline-flex min-w-0 items-center gap-1">
                            {note.sourceKind === "repo" ? (
                              <FolderGit2 className="h-3 w-3 shrink-0 text-sky-500" />
                            ) : (
                              <FileText className="h-3 w-3 shrink-0 text-amber-500" />
                            )}
                            <span className="truncate">{note.title}</span>
                          </span>
                          <span className="shrink-0 text-[9px] text-muted-foreground">
                            {note.sourceLabel}
                          </span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
