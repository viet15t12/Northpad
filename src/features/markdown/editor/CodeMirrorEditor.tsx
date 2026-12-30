// Component CodeMirror 6 đầy đủ cho P1:
// - Cú pháp Markdown/GFM + nhận diện ngôn ngữ bên trong fenced code block
// - Tìm & Thay thế (Ctrl+F / Ctrl+H), phím tắt Markdown (Ctrl+B, Ctrl+I, Ctrl+K, Ctrl+Shift+X, Ctrl+E, Alt+Shift+F)
// - Smart List Enter & Smart Paste (URL + bảng Excel/HTML)
// - Extension viết tắt (Text Expansion)
// - Decoration tô màu trực tiếp thẻ <span style="color:..."> và <mark style="background-color:..."> trong Editor
// - Đồng bộ cuộn 2 chiều & nhảy tới dòng từ Outline.

import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import {
  defaultKeymap,
  history,
  historyKeymap,
  indentWithTab,
  redo,
  redoDepth,
  undo,
  undoDepth,
} from "@codemirror/commands";
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { HighlightStyle, syntaxHighlighting } from "@codemirror/language";
import { languages } from "@codemirror/language-data";
import {
  SearchQuery,
  highlightSelectionMatches,
  openSearchPanel,
  search,
  searchKeymap,
  setSearchQuery,
} from "@codemirror/search";
import {
  Annotation,
  Compartment,
  EditorState,
  type Extension,
  RangeSetBuilder,
  Transaction,
} from "@codemirror/state";
import {
  Decoration,
  type DecorationSet,
  EditorView,
  ViewPlugin,
  type ViewUpdate,
  drawSelection,
  highlightActiveLine,
  keymap,
  lineNumbers,
} from "@codemirror/view";
import { tags } from "@lezer/highlight";
import { isTauriRuntime } from "@/lib/api";
import { markdownApi } from "@/lib/markdownApi";
import { useAppStore } from "@/store/useAppStore";
import { useMarkdownStore, type MdTabState } from "@/store/useMarkdownStore";
import { MdContextMenu, type MdContextMenuItem } from "../components/MdContextMenu";
import { sanitizeInlineColorStyle } from "../preview/markdownRenderer";
import { resolveJumpOffsetInDoc } from "../preview/previewContextActions";
import { parseBooleanSetting } from "./editorLayoutConfig";
import {
  applyColorToSelection,
  findMathAtCursor,
  handleSmartPaste,
  insertBlockAtCursor,
  insertGfmTable,
  insertOrUpdateMath,
  isCursorInGfmTable,
  runMarkdownAction,
  runTableAction,
  smartMarkdownEnter,
  type MarkdownInlineAction,
} from "./markdownActions";
import { createSnippetExtension } from "./snippetExpansion";
import type { TableToolbarAction } from "./TableToolbar";
import {
  createMarkdownFoldExtension,
  restoreTabFoldedLines,
  runFoldAll,
  runUnfoldAll,
  saveTabFoldedLines,
} from "./markdownFold";
import {
  getTabEditorSession,
  restoreEditorStateFromSession,
  saveTabEditorSession,
} from "./tabSessionCache";
import { registerActiveEditorFlusher } from "./appCloseGuard";
import {
  createWikilinkCompletionSource,
  extractWikilinkAtPos,
  wikilinkDecorationPlugin,
} from "./wikilinkExtension";

export interface MarkdownEditorHandle {
  runAction: (action: MarkdownInlineAction) => void;
  undo: () => boolean;
  redo: () => boolean;
  getSelectionRange: () => { from: number; to: number } | null;
  insertBlock: (block: string) => boolean;
  applyColor: (mode: "text" | "highlight", color: string | null) => void;
  insertTable: (rows: number, cols: number) => void;
  runTableAction: (action: TableToolbarAction) => void;
  openMathAtCursor: () => {
    from: number;
    to: number;
    latex: string;
    displayMode: boolean;
  } | null;
  insertMath: (
    latex: string,
    displayMode: boolean,
    replaceRange?: { from: number; to: number } | null,
  ) => void;
  jumpToLine: (lineNumber: number, highlightText?: string) => void;
  scrollToLine: (lineNumber: number) => void;
  openSearch: (initialQuery?: string) => void;
  toggleTaskAtLine: (lineNumber: number, checked: boolean) => void;
  replaceRange: (from: number, to: number, insert: string) => boolean;
  foldAll: () => void;
  unfoldAll: () => void;
  flushContent: () => string | null;
  focus: () => void;
}

export interface WikilinkHoverInfo {
  target: string;
  heading: string | null;
  rect: DOMRect;
  ctrlKey: boolean;
}

export interface CodeMirrorEditorProps {
  tab: MdTabState;
  onContentChange: (nextContent: string, editLine: number) => void;
  onDirtyChange?: () => void;
  onCursorChange: (line: number, col: number, inTable: boolean) => void;
  onHistoryChange?: (canUndo: boolean, canRedo: boolean) => void;
  onSaveShortcut?: () => void;
  onOpenMathPopup?: () => void;
  onOpenTablePicker?: () => void;
  onOpenLink?: (href: string) => void;
  onOpenWikilink?: (target: string, heading: string | null) => void;
  onHoverWikilink?: (info: WikilinkHoverInfo | null) => void;
  onToggleWordWrap?: () => void;
}

