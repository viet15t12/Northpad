// Panel Source Control: Stage, Unstage, Discard, Commit, Branch, Pull/Push, Stash, History (P4).

import { GitBranch } from "lucide-react";

export function GitPanel() {
  return (
    <div className="flex flex-col gap-2 p-3 text-xs text-muted-foreground">
      <div className="flex items-center gap-1.5 font-semibold uppercase tracking-wide text-foreground/80">
        <GitBranch className="h-3.5 w-3.5" />
        Source Control
      </div>
      <p className="text-[11px] leading-relaxed">
        Tích hợp Git (Stage, Diff, Commit, Branch, Pull/Push, Stash) sẽ hoạt động sau khi gắn Repo
        (triển khai ở P4).
      </p>
    </div>
  );
}

