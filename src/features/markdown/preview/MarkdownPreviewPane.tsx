// Khung xem trước Markdown thời gian thực: GFM + highlight code + KaTeX + Frontmatter YAML gọn
// + click trực tiếp checkbox task list + đồng bộ cuộn 2 chiều theo `data-source-line`.

import { useEffect, useRef, useState } from "react";
import { isTauriRuntime } from "@/lib/api";
import { buildMdAssetUrl } from "@/lib/markdownApi";
import { useAppStore } from "@/store/useAppStore";
import type { MdTabState } from "@/store/useMarkdownStore";
import { renderMarkdown } from "./markdownRenderer";
import { interpolateScrollTop, type SourceLineAnchor } from "./scrollSync";
import "./markdownPreview.css";

export interface MarkdownPreviewPaneProps {
  tab: MdTabState;
  syncScroll: boolean;
  editorScrollLine?: number | null;
  onPreviewScrollLine?: (line: number) => void;
  onToggleTaskLine?: (lineNumber: number, checked: boolean) => void;
}

export function MarkdownPreviewPane({
  tab,
  syncScroll,
  editorScrollLine,
  onPreviewScrollLine,
  onToggleTaskLine,
}: MarkdownPreviewPaneProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const contentRef = useRef<HTMLDivElement | null>(null);
  const anchorsRef = useRef<SourceLineAnchor[]>([]);
  const ignoringScrollRef = useRef(false);

  const [html, setHtml] = useState("");
  const [frontmatter, setFrontmatter] = useState<Record<string, string> | null>(null);
  const appTheme = useAppStore((s) => s.theme);
  const isDark =
    appTheme === "dark" ||
    (appTheme === "system" &&
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-color-scheme: dark)").matches);

  // Render debounce 120 ms (đạt KPI 100–150 ms, không chặn luồng gõ)
  useEffect(() => {
    let cancelled = false;
    const scopeId = tab.sourceKind === "standalone" ? tab.docId : tab.repoId;
    const resolveAssetUrl =
      scopeId && isTauriRuntime()
        ? (relPath: string) => buildMdAssetUrl(scopeId, relPath)
        : undefined;
    const timer = setTimeout(() => {
      void renderMarkdown(tab.content, { resolveAssetUrl, isDark }).then((res) => {
        if (cancelled) return;
        setHtml(res.html);
        setFrontmatter(res.frontmatter);
      });
    }, 120);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [tab.content, tab.sourceKind, tab.docId, tab.repoId, isDark]);

  // Xây bảng ánh xạ `data-source-line` -> offsetTop sau mỗi lần render
  useEffect(() => {
    const el = contentRef.current;
    if (!el) return;
    const nodes = el.querySelectorAll<HTMLElement>("[data-source-line]");
    const list: SourceLineAnchor[] = [];
    nodes.forEach((n) => {
      const line = Number(n.dataset.sourceLine);
      if (Number.isFinite(line) && line > 0) {
        list.push({ line, offsetTop: n.offsetTop });
      }
    });
    list.sort((a, b) => a.line - b.line);
    anchorsRef.current = list;
  }, [html]);

  // Đồng bộ cuộn từ Editor -> Preview
  useEffect(() => {
    if (!syncScroll || !editorScrollLine || !containerRef.current) return;
    const top = interpolateScrollTop(anchorsRef.current, editorScrollLine);
    ignoringScrollRef.current = true;
    containerRef.current.scrollTop = Math.max(0, top - 24);
    const t = setTimeout(() => {
      ignoringScrollRef.current = false;
    }, 80);
    return () => clearTimeout(t);
  }, [editorScrollLine, syncScroll]);

  // Đồng bộ cuộn từ Preview -> Editor
  const handleScroll = () => {
    if (!syncScroll || ignoringScrollRef.current || !containerRef.current || !onPreviewScrollLine) {
      return;
    }
    const scrollTop = containerRef.current.scrollTop + 24;
    const anchors = anchorsRef.current;
    if (anchors.length === 0) return;
    let best = anchors[0];
    for (const a of anchors) {
      if (a.offsetTop <= scrollTop) best = a;
      else break;
    }
    onPreviewScrollLine(best.line);
  };

  // Click trực tiếp vào checkbox task list trong Preview -> cập nhật `- [ ]` <-> `- [x]` ở file gốc
  const handleContentChange = (e: React.ChangeEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement;
    if (target.tagName === "INPUT" && (target as HTMLInputElement).type === "checkbox") {
      const input = target as HTMLInputElement;
      const line = Number(input.dataset.taskLine);
      if (Number.isFinite(line) && line > 0) {
        onToggleTaskLine?.(line, input.checked);
      }
    }
  };

  return (
    <div
      ref={containerRef}
      onScroll={handleScroll}
      className="h-full w-full overflow-y-auto bg-background px-8 py-6"
    >
      <div className="mx-auto max-w-3xl">
        {frontmatter && (
          <details className="mb-5 rounded-md border bg-muted/30 px-3 py-2 text-xs">
            <summary className="cursor-pointer font-medium text-muted-foreground">
              Thông tin tài liệu (Frontmatter)
            </summary>
            <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
              {Object.entries(frontmatter).map(([k, v]) => (
                <div key={k} className="contents">
                  <dt className="font-mono text-muted-foreground">{k}:</dt>
                  <dd className="text-foreground">{v}</dd>
                </div>
              ))}
            </dl>
          </details>
        )}

        <div
          ref={contentRef}
          className="md-preview-body"
          onChange={handleContentChange}
          dangerouslySetInnerHTML={{ __html: html }}
        />
      </div>
    </div>
  );
}
