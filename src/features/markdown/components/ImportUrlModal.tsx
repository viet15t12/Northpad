// Hộp thoại nhập nội dung Markdown từ URL công khai (có kiểm tra chống SSRF và sanitize).

import { useEffect, useRef, useState } from "react";
import { Globe, Loader2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { isTauriRuntime } from "@/lib/api";
import { markdownApi } from "@/lib/markdownApi";
import {
  deriveTitleFromUrl,
  MAX_URL_IMPORT_BYTES,
  sanitizeImportedMarkdown,
  validateImportUrl,
} from "../export/urlImport";

export interface ImportUrlModalProps {
  open: boolean;
  canInsertIntoActiveTab: boolean;
  onClose: () => void;
  onImported: (result: {
    title: string;
    content: string;
    mode: "new-doc" | "insert-current";
  }) => Promise<void> | void;
}

export function ImportUrlModal({
  open,
  canInsertIntoActiveTab,
  onClose,
  onImported,
}: ImportUrlModalProps) {
  const [url, setUrl] = useState("");
  const [mode, setMode] = useState<"new-doc" | "insert-current">("new-doc");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    if (!canInsertIntoActiveTab) setMode("new-doc");
    const timer = setTimeout(() => inputRef.current?.focus(), 30);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        if (!loading) onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [open, canInsertIntoActiveTab, loading, onClose]);

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loading) return;

    const check = validateImportUrl(url);
    if (!check.ok) {
      setError(check.error);
      return;
    }

    setLoading(true);
    setError(null);
    try {
      let rawContent = "";
      let finalUrl = check.normalizedUrl;

      if (isTauriRuntime()) {
        const fetched = await markdownApi.fetchMarkdownUrl(check.normalizedUrl);
        rawContent = fetched.content;
        finalUrl = fetched.finalUrl || check.normalizedUrl;
      } else {
        const resp = await fetch(check.normalizedUrl);
        if (!resp.ok) {
          throw new Error(`Máy chủ trả về mã lỗi HTTP ${resp.status}`);
        }
        const buf = await resp.arrayBuffer();
        if (buf.byteLength > MAX_URL_IMPORT_BYTES) {
          throw new Error("Nội dung từ URL vượt quá giới hạn 2 MB.");
        }
        rawContent = new TextDecoder("utf-8").decode(buf);
      }

      const sanitized = sanitizeImportedMarkdown(rawContent);
      if (!sanitized) {
        setError("Nội dung tải về trống sau khi lọc an toàn.");
        return;
      }

      const title = deriveTitleFromUrl(finalUrl, sanitized);
      await onImported({ title, content: sanitized, mode });
      setUrl("");
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 backdrop-blur-[1px]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !loading) onClose();
      }}
    >
      <div className="w-full max-w-md rounded-xl border bg-popover p-4 text-popover-foreground shadow-2xl">
        <div className="mb-3 flex items-center justify-between">
          <div className="flex items-center gap-2 text-sm font-semibold">
            <Globe className="h-4 w-4 text-primary" />
            <span>Nhập Markdown từ URL</span>
          </div>
          <Button
            variant="ghost"
            size="icon"
            className="h-7 w-7"
            disabled={loading}
            onClick={onClose}
            title="Đóng (Esc)"
          >
            <X className="h-4 w-4" />
          </Button>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-3">
          <div>
            <label className="mb-1 block text-xs font-medium text-muted-foreground">
              Đường dẫn công khai (vd: GitHub Raw, Gist, tệp .md)
            </label>
            <input
              ref={inputRef}
              type="url"
              value={url}
              onChange={(e) => {
                setUrl(e.target.value);
                if (error) setError(null);
              }}
              placeholder="https://raw.githubusercontent.com/.../README.md"
              disabled={loading}
              className="w-full rounded-md border bg-background px-3 py-2 text-xs text-foreground outline-none focus:border-primary"
            />
          </div>

          <div className="flex items-center gap-4 text-xs">
            <label className="inline-flex cursor-pointer items-center gap-1.5">
              <input
                type="radio"
                name="import-url-mode"
                checked={mode === "new-doc"}
                onChange={() => setMode("new-doc")}
                disabled={loading}
              />
              <span>Tạo tài liệu mới</span>
            </label>
            <label
              className={`inline-flex items-center gap-1.5 ${
                canInsertIntoActiveTab ? "cursor-pointer" : "cursor-not-allowed opacity-50"
              }`}
            >
              <input
                type="radio"
                name="import-url-mode"
                checked={mode === "insert-current"}
                onChange={() => setMode("insert-current")}
                disabled={!canInsertIntoActiveTab || loading}
              />
              <span>Chèn vào tài liệu hiện tại</span>
            </label>
          </div>

          {error && (
            <div className="rounded-md border border-destructive/40 bg-destructive/10 px-2.5 py-1.5 text-xs text-destructive">
              {error}
            </div>
          )}

          <div className="flex items-center justify-end gap-2 pt-1">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-8 text-xs"
              disabled={loading}
              onClick={onClose}
            >
              Hủy
            </Button>
            <Button type="submit" size="sm" className="h-8 gap-1.5 text-xs" disabled={loading}>
              {loading && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              <span>{loading ? "Đang tải..." : "Nhập tài liệu"}</span>
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}
