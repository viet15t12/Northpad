// Tìm kiếm toàn văn trong Repo (Ctrl+Shift+F) chạy phía Rust — P3.

import { useMemo, useState } from "react";
import { CaseSensitive, FileText, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { isTauriRuntime } from "@/lib/api";
import { markdownApi, type MdRepoSearchHit } from "@/lib/markdownApi";
import { useMarkdownStore } from "@/store/useMarkdownStore";

export function RepoSearchPanel() {
  const { repos, openRepoFile } = useMarkdownStore();
  const [selectedRepoId, setSelectedRepoId] = useState<string>("all");
  const [query, setQuery] = useState("");
  const [caseSensitive, setCaseSensitive] = useState(false);
  const [hits, setHits] = useState<MdRepoSearchHit[]>([]);
  const [searching, setSearching] = useState(false);
  const [searchedOnce, setSearchedOnce] = useState(false);

  const grouped = useMemo(() => {
    const map = new Map<string, MdRepoSearchHit[]>();
    for (const h of hits) {
      const k = `${h.repoId}::${h.relPath}`;
      const list = map.get(k) ?? [];
      list.push(h);
      map.set(k, list);
    }
    return Array.from(map.entries());
  }, [hits]);

  const runSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    const q = query.trim();
    if (!q || !isTauriRuntime()) return;
    setSearching(true);
    setSearchedOnce(true);
    try {
      const targetRepos =
        selectedRepoId === "all"
          ? repos
          : repos.filter((r) => r.id === selectedRepoId);
      const all = await Promise.all(
        targetRepos.map((r) => markdownApi.searchInRepo(r.id, q, caseSensitive)),
      );
      setHits(all.flat());
    } finally {
      setSearching(false);
    }
  };

  return (
    <div className="flex h-full flex-col gap-2 p-2.5 text-xs">
      <form onSubmit={runSearch} className="space-y-1.5">
        <div className="flex items-center gap-1">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-2 top-2 h-3.5 w-3.5 text-muted-foreground" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Tìm trong dự án…"
              className="h-7 w-full rounded border bg-background pl-7 pr-2 text-xs focus:outline-none focus:ring-1 focus:ring-primary"
            />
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

        <div className="flex items-center gap-1.5">
          <select
            value={selectedRepoId}
            onChange={(e) => setSelectedRepoId(e.target.value)}
            className="h-7 flex-1 rounded border bg-background px-1.5 text-[11px]"
          >
            <option value="all">Tất cả dự án ({repos.length})</option>
            {repos.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name}
              </option>
            ))}
          </select>
          <Button type="submit" size="sm" className="h-7 px-2.5 text-xs" disabled={searching || repos.length === 0}>
            {searching ? "Đang tìm…" : "Tìm"}
          </Button>
        </div>
      </form>

      <div className="flex-1 space-y-2 overflow-y-auto pt-1">
        {repos.length === 0 ? (
          <p className="text-[11px] italic text-muted-foreground">
            Hãy gắn ít nhất một thư mục ở mục Dự án &amp; Git để tìm kiếm toàn văn.
          </p>
        ) : searchedOnce && hits.length === 0 && !searching ? (
          <p className="text-[11px] italic text-muted-foreground">
            Không tìm thấy kết quả nào cho &ldquo;{query}&rdquo;.
          </p>
        ) : (
          grouped.map(([key, items]) => {
            const first = items[0];
            const repoName = repos.find((r) => r.id === first.repoId)?.name;
            return (
              <div key={key} className="space-y-0.5 rounded border bg-background/40 p-1.5">
                <div className="flex items-center gap-1 text-[11px] font-medium text-foreground">
                  <FileText className="h-3 w-3 shrink-0 text-muted-foreground" />
                  <span className="truncate">{first.relPath}</span>
                  {repoName && (
                    <span className="ml-auto shrink-0 text-[10px] text-muted-foreground">
                      {repoName}
                    </span>
                  )}
                </div>
                {items.map((h) => (
                  <button
                    key={`${h.lineNumber}-${h.lineText}`}
                    type="button"
                    onClick={() => void openRepoFile(h.repoId, h.relPath, h.lineNumber)}
                    className="flex w-full items-baseline gap-1.5 rounded px-1.5 py-0.5 text-left font-mono text-[11px] text-muted-foreground hover:bg-muted hover:text-foreground"
                  >
                    <span className="shrink-0 text-[10px] text-primary">:{h.lineNumber}</span>
                    <span className="truncate">{h.lineText.trim()}</span>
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
