import { useEffect, useState } from "react";
import { AlertTriangle, Trash2, Unlink, X } from "lucide-react";
import { Button } from "@/components/ui/button";

export interface DeleteFileConfirmModalProps {
  title: string;
  fileType: "PDF" | "EPUB" | "Markdown";
  filePath?: string | null;
  fileExists?: boolean;
  /** Whether "Xoá khỏi liên kết app" is supported (false for files inside a mounted Git/folder repo). */
  allowUnlink?: boolean;
  onUnlink?: () => Promise<void> | void;
  onDeleteFile: () => Promise<void> | void;
  onCancel: () => void;
}

export function DeleteFileConfirmModal({
  title,
  fileType,
  filePath,
  fileExists = true,
  allowUnlink = true,
  onUnlink,
  onDeleteFile,
  onCancel,
}: DeleteFileConfirmModalProps) {
  const [busyAction, setBusyAction] = useState<"unlink" | "delete" | null>(null);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !busyAction) {
        onCancel();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [busyAction, onCancel]);

  const handleUnlink = async () => {
    if (!onUnlink || busyAction) return;
    setBusyAction("unlink");
    try {
      await onUnlink();
      onCancel();
    } finally {
      setBusyAction(null);
    }
  };

  const handleDeleteFile = async () => {
    if (busyAction) return;
    setBusyAction("delete");
    try {
      await onDeleteFile();
      onCancel();
    } finally {
      setBusyAction(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
      onMouseDown={() => {
        if (!busyAction) onCancel();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="delete-file-confirm-title"
        onMouseDown={(e) => e.stopPropagation()}
        className="w-full max-w-md space-y-4 rounded-xl border bg-card p-5 text-card-foreground shadow-2xl"
      >
        <div className="flex items-start justify-between gap-3 border-b pb-3">
          <div className="flex items-start gap-2.5 min-w-0">
            <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-destructive/15 text-destructive">
              <AlertTriangle className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <h2 id="delete-file-confirm-title" className="text-sm font-semibold">
                Xác nhận xoá {fileType}
              </h2>
              <p className="truncate text-xs text-muted-foreground" title={title}>
                {title}
              </p>
            </div>
          </div>
          <button
            type="button"
            aria-label="Đóng"
            disabled={busyAction !== null}
            onClick={onCancel}
            className="rounded p-1 text-muted-foreground hover:text-foreground disabled:opacity-50"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-2.5 text-xs text-muted-foreground">
          {filePath && (
            <div className="rounded-md border bg-muted/40 px-2.5 py-1.5 font-mono text-[11px] break-all text-foreground/80">
              {filePath}
            </div>
          )}

          {allowUnlink && onUnlink ? (
            <ul className="space-y-1.5 leading-relaxed">
              <li>
                <span className="font-medium text-foreground">Xoá khỏi liên kết app:</span> Gỡ tài
                liệu khỏi ứng dụng, giữ nguyên file trên ổ đĩa.
              </li>
              <li>
                <span className="font-medium text-destructive">Xoá file:</span> Gỡ khỏi ứng dụng và
                xoá vĩnh viễn file trên ổ đĩa (không thể hoàn tác).
              </li>
            </ul>
          ) : (
            <p className="leading-relaxed">
              Thao tác này sẽ{" "}
              <span className="font-medium text-destructive">xoá vĩnh viễn file trên ổ đĩa</span>{" "}
              và không thể hoàn tác.
            </p>
          )}

          {!fileExists && (
            <p className="rounded-md border border-amber-500/40 bg-amber-500/10 px-2.5 py-1.5 text-[11px] text-amber-600 dark:text-amber-400">
              File gốc không còn tồn tại trên ổ đĩa. Bạn chỉ cần gỡ liên kết khỏi ứng dụng.
            </p>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={busyAction !== null}
            onClick={onCancel}
          >
            Huỷ
          </Button>
          {allowUnlink && onUnlink && (
            <Button
              type="button"
              variant="secondary"
              size="sm"
              disabled={busyAction !== null}
              onClick={() => void handleUnlink()}
            >
              <Unlink className="h-3.5 w-3.5" />
              <span>{busyAction === "unlink" ? "Đang gỡ..." : "Xoá khỏi liên kết app"}</span>
            </Button>
          )}
          <Button
            type="button"
            variant="destructive"
            size="sm"
            disabled={busyAction !== null || !fileExists}
            onClick={() => void handleDeleteFile()}
          >
            <Trash2 className="h-3.5 w-3.5" />
            <span>{busyAction === "delete" ? "Đang xoá..." : "Xoá file"}</span>
          </Button>
        </div>
      </div>
    </div>
  );
}

