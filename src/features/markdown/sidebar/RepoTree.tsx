// Cây thư mục thực nhiều Repo + Git badges + bộ lọc file (Loại 2 — triển khai đầy đủ ở P3).

import { useState } from "react";
import { ChevronDown, ChevronRight, FolderGit2, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useMarkdownStore } from "@/store/useMarkdownStore";

export function RepoTree() {
  const { repos } = useMarkdownStore();
  const [expanded, setExpanded] = useState(true);

  return (
    <div className="p-2">
      <div className="mb-1 flex items-center justify-between">
        <button
          type="button"
          className="flex items-center gap-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground hover:text-foreground"
          onClick={() => setExpanded((v) => !v)}
        >
          {expanded ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
          Dự án &amp; Git
        </button>
        <Button
          variant="ghost"
          size="icon"
          className="h-6 w-6"
          title="Gắn thư mục / Git Repo (P3)"
          disabled
        >
          <Plus className="h-3.5 w-3.5" />
        </Button>
      </div>

      {expanded && (
        <div className="space-y-0.5 pl-1 text-xs text-muted-foreground">
          {repos.length === 0 ? (
            <p className="px-2 py-2 text-[11px] italic">
              Chưa gắn thư mục dự án / Git repo nào.
            </p>
          ) : (
            repos.map((repo) => (
              <div
                key={repo.id}
                className="flex items-center gap-1.5 rounded px-2 py-1 text-foreground/90 hover:bg-muted"
              >
                <FolderGit2 className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                <span className="truncate">{repo.name}</span>
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
}

