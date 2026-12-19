// Modal xác nhận & báo kết quả cập nhật Wikilinks khi đổi tên / di chuyển file.
// Nếu có file lệch `expectedMtimeMs` (đã thay đổi ngoài đĩa), liệt kê rõ trong mục "Không cập nhật được".

import { useState } from "react";
import { AlertTriangle, CheckCircle2, FileText, FolderGit2, Link2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { RenameLinkPlan } from "../knowledge/renameLinks";

export interface RenameSyncFailure {
  title: string;
  relPath: string | null;
  reason: string;
}

export interface RenameSyncSummary {
  updatedFiles: number;
  updatedLinks: number;
  failures: RenameSyncFailure[];
}

export interface WikilinkRenameModalProps {
  plan: RenameLinkPlan | null;
  onApply: (plan: RenameLinkPlan) => Promise<RenameSyncSummary>;
  onClose: () => void;
}

export function WikilinkRenameModal({
  plan,
  onApply,
  onClose,
}: WikilinkRenameModalProps) {
  const [running, setRunning] = useState(false);
  const [summary, setSummary] = useState<RenameSyncSummary | null>(null);

  if (!plan) return null;

  const handleConfirm = async () => {
    setRunning(true);
    try {
      const res = await onApply(plan);
      if (res.failures.length === 0) {
        setSummary(null);
        onClose();
      } else {
        setSummary(res);
      }
    } finally {
      setRunning(false);
    }
  };

  const handleDismiss = () => {
    setSummary(null);
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 backdrop-blur-[1px]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !running) handleDismiss();
      }}
    >
      <div className="w-full max-w-lg overflow-hidden rounded-xl border bg-popover text-popover-foreground shadow-2xl">
        <div className="flex items-center justify-between border-b px-4 py-3">
          <div className="flex items-center gap-2">
            <Link2 className="h-4 w-4 text-primary" />
            <h3 className="text-sm font-semibold">
              {summary ? "Kết quả cập nhật liên kết" : "Cập nhật Wikilinks sau khi đổi tên?"}
            </h3>
          </div>
          <button
            type="button"
            disabled={running}
            onClick={handleDismiss}
            className="rounded p-1 text-muted-foreground hover:bg-accent hover:text-foreground"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {summary ? (
          <div className="space-y-3 p-4 text-xs">
            <div className="flex items-center gap-2 rounded-lg bg-emerald-500/10 px-3 py-2 text-emerald-700 dark:text-emerald-300">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              <span>
                Đã cập nhật <strong>{summary.updatedLinks}</strong> liên kết trong{" "}
                <strong>{summary.updatedFiles}</strong> tệp.
              </span>
            </div>

            {summary.failures.length > 0 && (
              <div className="space-y-1.5">
                <div className="flex items-center gap-1.5 font-semibold text-amber-600 dark:text-amber-400">
                  <AlertTriangle className="h-3.5 w-3.5" />
                  Không cập nhật được ({summary.failures.length} tệp):
                </div>
                <div className="max-h-44 space-y-1 overflow-y-auto rounded-lg border bg-muted/20 p-2">
                  {summary.failures.map((f, i) => (
                    <div key={`${f.title}-${i}`} className="rounded bg-background/80 px-2 py-1.5">
                      <div className="font-medium">{f.title}</div>
                      {f.relPath && (
                        <div className="text-[11px] text-muted-foreground">{f.relPath}</div>
                      )}
                      <div className="mt-0.5 text-[11px] text-destructive">{f.reason}</div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="flex justify-end pt-1">
              <Button size="sm" onClick={handleDismiss}>
                Đóng
              </Button>
            </div>
          </div>
        ) : (
          <div className="space-y-3 p-4 text-xs">
            <p className="text-muted-foreground">
              Ghi chú <strong className="text-foreground">{plan.oldNote.title}</strong> →{" "}
              <strong className="text-foreground">{plan.newTitle}</strong> đang được trỏ tới bởi{" "}
              <strong className="text-foreground">{plan.totalLinks}</strong> wikilink trong{" "}
              <strong className="text-foreground">{plan.affectedSources.length}</strong> tệp:
            </p>

            <div className="max-h-52 space-y-1 overflow-y-auto rounded-lg border bg-muted/20 p-2">
              {plan.affectedSources.map(({ sourceNote, linkCount, sampleLines }) => (
                <div
                  key={sourceNote.key}
                  className="flex items-center justify-between gap-2 rounded px-2 py-1.5 hover:bg-muted/50"
                >
                  <div className="flex min-w-0 items-center gap-2">
                    {sourceNote.sourceKind === "repo" ? (
                      <FolderGit2 className="h-3.5 w-3.5 shrink-0 text-sky-500" />
                    ) : (
                      <FileText className="h-3.5 w-3.5 shrink-0 text-amber-500" />
                    )}
                    <div className="min-w-0">
                      <div className="truncate font-medium text-foreground">{sourceNote.title}</div>
                      {sourceNote.relPath && (
                        <div className="truncate text-[11px] text-muted-foreground">
                          {sourceNote.relPath}
                        </div>
                      )}
                    </div>
                  </div>
                  <span className="shrink-0 rounded bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground">
                    {linkCount} link (L{sampleLines.join(", L")})
                  </span>
                </div>
              ))}
            </div>

            <div className="flex items-center justify-end gap-2 pt-1">
              <Button variant="ghost" size="sm" disabled={running} onClick={handleDismiss}>
                Chỉ đổi tên, không sửa link
              </Button>
              <Button size="sm" disabled={running} onClick={() => void handleConfirm()}>
                {running ? "Đang cập nhật..." : `Cập nhật ${plan.totalLinks} liên kết`}
              </Button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
