// Hover Page Preview Popover cho Wikilinks `[[...]]`:
// - Render qua đúng pipeline `renderMarkdown` có `rehype-sanitize` (chống XSS)
// - `browserPreviewMode: true` -> wikilink bên trong popover chỉ hiển thị tĩnh, tối đa 1 tầng
// - `resolveAssetUrl` tính theo phạm vi của NOTE ĐÍCH (docId / repoId của targetNote)
// - Cache nhẹ theo `${targetNote.key}:${targetNote.mtimeMs}` (lấy từ `knowledgeNotesByKey`, không stat thêm).

import { useEffect, useMemo, useRef, useState } from "react";
import { ExternalLink, FileText, FolderGit2, X } from "lucide-react";
import { isTauriRuntime } from "@/lib/api";
import { buildMdAssetUrl, markdownApi, type MdIndexedNote } from "@/lib/markdownApi";
import { useAppStore } from "@/store/useAppStore";
import { useMarkdownStore } from "@/store/useMarkdownStore";
import { renderMarkdown } from "../preview/markdownRenderer";

export interface HoverPreviewState {
  note: MdIndexedNote;
  heading: string | null;
  rect: DOMRect;
}

export interface HoverPreviewPopoverProps {
  preview: HoverPreviewState | null;
  onMouseEnter: () => void;
  onMouseLeave: () => void;
  onOpenNote: (note: MdIndexedNote, heading: string | null) => void;
  onClose: () => void;
}

const MAX_CACHE_ENTRIES = 30;
const MAX_PREVIEW_CHARS = 25_000;
const contentCache = new Map<string, string>();

function setCachedContent(cacheKey: string, content: string) {
  if (contentCache.size >= MAX_CACHE_ENTRIES) {
    const oldest = contentCache.keys().next().value;
    if (oldest) contentCache.delete(oldest);
  }
  contentCache.set(cacheKey, content);
}

function slugifyForScroll(text: string): string {
  return text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9\s-]/g, "")
    .trim()
    .replace(/\s+/g, "-");
}