function extractMarkdownLinkAtPos(
  doc: EditorState["doc"],
  pos: number,
): string | null {
  if (pos < 0 || pos > doc.length) return null;
  const line = doc.lineAt(pos);
  const col = pos - line.from;
  // Khớp [label](href) hoặc ![alt](href)
  const mdLinkRe = /!?\[[^\]]*\]\(([^)\n]+)\)/g;
  let m: RegExpExecArray | null;
  while ((m = mdLinkRe.exec(line.text)) !== null) {
    const start = m.index;
    const end = start + m[0].length;
    if (col >= start && col <= end) {
      let target = m[1].trim();
      if (target.startsWith("<") && target.endsWith(">")) {
        target = target.slice(1, -1).trim();
      } else {
        // Bỏ phần title nếu có dạng: ./README.md "Tiêu đề"
        const spaceIdx = target.search(/\s+["']/);
        if (spaceIdx !== -1) target = target.slice(0, spaceIdx).trim();
      }
      return target || null;
    }
  }
  // Khớp autolink <https://...> hoặc href="..."
  const hrefRe = /href=["']([^"']+)["']/gi;
  while ((m = hrefRe.exec(line.text)) !== null) {
    const start = m.index;
    const end = start + m[0].length;
    if (col >= start && col <= end) {
      return m[1].trim() || null;
    }
  }
  return null;
}

const highlightCompartment = new Compartment();
const fontSizeCompartment = new Compartment();
const wordWrapCompartment = new Compartment();
const lineNumbersCompartment = new Compartment();
const runtimeCompartment = new Compartment();
const externalSyncAnnotation = Annotation.define<boolean>();

export function createWordWrapExtension(enabled: boolean): Extension {
  return enabled ? EditorView.lineWrapping : [];
}

export function createLineNumbersExtension(enabled: boolean): Extension {
  return enabled ? lineNumbers() : [];
}

function buildFontSizeTheme(px: number) {
  return EditorView.theme({
    "&": {
      fontSize: `${px}px`,
    },
  });
}

const markdownDarkHighlightStyle = HighlightStyle.define([
  { tag: tags.heading1, color: "#60a5fa", fontSize: "1.45em", fontWeight: "700" },
  { tag: tags.heading2, color: "#38bdf8", fontSize: "1.25em", fontWeight: "700" },
  { tag: tags.heading3, color: "#a78bfa", fontSize: "1.12em", fontWeight: "600" },
  { tag: [tags.heading4, tags.heading5, tags.heading6], color: "#c084fc", fontWeight: "600" },
  { tag: tags.strong, color: "#fbbf24", fontWeight: "700" },
  { tag: tags.emphasis, color: "#f472b6", fontStyle: "italic" },
  { tag: tags.strikethrough, color: "#94a3b8", textDecoration: "line-through" },
  { tag: tags.processingInstruction, color: "#818cf8" },
  { tag: tags.contentSeparator, color: "#64748b", fontWeight: "700" },
  { tag: tags.list, color: "#fb923c", fontWeight: "600" },
  { tag: tags.quote, color: "#94a3b8", fontStyle: "italic" },
  { tag: tags.link, color: "#38bdf8", textDecoration: "underline" },
  { tag: tags.url, color: "#7dd3fc" },
  {
    tag: tags.monospace,
    color: "#34d399",
    fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace",
  },
  // Code block syntax highlighting (Dark)
  { tag: [tags.keyword, tags.controlKeyword, tags.operatorKeyword], color: "#c084fc" },
  { tag: [tags.string, tags.special(tags.string)], color: "#4ade80" },
  { tag: [tags.number, tags.bool, tags.null, tags.atom], color: "#fb923c" },
  { tag: [tags.function(tags.variableName), tags.function(tags.propertyName)], color: "#60a5fa" },
  { tag: [tags.typeName, tags.className, tags.namespace], color: "#facc15" },
  { tag: [tags.propertyName, tags.attributeName], color: "#38bdf8" },
  { tag: [tags.tagName], color: "#f87171" },
  { tag: [tags.attributeValue], color: "#4ade80" },
  { tag: [tags.operator, tags.punctuation], color: "#94a3b8" },
  { tag: tags.comment, color: "#64748b", fontStyle: "italic" },
  { tag: tags.meta, color: "#818cf8" },
]);

const markdownLightHighlightStyle = HighlightStyle.define([
  { tag: tags.heading1, color: "#1d4ed8", fontSize: "1.45em", fontWeight: "700" },
  { tag: tags.heading2, color: "#0369a1", fontSize: "1.25em", fontWeight: "700" },
  { tag: tags.heading3, color: "#6d28d9", fontSize: "1.12em", fontWeight: "600" },
  { tag: [tags.heading4, tags.heading5, tags.heading6], color: "#7e22ce", fontWeight: "600" },
  { tag: tags.strong, color: "#b45309", fontWeight: "700" },
  { tag: tags.emphasis, color: "#be185d", fontStyle: "italic" },
  { tag: tags.strikethrough, color: "#64748b", textDecoration: "line-through" },
  { tag: tags.processingInstruction, color: "#6366f1" },
  { tag: tags.contentSeparator, color: "#94a3b8", fontWeight: "700" },
  { tag: tags.list, color: "#c2410c", fontWeight: "600" },
  { tag: tags.quote, color: "#475569", fontStyle: "italic" },
  { tag: tags.link, color: "#2563eb", textDecoration: "underline" },
  { tag: tags.url, color: "#0284c7" },
  {
    tag: tags.monospace,
    color: "#047857",
    fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace",
  },
  // Code block syntax highlighting (Light)
  { tag: [tags.keyword, tags.controlKeyword, tags.operatorKeyword], color: "#7c3aed" },
  { tag: [tags.string, tags.special(tags.string)], color: "#15803d" },
  { tag: [tags.number, tags.bool, tags.null, tags.atom], color: "#c2410c" },
  { tag: [tags.function(tags.variableName), tags.function(tags.propertyName)], color: "#1d4ed8" },
  { tag: [tags.typeName, tags.className, tags.namespace], color: "#a16207" },
  { tag: [tags.propertyName, tags.attributeName], color: "#0369a1" },
  { tag: [tags.tagName], color: "#dc2626" },
  { tag: [tags.attributeValue], color: "#15803d" },
  { tag: [tags.operator, tags.punctuation], color: "#475569" },
  { tag: tags.comment, color: "#64748b", fontStyle: "italic" },
  { tag: tags.meta, color: "#6366f1" },
]);

const northpadEditorTheme = EditorView.theme({
  "&": {
    height: "100%",
    fontSize: "14px",
    backgroundColor: "var(--background)",
    color: "var(--foreground)",
  },
  ".cm-scroller": {
    overflow: "auto",
    fontFamily: "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace",
    lineHeight: "1.65",
  },
  ".cm-content": {
    padding: "16px 16px",
    caretColor: "var(--foreground)",
  },
  ".cm-gutters": {
    backgroundColor: "var(--background)",
    color: "var(--muted-foreground)",
    borderRight: "1px solid var(--border)",
    fontSize: "12px",
  },
  ".cm-activeLine": {
    backgroundColor: "color-mix(in oklab, var(--muted) 45%, transparent)",
  },
  ".cm-activeLineGutter": {
    backgroundColor: "color-mix(in oklab, var(--muted) 60%, transparent)",
  },
  ".cm-cursor": {
    borderLeftColor: "var(--foreground)",
  },
  ".cm-selectionBackground, ::selection": {
    backgroundColor: "color-mix(in oklab, var(--primary) 26%, transparent) !important",
  },
  ".cm-panels": {
    backgroundColor: "var(--card)",
    color: "var(--foreground)",
    borderBottom: "1px solid var(--border)",
  },
  ".cm-panels.cm-panels-top": {
    borderBottom: "1px solid var(--border)",
  },
  ".cm-search": {
    display: "flex",
    flexWrap: "wrap",
    alignItems: "center",
    gap: "6px",
    padding: "6px 10px",
    fontSize: "12px",
    fontFamily: "inherit",
  },
  ".cm-search input.cm-textfield": {
    backgroundColor: "var(--background)",
    color: "var(--foreground)",
    border: "1px solid var(--border)",
    borderRadius: "5px",
    padding: "3px 8px",
    fontSize: "12px",
    outline: "none",
  },
  ".cm-search input.cm-textfield:focus": {
    borderColor: "var(--primary)",
  },
  ".cm-search button.cm-button": {
    backgroundImage: "none",
    backgroundColor: "var(--muted)",
    color: "var(--foreground)",
    border: "1px solid var(--border)",
    borderRadius: "5px",
    padding: "3px 8px",
    fontSize: "11px",
    cursor: "pointer",
  },
  ".cm-search button.cm-button:hover": {
    backgroundColor: "var(--accent)",
  },
  ".cm-search label": {
    display: "inline-flex",
    alignItems: "center",
    gap: "4px",
    fontSize: "11px",
    color: "var(--muted-foreground)",
  },
  ".cm-search button[name=close]": {
    color: "var(--muted-foreground)",
    fontSize: "15px",
    cursor: "pointer",
    padding: "0 4px",
  },
  ".cm-searchMatch": {
    backgroundColor: "rgba(250, 204, 21, 0.35)",
    borderRadius: "2px",
  },
  ".cm-searchMatch.cm-searchMatch-selected": {
    backgroundColor: "rgba(249, 115, 22, 0.55)",
    outline: "1px solid rgba(249, 115, 22, 0.9)",
  },
  ".cm-selectionMatch": {
    backgroundColor: "rgba(56, 189, 248, 0.22)",
    borderRadius: "2px",
  },
  ".cm-tooltip.cm-tooltip-autocomplete": {
    backgroundColor: "var(--popover)",
    color: "var(--popover-foreground)",
    border: "1px solid var(--border)",
    borderRadius: "6px",
  },
  ".cm-md-wikilink": {
    color: "var(--primary)",
    textDecoration: "underline",
    textDecorationStyle: "dotted",
    textUnderlineOffset: "3px",
    borderRadius: "3px",
    backgroundColor: "color-mix(in srgb, var(--primary) 8%, transparent)",
  },
  ".cm-foldGutter .cm-gutterElement": {
    padding: "0 3px",
    cursor: "pointer",
    color: "var(--muted-foreground)",
    userSelect: "none",
  },
  ".cm-foldGutter .cm-gutterElement:hover": {
    color: "var(--foreground)",
  },
  ".cm-foldPlaceholder": {
    backgroundColor: "color-mix(in srgb, var(--primary) 12%, transparent)",
    border: "1px solid color-mix(in srgb, var(--primary) 30%, transparent)",
    color: "var(--primary)",
    borderRadius: "4px",
    padding: "0 4px",
    margin: "0 3px",
    fontSize: "0.85em",
  },
});

// Decoration hiển thị trực tiếp màu chữ/nền của <span style="color:..."> và <mark style="background-color:..."> trong Editor
function buildInlineColorDecorations(view: EditorView): DecorationSet {
  const builder = new RangeSetBuilder<Decoration>();
  const re = /<(span|mark)\s+style="([^"]+)">([\s\S]*?)<\/\1>/gi;
  for (const { from, to } of view.visibleRanges) {
    const slice = view.state.sliceDoc(from, to);
    let m: RegExpExecArray | null;
    while ((m = re.exec(slice)) !== null) {
      const safe = sanitizeInlineColorStyle(m[2]);
      if (!safe) continue;
      const openLen = m[0].indexOf(">") + 1;
      const innerStart = from + m.index + openLen;
      const innerEnd = innerStart + m[3].length;
      if (innerEnd > innerStart) {
        builder.add(
          innerStart,
          innerEnd,
          Decoration.mark({ attributes: { style: safe } }),
        );
      }
    }
  }
  return builder.finish();
}

