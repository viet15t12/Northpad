// Panel quản lý danh sách Git Remote và thêm remote mới ("Add remote") cho dự án Markdown.

import { useEffect, useState } from "react";
import { Globe, Plus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  sanitizeRemoteError,
  validateRemoteName,
  validateRemoteUrl,
} from "./gitRemoteValidation";
import { useGitRemoteStore } from "./useGitRemoteStore";

export interface GitRemotePanelProps {
  repoId: string;
  onAdded?: (remoteName: string) => void;
  onClose: () => void;
}

export function GitRemotePanel({ repoId, onAdded, onClose }: GitRemotePanelProps) {
  const remotes = useGitRemoteStore((s) => s.remotesByRepo[repoId] ?? []);
  const loading = useGitRemoteStore((s) => Boolean(s.loadingByRepo[repoId]));
  const loadRemotes = useGitRemoteStore((s) => s.loadRemotes);
  const addRemote = useGitRemoteStore((s) => s.addRemote);

  const [name, setName] = useState("origin");
  const [url, setUrl] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void loadRemotes(repoId);
  }, [repoId, loadRemotes]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;

    const existingNames = remotes.map((r) => r.name);
    const nameCheck = validateRemoteName(name, existingNames);
    if (!nameCheck.ok) {
      setError(nameCheck.error);
      return;
    }
    const urlCheck = validateRemoteUrl(url);
    if (!urlCheck.ok) {
      setError(urlCheck.error);
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      await addRemote(repoId, nameCheck.value, urlCheck.value);
      setUrl("");
      setName("");
      onAdded?.(nameCheck.value);
    } catch (err) {
      setError(sanitizeRemoteError(err instanceof Error ? err.message : String(err)));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-2.5 text-xs">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-1.5 font-medium">
          <Globe className="h-3.5 w-3.5 text-primary" />
          <span>Quản lý Remote</span>
        </div>
        <button
          type="button"
          onClick={onClose}
          title="Đóng"
          className="rounded p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      {/* Danh sách remote hiện có */}
      <div className="space-y-1">
        <div className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
          Remote hiện có ({remotes.length})
        </div>
        {loading && remotes.length === 0 ? (
          <div className="text-[11px] italic text-muted-foreground">Đang tải…</div>
        ) : remotes.length === 0 ? (
          <div className="rounded border border-dashed px-2 py-1.5 text-[11px] text-muted-foreground">
            Chưa có remote nào.
          </div>
        ) : (
          <div className="max-h-28 space-y-1 overflow-y-auto">
            {remotes.map((r) => (
              <div
                key={r.name}
                className="rounded border bg-muted/30 px-2 py-1 text-[11px]"
              >
                <div className="font-mono font-semibold text-foreground">{r.name}</div>
                <div className="truncate font-mono text-[10px] text-muted-foreground" title={r.fetchUrl}>
                  {r.fetchUrl}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Form Add remote (chỉ thêm remote, không tự push/pull) */}
      <form onSubmit={(e) => void handleSubmit(e)} className="space-y-1.5 border-t pt-2">
        <div className="text-[11px] font-medium">Add remote</div>
        <div className="space-y-1">
          <label className="block text-[10px] text-muted-foreground">Tên remote</label>
          <input
            value={name}
            disabled={submitting}
            onChange={(e) => {
              setName(e.target.value);
              if (error) setError(null);
            }}
            placeholder="origin"
            className="h-7 w-full rounded border bg-background px-2 font-mono text-[11px] outline-none focus:border-primary"
          />
        </div>
        <div className="space-y-1">
          <label className="block text-[10px] text-muted-foreground">
            URL (HTTPS hoặc SSH, không kèm mật khẩu/token)
          </label>
          <input
            value={url}
            disabled={submitting}
            onChange={(e) => {
              setUrl(e.target.value);
              if (error) setError(null);
            }}
            placeholder="https://github.com/user/repo.git hoặc git@github.com:user/repo.git"
            className="h-7 w-full rounded border bg-background px-2 font-mono text-[11px] outline-none focus:border-primary"
          />
        </div>

        {error && (
          <div className="rounded border border-destructive/40 bg-destructive/10 px-2 py-1 text-[11px] text-destructive">
            {error}
          </div>
        )}

        <div className="flex justify-end gap-1 pt-0.5">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={submitting}
            className="h-6 text-[11px]"
            onClick={onClose}
          >
            Đóng
          </Button>
          <Button
            type="submit"
            size="sm"
            disabled={submitting || !name.trim() || !url.trim()}
            className="h-6 gap-1 text-[11px]"
          >
            <Plus className="h-3 w-3" />
            <span>{submitting ? "Đang thêm…" : "Add remote"}</span>
          </Button>
        </div>
      </form>
    </div>
  );
}