export function HoverPreviewPopover({
  preview,
  onMouseEnter,
  onMouseLeave,
  onOpenNote,
  onClose,
}: HoverPreviewPopoverProps) {
  const appTheme = useAppStore((s) => s.theme);
  const isDark =
    appTheme === "dark" ||
    (appTheme === "system" &&
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-color-scheme: dark)").matches);

  const [html, setHtml] = useState<string>("");
  const [loading, setLoading] = useState(false);
  const scrollRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!preview) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [preview, onClose]);

  useEffect(() => {
    if (!preview) {
      setHtml("");
      return;
    }
    let cancelled = false;
    const { note } = preview;

    const loadAndRender = async () => {
      setLoading(true);
      try {
        // 1. Nếu note đích đang mở trong một tab -> lấy thẳng từ RAM (luôn mới nhất)
        const openTab = useMarkdownStore
          .getState()
          .tabs.find(
            (t) =>
              t.loaded &&
              !t.isImage &&
              ((note.sourceKind === "standalone" && t.sourceKind === "standalone" && t.docId === note.docId) ||
                (note.sourceKind === "repo" &&
                  t.sourceKind === "repo" &&
                  t.repoId === note.repoId &&
                  t.relPath === note.relPath)),
          );

        let rawContent = "";
        if (openTab) {
          rawContent = openTab.content;
        } else if (isTauriRuntime()) {
          const cacheKey = `${note.key}:${note.mtimeMs}`;
          const cached = contentCache.get(cacheKey);
          if (cached !== undefined) {
            rawContent = cached;
          } else {
            const file = await markdownApi.readFile({
              sourceKind: note.sourceKind,
              docId: note.docId,
              repoId: note.repoId,
              relPath: note.relPath,
            });
            rawContent = file.content;
            setCachedContent(cacheKey, rawContent);
          }
        }

        if (cancelled) return;

        // 2. Tính `resolveAssetUrl` theo đúng phạm vi của NOTE ĐÍCH
        const targetScopeId = note.sourceKind === "standalone" ? note.docId : note.repoId;
        const resolveAssetUrl =
          targetScopeId && isTauriRuntime()
            ? (relPath: string) => buildMdAssetUrl(targetScopeId, relPath)
            : undefined;

        const slice =
          rawContent.length > MAX_PREVIEW_CHARS
            ? `${rawContent.slice(0, MAX_PREVIEW_CHARS)}\n\n*… (đã rút gọn xem trước)*`
            : rawContent;

        const rendered = await renderMarkdown(slice, {
          isDark,
          resolveAssetUrl,
          browserPreviewMode: true,
        });
        if (!cancelled) {
          setHtml(rendered.html);
        }
      } catch {
        if (!cancelled) {
          setHtml('<p class="text-xs text-muted-foreground">Không thể đọc nội dung tài liệu.</p>');
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    void loadAndRender();
    return () => {
      cancelled = true;
    };
  }, [preview, isDark]);

  // Cuộn tới #heading trong popover nếu wikilink có chỉ định heading
  useEffect(() => {
    if (!preview?.heading || !html || !scrollRef.current) return;
    const slug = slugifyForScroll(preview.heading);
    if (!slug) return;
    const targetEl =
      scrollRef.current.querySelector<HTMLElement>(`#${CSS.escape(slug)}`) ??
      scrollRef.current.querySelector<HTMLElement>(
        `#${CSS.escape(`user-content-${slug}`)}`,
      );
    if (targetEl) {
      scrollRef.current.scrollTo({ top: Math.max(0, targetEl.offsetTop - 12) });
    }
  }, [preview?.heading, html]);

  const position = useMemo(() => {
    if (!preview || typeof window === "undefined") return { left: 16, top: 16 };
    const popW = 420;
    const popH = 340;
    const margin = 12;
    let left = preview.rect.left;
    let top = preview.rect.bottom + 8;

    if (left + popW > window.innerWidth - margin) {
      left = Math.max(margin, window.innerWidth - popW - margin);
    }
    if (top + popH > window.innerHeight - margin) {
      const above = preview.rect.top - popH - 8;
      top = above >= margin ? above : Math.max(margin, window.innerHeight - popH - margin);
    }
    return { left, top };
  }, [preview]);

  if (!preview) return null;

  return (
    <div
      style={{ left: position.left, top: position.top }}
      onMouseEnter={onMouseEnter}
      onMouseLeave={onMouseLeave}
      className="fixed z-50 flex h-[340px] w-[420px] max-w-[90vw] flex-col overflow-hidden rounded-xl border bg-popover text-popover-foreground shadow-2xl"
    >
      <div className="flex items-center justify-between gap-2 border-b bg-muted/40 px-3 py-2">
        <div className="flex min-w-0 items-center gap-1.5">
          {preview.note.sourceKind === "repo" ? (
            <FolderGit2 className="h-3.5 w-3.5 shrink-0 text-sky-500" />
          ) : (
            <FileText className="h-3.5 w-3.5 shrink-0 text-amber-500" />
          )}
          <span className="truncate text-xs font-semibold">{preview.note.title}</span>
          {preview.heading && (
            <span className="truncate text-[11px] text-muted-foreground">
              #{preview.heading}
            </span>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            onClick={() => {
              onOpenNote(preview.note, preview.heading);
              onClose();
            }}
            className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] text-primary hover:bg-primary/10"
            title="Mở tài liệu trong tab"
          >
            <ExternalLink className="h-3 w-3" />
            Mở
          </button>
          <button
            type="button"
            onClick={onClose}
            className="rounded p-0.5 text-muted-foreground hover:bg-accent hover:text-foreground"
            title="Đóng"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      <div ref={scrollRef} className="min-h-0 flex-1 overflow-y-auto px-3.5 py-2.5 text-xs">
        {loading && !html ? (
          <div className="py-8 text-center text-muted-foreground">Đang tải xem trước...</div>
        ) : (
          <div
            className="md-preview-body text-[12.5px] leading-relaxed"
            dangerouslySetInnerHTML={{ __html: html }}
          />
        )}
      </div>
    </div>
  );
}
