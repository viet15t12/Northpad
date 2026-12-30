// Khung xem trước Markdown thời gian thực: GFM + highlight code + KaTeX + Frontmatter YAML gọn
// + click trực tiếp checkbox task list + đồng bộ cuộn 2 chiều theo `data-source-line`.

import {
  memo,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from "react";
import { isTauriRuntime } from "@/lib/api";
import { buildMdAssetUrl } from "@/lib/markdownApi";
import { useAppStore } from "@/store/useAppStore";
import { useMarkdownStore, type MdTabState } from "@/store/useMarkdownStore";
import {
  MdContextMenu,
  type MdContextMenuItem,
} from "../components/MdContextMenu";
import type { WikilinkHoverInfo } from "../editor/CodeMirrorEditor";
import { normalizeWikilinkNeedle } from "../knowledge/wikilink";
import {
  getTabPreviewScrollTop,
  saveTabPreviewScrollTop,
} from "../editor/tabSessionCache";
import { enhanceCodeBlocksInContainer } from "./codeBlockEnhance";
import {
  PREVIEW_HEADING_COLORS_DARK_KEY,
  PREVIEW_HEADING_COLORS_LIGHT_KEY,
  PREVIEW_THEME_MODE_KEY,
  buildPreviewHeadingCssVars,
  parseHeadingColors,
  parsePreviewThemeMode,
  resolvePreviewTheme,
} from "./previewAppearance";
import { renderMarkdown } from "./markdownRenderer";
import {
  findNearestSourceLine,
  resolvePreviewSelectionText,
} from "./previewContextActions";
import { interpolateScrollTop, type SourceLineAnchor } from "./scrollSync";
import "./markdownPreview.css";

export interface MarkdownPreviewPaneProps {
  tab: MdTabState;
  followEdit: boolean;
  editTarget?: { line: number; seq: number } | null;
  onToggleTaskLine?: (lineNumber: number, checked: boolean) => void;
  onOpenLink?: (href: string) => void;
  onOpenWikilink?: (target: string, heading: string | null) => void;
  onHoverWikilink?: (info: WikilinkHoverInfo | null) => void;
  onEditAtLine?: (lineNumber: number, selectedText?: string) => void;
  onSearchInEditor?: (query?: string) => void;
}

export const MarkdownPreviewPane = memo(function MarkdownPreviewPane({
  tab,
  followEdit,
  editTarget,
  onToggleTaskLine,
  onOpenLink,
  onOpenWikilink,
  onHoverWikilink,
  onEditAtLine,
  onSearchInEditor,
}: MarkdownPreviewPaneProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const contentRef = useRef<HTMLDivElement | null>(null);
  const anchorsRef = useRef<SourceLineAnchor[]>([]);
  const lastScrolledSeqRef = useRef<number>(0);
  const renderedTabIdRef = useRef<string | null>(null);
  const pendingRestoreTabIdRef = useRef<string | null>(tab.id);

  const [rendered, setRendered] = useState<{ tabId: string; html: string }>({
    tabId: "",
    html: "",
  });
  const html = rendered.html;
  const [frontmatter, setFrontmatter] = useState<Record<string, string> | null>(null);
  const [ctxMenu, setCtxMenu] = useState<{
    x: number;
    y: number;
    items: MdContextMenuItem[];
  } | null>(null);
  const appTheme = useAppStore((s) => s.theme);
  const knowledgeKeysByNeedle = useMarkdownStore((s) => s.knowledgeKeysByNeedle);
  const knowledgeNotesByKey = useMarkdownStore((s) => s.knowledgeNotesByKey);
  const previewThemeModeRaw = useMarkdownStore((s) => s.settings[PREVIEW_THEME_MODE_KEY]);
  const headingColorsLightRaw = useMarkdownStore(
    (s) => s.settings[PREVIEW_HEADING_COLORS_LIGHT_KEY],
  );
  const headingColorsDarkRaw = useMarkdownStore(
    (s) => s.settings[PREVIEW_HEADING_COLORS_DARK_KEY],
  );

  const appResolvedTheme =
    appTheme === "dark" ||
    (appTheme === "system" &&
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-color-scheme: dark)").matches)
      ? "dark"
      : "light";
  const previewThemeMode = parsePreviewThemeMode(previewThemeModeRaw);
  const effectivePreviewTheme = resolvePreviewTheme(previewThemeMode, appResolvedTheme);
  const isDark = effectivePreviewTheme === "dark";

  const previewStyle = useMemo<CSSProperties>(() => {
    const activeRaw = isDark ? headingColorsDarkRaw : headingColorsLightRaw;
    return buildPreviewHeadingCssVars(parseHeadingColors(activeRaw)) as CSSProperties;
  }, [isDark, headingColorsLightRaw, headingColorsDarkRaw]);

  // Đánh dấu cần khôi phục scrollTop khi đổi tab và lưu lại vị trí cuộn ĐỒNG BỘ trước khi DOM bị gỡ
  useLayoutEffect(() => {
    pendingRestoreTabIdRef.current = tab.id;
    lastScrolledSeqRef.current = editTarget?.seq ?? 0;
    return () => {
      const el = containerRef.current;
      if (
        el &&
        el.isConnected &&
        el.clientHeight > 0 &&
        renderedTabIdRef.current === tab.id
      ) {
        saveTabPreviewScrollTop(tab.id, el.scrollTop);
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab.id]);

  // Render debounce 120 ms (đạt KPI 100–150 ms, không chặn luồng gõ)
  useEffect(() => {
    let cancelled = false;
    const targetTabId = tab.id;
    const scopeId = tab.sourceKind === "standalone" ? tab.docId : tab.repoId;
    const resolveAssetUrl =
      scopeId && isTauriRuntime()
        ? (relPath: string) => buildMdAssetUrl(scopeId, relPath)
        : undefined;
    const isWikilinkResolved = (target: string) => {
      const needle = normalizeWikilinkNeedle(target);
      if (!needle) return false;
      if (needle.includes("/")) {
        return Object.values(knowledgeNotesByKey).some((n) => {
          if (!n.relPath) return false;
          const rel = normalizeWikilinkNeedle(n.relPath);
          return rel === needle || rel.endsWith(`/${needle}`);
        });
      }
      return Boolean(knowledgeKeysByNeedle[needle]?.length);
    };
    const timer = setTimeout(() => {
      void renderMarkdown(tab.content, {
        resolveAssetUrl,
        isDark,
        isWikilinkResolved,
      }).then((res) => {
        if (cancelled) return;
        renderedTabIdRef.current = targetTabId;
        setRendered({ tabId: targetTabId, html: res.html });
        setFrontmatter(res.frontmatter);
      });
    }, 120);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [
    tab.id,
    tab.content,
    tab.sourceKind,
    tab.docId,
    tab.repoId,
    isDark,
    knowledgeKeysByNeedle,
    knowledgeNotesByKey,
  ]);

  // Gắn thanh đầu khối mã (nhãn ngôn ngữ + nút Sao chép) theo [html] và memoize markup để không mất header khi re-render cùng HTML
  const htmlMarkup = useMemo(() => ({ __html: html }), [html]);

  useEffect(() => {
    const el = contentRef.current;
    if (!el || !html) return;
    return enhanceCodeBlocksInContainer(el);
  }, [html]);

  // Xây bảng ánh xạ `data-source-line` -> offsetTop chỉ khi HTML thay đổi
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

  // Khôi phục đúng vị trí cuộn Preview của `tab.id` sau khi HTML của tab đó đã render xong
  useLayoutEffect(() => {
    if (rendered.tabId !== tab.id || pendingRestoreTabIdRef.current !== tab.id) return;
    const elScroll = containerRef.current;
    if (!elScroll) return;
    const targetTop = getTabPreviewScrollTop(tab.id);
    elScroll.scrollTop = targetTop;
    const raf = requestAnimationFrame(() => {
      if (pendingRestoreTabIdRef.current === tab.id) {
        elScroll.scrollTop = targetTop;
        pendingRestoreTabIdRef.current = null;
      }
    });
    return () => cancelAnimationFrame(raf);
  }, [rendered, tab.id]);

  // Cuộn Preview tới dòng đang soạn nếu dòng đó nằm ngoài khung nhìn
  // Không bao giờ ghi đè khi đang chờ khôi phục vị trí cuộn vừa chuyển tab.
  useEffect(() => {
    if (rendered.tabId !== tab.id || pendingRestoreTabIdRef.current === tab.id) return;
    const list = anchorsRef.current;
    if (
      followEdit &&
      editTarget &&
      editTarget.seq !== lastScrolledSeqRef.current &&
      containerRef.current &&
      list.length > 0
    ) {
      lastScrolledSeqRef.current = editTarget.seq;
      const elScroll = containerRef.current;
      const targetTop = interpolateScrollTop(list, editTarget.line);
      const viewTop = elScroll.scrollTop;
      const viewBottom = viewTop + elScroll.clientHeight;
      const margin = 72;
      if (targetTop < viewTop + margin || targetTop > viewBottom - margin) {
        elScroll.scrollTo({
          top: Math.max(0, targetTop - elScroll.clientHeight * 0.35),
          behavior: "smooth",
        });
      }
    }
  }, [rendered, tab.id, followEdit, editTarget]);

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

  // Chặn WebView tự điều hướng khi click <a>: cuộn tới #anchor hoặc mở file/URL qua app
  const handleContentClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement | null;
    const anchor = target?.closest("a");
    if (!anchor) return;
    const wikiTarget = anchor.dataset.wikilinkTarget;
    if (wikiTarget) {
      e.preventDefault();
      e.stopPropagation();
      onOpenWikilink?.(wikiTarget, anchor.dataset.wikilinkHeading ?? null);
      return;
    }
    const rawHref = anchor.getAttribute("href")?.trim();
    if (!rawHref) return;
    e.preventDefault();
    e.stopPropagation();

    if (rawHref.startsWith("#")) {
      const id = decodeURIComponent(rawHref.slice(1));
      const el =
        contentRef.current?.querySelector<HTMLElement>(`#${CSS.escape(id)}`) ??
        contentRef.current?.querySelector<HTMLElement>(
          `#${CSS.escape(`user-content-${id}`)}`,
        );
      if (el && containerRef.current) {
        containerRef.current.scrollTo({
          top: Math.max(0, el.offsetTop - 24),
          behavior: "smooth",
        });
      }
      return;
    }

    onOpenLink?.(rawHref);
  };

  const handleContentMouseOver = (e: React.MouseEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement | null;
    const anchor = target?.closest<HTMLAnchorElement>("a.md-wikilink");
    if (!anchor || anchor.classList.contains("md-wikilink-unresolved")) {
      onHoverWikilink?.(null);
      return;
    }
    const wikiTarget = anchor.dataset.wikilinkTarget;
    if (!wikiTarget) return;
    onHoverWikilink?.({
      target: wikiTarget,
      heading: anchor.dataset.wikilinkHeading ?? null,
      rect: anchor.getBoundingClientRect(),
      ctrlKey: e.ctrlKey || e.metaKey,
    });
  };

  const handleContentMouseOut = (e: React.MouseEvent<HTMLDivElement>) => {
    const related = e.relatedTarget as HTMLElement | null;
    if (!related?.closest?.("a.md-wikilink")) {
      onHoverWikilink?.(null);
    }
  };

  const handleContextMenu = (e: React.MouseEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();

    const selectedText = resolvePreviewSelectionText(contentRef.current);
    const sourceLine = findNearestSourceLine(
      e.target as HTMLElement | null,
      contentRef.current,
      e.clientY,
    );

    const items: MdContextMenuItem[] = [
      {
        label: "Sao chép",
        shortcut: "Ctrl+C",
        disabled: !selectedText,
        onClick: () => {
          if (selectedText) {
            void navigator.clipboard.writeText(selectedText);
          }
        },
      },
      {
        label: selectedText ? "Tìm kiếm văn bản đã chọn" : "Tìm kiếm",
        shortcut: "Ctrl+F",
        onClick: () => {
          onSearchInEditor?.(selectedText || undefined);
        },
      },
      { type: "separator" },
      {
        label: "Sửa ở dòng này",
        shortcut: sourceLine ? `Dòng ${sourceLine}` : undefined,
        disabled: !sourceLine,
        onClick: () => {
          if (sourceLine) {
            onEditAtLine?.(sourceLine, selectedText || undefined);
          }
        },
      },
    ];

    setCtxMenu({ x: e.clientX, y: e.clientY, items });
  };

  return (
    <div
      ref={containerRef}
      data-preview-theme={previewThemeMode === "app" ? undefined : previewThemeMode}
      style={previewStyle}
      onContextMenu={handleContextMenu}
      onScroll={(e) => {
        if (
          renderedTabIdRef.current === tab.id &&
          pendingRestoreTabIdRef.current !== tab.id
        ) {
          saveTabPreviewScrollTop(tab.id, e.currentTarget.scrollTop);
        }
      }}
      className="md-preview-surface h-full w-full overflow-y-auto px-6 py-5"
    >
      <div className="mx-auto max-w-5xl">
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
          onClick={handleContentClick}
          onMouseOver={handleContentMouseOver}
          onMouseOut={handleContentMouseOut}
          onChange={handleContentChange}
          dangerouslySetInnerHTML={htmlMarkup}
        />
      </div>

      {ctxMenu && (
        <MdContextMenu
          x={ctxMenu.x}
          y={ctxMenu.y}
          items={ctxMenu.items}
          onClose={() => setCtxMenu(null)}
        />
      )}
    </div>
  );
});
