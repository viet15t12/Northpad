// Xem Diff bằng @codemirror/merge (so sánh HEAD vs working tree / staged) — P4.

export interface GitDiffViewProps {
  repoId: string;
  relPath: string;
  original: string;
  modified: string;
}

export function GitDiffView({ relPath }: GitDiffViewProps) {
  return (
    <div className="flex flex-1 items-center justify-center p-6 text-xs text-muted-foreground">
      GitDiffView placeholder — {relPath} (P4)
    </div>
  );
}

