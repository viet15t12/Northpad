// Tìm kiếm toàn văn trong Repo (Ctrl+Shift+F) — triển khai ở P3.

import { Search } from "lucide-react";

export function RepoSearchPanel() {
  return (
    <div className="flex flex-col gap-2 p-3 text-xs text-muted-foreground">
      <div className="flex items-center gap-1.5 font-semibold uppercase tracking-wide text-foreground/80">
        <Search className="h-3.5 w-3.5" />
        Tìm trong Repo
      </div>
      <p className="text-[11px] leading-relaxed">
        Tìm kiếm toàn văn bỏ qua <code>.gitignore</code> phía Rust (triển khai ở P3).
      </p>
    </div>
  );
}

