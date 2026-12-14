// Tìm kiếm toàn văn trong toàn bộ phân hệ Markdown (Ctrl+Shift+F):
// Tìm đồng thời cả Kho tài liệu (Vault/Link + các tab đang sửa) lẫn Dự án & Git Repo,
// tự động tìm khi gõ (debounce 200 ms), highlight từ khoá khớp và bấm mở nhảy đúng dòng.

import { useEffect, useMemo, useRef, useState } from "react";
import { CaseSensitive, FileCode2, FileText, Search, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { isTauriRuntime } from "@/lib/api";
import { markdownApi } from "@/lib/markdownApi";
import { useMarkdownStore } from "@/store/useMarkdownStore";

interface UnifiedSearchHit {
  kind: "standalone" | "repo";
  groupKey: string;
  groupTitle: string;
  groupBadge: string;
  docId?: string;
  repoId?: string;
  relPath?: string;
  lineNumber: number;
  lineText: string;
}

function renderHighlightedLine(text: string, query: string, caseSensitive: boolean) {
  const q = query.trim();
  if (!q) return text;
  const hay = caseSensitive ? text : text.toLowerCase();
  const needle = caseSensitive ? q : q.toLowerCase();
  const idx = hay.indexOf(needle);
  if (idx === -1) return text;
  return (
    <>
      {text.slice(0, idx)}
      <mark className="rounded bg-amber-400/35 px-0.5 text-foreground">
        {text.slice(idx, idx + q.length)}
      </mark>
      {text.slice(idx + q.length)}
    </>
  );
}

export function RepoSearchPanel() {
  const { documents, repos, tabs, openStandaloneDoc, openRepoFile } = useMarkdownStore();
  const [scope, setScope] = useState<string>("all"); // "all" | "standalone" | repoId
  const [query, setQuery] = useState("");
  const [caseSensitive, setCaseSensitive] = useState(false);
  const [hits, setHits] = useState<UnifiedSearchHit[]>([]);
  const [searching, setSearching] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  // Tự động tìm kiếm khi gõ (debounce 200 ms)
  useEffect(() => {
    const q = query.trim();
    if (!q) {
      setHits([]);
      setSearching(false);
      return;
    }

    let cancelled = false;
    setSearching(true);
    const timer = setTimeout(() => {
      void (async () => {
        const collected: UnifiedSearchHit[] = [];
        const needle = caseSensitive ? q : q.toLowerCase();

        // 1. Tìm trong Kho tài liệu (Vault/Link)
        if (scope === "all" || scope === "standalone") {
          const openStandaloneMap = new Map<string, { title: string; content: string }>();
          for (const t of tabs) {
            if (t.sourceKind === "standalone" && t.docId && t.loaded) {
              openStandaloneMap.set(t.docId, { title: t.title, content: t.content });
            }
          }

          // Tìm trong các tab đang mở (kể cả thay đổi chưa lưu)
          for (const [docId, tabInfo] of openStandaloneMap.entries()) {
            const lines = tabInfo.content.split("\n");
            for (let i = 0; i < lines.length; i++) {
              const line = lines[i];
              const hay = caseSensitive ? line : line.toLowerCase();
              if (hay.includes(needle)) {
                collected.push({
                  kind: "standalone",
                  groupKey: `doc:${docId}`,
                  groupTitle: tabInfo.title,
                  groupBadge: "Kho tài liệu",
                  docId,
                  lineNumber: i + 1,
                  lineText: line.slice(0, 240),
                });
                if (collected.length >= 120) break;
              }
            }
          }

          // Tìm trên đĩa phía Rust cho các tài liệu chưa mở
          if (isTauriRuntime()) {
            try {
              const diskHits = await markdownApi.searchStandalone(q, caseSensitive);
              for (const h of diskHits) {
                if (openStandaloneMap.has(h.docId)) continue;
                collected.push({
                  kind: "standalone",
                  groupKey: `doc:${h.docId}`,
                  groupTitle: h.title,
                  groupBadge: "Kho tài liệu",
                  docId: h.docId,
                  lineNumber: h.lineNumber,
                  lineText: h.lineText,
                });
                if (collected.length >= 200) break;
              }
            } catch {
              // ignore
            }
          }
        }

        // 2. Tìm trong các Dự án & Git Repo
        if (scope !== "standalone" && isTauriRuntime() && repos.length > 0) {
          const targetRepos =
            scope === "all" ? repos : repos.filter((r) => r.id === scope);
          const repoResults = await Promise.all(
            targetRepos.map((r) =>
              markdownApi
                .searchInRepo(r.id, q, caseSensitive)
                .then((list) => list.map((h) => ({ repoName: r.name, h })))
                .catch(() => []),
            ),
          );
          for (const { repoName, h } of repoResults.flat()) {
            collected.push({
              kind: "repo",
              groupKey: `repo:${h.repoId}:${h.relPath}`,
              groupTitle: h.relPath,
              groupBadge: repoName,
              repoId: h.repoId,
              relPath: h.relPath,
              lineNumber: h.lineNumber,
              lineText: h.lineText,
            });
            if (collected.length >= 250) break;
          }
        }

        if (!cancelled) {
          setHits(collected);
          setSearching(false);
        }
      })();
    }, 200);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [query, scope, caseSensitive, repos, tabs]);

  const grouped = useMemo(() => {
    const map = new Map<string, UnifiedSearchHit[]>();
    for (const h of hits) {
      const list = map.get(h.groupKey) ?? [];
      list.push(h);
      map.set(h.groupKey, list);
    }
    return Array.from(map.entries());
  }, [hits]);

  const hasAnySource = documents.length > 0 || repos.length > 0;

  return (
    <div className="flex h-full flex-col gap-2 p-2.5 text-xs">
      <div className="space-y-1.5">
        <div className="flex items-center gap-1">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-2 top-2 h-3.5 w-3.5 text-muted-foreground" />
            <input
              ref={inputRef}
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Tìm nội dung trong tài liệu…"
              className="h-7 w-full rounded border bg-background pl-7 pr-6 text-xs focus:outline-none focus:ring-1 focus:ring-primary"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery("")}
                className="absolute right-1.5 top-1.5 rounded p-0.5 text-muted-foreground hover:text-foreground"
                title="Xoá"
              >
                <X className="h-3 w-3" />
              </button>
            )}
          </div>
          <Button
            type="button"
            variant={caseSensitive ? "secondary" : "ghost"}
            size="icon"
            className="h-7 w-7 shrink-0"
            title="Phân biệt hoa / thường"
            onClick={() => setCaseSensitive((v) => !v)}
          >
            <CaseSensitive className="h-3.5 w-3.5" />
          </Button>
        </div>

        <select
          value={scope}
          onChange={(e) => setScope(e.target.value)}
          className="h-7 w-full rounded border bg-background px-1.5 text-[11px]"
        >
          <option value="all">
            Tất cả (Kho tài liệu + {repos.length} dự án)
          </option>
          <option value="standalone">Chỉ Kho tài liệu ({documents.length})</option>
          {repos.map((r) => (
            <option key={r.id} value={r.id}>
              Dự án: {r.name}
            </option>
          ))}
        </select>
      </div>

      <div className="flex items-center justify-between text-[10px] text-muted-foreground">
        <span>
          {searching
            ? "Đang tìm…"
            : query.trim()
              ? `${hits.length} kết quả trong ${grouped.length} tệp`
              : "Gõ từ khoá để tìm ngay"}
        </span>
      </div>

      <div className="flex-1 space-y-2 overflow-y-auto">
        {!hasAnySource ? (
          <p className="text-[11px] italic text-muted-foreground">
            Chưa có tài liệu nào. Hãy tạo tài liệu trong Kho tài liệu hoặc gắn một dự án.
          </p>
        ) : query.trim() && hits.length === 0 && !searching ? (
          <p className="text-[11px] italic text-muted-foreground">
            Không tìm thấy kết quả nào cho &ldquo;{query}&rdquo;.
          </p>
        ) : (
          grouped.map(([key, items]) => {
            const first = items[0];
            return (
              <div key={key} className="space-y-0.5 rounded border bg-background/40 p-1.5">
                <div className="flex items-center gap-1 text-[11px] font-medium text-foreground">
                  {first.kind === "standalone" ? (
                    <FileCode2 className="h-3 w-3 shrink-0 text-sky-500" />
                  ) : (
                    <FileText className="h-3 w-3 shrink-0 text-muted-foreground" />
                  )}
                  <span className="truncate" title={first.groupTitle}>
                    {first.groupTitle}
                  </span>
                  <span className="ml-auto shrink-0 rounded bg-muted px-1 text-[9px] text-muted-foreground">
                    {first.groupBadge}
                  </span>
                </div>
                {items.map((h) => (
                  <button
                    key={`${h.lineNumber}-${h.lineText}`}
                    type="button"
                    onClick={() => {
                      if (h.kind === "standalone" && h.docId) {
                        void openStandaloneDoc(h.docId, h.lineNumber);
                      } else if (h.kind === "repo" && h.repoId && h.relPath) {
                        void openRepoFile(h.repoId, h.relPath, h.lineNumber);
                      }
                    }}
                    className="flex w-full items-baseline gap-1.5 rounded px-1.5 py-0.5 text-left font-mono text-[11px] text-muted-foreground hover:bg-muted hover:text-foreground"
                  >
                    <span className="shrink-0 text-[10px] text-primary">:{h.lineNumber}</span>
                    <span className="truncate">
                      {renderHighlightedLine(h.lineText.trim(), query, caseSensitive)}
                    </span>
                  </button>
                ))}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
