import { useState } from "react";
import { open } from "@tauri-apps/plugin-dialog";
import { FolderGit2, FolderOpen, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { isTauriRuntime } from "@/lib/api";

interface CreateRepoModalProps {
  open: boolean;
  onClose: () => void;
  onCreate: (parentPath: string, name: string, initGit: boolean) => Promise<void>;
}

export function CreateRepoModal({
  open: isOpen,
  onClose,
  onCreate,
}: CreateRepoModalProps) {
  const [name, setName] = useState("");
  const [parentPath, setParentPath] = useState("");
  const [initGit, setInitGit] = useState(true);
  const [busy, setBusy] = useState(false);

  if (!isOpen) return null;

  const pickParentDir = async () => {
    if (!isTauriRuntime()) return;
    const selected = await open({ directory: true, multiple: false });
    if (typeof selected === "string") {
      setParentPath(selected);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed || !parentPath || busy) return;
    setBusy(true);
    try {
      await onCreate(parentPath, trimmed, initGit);
      setName("");
      setParentPath("");
      onClose();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-[1px]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <form
        onSubmit={(e) => void handleSubmit(e)}
        className="w-full max-w-md rounded-xl border bg-card p-4 text-card-foreground shadow-xl"
      >
        <div className="mb-3 flex items-center justify-between">
          <div className="flex items-center gap-2 text-sm font-semibold">
            <FolderGit2 className="h-4 w-4 text-orange-500" />
            Tạo thư mục dự án / Git Repo mới
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-3 text-xs">
          <div>
            <label className="mb-1 block font-medium text-muted-foreground">
              Tên dự án / thư mục
            </label>
            <input
              autoFocus
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="vd: tai-lieu-mon-hoc"
              className="h-8 w-full rounded-md border bg-background px-2.5 text-xs outline-none focus:border-primary"
            />
          </div>

          <div>
            <label className="mb-1 block font-medium text-muted-foreground">
              Vị trí lưu trên máy
            </label>
            <div className="flex items-center gap-1.5">
              <input
                readOnly
                value={parentPath}
                placeholder="Chưa chọn thư mục lưu…"
                className="h-8 min-w-0 flex-1 rounded-md border bg-muted/40 px-2.5 text-xs text-muted-foreground"
              />
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-8 shrink-0 gap-1.5 text-xs"
                onClick={() => void pickParentDir()}
              >
                <FolderOpen className="h-3.5 w-3.5" />
                Chọn chỗ lưu
              </Button>
            </div>
            {parentPath && name.trim() && (
              <p className="mt-1 truncate text-[11px] text-muted-foreground">
                Sẽ tạo tại: <span className="font-mono text-foreground">{parentPath}/{name.trim()}</span>
              </p>
            )}
          </div>

          <label className="flex cursor-pointer items-center gap-2 pt-0.5 text-xs">
            <input
              type="checkbox"
              checked={initGit}
              onChange={(e) => setInitGit(e.target.checked)}
              className="rounded border"
            />
            <span>Khởi tạo Git repository (<code>git init</code>) kèm <code>README.md</code></span>
          </label>
        </div>

        <div className="mt-4 flex justify-end gap-2">
          <Button type="button" variant="ghost" size="sm" onClick={onClose}>
            Huỷ
          </Button>
          <Button
            type="submit"
            size="sm"
            disabled={!name.trim() || !parentPath || busy}
          >
            {busy ? "Đang tạo…" : "Tạo mới & Gắn"}
          </Button>
        </div>
      </form>
    </div>
  );
}
