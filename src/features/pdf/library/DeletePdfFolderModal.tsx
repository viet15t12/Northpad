import { useEffect, useState } from "react";
import { AlertTriangle, Inbox, Trash2, Unlink, X } from "lucide-react";
import { Button } from "@/components/ui/button";

export interface DeletePdfFolderModalProps {
  folderName: string;
  subfolderCount: number;
  documentCount: number;
  onDelete: (deleteDocuments: boolean) => Promise<void>;
  onCancel: () => void;
}

export function DeletePdfFolderModal({
  folderName,
  subfolderCount,
  documentCount,
  onDelete,
  onCancel,
}: DeletePdfFolderModalProps) {
  const [busyMode, setBusyMode] = useState<"keep" | "unlink" | null>(null);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !busyMode) onCancel();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [busyMode, onCancel]);

  const run = async (deleteDocuments: boolean) => {
    if (busyMode) return;
    setBusyMode(deleteDocuments ? "unlink" : "keep");
    try {
      await onDelete(deleteDocuments);
      onCancel();
    } finally {
      setBusyMode(null);
    }
  };

  const summaryParts: string[] = [];
  if (subfolderCount > 0) summaryParts.push(`${subfolderCount} thư mục con`);
  if (documentCount > 0) summaryParts.push(`${documentCount} tài liệu`);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
      onMouseDown={() => {
        if (!busyMode) onCancel();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="delete-pdf-folder-title"
        onMouseDown={(e) => e.stopPropagation()}
        className="w-full max-w-md space-y-4 rounded-xl border bg-card p-5 text-card-foreground shadow-2xl"
      >
        <div className="flex items-start justify-between gap-3 border-b pb-3">
          <div className="flex min-w-0 items-start gap-2.5">
            <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-destructive/15 text-destructive">
              <AlertTriangle className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <h2 id="delete-pdf-folder-title" className="text-sm font-semibold">
                Xác nhận xoá thư mục ảo
              </h2>
              <p className="truncate text-xs text-muted-foreground" title={folderName}>
                {folderName}
              </p>
            </div>
          </div>
          <button
            type="button"
            aria-label="Đóng"
            disabled={busyMode !== null}
            onClick={onCancel}
            className="rounded p-1 text-muted-foreground hover:text-foreground disabled:opacity-50"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-2.5 text-xs text-muted-foreground">
          {summaryParts.length > 0 ? (
            <div className="rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-foreground">
              Thư mục <strong className="font-semibold">&ldquo;{folderName}&rdquo;</strong> hiện
              chứa <strong className="font-semibold">{summaryParts.join(", ")}</strong>.
            </div>
          ) : (
            <p>
              Thư mục <strong className="text-foreground">&ldquo;{folderName}&rdquo;</strong> hiện
              đang trống. Bạn có chắc muốn xoá không?
            </p>
          )}

          {documentCount > 0 && (
            <ul className="space-y-1.5 leading-relaxed">
              <li>
                <span className="font-medium text-foreground">
                  Chuyển về &ldquo;Chưa phân loại&rdquo;:
                </span>{" "}
                Xoá thư mục ảo (và thư mục con), giữ toàn bộ tài liệu ở mục Chưa phân loại.
              </li>
              <li>
                <span className="font-medium text-destructive">Gỡ luôn tài liệu khỏi app:</span>{" "}
                Xoá thư mục và gỡ liên kết các tài liệu bên trong khỏi ứng dụng.
              </li>
              <li className="text-[11px] italic">
                Lưu ý: File PDF gốc trên ổ đĩa (đặc biệt là chế độ Liên kết) tuyệt đối không bị xoá.
              </li>
            </ul>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={busyMode !== null}
            onClick={onCancel}
          >
            Huỷ
          </Button>
          {documentCount > 0 ? (
            <>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                disabled={busyMode !== null}
                onClick={() => void run(false)}
              >
                <Inbox className="h-3.5 w-3.5" />
                <span>
                  {busyMode === "keep" ? "Đang chuyển..." : 'Về "Chưa phân loại"'}
                </span>
              </Button>
              <Button
                type="button"
                variant="destructive"
                size="sm"
                disabled={busyMode !== null}
                onClick={() => void run(true)}
              >
                <Unlink className="h-3.5 w-3.5" />
                <span>{busyMode === "unlink" ? "Đang gỡ..." : "Xoá & gỡ tài liệu"}</span>
              </Button>
            </>
          ) : (
            <Button
              type="button"
              variant="destructive"
              size="sm"
              disabled={busyMode !== null}
              onClick={() => void run(false)}
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>{busyMode ? "Đang xoá..." : "Xoá thư mục"}</span>
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}