const inlineColorPlugin = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;
    constructor(view: EditorView) {
      this.decorations = buildInlineColorDecorations(view);
    }
    update(update: ViewUpdate) {
      if (update.docChanged || update.viewportChanged) {
        this.decorations = buildInlineColorDecorations(update.view);
      }
    }
  },
  { decorations: (v) => v.decorations },
);

export const CodeMirrorEditor = forwardRef<MarkdownEditorHandle, CodeMirrorEditorProps>(
  function CodeMirrorEditor(props, ref) {
    const {
      tab,
      onContentChange,
      onDirtyChange,
      onCursorChange,
      onHistoryChange,
      onSaveShortcut,
      onOpenMathPopup,
      onOpenTablePicker,
      onOpenLink,
      onOpenWikilink,
      onHoverWikilink,
      onToggleWordWrap,
    } = props;
    const hostRef = useRef<HTMLDivElement | null>(null);
    const viewRef = useRef<EditorView | null>(null);
    const lastSyncedContentRef = useRef<string>(tab.content);
    const contentTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const cursorTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const isDirtyRef = useRef<boolean>(tab.isDirty);
    isDirtyRef.current = tab.isDirty;
    const [ctxMenu, setCtxMenu] = useState<{
      x: number;
      y: number;
      items: MdContextMenuItem[];
    } | null>(null);
    const wordWrapSetting = useMarkdownStore((s) => s.settings["editor.wordWrap"]);
    const lineNumbersSetting = useMarkdownStore((s) => s.settings["editor.lineNumbers"]);
    const wordWrap = parseBooleanSetting(wordWrapSetting, true);
    const showLineNumbers = parseBooleanSetting(lineNumbersSetting, true);
    const appTheme = useAppStore((s) => s.theme);
    const isDark =
      appTheme === "dark" ||
      (appTheme === "system" &&
        typeof window !== "undefined" &&
        window.matchMedia("(prefers-color-scheme: dark)").matches);
    const prevThemeRef = useRef<boolean>(isDark);
    const prevWordWrapRef = useRef<boolean>(wordWrap);
    const prevLineNumbersRef = useRef<boolean>(showLineNumbers);
    const callbacksRef = useRef({
      onContentChange,
      onDirtyChange,
      onCursorChange,
      onHistoryChange,
      onSaveShortcut,
      onOpenMathPopup,
      onOpenTablePicker,
      onOpenLink,
      onOpenWikilink,
      onHoverWikilink,
      onToggleWordWrap,
      title: tab.title,
    });
    callbacksRef.current = {
      onContentChange,
      onDirtyChange,
      onCursorChange,
      onHistoryChange,
      onSaveShortcut,
      onOpenMathPopup,
      onOpenTablePicker,
      onOpenLink,
      onOpenWikilink,
      onHoverWikilink,
      onToggleWordWrap,
      title: tab.title,
    };

    const flushPendingContent = (): string | null => {
      if (contentTimerRef.current) {
        clearTimeout(contentTimerRef.current);
        contentTimerRef.current = null;
      }
      const view = viewRef.current;
      if (!view) return null;
      const docStr = view.state.doc.toString();
      if (docStr !== lastSyncedContentRef.current) {
        lastSyncedContentRef.current = docStr;
        const head = view.state.selection.main.head;
        const editLine = view.state.doc.lineAt(head).number;
        callbacksRef.current.onContentChange(docStr, editLine);
      }
      return docStr;
    };

    useImperativeHandle(ref, () => ({
      runAction: (action) => {
        if (viewRef.current) runMarkdownAction(viewRef.current, action);
      },
      undo: () => {
        const view = viewRef.current;
        if (!view) return false;
        const ok = undo(view);
        view.focus();
        return ok;
      },
      redo: () => {
        const view = viewRef.current;
        if (!view) return false;
        const ok = redo(view);
        view.focus();
        return ok;
      },
      getSelectionRange: () => {
        const view = viewRef.current;
        if (!view) return null;
        const { from, to } = view.state.selection.main;
        return { from, to };
      },
      insertBlock: (block) => {
        return viewRef.current ? insertBlockAtCursor(viewRef.current, block) : false;
      },
      applyColor: (mode, color) => {
        if (viewRef.current) applyColorToSelection(viewRef.current, mode, color);
      },
      insertTable: (rows, cols) => {
        if (viewRef.current) insertGfmTable(viewRef.current, rows, cols);
      },
      runTableAction: (action) => {
        if (viewRef.current) runTableAction(viewRef.current, action);
      },
      openMathAtCursor: () => {
        return viewRef.current ? findMathAtCursor(viewRef.current) : null;
      },
      insertMath: (latex, displayMode, replaceRange) => {
        if (viewRef.current) insertOrUpdateMath(viewRef.current, latex, displayMode, replaceRange);
      },
      jumpToLine: (lineNumber, highlightText) => {
        const view = viewRef.current;
        if (!view) return;
        const target = resolveJumpOffsetInDoc(
          view.state.doc.toString(),
          lineNumber,
          highlightText,
        );
        view.dispatch({
          selection:
            target.to > target.from
              ? { anchor: target.from, head: target.to }
              : { anchor: target.from },
          effects: EditorView.scrollIntoView(target.from, { y: "center", yMargin: 32 }),
        });
        view.focus();
      },
      scrollToLine: (lineNumber) => {
        const view = viewRef.current;
        if (!view) return;
        const clamped = Math.max(1, Math.min(view.state.doc.lines, lineNumber));
        const line = view.state.doc.line(clamped);
        const block = view.lineBlockAt(line.from);
        view.scrollDOM.scrollTop = Math.max(0, block.top - 16);
      },
      openSearch: (initialQuery) => {
        const view = viewRef.current;
        if (!view) return;
        openSearchPanel(view);
        const trimmed = initialQuery?.trim();
        if (trimmed) {
          view.dispatch({
            effects: setSearchQuery.of(new SearchQuery({ search: trimmed })),
          });
        }
      },
      toggleTaskAtLine: (lineNumber, checked) => {
        const view = viewRef.current;
        if (!view) return;
        const clamped = Math.max(1, Math.min(view.state.doc.lines, lineNumber));
        const line = view.state.doc.line(clamped);
        const match = /^(\s*[-*+]\s+\[)([ xX])(\])/.exec(line.text);
        if (!match) return;
        const boxPos = line.from + match[1].length;
        view.dispatch({
          changes: { from: boxPos, to: boxPos + 1, insert: checked ? "x" : " " },
        });
      },
      replaceRange: (from, to, insert) => {
        const view = viewRef.current;
        if (!view) return false;
        const docLen = view.state.doc.length;
        const safeFrom = Math.max(0, Math.min(docLen, from));
        const safeTo = Math.max(safeFrom, Math.min(docLen, to));
        view.dispatch({
          changes: { from: safeFrom, to: safeTo, insert },
        });
        // Đồng bộ ngay lập tức về store để các thao tác gõ/xoá liên tiếp trên PropertiesBar không bị lệch offset (from, to)
        flushPendingContent();
        return true;
      },
      foldAll: () => {
        if (viewRef.current) runFoldAll(viewRef.current);
      },
      unfoldAll: () => {
        if (viewRef.current) runUnfoldAll(viewRef.current);
      },
      flushContent: () => flushPendingContent(),
      focus: () => {
        viewRef.current?.focus();
      },
    }));

    // Khởi tạo hoặc khôi phục EditorView khi đổi tab / remount phân hệ Markdown.
    // Dùng `useLayoutEffect` để cleanup chạy ĐỒNG BỘ TRƯỚC khi React gỡ DOM khỏi document,
    // tránh `view.scrollDOM.scrollTop` bị trình duyệt reset về 0 khi unmount (ví dụ chuyển sang Thư viện hoặc phân hệ khác).
    useLayoutEffect(() => {
      const host = hostRef.current;
      if (!host) return;

      const initialSettings = useMarkdownStore.getState().settings;
      const initialWordWrap = parseBooleanSetting(initialSettings["editor.wordWrap"], true);
      const initialLineNumbers = parseBooleanSetting(initialSettings["editor.lineNumbers"], true);
      const initialFontSize = Math.min(
        32,
        Math.max(10, Number(initialSettings["editor.fontSize"]) || 14),
      );
      const highlightExt = syntaxHighlighting(
        isDark ? markdownDarkHighlightStyle : markdownLightHighlightStyle,
      );
      const wordWrapExt = createWordWrapExtension(initialWordWrap);
      const lineNumbersExt = createLineNumbersExtension(initialLineNumbers);
      const fontSizeExt = buildFontSizeTheme(initialFontSize);

      // Các extension gắn với ref/callback của lần mount hiện tại đều nằm trong `runtimeCompartment`
      // để khi khôi phục `EditorState` từ cache luôn được reconfigure, không giữ callback/props cũ.
      const runtimeExtensions: Extension[] = [
        createSnippetExtension({
          getSnippets: () => useMarkdownStore.getState().snippets,
          getPrefix: () => useMarkdownStore.getState().settings["snippet.prefix"] || "/",
          getFilename: () => callbacksRef.current.title,
          onCommandSnippet: (cmd) => {
            if (cmd === "open_math_editor") callbacksRef.current.onOpenMathPopup?.();
            if (cmd === "open_table_picker") callbacksRef.current.onOpenTablePicker?.();
          },
          onSnippetUsed: (id) => useMarkdownStore.getState().bumpSnippetUse(id),
          extraCompletionSources: [
            createWikilinkCompletionSource(() =>
              Object.values(useMarkdownStore.getState().knowledgeNotesByKey),
            ),
          ],
        }),
        keymap.of([
          {
            key: "Mod-s",
            run: () => {
              callbacksRef.current.onSaveShortcut?.();
              return true;
            },
          },
          {
            key: "Mod-b",
            run: (v) => runMarkdownAction(v, "bold"),
          },
          {
            key: "Mod-i",
            run: (v) => runMarkdownAction(v, "italic"),
          },
          {
            key: "Mod-k",
            run: (v) => runMarkdownAction(v, "link"),
          },
          {
            key: "Mod-Shift-x",
            run: (v) => runMarkdownAction(v, "strikethrough"),
          },
          {
            key: "Mod-e",
            run: (v) => runMarkdownAction(v, "inlineCode"),
          },
          {
            key: "Mod-m",
            run: () => {
              callbacksRef.current.onOpenMathPopup?.();
              return true;
            },
          },
          {
            key: "Alt-Shift-f",
            run: (v) => runTableAction(v, "format"),
          },
          {
            key: "Alt-z",
            run: () => {
              callbacksRef.current.onToggleWordWrap?.();
              return true;
            },
          },
          {
            key: "Enter",
            run: smartMarkdownEnter,
          },
          indentWithTab,
          ...searchKeymap,
          ...defaultKeymap,
          ...historyKeymap,
        ]),
        EditorView.domEventHandlers({
          mousedown: (event, view) => {
            if ((event.ctrlKey || event.metaKey) && event.button === 0) {
              const pos = view.posAtCoords({ x: event.clientX, y: event.clientY });
              if (pos !== null) {
                const wiki = extractWikilinkAtPos(view.state.doc, pos);
                if (wiki) {
                  event.preventDefault();
                  callbacksRef.current.onOpenWikilink?.(wiki.target, wiki.heading);
                  return true;
                }
                const href = extractMarkdownLinkAtPos(view.state.doc, pos);
                if (href) {
                  event.preventDefault();
                  callbacksRef.current.onOpenLink?.(href);
                  return true;
                }
              }
            }
            return false;
          },
          mousemove: (event, view) => {
            const targetEl = event.target as HTMLElement | null;
            const wikiEl = targetEl?.closest?.(".cm-md-wikilink") as HTMLElement | null;
            if (!wikiEl) {
              callbacksRef.current.onHoverWikilink?.(null);
              return false;
            }
            const pos = view.posAtCoords({ x: event.clientX, y: event.clientY });
            if (pos === null) return false;
            const wiki = extractWikilinkAtPos(view.state.doc, pos);
            if (wiki) {
              callbacksRef.current.onHoverWikilink?.({
                target: wiki.target,
                heading: wiki.heading,
                rect: wikiEl.getBoundingClientRect(),
                ctrlKey: event.ctrlKey || event.metaKey,
              });
            }
            return false;
          },
          mouseleave: () => {
            callbacksRef.current.onHoverWikilink?.(null);
            return false;
          },
          paste: (event, view) =>
            handleSmartPaste(view, event, async (bytes, ext) => {
              if (!isTauriRuntime()) {
                if (viewRef.current !== view) return null;
                return URL.createObjectURL(
                  new Blob([new Uint8Array(bytes)], { type: `image/${ext}` }),
                );
              }
              const curTab = useMarkdownStore
                .getState()
                .tabs.find((t) => t.id === tab.id);
              if (!curTab) return null;
              try {
                const saved = await markdownApi.savePastedImage({
                  sourceKind: curTab.sourceKind,
                  docId: curTab.docId,
                  repoId: curTab.repoId,
                  relPath: curTab.relPath,
                  bytes: Array.from(bytes),
                  ext,
                });
                // Không chèn nếu người dùng đã chuyển sang tab khác trong lúc đang lưu ảnh
                if (viewRef.current !== view) return null;
                return saved;
              } catch {
                return null;
              }
            }),
        }),
        EditorView.updateListener.of((update) => {
          if (update.docChanged) {
            callbacksRef.current.onHistoryChange?.(
              undoDepth(update.state) > 0,
              redoDepth(update.state) > 0,
            );
            const isExternalSync =
              update.transactions.length > 0 &&
              update.transactions.every((tr) => tr.annotation(externalSyncAnnotation));
            if (!isExternalSync) {
              if (!isDirtyRef.current) {
                isDirtyRef.current = true;
                callbacksRef.current.onDirtyChange?.();
              }
              if (contentTimerRef.current) {
                clearTimeout(contentTimerRef.current);
              }
              const view = update.view;
              contentTimerRef.current = setTimeout(() => {
                contentTimerRef.current = null;
                const docStr = view.state.doc.toString();
                lastSyncedContentRef.current = docStr;
                const head = view.state.selection.main.head;
                const editLine = view.state.doc.lineAt(head).number;
                callbacksRef.current.onContentChange(docStr, editLine);
              }, 140);
            }
          }
          if (update.selectionSet || update.docChanged) {
            if (cursorTimerRef.current) {
              clearTimeout(cursorTimerRef.current);
            }
            const view = update.view;
            cursorTimerRef.current = setTimeout(() => {
              cursorTimerRef.current = null;
              const head = view.state.selection.main.head;
              const line = view.state.doc.lineAt(head);
              callbacksRef.current.onCursorChange(
                line.number,
                head - line.from + 1,
                isCursorInGfmTable(view),
              );
            }, 80);
          }
        }),
      ];

      const cachedSession = getTabEditorSession(tab.id);
      const state = cachedSession
        ? restoreEditorStateFromSession({
            cachedState: cachedSession.state,
            latestContent: tab.content,
            reconfigureEffects: [
              runtimeCompartment.reconfigure(runtimeExtensions),
              highlightCompartment.reconfigure(highlightExt),
              wordWrapCompartment.reconfigure(wordWrapExt),
              lineNumbersCompartment.reconfigure(lineNumbersExt),
              fontSizeCompartment.reconfigure(fontSizeExt),
            ],
            extraAnnotations: [externalSyncAnnotation.of(true)],
          })
        : EditorState.create({
            doc: tab.content,
            extensions: [
              lineNumbersCompartment.of(lineNumbersExt),
              createMarkdownFoldExtension(),
              highlightActiveLine(),
              drawSelection(),
              history(),
              search({ top: true }),
              highlightSelectionMatches(),
              wordWrapCompartment.of(wordWrapExt),
              markdown({ base: markdownLanguage, codeLanguages: languages }),
              highlightCompartment.of(highlightExt),
              fontSizeCompartment.of(fontSizeExt),
              northpadEditorTheme,
              inlineColorPlugin,
              wikilinkDecorationPlugin,
              runtimeCompartment.of(runtimeExtensions),
            ],
          });

      const currentTabId = tab.id;
      lastSyncedContentRef.current = tab.content;
      const view = new EditorView({
        state,
        parent: host,
        scrollTo: cachedSession?.scrollSnapshot ?? undefined,
      });
      viewRef.current = view;

      let restoringScroll = Boolean(
        cachedSession && (cachedSession.scrollTop > 0 || cachedSession.scrollSnapshot),
      );
      let lastScrollTop = cachedSession?.scrollTop ?? 0;
      let lastScrollSnapshot = cachedSession?.scrollSnapshot ?? null;
      let restoreScrollRaf1: number | null = null;
      let restoreScrollRaf2: number | null = null;

      if (cachedSession) {
        const targetScrollTop = cachedSession.scrollTop;
        const targetScrollSnap = cachedSession.scrollSnapshot ?? null;
        const shouldFocus = Boolean(cachedSession.hadFocus);

        const applyScrollAndFinish = () => {
          if (targetScrollTop > 0 && Math.abs(view.scrollDOM.scrollTop - targetScrollTop) > 40) {
            if (targetScrollSnap) {
              view.dispatch({ effects: targetScrollSnap });
            }
            view.scrollDOM.scrollTop = targetScrollTop;
          }
          restoringScroll = false;
          if (shouldFocus) {
            const beforeFocusTop = view.scrollDOM.scrollTop;
            view.contentDOM.focus({ preventScroll: true });
            // WebKitGTK có thể bỏ qua preventScroll: giữ nguyên vị trí cuộn vừa khôi phục
            if (Math.abs(view.scrollDOM.scrollTop - beforeFocusTop) > 8) {
              view.scrollDOM.scrollTop = beforeFocusTop;
            }
          }
        };

        if (targetScrollTop > 0 || targetScrollSnap) {
          restoreScrollRaf1 = requestAnimationFrame(() => {
            restoreScrollRaf1 = null;
            if (targetScrollTop > 0 && Math.abs(view.scrollDOM.scrollTop - targetScrollTop) > 40) {
              view.scrollDOM.scrollTop = targetScrollTop;
            }
            restoreScrollRaf2 = requestAnimationFrame(() => {
              restoreScrollRaf2 = null;
              applyScrollAndFinish();
            });
          });
        } else {
          restoringScroll = false;
          if (shouldFocus) {
            view.contentDOM.focus({ preventScroll: true });
          }
        }
      } else {
        restoreTabFoldedLines(currentTabId, view);
      }

      const onEditorScroll = () => {
        if (restoringScroll || !view.scrollDOM.isConnected) return;
        lastScrollTop = view.scrollDOM.scrollTop;
        lastScrollSnapshot = view.scrollSnapshot();
      };
      view.scrollDOM.addEventListener("scroll", onEditorScroll, { passive: true });

      const flushCurrentTab = () => {
        if (contentTimerRef.current) {
          clearTimeout(contentTimerRef.current);
          contentTimerRef.current = null;
        }
        const docStr = view.state.doc.toString();
        if (docStr !== lastSyncedContentRef.current) {
          lastSyncedContentRef.current = docStr;
          useMarkdownStore.getState().updateTabContent(currentTabId, docStr);
        }
      };
      registerActiveEditorFlusher(flushCurrentTab);

      // Đồng bộ ngay con trỏ (Ln/Col) và trạng thái Undo/Redo cho status bar & toolbar
      const head = view.state.selection.main.head;
      const activeLine = view.state.doc.lineAt(head);
      callbacksRef.current.onCursorChange(
        activeLine.number,
        head - activeLine.from + 1,
        isCursorInGfmTable(view),
      );
      callbacksRef.current.onHistoryChange?.(
        undoDepth(view.state) > 0,
        redoDepth(view.state) > 0,
      );

      // Ctrl + lăn chuột để phóng to / thu nhỏ cỡ chữ trong trình soạn thảo
      let saveFontTimer: ReturnType<typeof setTimeout> | null = null;
      const onWheel = (e: WheelEvent) => {
        if (!e.ctrlKey && !e.metaKey) return;
        e.preventDefault();
        const cur =
          Number(useMarkdownStore.getState().settings["editor.fontSize"]) || 14;
        const delta = e.deltaY < 0 ? 1 : -1;
        const next = Math.min(32, Math.max(10, cur + delta));
        if (next === cur) return;
        view.dispatch({
          effects: fontSizeCompartment.reconfigure(buildFontSizeTheme(next)),
        });
        useMarkdownStore.setState((s) => ({
          settings: { ...s.settings, "editor.fontSize": String(next) },
        }));
        if (saveFontTimer) clearTimeout(saveFontTimer);
        saveFontTimer = setTimeout(() => {
          void useMarkdownStore.getState().setSetting("editor.fontSize", String(next));
        }, 300);
      };
      host.addEventListener("wheel", onWheel, { passive: false });

      return () => {
        registerActiveEditorFlusher(null);
        if (restoreScrollRaf1 !== null) cancelAnimationFrame(restoreScrollRaf1);
        if (restoreScrollRaf2 !== null) cancelAnimationFrame(restoreScrollRaf2);
        view.scrollDOM.removeEventListener("scroll", onEditorScroll);
        host.removeEventListener("wheel", onWheel);
        if (saveFontTimer) clearTimeout(saveFontTimer);
        // Flush trực tiếp về đúng `currentTabId` trong store (không dùng `callbacksRef` vì khi đổi tab
        // `callbacksRef.current` đã trỏ sang tab mới, tránh ghi nhầm nội dung tab cũ sang tab mới).
        flushCurrentTab();
        saveTabFoldedLines(currentTabId, view);
        const liveConnected =
          !restoringScroll && view.scrollDOM.isConnected && view.scrollDOM.clientHeight > 0;
        const finalScrollTop = liveConnected ? view.scrollDOM.scrollTop : lastScrollTop;
        const finalScrollSnap = liveConnected ? view.scrollSnapshot() : lastScrollSnapshot;
        saveTabEditorSession(
          currentTabId,
          view.state,
          finalScrollTop,
          finalScrollSnap,
          view.hasFocus,
        );
        if (cursorTimerRef.current) {
          clearTimeout(cursorTimerRef.current);
          cursorTimerRef.current = null;
        }
        view.destroy();
        viewRef.current = null;
      };
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [tab.id]);

    // Cập nhật bảng màu highlight ngay khi đổi Light / Dark theme (bỏ qua lần mount đầu)
    useEffect(() => {
      if (prevThemeRef.current === isDark) return;
      prevThemeRef.current = isDark;
      const view = viewRef.current;
      if (!view) return;
      view.dispatch({
        effects: highlightCompartment.reconfigure(
          syntaxHighlighting(isDark ? markdownDarkHighlightStyle : markdownLightHighlightStyle),
        ),
      });
    }, [isDark]);

    // Cập nhật ngắt dòng (Word Wrap) trực tiếp qua Compartment (bỏ qua lần mount đầu)
    useEffect(() => {
      if (prevWordWrapRef.current === wordWrap) return;
      prevWordWrapRef.current = wordWrap;
      const view = viewRef.current;
      if (!view) return;
      view.dispatch({
        effects: wordWrapCompartment.reconfigure(createWordWrapExtension(wordWrap)),
      });
    }, [wordWrap]);

    // Cập nhật hiển thị số dòng qua Compartment (bỏ qua lần mount đầu)
    useEffect(() => {
      if (prevLineNumbersRef.current === showLineNumbers) return;
      prevLineNumbersRef.current = showLineNumbers;
      const view = viewRef.current;
      if (!view) return;
      view.dispatch({
        effects: lineNumbersCompartment.reconfigure(createLineNumbersExtension(showLineNumbers)),
      });
    }, [showLineNumbers]);

    // Đồng bộ nếu nội dung nạp bất đồng bộ hoặc thay đổi từ ngoài đĩa (git pull / reload)
    // Dùng Transaction.addToHistory.of(false) để KHÔNG đưa thay đổi bên ngoài vào undo history.
    useEffect(() => {
      const view = viewRef.current;
      if (!view) return;
      if (tab.content === lastSyncedContentRef.current) return;
      const currentDoc = view.state.doc.toString();
      lastSyncedContentRef.current = tab.content;
      if (currentDoc !== tab.content) {
        view.dispatch({
          changes: { from: 0, to: currentDoc.length, insert: tab.content },
          annotations: [
            externalSyncAnnotation.of(true),
            Transaction.addToHistory.of(false),
          ],
        });
      }
    }, [tab.content]);

    const openEditorContextMenu = (e: React.MouseEvent<HTMLDivElement>) => {
      e.preventDefault();
      e.stopPropagation();
      const view = viewRef.current;
      if (!view) return;
      const { from, to } = view.state.selection.main;
      const hasSel = from !== to;
      const inTable = isCursorInGfmTable(view);
      const clickPos = view.posAtCoords({ x: e.clientX, y: e.clientY }) ?? from;
      const wikiAtClick = extractWikilinkAtPos(view.state.doc, clickPos);
      const linkHref = wikiAtClick ? null : extractMarkdownLinkAtPos(view.state.doc, clickPos);
      const items: MdContextMenuItem[] = [];
      if (wikiAtClick) {
        items.push(
          {
            label: `Mở wikilink (${wikiAtClick.target}${wikiAtClick.heading ? `#${wikiAtClick.heading}` : ""})`,
            shortcut: "Ctrl+Click",
            onClick: () =>
              callbacksRef.current.onOpenWikilink?.(wikiAtClick.target, wikiAtClick.heading),
          },
          { type: "separator" },
        );
      } else if (linkHref) {
        items.push(
          {
            label: `Mở liên kết (${linkHref})`,
            shortcut: "Ctrl+Click",
            onClick: () => callbacksRef.current.onOpenLink?.(linkHref),
          },
          { type: "separator" },
        );
      }
      items.push(
        {
          label: "Cắt",
          shortcut: "Ctrl+X",
          disabled: !hasSel,
          onClick: () => {
            const text = view.state.sliceDoc(from, to);
            void navigator.clipboard.writeText(text);
            view.dispatch({ changes: { from, to, insert: "" } });
            view.focus();
          },
        },
        {
          label: "Sao chép",
          shortcut: "Ctrl+C",
          disabled: !hasSel,
          onClick: () => {
            const text = view.state.sliceDoc(from, to);
            void navigator.clipboard.writeText(text);
            view.focus();
          },
        },
        {
          label: "Dán",
          shortcut: "Ctrl+V",
          onClick: () => {
            void navigator.clipboard.readText().then((text) => {
              if (!text) return;
              view.dispatch({ changes: { from, to, insert: text } });
              view.focus();
            });
          },
        },
        { type: "separator" },
        { label: "Đậm", shortcut: "Ctrl+B", onClick: () => runMarkdownAction(view, "bold") },
        { label: "Nghiêng", shortcut: "Ctrl+I", onClick: () => runMarkdownAction(view, "italic") },
        {
          label: "Inline Code",
          shortcut: "Ctrl+E",
          onClick: () => runMarkdownAction(view, "inlineCode"),
        },
        {
          label: "Chèn liên kết",
          shortcut: "Ctrl+K",
          onClick: () => runMarkdownAction(view, "link"),
        },
        {
          label: "Chèn / sửa công thức toán",
          shortcut: "Ctrl+M",
          onClick: () => callbacksRef.current.onOpenMathPopup?.(),
        },
      );
      if (inTable) {
        items.push(
          { type: "separator" },
          {
            label: "Căn thẳng bảng GFM",
            shortcut: "Alt+Shift+F",
            onClick: () => runTableAction(view, "format"),
          },
        );
      }
      setCtxMenu({ x: e.clientX, y: e.clientY, items });
    };

    return (
      <div
        ref={hostRef}
        onContextMenu={openEditorContextMenu}
        className="h-full w-full overflow-hidden"
      >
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
  },
);
