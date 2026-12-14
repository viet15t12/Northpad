// Tab xem ảnh / SVG chỉ đọc (mục 3.1):
// Zoom +/- / 100%, hiển thị kích thước & dung lượng, sao chép đường dẫn tương đối,
// sao chép cú pháp chèn Markdown `![](...)`, hiển thị SVG an toàn qua `<img>` (không chạy script).

import { useEffect, useState } from "react";
import { Copy, FileCode, RotateCcw, ZoomIn, ZoomOut } from "lucide-react";
import { Button } from "@/components/ui/button";
import { isTauriRuntime } from "@/lib/api";
import { buildMdAssetUrl, markdownApi, type MdImageInfo } from "@/lib/markdownApi";
import type { MdTabState } from "@/store/useMarkdownStore";

export interface ImageViewerProps {
  tab: MdTabState;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function ImageViewer({ tab }: ImageViewerProps) {
  const [zoom, setZoom] = useState(1);
  const [info, setInfo] = useState<MdImageInfo | null>(null);
  const [copiedMsg, setCopiedMsg] = useState<string | null>(null);

  const src =
    tab.repoId && tab.relPath && isTauriRuntime()
      ? buildMdAssetUrl(tab.repoId, tab.relPath)
      : "";

  useEffect(() => {
    setZoom(1);
    setInfo(null);
    if (!tab.repoId || !tab.relPath || !isTauriRuntime()) return;
    let cancelled = false;
    void markdownApi
      .imageInfo(tab.repoId, tab.relPath)
      .then((res) => {
        if (!cancelled) setInfo(res);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [tab.repoId, tab.relPath]);

  const copyText = async (text: string, label: string) => {
    await navigator.clipboard.writeText(text);
    setCopiedMsg(label);
    setTimeout(() => setCopiedMsg(null), 1800);
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col bg-muted/20">
      <div className="flex h-9 shrink-0 items-center justify-between border-b bg-card/60 px-3 text-xs">
        <div className="flex items-center gap-2 text-muted-foreground">
          <span className="font-mono text-foreground">{tab.relPath}</span>
          {info && (
            <span className="text-[11px]">
              {info.width && info.height ? `${info.width}×${info.height} px · ` : ""}
              {formatBytes(info.sizeBytes)} · {info.ext.toUpperCase()}
            </span>
          )}
        </div>

        <div className="flex items-center gap-1">
          <Button
            variant="ghost"
            size="icon"
            className="h-7 w-7"
            title="Thu nhỏ"
            onClick={() => setZoom((z) => Math.max(0.2, +(z - 0.2).toFixed(2)))}
          >
            <ZoomOut className="h-3.5 w-3.5" />
          </Button>
          <span className="w-11 text-center font-mono text-[11px]">
            {Math.round(zoom * 100)}%
          </span>
          <Button
            variant="ghost"
            size="icon"
            className="h-7 w-7"
            title="Phóng to"
            onClick={() => setZoom((z) => Math.min(4, +(z + 0.2).toFixed(2)))}
          >
            <ZoomIn className="h-3.5 w-3.5" />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            className="h-7 w-7"
            title="Đặt lại 100%"
            onClick={() => setZoom(1)}
          >
            <RotateCcw className="h-3.5 w-3.5" />
          </Button>

          <div className="mx-1 h-4 w-px bg-border" />

          <Button
            variant="outline"
            size="sm"
            className="h-7 gap-1 text-[11px]"
            onClick={() => void copyText(tab.relPath ?? "", "Đã chép đường dẫn")}
          >
            <Copy className="h-3 w-3" />
            Đường dẫn
          </Button>
          <Button
            variant="outline"
            size="sm"
            className="h-7 gap-1 text-[11px]"
            onClick={() => void copyText(`![](${tab.relPath ?? ""})`, "Đã chép cú pháp Markdown")}
          >
            <FileCode className="h-3 w-3" />
            Chèn ![](…)
          </Button>
        </div>
      </div>

      {copiedMsg && (
        <div className="border-b bg-primary/10 px-3 py-1 text-center text-[11px] text-primary">
          {copiedMsg}
        </div>
      )}

      <div className="flex flex-1 items-center justify-center overflow-auto p-6">
        {src ? (
          <img
            src={src}
            alt={tab.relPath ?? tab.title}
            style={{ transform: `scale(${zoom})`, transformOrigin: "center center" }}
            className="max-h-full max-w-full rounded border bg-background/80 object-contain shadow-sm transition-transform"
          />
        ) : (
          <p className="text-xs text-muted-foreground">Không thể hiển thị ảnh ngoài môi trường Tauri.</p>
        )}
      </div>
    </div>
  );
}
