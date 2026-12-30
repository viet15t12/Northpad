// Entry point chính của phân hệ Markdown:
// P1 hoàn thiện: CodeMirror 6 + Live Preview (GFM/KaTeX/Frontmatter) + Split/Toggle View + Sync Scroll 2 chiều
// + Outline TOC + Auto-save theo từng file + Màu chữ/nền + Lưới bảng & TableToolbar + MathEditorPopup + Snippets.

import { useEffect, useMemo, useRef, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import {
  AlertTriangle,
  Columns2,
  Command,
  Eye,
  FileSearch,
  GitBranch,
  Hash,
  Link2,
  ListTree,
  Minimize2,
  PanelLeftClose,
  PenLine,
  RefreshCw,
  Search,
  Upload,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { isTauriRuntime } from "@/lib/api";
import { markdownApi, type MdIndexedNote, type MdRepoFsEvent } from "@/lib/markdownApi";
import { useAppStore } from "@/store/useAppStore";
import { useMarkdownStore } from "@/store/useMarkdownStore";
import {
  CommandPaletteModal,
  type MarkdownPaletteCommand,
} from "./components/CommandPaletteModal";
import {
  HoverPreviewPopover,
  type HoverPreviewState,
} from "./components/HoverPreviewPopover";
import { ImportUrlModal } from "./components/ImportUrlModal";
import { QuickSwitcherModal } from "./components/QuickSwitcherModal";
import { WikilinkDisambigModal } from "./components/WikilinkDisambigModal";
import { WikilinkRenameModal } from "./components/WikilinkRenameModal";
import { createAutosaveScheduler } from "./editor/autosave";
import { BacklinksPanel } from "./editor/BacklinksPanel";
import {
  CodeMirrorEditor,
  type MarkdownEditorHandle,
  type WikilinkHoverInfo,
} from "./editor/CodeMirrorEditor";
import {
  clampSplitRatio,
  isWordWrapShortcut,
  parseBooleanSetting,
  parseSplitRatioSetting,
  shouldExitFocusModeOnEscape,
} from "./editor/editorLayoutConfig";
import { EditorToolbar } from "./editor/EditorToolbar";
import {
  buildImageMarkdown,
  canInsertImageIntoTab,
  validateImageFile,
} from "./editor/imageInsert";
import { formatMermaidBlock, MERMAID_TEMPLATES } from "./editor/mermaidTemplates";
import { GitDiffView } from "./editor/GitDiffView";
import { ImageViewer } from "./editor/ImageViewer";
import { MathEditorPopup } from "./editor/MathEditorPopup";
import { OutlinePanel } from "./editor/OutlinePanel";
import { PropertiesBar } from "./editor/PropertiesBar";
import { TableToolbar } from "./editor/TableToolbar";
import {
  applyTextRangePatch,
  type TextRangePatch,
} from "./knowledge/frontmatter";
import {
  normalizeForSearch,
  noteKeyForTab,
  resolveWikilink,
  sanitizeNewNoteTarget,
  type MdBacklinkHit,
} from "./knowledge/wikilink";
import { MarkdownLibraryView } from "./library/MarkdownLibraryView";
import {
  buildStandaloneHtmlDocument,
  exportTextDocument,
  printStandaloneHtml,
} from "./export/markdownExport";
import { copyTextToClipboard } from "./preview/codeBlockEnhance";
import { MarkdownPreviewPane } from "./preview/MarkdownPreviewPane";
import {
  PREVIEW_THEME_MODE_KEY,
  parsePreviewThemeMode,
  resolvePreviewTheme,
} from "./preview/previewAppearance";
import { renderMarkdown } from "./preview/markdownRenderer";
import { SnippetSettings } from "./settings/SnippetSettings";
import { GitPanel } from "./sidebar/GitPanel";
import { RepoSearchPanel } from "./sidebar/RepoSearchPanel";
import { TagPane } from "./sidebar/TagPane";
import { MarkdownTabBar } from "./tabs/MarkdownTabBar";

export default function MarkdownWorkspace() {
  const {
    tabs,
    activeTabId,
    activeDiff,
    gitInfoByRepo,
    browserPreviewByTab,
    repos,
    pendingJumpLine,
    sidebarTab,
    sidebarOpen,
    outlineOpen,
    rightPanelTab,
    syncScroll,
    error,
    initialized,
    bootstrap,
    setSidebarTab,
    toggleSidebar,
    toggleOutline,
    setRightPanelTab,
    createStandaloneDoc,
    setTabViewMode,
    markTabDirty,
    updateTabContent,
    saveTab,
    toggleTabAutosave,
    reloadTabFromDisk,
    dismissTabConflict,
    consumePendingJumpLine,
    closeGitDiff,
    setBrowserPreviewSession,
    stopBrowserPreview,
    patchTabKnowledgeInRam,
    pendingRenamePlan,
    dismissPendingRenamePlan,
    applyPendingRenamePlan,
    settings,
    setSetting,
    clearError,
  } = useMarkdownStore();

  const appTheme = useAppStore((s) => s.theme);
  const resolvedTheme: "light" | "dark" =
    appTheme === "dark" ||
      (appTheme === "system" &&
        typeof window !== "undefined" &&
        window.matchMedia("(prefers-color-scheme: dark)").matches)
      ? "dark"
      : "light";
  const effectivePreviewTheme = resolvePreviewTheme(
    parsePreviewThemeMode(settings[PREVIEW_THEME_MODE_KEY]),
    resolvedTheme,
  );

  const editorRef = useRef<MarkdownEditorHandle | null>(null);
  const [cursorPos, setCursorPos] = useState<{ line: number; col: number }>({ line: 1, col: 1 });
  const [cursorInTable, setCursorInTable] = useState(false);
  const [historyState, setHistoryState] = useState<{ canUndo: boolean; canRedo: boolean }>({
    canUndo: false,
    canRedo: false,
  });
  const [tablePickerOpen, setTablePickerOpen] = useState(false);
  const [editTarget, setEditTarget] = useState<{ line: number; seq: number } | null>(null);
  const [splitRatio, setSplitRatio] = useState(() =>
    parseSplitRatioSetting(settings["editor.splitRatio"]),
  );
  const [focusMode, setFocusMode] = useState(false);
  const [osDragging, setOsDragging] = useState(false);
  const [quickSwitcherOpen, setQuickSwitcherOpen] = useState(false);
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false);
  const [importUrlOpen, setImportUrlOpen] = useState(false);
  const [actionNotice, setActionNotice] = useState<string | null>(null);
  const noticeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [disambigState, setDisambigState] = useState<{
    target: string;
    heading: string | null;
    candidates: MdIndexedNote[];
  } | null>(null);
  const [propertiesForceOpen, setPropertiesForceOpen] = useState(false);
  const [hoverPreview, setHoverPreview] = useState<HoverPreviewState | null>(null);
  const hoverShowTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hoverHideTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const plainHoverEnabled = settings["editor.hoverPreviewPlain"] !== "false";
  const wordWrap = parseBooleanSetting(settings["editor.wordWrap"], true);
  const showLineNumbers = parseBooleanSetting(settings["editor.lineNumbers"], true);

  useEffect(() => {
    setSplitRatio(parseSplitRatioSetting(settings["editor.splitRatio"]));
  }, [settings["editor.splitRatio"]]);

  const [mathPopup, setMathPopup] = useState<{
    open: boolean;
    initialLatex: string;
    displayMode: boolean;
    replaceRange: { from: number; to: number } | null;
  }>({
    open: false,
    initialLatex: "",
    displayMode: true,
    replaceRange: null,
  });

  useEffect(() => {
    if (!initialized) {
      void bootstrap();
    }
  }, [initialized, bootstrap]);

  // Lắng nghe kéo thả file/thư mục .md từ hệ điều hành vào Kho tài liệu
  useEffect(() => {
    if (!isTauriRuntime()) return;
    let disposed = false;
    let unlisten: (() => void) | undefined;
    void getCurrentWebview()
      .onDragDropEvent((event) => {
        if (disposed) return;
        if (event.payload.type === "over") {
          setOsDragging(true);
        } else if (event.payload.type === "drop") {
          setOsDragging(false);
          const paths = event.payload.paths;
          if (paths.length > 0) {
            void useMarkdownStore.getState().importStandaloneDocs(paths);
          }
        } else {
          setOsDragging(false);
        }
      })
      .then((fn) => {
        if (disposed) {
          fn();
        } else {
          unlisten = fn;
        }
      });
    return () => {
      disposed = true;
      if (unlisten) unlisten();
    };
  }, []);

  // Lắng nghe File Watcher (`notify`) từ Rust để cập nhật cây Repo & phát hiện xung đột sửa ngoài
  useEffect(() => {
    if (!isTauriRuntime()) return;
    let disposed = false;
    let unlisten: (() => void) | undefined;
    void listen<MdRepoFsEvent>("md-repo-fs-change", (ev) => {
      if (disposed) return;
      void useMarkdownStore
        .getState()
        .handleRepoFsChange(ev.payload.repoId, ev.payload.relPaths);
    }).then((fn) => {
      if (disposed) {
        fn();
      } else {
        unlisten = fn;
      }
    });
    return () => {
      disposed = true;
      if (unlisten) unlisten();
    };
  }, []);

  const activeTab = tabs.find((t) => t.id === activeTabId) ?? null;

  // Nhảy tới dòng cụ thể khi bấm kết quả trong RepoSearchPanel / Backlinks / Wikilink
  useEffect(() => {
    if (pendingJumpLine === null || !activeTab || !activeTab.loaded) return;
    const ln = consumePendingJumpLine();
    if (ln !== null) {
      if (activeTab.viewMode === "preview") {
        setEditTarget({ line: ln, seq: Date.now() });
      } else {
        setTimeout(() => editorRef.current?.jumpToLine(ln), 40);
      }
    }
  }, [pendingJumpLine, activeTab, consumePendingJumpLine]);

  const activeBrowserSession = activeTab ? browserPreviewByTab[activeTab.id] ?? null : null;
  const activeSidePanel: "git" | "search" | "tags" =
    sidebarTab === "search" ? "search" : sidebarTab === "tags" ? "tags" : "git";

  const toggleWordWrap = () => {
    const cur = parseBooleanSetting(
      useMarkdownStore.getState().settings["editor.wordWrap"],
      true,
    );
    void setSetting("editor.wordWrap", cur ? "false" : "true");
  };

  const toggleLineNumbers = () => {
    const cur = parseBooleanSetting(
      useMarkdownStore.getState().settings["editor.lineNumbers"],
      true,
    );
    void setSetting("editor.lineNumbers", cur ? "false" : "true");
  };

  const handleSelectSplitRatio = (ratio: number) => {
    const clamped = clampSplitRatio(ratio);
    setSplitRatio(clamped);
    if (activeTab && activeTab.viewMode !== "split") {
      setTabViewMode(activeTab.id, "split");
    }
    void setSetting("editor.splitRatio", String(clamped));
  };

  const handleInsertMermaid = (code: string) => {
    if (!activeTab || activeTab.isImage) return;
    const block = formatMermaidBlock(code);
    if (activeTab.viewMode === "preview") {
      setTabViewMode(activeTab.id, "split");
      setTimeout(() => editorRef.current?.insertBlock(block), 50);
    } else {
      editorRef.current?.insertBlock(block);
    }
  };

  const handleInsertImageFile = async (file: File) => {
    if (!activeTab || activeTab.isImage) return;
    const check = validateImageFile(file);
    if (!check.ok) {
      useMarkdownStore.setState({ error: check.error });
      return;
    }

    // Lưu snapshot tab & vị trí con trỏ TRƯỚC khi await để không chèn nhầm nếu đổi tab
    const capturedTab = {
      id: activeTab.id,
      sourceKind: activeTab.sourceKind,
      docId: activeTab.docId,
      repoId: activeTab.repoId,
      relPath: activeTab.relPath,
    };
    const capturedRange = editorRef.current?.getSelectionRange() ?? null;

    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      let relPath: string;
      if (!isTauriRuntime()) {
        relPath = URL.createObjectURL(file);
      } else {
        relPath = await markdownApi.savePastedImage({
          sourceKind: capturedTab.sourceKind,
          docId: capturedTab.docId,
          repoId: capturedTab.repoId,
          relPath: capturedTab.relPath,
          bytes: Array.from(bytes),
          ext: check.ext,
        });
      }

      if (!canInsertImageIntoTab(capturedTab.id, useMarkdownStore.getState().activeTabId)) {
        return;
      }

      const md = buildImageMarkdown(check.alt, relPath);
      if (capturedRange) {
        editorRef.current?.replaceRange(capturedRange.from, capturedRange.to, md);
      } else {
        editorRef.current?.insertBlock(md);
      }
      editorRef.current?.focus();
    } catch (err) {
      useMarkdownStore.setState({
        error: `Không thể lưu ảnh vào assets/: ${err instanceof Error ? err.message : String(err)}`,
      });
    }
  };

  const showActionNotice = (message: string) => {
    setActionNotice(message);
    if (noticeTimerRef.current) clearTimeout(noticeTimerRef.current);
    noticeTimerRef.current = setTimeout(() => {
      setActionNotice(null);
      noticeTimerRef.current = null;
    }, 2600);
  };

  const handleExportMd = async () => {
    if (!activeTab || activeTab.isImage) return;
    try {
      const content = editorRef.current?.flushContent() ?? activeTab.content;
      const res = await exportTextDocument({
        title: activeTab.title,
        content,
        ext: "md",
      });
      if (res.saved) showActionNotice("Đã xuất tệp Markdown (.md).");
    } catch (err) {
      useMarkdownStore.setState({
        error: `Xuất Markdown thất bại: ${err instanceof Error ? err.message : String(err)}`,
      });
    }
  };

  const handleExportHtml = async () => {
    if (!activeTab || activeTab.isImage) return;
    try {
      const content = editorRef.current?.flushContent() ?? activeTab.content;
      const rendered = await renderMarkdown(content, {
        isDark: false,
      });
      const htmlDoc = buildStandaloneHtmlDocument({
        title: activeTab.title,
        bodyHtml: rendered.html,
        isDark: false,
      });
      const res = await exportTextDocument({
        title: activeTab.title,
        content: htmlDoc,
        ext: "html",
      });
      if (res.saved) showActionNotice("Đã xuất tệp HTML (.html).");
    } catch (err) {
      useMarkdownStore.setState({
        error: `Xuất HTML thất bại: ${err instanceof Error ? err.message : String(err)}`,
      });
    }
  };

  const handlePrintPdf = async () => {
    if (!activeTab || activeTab.isImage) return;
    try {
      const content = editorRef.current?.flushContent() ?? activeTab.content;
      const rendered = await renderMarkdown(content, { isDark: false });
      const htmlDoc = buildStandaloneHtmlDocument({
        title: activeTab.title,
        bodyHtml: rendered.html,
        isDark: false,
      });
      printStandaloneHtml(htmlDoc);
    } catch (err) {
      useMarkdownStore.setState({
        error: `Không thể mở hộp thoại in/PDF: ${err instanceof Error ? err.message : String(err)}`,
      });
    }
  };

  const handleCopyHtml = async () => {
    if (!activeTab || activeTab.isImage) return;
    try {
      const content = editorRef.current?.flushContent() ?? activeTab.content;
      const rendered = await renderMarkdown(content, {
        isDark: resolvedTheme === "dark",
      });
      const ok = await copyTextToClipboard(rendered.html);
      if (ok) {
        showActionNotice("Đã sao chép HTML vào clipboard.");
      } else {
        useMarkdownStore.setState({
          error: "Không thể truy cập clipboard để sao chép HTML.",
        });
      }
    } catch (err) {
      useMarkdownStore.setState({
        error: `Sao chép HTML thất bại: ${err instanceof Error ? err.message : String(err)}`,
      });
    }
  };

  const handleImportedFromUrl = async (result: {
    title: string;
    content: string;
    mode: "new-doc" | "insert-current";
  }) => {
    if (result.mode === "insert-current" && activeTab && !activeTab.isImage) {
      if (activeTab.viewMode === "preview") {
        setTabViewMode(activeTab.id, "split");
        setTimeout(() => editorRef.current?.insertBlock(result.content), 50);
      } else {
        editorRef.current?.insertBlock(result.content);
      }
      showActionNotice("Đã chèn nội dung từ URL.");
      return;
    }

    const activeDoc =
      activeTab?.sourceKind === "standalone" && activeTab.docId
        ? useMarkdownStore.getState().documents.find((d) => d.id === activeTab.docId)
        : null;
    await createStandaloneDoc(result.title, activeDoc?.folderId ?? null);
    const nextState = useMarkdownStore.getState();
    const createdTab = nextState.tabs.find((t) => t.id === nextState.activeTabId);
    if (createdTab) {
      updateTabContent(createdTab.id, result.content);
      await saveTab(createdTab.id, true);
    }
    showActionNotice(`Đã nhập tài liệu "${result.title}" từ URL.`);
  };

  // Tự thoát Focus Mode nếu không có tab Markdown đang mở
  useEffect(() => {
    if (focusMode && (!activeTab || activeTab.isImage)) {
      setFocusMode(false);
    }
  }, [focusMode, activeTab]);

  // Cập nhật tức thì Knowledge Index trong RAM khi đang gõ (debounce 250 ms) để Backlinks & Outgoing Links đổi ngay
  useEffect(() => {
    if (!activeTab || activeTab.isImage || !activeTab.loaded) return;
    const timer = setTimeout(() => {
      patchTabKnowledgeInRam(activeTab.id, activeTab.content);
    }, 250);
    return () => clearTimeout(timer);
  }, [activeTab?.id, activeTab?.content, activeTab?.isImage, activeTab?.loaded, patchTabKnowledgeInRam]);

  const toggleBrowserPreview = async () => {
    if (!activeTab || activeTab.isImage || !isTauriRuntime()) return;
    if (activeBrowserSession) {
      await stopBrowserPreview(activeTab.id);
      return;
    }
    try {
      const initial = await renderMarkdown(activeTab.content, {
        isDark: effectivePreviewTheme === "dark",
        browserPreviewMode: true,
      });
      const session = await markdownApi.browserPreviewStart({
        tabId: activeTab.id,
        sourceKind: activeTab.sourceKind,
        docId: activeTab.docId,
        repoId: activeTab.repoId,
        title: activeTab.title,
        html: initial.html,
        theme: effectivePreviewTheme,
      });
      setBrowserPreviewSession(activeTab.id, session);
      // Push lại bản HTML có đường dẫn ảnh tương đối đã gắn token server
      const withAssets = await renderMarkdown(activeTab.content, {
        isDark: effectivePreviewTheme === "dark",
        browserPreviewMode: true,
        resolveAssetUrl: (rel) =>
          `/assets/${activeTab.id}/${encodeURI(rel.replace(/^\.\//, ""))}?token=${session.token}`,
      });
      await markdownApi.browserPreviewPush({
        tabId: activeTab.id,
        title: activeTab.title,
        html: withAssets.html,
        theme: effectivePreviewTheme,
      });
    } catch (err) {
      useMarkdownStore.setState({ error: String(err) });
    }
  };

  // Đẩy cập nhật HTML qua SSE (debounce 120 ms) khi đang bật Browser Live Preview
  useEffect(() => {
    if (!activeTab || !activeBrowserSession || !isTauriRuntime()) return;
    let cancelled = false;
    const timer = setTimeout(() => {
      void renderMarkdown(activeTab.content, {
        isDark: effectivePreviewTheme === "dark",
        browserPreviewMode: true,
        resolveAssetUrl: (rel) =>
          `/assets/${activeTab.id}/${encodeURI(rel.replace(/^\.\//, ""))}?token=${activeBrowserSession.token}`,
      }).then((res) => {
        if (cancelled) return;
        void markdownApi
          .browserPreviewPush({
            tabId: activeTab.id,
            title: activeTab.title,
            html: res.html,
            theme: effectivePreviewTheme,
          })
          .catch(() => { });
      });
    }, 120);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [
    activeTab?.id,
    activeTab?.title,
    activeTab?.content,
    activeBrowserSession,
    effectivePreviewTheme,
  ]);

  // Auto-save debounce 1500 ms cho tab đang bật autosave (tạm dừng nếu có xung đột ngoài)
  const autosaveRef = useRef(
    createAutosaveScheduler({
      onSave: async () => {
        const s = useMarkdownStore.getState();
        const cur = s.tabs.find((t) => t.id === s.activeTabId);
        if (cur && cur.isDirty && cur.autosave && !cur.hasConflict) {
          await s.saveTab(cur.id);
        }
      },
    }),
  );

  useEffect(() => {
    const scheduler = autosaveRef.current;
    if (activeTab?.hasConflict) {
      scheduler.pause();
    } else {
      scheduler.resume();
    }
    return () => scheduler.cancel();
  }, [activeTab?.id, activeTab?.hasConflict]);

  // Dọn dẹp timer Hover Preview & Notice khi unmount MarkdownWorkspace
  useEffect(() => {
    return () => {
      if (hoverShowTimerRef.current) clearTimeout(hoverShowTimerRef.current);
      if (hoverHideTimerRef.current) clearTimeout(hoverHideTimerRef.current);
      if (noticeTimerRef.current) clearTimeout(noticeTimerRef.current);
    };
  }, []);

  // Reset các popup phụ khi chuyển tab (không ghi đè cursorPos/historyState mà CodeMirrorEditor vừa khôi phục)
  useEffect(() => {
    setTablePickerOpen(false);
    setEditTarget(null);
    setPropertiesForceOpen(false);
    setHoverPreview(null);
    if (!activeTabId) {
      setCursorInTable(false);
      setHistoryState({ canUndo: false, canRedo: false });
      setCursorPos({ line: 1, col: 1 });
    }
  }, [activeTabId]);

  // Phím tắt toàn cục trong không gian Markdown (chỉ chạy khi MarkdownWorkspace đang active):
  // Ctrl+O (Quick Switcher), Ctrl+P (Command Palette), Ctrl+N, Ctrl+W, Ctrl+Tab, Ctrl+\, Ctrl+Shift+V/F/G/B, Alt+T
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey;
      const keyLower = e.key.toLowerCase();
      if (mod && !e.shiftKey && !e.altKey && keyLower === "o") {
        e.preventDefault();
        setCommandPaletteOpen(false);
        setQuickSwitcherOpen((v) => !v);
        return;
      }
      if (mod && !e.altKey && keyLower === "p") {
        e.preventDefault();
        setQuickSwitcherOpen(false);
        setCommandPaletteOpen((v) => !v);
        return;
      }
      if (mod && !e.shiftKey && !e.altKey && keyLower === "n") {
        e.preventDefault();
        void createStandaloneDoc();
        return;
      }
      if (mod && !e.altKey && e.key === "Tab") {
        const {
          tabs: curTabs,
          activeTabId: curActiveTabId,
          setActiveTab,
        } = useMarkdownStore.getState();
        if (curTabs.length > 0) {
          e.preventDefault();
          const ring: (string | null)[] = [null, ...curTabs.map((t) => t.id)];
          const curIdx = ring.indexOf(curActiveTabId);
          const baseIdx = curIdx === -1 ? 0 : curIdx;
          const nextIdx = e.shiftKey
            ? (baseIdx - 1 + ring.length) % ring.length
            : (baseIdx + 1) % ring.length;
          setActiveTab(ring[nextIdx]);
        }
        return;
      }
      if (mod && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "w" && activeTab) {
        e.preventDefault();
        useMarkdownStore.getState().closeTab(activeTab.id);
        return;
      }
      if (mod && !e.shiftKey && !e.altKey && (e.key.toLowerCase() === "f" || e.key.toLowerCase() === "h") && activeTab && !activeTab.isImage) {
        e.preventDefault();
        if (activeTab.viewMode === "preview") {
          setTabViewMode(activeTab.id, "split");
          setTimeout(() => editorRef.current?.openSearch(), 50);
        } else {
          editorRef.current?.openSearch();
        }
        return;
      }
      if (mod && e.shiftKey && !e.altKey && e.key.toLowerCase() === "f") {
        e.preventDefault();
        setSidebarTab("search");
        return;
      }
      if (mod && e.shiftKey && !e.altKey && e.key.toLowerCase() === "g") {
        e.preventDefault();
        setSidebarTab("git");
        return;
      }
      if (mod && e.shiftKey && !e.altKey && e.key.toLowerCase() === "b") {
        e.preventDefault();
        void toggleBrowserPreview();
        return;
      }
      if (!activeTab) return;
      if (isWordWrapShortcut(e) && !activeTab.isImage) {
        e.preventDefault();
        toggleWordWrap();
        return;
      }
      if (mod && e.shiftKey && !e.altKey && e.key === "Enter" && !activeTab.isImage) {
        e.preventDefault();
        setFocusMode((v) => !v);
        return;
      }
      if (
        shouldExitFocusModeOnEscape(e, {
          focusMode,
          hasOpenOverlay:
            quickSwitcherOpen ||
            commandPaletteOpen ||
            importUrlOpen ||
            mathPopup.open ||
            Boolean(disambigState) ||
            tablePickerOpen ||
            Boolean(document.querySelector(".cm-panel.cm-search")),
        })
      ) {
        e.preventDefault();
        setFocusMode(false);
        return;
      }
      if (mod && !e.shiftKey && e.key === "\\") {
        e.preventDefault();
        setTabViewMode(activeTab.id, activeTab.viewMode === "split" ? "editor" : "split");
        return;
      }
      if (mod && e.shiftKey && e.key.toLowerCase() === "v") {
        e.preventDefault();
        setTabViewMode(activeTab.id, activeTab.viewMode === "preview" ? "editor" : "preview");
        return;
      }
      if (e.altKey && !mod && e.key.toLowerCase() === "t") {
        e.preventDefault();
        setTablePickerOpen((v) => !v);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    activeTab,
    focusMode,
    quickSwitcherOpen,
    commandPaletteOpen,
    importUrlOpen,
    mathPopup.open,
    disambigState,
    tablePickerOpen,
    createStandaloneDoc,
    setTabViewMode,
  ]);

  const stats = useMemo(() => {
    if (!activeTab || activeTab.isImage) return null;
    const text = activeTab.content.trim();
    const words = text ? text.split(/\s+/).length : 0;
    const chars = activeTab.content.length;
    const minutes = Math.max(1, Math.ceil(words / 220));
    return { words, chars, minutes };
  }, [activeTab]);

  const openMathPopupAtCursor = () => {
    const existing = editorRef.current?.openMathAtCursor() ?? null;
    if (existing) {
      setMathPopup({
        open: true,
        initialLatex: existing.latex,
        displayMode: existing.displayMode,
        replaceRange: { from: existing.from, to: existing.to },
      });
    } else {
      setMathPopup({
        open: true,
        initialLatex: "",
        displayMode: true,
        replaceRange: null,
      });
    }
  };

  const startSplitResize = (e: React.MouseEvent<HTMLDivElement>) => {
    const container = e.currentTarget.parentElement;
    if (!container) return;
    const rect = container.getBoundingClientRect();
    let latestRatio = splitRatio;
    const onMove = (ev: MouseEvent) => {
      const pct = ((ev.clientX - rect.left) / rect.width) * 100;
      latestRatio = clampSplitRatio(pct);
      setSplitRatio(latestRatio);
    };
    const onUp = () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
      void setSetting("editor.splitRatio", String(latestRatio));
    };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  };

  const handleOpenMarkdownLink = (rawHref: string) => {
    const href = rawHref.trim();
    if (!href) return;
    if (/^(https?:|mailto:|tel:)/i.test(href)) {
      window.open(href, "_blank", "noopener,noreferrer");
      return;
    }
    if (href.startsWith("#")) return;
    if (!activeTab) return;

    const cleanHref = decodeURIComponent(href.split("#")[0].split("?")[0]).replace(/\\/g, "/");
    if (!cleanHref) return;

    const store = useMarkdownStore.getState();
    if (activeTab.sourceKind === "repo" && activeTab.repoId) {
      const currentRel = activeTab.relPath ?? "";
      const baseParts = currentRel.includes("/")
        ? currentRel.slice(0, currentRel.lastIndexOf("/")).split("/").filter(Boolean)
        : [];
      // Nếu người dùng viết nhầm `.README.md` thay vì `./README.md` nhưng file là `README.md`, xử lý chuẩn đường dẫn tương đối trước
      const relParts = cleanHref.startsWith("/")
        ? cleanHref.slice(1).split("/")
        : [...baseParts, ...cleanHref.split("/")];
      const stack: string[] = [];
      for (const part of relParts) {
        if (!part || part === ".") continue;
        if (part === "..") {
          stack.pop();
        } else {
          stack.push(part);
        }
      }
      const resolved = stack.join("/");
      if (resolved) {
        void store.openRepoFile(activeTab.repoId, resolved);
      }
      return;
    }

    // Standalone doc: khớp theo tên file hoặc tiêu đề tài liệu
    const fileName = cleanHref.split("/").pop() ?? cleanHref;
    const stem = fileName.replace(/\.(md|mdx|txt)$/i, "").toLowerCase();
    const matched = store.documents.find(
      (d) =>
        d.filePath.replace(/\\/g, "/").toLowerCase().endsWith(`/${fileName.toLowerCase()}`) ||
        d.title.toLowerCase() === stem ||
        d.title.toLowerCase() === fileName.toLowerCase(),
    );
    if (matched) {
      void store.openStandaloneDoc(matched.id);
    } else {
      useMarkdownStore.setState({
        error: `Không tìm thấy tài liệu liên kết: ${cleanHref}`,
      });
    }
  };

  const openIndexedNote = (note: MdIndexedNote, heading?: string | null) => {
    const store = useMarkdownStore.getState();
    let jumpLine: number | null = null;
    if (heading) {
      const needle = normalizeForSearch(heading.trim());
      const found = note.headings.find((h) => normalizeForSearch(h.text) === needle);
      if (found) jumpLine = found.lineNumber;
    }
    if (note.sourceKind === "standalone" && note.docId) {
      void store.openStandaloneDoc(note.docId, jumpLine);
    } else if (note.sourceKind === "repo" && note.repoId && note.relPath) {
      void store.openRepoFile(note.repoId, note.relPath, jumpLine);
    }
  };

  const createNoteFromName = async (rawTarget: string) => {
    const store = useMarkdownStore.getState();
    if (activeTab?.sourceKind === "repo" && activeTab.repoId) {
      const cleaned = sanitizeNewNoteTarget(rawTarget, true);
      if (!cleaned) return;
      const curRel = activeTab.relPath ?? "";
      const baseDir = curRel.includes("/") ? curRel.slice(0, curRel.lastIndexOf("/")) : "";
      const relPath =
        cleaned.relFileName.includes("/") || !baseDir
          ? cleaned.relFileName
          : `${baseDir}/${cleaned.relFileName}`;
      await store.createRepoFile(activeTab.repoId, relPath);
      return;
    }
    const cleaned = sanitizeNewNoteTarget(rawTarget, false);
    if (!cleaned) return;
    const activeDoc =
      activeTab?.sourceKind === "standalone" && activeTab.docId
        ? store.documents.find((d) => d.id === activeTab.docId)
        : null;
    await store.createStandaloneDoc(cleaned.title, activeDoc?.folderId ?? null);
  };

  const handleOpenWikilink = (target: string, heading: string | null) => {
    const store = useMarkdownStore.getState();
    const curKey = activeTab ? noteKeyForTab(activeTab) : null;
    const sourceNote = curKey ? store.knowledgeNotesByKey[curKey] ?? null : null;
    const res = resolveWikilink(
      target,
      sourceNote,
      store.knowledgeNotesByKey,
      store.knowledgeKeysByNeedle,
    );

    if (res.status === "resolved") {
      openIndexedNote(res.note, heading);
      return;
    }
    if (res.status === "ambiguous") {
      setDisambigState({ target, heading, candidates: res.candidates });
      return;
    }

    if (window.confirm(`Chưa có ghi chú "${target}". Tạo ghi chú mới với tên này?`)) {
      void createNoteFromName(target);
    }
  };

  const handleOpenBacklink = (hit: MdBacklinkHit) => {
    const store = useMarkdownStore.getState();
    if (hit.sourceKind === "standalone" && hit.docId) {
      void store.openStandaloneDoc(hit.docId, hit.lineNumber);
    } else if (hit.sourceKind === "repo" && hit.repoId && hit.relPath) {
      void store.openRepoFile(hit.repoId, hit.relPath, hit.lineNumber);
    }
  };

  const handleHoverWikilink = (info: WikilinkHoverInfo | null) => {
    if (hoverShowTimerRef.current) {
      clearTimeout(hoverShowTimerRef.current);
      hoverShowTimerRef.current = null;
    }
    if (!info) {
      if (hoverHideTimerRef.current) clearTimeout(hoverHideTimerRef.current);
      hoverHideTimerRef.current = setTimeout(() => {
        setHoverPreview(null);
      }, 180);
      return;
    }
    if (!info.ctrlKey && !plainHoverEnabled) return;
    if (hoverHideTimerRef.current) {
      clearTimeout(hoverHideTimerRef.current);
      hoverHideTimerRef.current = null;
    }

    const delay = info.ctrlKey ? 200 : 500;
    hoverShowTimerRef.current = setTimeout(() => {
      const store = useMarkdownStore.getState();
      const curKey = activeTab ? noteKeyForTab(activeTab) : null;
      const sourceNote = curKey ? store.knowledgeNotesByKey[curKey] ?? null : null;
      const res = resolveWikilink(
        info.target,
        sourceNote,
        store.knowledgeNotesByKey,
        store.knowledgeKeysByNeedle,
      );
      if (res.status === "resolved") {
        setHoverPreview({
          note: res.note,
          heading: info.heading,
          rect: info.rect,
        });
      }
    }, delay);
  };

  const handleApplyFrontmatterPatch = (patch: TextRangePatch) => {
    if (!activeTab || activeTab.isImage) return;
    // Ưu tiên dispatch trực tiếp 1 transaction lên CodeMirror để giữ Undo history & vị trí con trỏ
    const appliedInCm = editorRef.current?.replaceRange(patch.from, patch.to, patch.insert);
    if (!appliedInCm) {
      const nextContent = applyTextRangePatch(activeTab.content, patch);
      updateTabContent(activeTab.id, nextContent);
      patchTabKnowledgeInRam(activeTab.id, nextContent);
    }
  };

  const paletteCommands = useMemo<MarkdownPaletteCommand[]>(() => {
    const store = useMarkdownStore.getState();
    const list: MarkdownPaletteCommand[] = [
      {
        id: "quick-switcher",
        category: "Điều hướng",
        label: "Mở nhanh ghi chú (Quick Switcher)",
        shortcut: "Ctrl+O",
        run: () => setQuickSwitcherOpen(true),
      },
      {
        id: "new-doc",
        category: "Tài liệu",
        label: "Tạo tài liệu Markdown mới",
        shortcut: "Ctrl+N",
        run: () => void createStandaloneDoc(),
      },
      {
        id: "import-from-url",
        category: "Tài liệu",
        label: "Nhập Markdown từ URL...",
        run: () => setImportUrlOpen(true),
      },
      {
        id: "toggle-git",
        category: "Sidebar",
        label: "Mở / Đóng bảng Source Control (Git)",
        shortcut: "Ctrl+Shift+G",
        run: () => {
          if (sidebarOpen && activeSidePanel === "git") toggleSidebar();
          else setSidebarTab("git");
        },
      },
      {
        id: "toggle-search",
        category: "Sidebar",
        label: "Tìm kiếm toàn văn (Vault & Repo)",
        shortcut: "Ctrl+Shift+F",
        run: () => {
          if (sidebarOpen && activeSidePanel === "search") toggleSidebar();
          else setSidebarTab("search");
        },
      },
      {
        id: "toggle-tags",
        category: "Sidebar",
        label: "Mở / Đóng bảng Thẻ (#tag)",
        run: () => {
          if (sidebarOpen && activeSidePanel === "tags") toggleSidebar();
          else setSidebarTab("tags");
        },
      },
      {
        id: "open-snippets",
        category: "Cài đặt",
        label: "Cài đặt viết tắt (Text Expansion / Snippets)",
        run: () => store.setSnippetModalOpen(true),
      },
      {
        id: "rescan-index",
        category: "Tri thức",
        label: "Quét lại chỉ mục Wikilinks & #tag",
        run: () => void store.refreshKnowledgeIndex({ full: true }),
      },
    ];

    if (activeTab && !activeTab.isImage) {
      list.push(
        {
          id: "save-tab",
          category: "Tài liệu",
          label: "Lưu tài liệu hiện tại",
          shortcut: "Ctrl+S",
          run: () => {
            editorRef.current?.flushContent();
            void saveTab(activeTab.id);
          },
        },
        {
          id: "export-md",
          category: "Xuất & In",
          label: "Xuất tài liệu ra Markdown (.md)",
          run: () => void handleExportMd(),
        },
        {
          id: "export-html",
          category: "Xuất & In",
          label: "Xuất tài liệu ra HTML (.html)",
          run: () => void handleExportHtml(),
        },
        {
          id: "print-pdf",
          category: "Xuất & In",
          label: "In / Lưu tài liệu ra PDF",
          run: () => void handlePrintPdf(),
        },
        {
          id: "copy-html",
          category: "Xuất & In",
          label: "Sao chép HTML đã kết xuất",
          run: () => void handleCopyHtml(),
        },
        {
          id: "view-split",
          category: "Hiển thị",
          label: "Chế độ Song song (Soạn thảo + Xem trước)",
          shortcut: "Ctrl+\\",
          run: () => setTabViewMode(activeTab.id, "split"),
        },
        {
          id: "view-editor",
          category: "Hiển thị",
          label: "Chế độ Chỉ soạn thảo",
          run: () => setTabViewMode(activeTab.id, "editor"),
        },
        {
          id: "view-preview",
          category: "Hiển thị",
          label: "Chế độ Chỉ xem trước",
          shortcut: "Ctrl+Shift+V",
          run: () => setTabViewMode(activeTab.id, "preview"),
        },
        {
          id: "toggle-outline",
          category: "Panel phải",
          label: "Mở Mục lục tài liệu (Outline)",
          run: () => {
            if (outlineOpen && rightPanelTab === "outline") toggleOutline();
            else setRightPanelTab("outline");
          },
        },
        {
          id: "toggle-links",
          category: "Panel phải",
          label: "Mở Backlinks & Outgoing Links",
          run: () => {
            if (outlineOpen && rightPanelTab === "links") toggleOutline();
            else setRightPanelTab("links");
          },
        },
        {
          id: "find-in-file",
          category: "Soạn thảo",
          label: "Tìm & Thay thế trong file",
          shortcut: "Ctrl+F",
          run: () => {
            if (activeTab.viewMode === "preview") {
              setTabViewMode(activeTab.id, "split");
              setTimeout(() => editorRef.current?.openSearch(), 50);
            } else {
              editorRef.current?.openSearch();
            }
          },
        },
        {
          id: "insert-math",
          category: "Soạn thảo",
          label: "Mở trình soạn công thức (MathType)",
          shortcut: "Ctrl+M",
          run: () => openMathPopupAtCursor(),
        },
        {
          id: "insert-table",
          category: "Soạn thảo",
          label: "Chèn bảng Markdown",
          shortcut: "Alt+T",
          run: () => setTablePickerOpen(true),
        },
        {
          id: "insert-mermaid",
          category: "Soạn thảo",
          label: "Chèn sơ đồ Mermaid (Flowchart mẫu)",
          run: () => handleInsertMermaid(MERMAID_TEMPLATES[0].code),
        },
        {
          id: "browser-preview",
          category: "Hiển thị",
          label: activeBrowserSession
            ? "Dừng Xem trước trên trình duyệt ngoài"
            : "Mở Xem trước trên trình duyệt ngoài",
          shortcut: "Ctrl+Shift+B",
          run: () => void toggleBrowserPreview(),
        },
        {
          id: "fold-all",
          category: "Soạn thảo",
          label: "Gập tất cả tiêu đề & khối (Fold All)",
          run: () => editorRef.current?.foldAll(),
        },
        {
          id: "unfold-all",
          category: "Soạn thảo",
          label: "Mở tất cả tiêu đề & khối (Unfold All)",
          run: () => editorRef.current?.unfoldAll(),
        },
        {
          id: "toggle-properties",
          category: "Thuộc tính",
          label: "Hiển thị / Thêm thuộc tính tài liệu (Properties)",
          run: () => setPropertiesForceOpen((v) => !v),
        },
        {
          id: "toggle-word-wrap",
          category: "Hiển thị",
          label: wordWrap
            ? "Tắt ngắt dòng tự động (Word Wrap)"
            : "Bật ngắt dòng tự động (Word Wrap)",
          shortcut: "Alt+Z",
          run: () => toggleWordWrap(),
        },
        {
          id: "toggle-line-numbers",
          category: "Hiển thị",
          label: showLineNumbers ? "Ẩn số dòng (Line Numbers)" : "Hiện số dòng (Line Numbers)",
          run: () => toggleLineNumbers(),
        },
        {
          id: "toggle-focus-mode",
          category: "Hiển thị",
          label: focusMode
            ? "Thoát chế độ tập trung (Focus Mode)"
            : "Bật chế độ tập trung (Focus Mode)",
          shortcut: "Ctrl+Shift+Enter",
          run: () => setFocusMode((v) => !v),
        },
        {
          id: "toggle-plain-hover",
          category: "Cài đặt",
          label: plainHoverEnabled
            ? "Hover Preview: Chuyển sang chỉ hiện khi giữ Ctrl"
            : "Hover Preview: Bật xem trước khi rê chuột thường (500ms)",
          run: () =>
            void setSetting("editor.hoverPreviewPlain", plainHoverEnabled ? "false" : "true"),
        },
      );
    }

    return list;
  }, [
    activeTab,
    activeBrowserSession,
    sidebarOpen,
    activeSidePanel,
    outlineOpen,
    rightPanelTab,
    plainHoverEnabled,
    wordWrap,
    showLineNumbers,
    focusMode,
    createStandaloneDoc,
    setSidebarTab,
    toggleSidebar,
    toggleOutline,
    setRightPanelTab,
    saveTab,
    setTabViewMode,
    setSetting,
  ]);

  return (
    <div className="relative -m-6 flex h-[calc(100%+3rem)] w-[calc(100%+3rem)] overflow-hidden bg-background text-foreground">
      {osDragging && (
        <div className="pointer-events-none absolute inset-0 z-50 flex items-center justify-center bg-primary/10 backdrop-blur-[1px]">
          <div className="flex flex-col items-center gap-2 rounded-xl border-2 border-dashed border-primary bg-background/95 px-8 py-6 shadow-xl">
            <Upload className="h-8 w-8 text-primary" />
            <p className="text-sm font-semibold">Thả tệp Markdown (.md) để nhập vào Kho tài liệu</p>
          </div>
        </div>
      )}
      {/* Sidebar trái (tuỳ chọn): chỉ dành cho Source Control (Git) & Tìm kiếm trong Repo */}
      {sidebarOpen && !focusMode && (
        <aside className="flex w-72 shrink-0 flex-col border-r bg-card/60">
          <div className="flex items-center justify-between border-b px-2 py-1.5">
            <div className="flex items-center gap-1">
              <Button
                variant={activeSidePanel === "git" ? "secondary" : "ghost"}
                size="sm"
                className="h-7 gap-1.5 px-2 text-xs"
                onClick={() => setSidebarTab("git")}
                title="Source Control (Ctrl+Shift+G)"
              >
                <GitBranch className="h-3.5 w-3.5" />
                Git
              </Button>
              <Button
                variant={activeSidePanel === "search" ? "secondary" : "ghost"}
                size="sm"
                className="h-7 gap-1.5 px-2 text-xs"
                onClick={() => setSidebarTab("search")}
                title="Tìm trong Repo (Ctrl+Shift+F)"
              >
                <Search className="h-3.5 w-3.5" />
                Tìm
              </Button>
              <Button
                variant={activeSidePanel === "tags" ? "secondary" : "ghost"}
                size="sm"
                className="h-7 gap-1.5 px-2 text-xs"
                onClick={() => setSidebarTab("tags")}
                title="Danh sách thẻ (#tag)"
              >
                <Hash className="h-3.5 w-3.5" />
                Thẻ
              </Button>
            </div>
            <Button
              variant="ghost"
              size="icon"
              className="h-7 w-7"
              onClick={toggleSidebar}
              title="Ẩn thanh bên"
            >
              <PanelLeftClose className="h-3.5 w-3.5" />
            </Button>
          </div>

          <div className="flex-1 overflow-y-auto">
            {activeSidePanel === "git" ? (
              <GitPanel />
            ) : activeSidePanel === "search" ? (
              <RepoSearchPanel />
            ) : (
              <TagPane />
            )}
          </div>
        </aside>
      )}

      {/* Vùng làm việc chính: TabBar + (Thư viện hoặc Editor/Preview) + StatusBar */}
      <section className="flex min-w-0 flex-1 flex-col">
        {!focusMode && (
          <div className="flex items-center border-b bg-muted/20">
            <div className="min-w-0 flex-1">
              <MarkdownTabBar />
            </div>
            <div className="flex shrink-0 items-center border-l">
              <Button
                variant="ghost"
                size="icon"
                className="h-9 w-9 rounded-none"
                onClick={() => setQuickSwitcherOpen(true)}
                title="Mở nhanh ghi chú (Ctrl+O)"
              >
                <FileSearch className="h-4 w-4" />
              </Button>
              <Button
                variant="ghost"
                size="icon"
                className="h-9 w-9 rounded-none border-l"
                onClick={() => setCommandPaletteOpen(true)}
                title="Bảng lệnh (Ctrl+P)"
              >
                <Command className="h-4 w-4" />
              </Button>
              <Button
                variant={sidebarOpen && activeSidePanel === "git" ? "secondary" : "ghost"}
                size="icon"
                className="h-9 w-9 rounded-none border-l"
                onClick={() => {
                  if (sidebarOpen && activeSidePanel === "git") toggleSidebar();
                  else setSidebarTab("git");
                }}
                title="Source Control / Git (Ctrl+Shift+G)"
              >
                <GitBranch className="h-4 w-4" />
              </Button>
              <Button
                variant={sidebarOpen && activeSidePanel === "search" ? "secondary" : "ghost"}
                size="icon"
                className="h-9 w-9 rounded-none border-l"
                onClick={() => {
                  if (sidebarOpen && activeSidePanel === "search") toggleSidebar();
                  else setSidebarTab("search");
                }}
                title="Tìm trong Dự án (Ctrl+Shift+F)"
              >
                <Search className="h-4 w-4" />
              </Button>
              <Button
                variant={sidebarOpen && activeSidePanel === "tags" ? "secondary" : "ghost"}
                size="icon"
                className="h-9 w-9 rounded-none border-l"
                onClick={() => {
                  if (sidebarOpen && activeSidePanel === "tags") toggleSidebar();
                  else setSidebarTab("tags");
                }}
                title="Danh sách thẻ (#tag)"
              >
                <Hash className="h-4 w-4" />
              </Button>
              {activeTab && !activeTab.isImage && (
                <>
                  <Button
                    variant={outlineOpen && rightPanelTab === "outline" ? "secondary" : "ghost"}
                    size="icon"
                    className="h-9 w-9 rounded-none border-l"
                    onClick={() => {
                      if (outlineOpen && rightPanelTab === "outline") toggleOutline();
                      else setRightPanelTab("outline");
                    }}
                    title="Mục lục tài liệu (Outline)"
                  >
                    <ListTree className="h-4 w-4" />
                  </Button>
                  <Button
                    variant={outlineOpen && rightPanelTab === "links" ? "secondary" : "ghost"}
                    size="icon"
                    className="h-9 w-9 rounded-none border-l"
                    onClick={() => {
                      if (outlineOpen && rightPanelTab === "links") toggleOutline();
                      else setRightPanelTab("links");
                    }}
                    title="Liên kết ngược & Liên kết đi (Backlinks)"
                  >
                    <Link2 className="h-4 w-4" />
                  </Button>
                </>
              )}
            </div>
          </div>
        )}

        {error && (
          <div className="flex items-center justify-between border-b border-destructive/40 bg-destructive/10 px-3 py-1.5 text-xs text-destructive">
            <span>{error}</span>
            <button type="button" className="underline" onClick={clearError}>
              Đóng
            </button>
          </div>
        )}

        {actionNotice && (
          <div className="flex items-center justify-between border-b border-primary/30 bg-primary/10 px-3 py-1.5 text-xs text-primary">
            <span>{actionNotice}</span>
            <button type="button" className="underline" onClick={() => setActionNotice(null)}>
              Đóng
            </button>
          </div>
        )}

        {activeTab?.hasConflict && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-amber-500/40 bg-amber-500/10 px-3 py-1.5 text-xs text-amber-700 dark:text-amber-300">
            <span className="inline-flex items-center gap-1.5">
              <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
              File trên đĩa đã thay đổi từ bên ngoài (Auto-save đang tạm dừng).
            </span>
            <div className="flex items-center gap-1.5">
              <Button
                size="sm"
                variant="outline"
                className="h-6 px-2 text-[11px]"
                onClick={() => void reloadTabFromDisk(activeTab.id)}
              >
                Tải lại từ đĩa
              </Button>
              <Button
                size="sm"
                variant="outline"
                className="h-6 px-2 text-[11px]"
                onClick={() => void saveTab(activeTab.id, true)}
              >
                Giữ bản đang soạn (Ghi đè)
              </Button>
              <Button
                size="sm"
                variant="ghost"
                className="h-6 px-2 text-[11px]"
                onClick={() => dismissTabConflict(activeTab.id)}
              >
                Bỏ qua
              </Button>
            </div>
          </div>
        )}

        {activeDiff ? (
          <GitDiffView diff={activeDiff} onClose={closeGitDiff} />
        ) : activeTab ? (
          <>
            {!activeTab.isImage && !focusMode && (
              <>
                <EditorToolbar
                  tab={activeTab}
                  tablePickerOpen={tablePickerOpen}
                  browserPreviewActive={Boolean(activeBrowserSession)}
                  splitRatio={splitRatio}
                  wordWrap={wordWrap}
                  showLineNumbers={showLineNumbers}
                  focusMode={focusMode}
                  canUndo={historyState.canUndo}
                  canRedo={historyState.canRedo}
                  onSetTablePickerOpen={setTablePickerOpen}
                  onAction={(action) => editorRef.current?.runAction(action)}
                  onUndo={() => {
                    editorRef.current?.undo();
                  }}
                  onRedo={() => {
                    editorRef.current?.redo();
                  }}
                  onInsertMermaid={handleInsertMermaid}
                  onInsertImageFile={(file) => void handleInsertImageFile(file)}
                  onApplyColor={(mode, color) => editorRef.current?.applyColor(mode, color)}
                  onInsertTable={(rows, cols) => editorRef.current?.insertTable(rows, cols)}
                  onOpenMathPopup={openMathPopupAtCursor}
                  onOpenSearch={() => {
                    if (activeTab.viewMode === "preview") {
                      setTabViewMode(activeTab.id, "split");
                      setTimeout(() => editorRef.current?.openSearch(), 50);
                    } else {
                      editorRef.current?.openSearch();
                    }
                  }}
                  onToggleBrowserPreview={() => void toggleBrowserPreview()}
                  onSelectSplitRatio={handleSelectSplitRatio}
                  onToggleWordWrap={toggleWordWrap}
                  onToggleLineNumbers={toggleLineNumbers}
                  onToggleFocusMode={() => setFocusMode((v) => !v)}
                  onExportMd={() => void handleExportMd()}
                  onExportHtml={() => void handleExportHtml()}
                  onPrintPdf={() => void handlePrintPdf()}
                  onCopyHtml={() => void handleCopyHtml()}
                  onOpenImportUrl={() => setImportUrlOpen(true)}
                  onSave={() => {
                    editorRef.current?.flushContent();
                    void saveTab(activeTab.id);
                  }}
                />
                <TableToolbar
                  visible={cursorInTable && activeTab.viewMode !== "preview"}
                  onAction={(action) => editorRef.current?.runTableAction(action)}
                />
                <PropertiesBar
                  content={activeTab.content}
                  forceOpen={propertiesForceOpen}
                  onApplyPatch={handleApplyFrontmatterPatch}
                />
              </>
            )}

            <div className="relative flex min-h-0 flex-1 overflow-hidden">
              {focusMode && !activeTab.isImage && (
                <div className="absolute right-3 top-3 z-30 flex items-center gap-1 rounded-lg border bg-popover/90 px-1.5 py-1 text-xs shadow-md backdrop-blur-sm opacity-65 transition-opacity hover:opacity-100">
                  {activeTab.isDirty && (
                    <button
                      type="button"
                      onClick={() => {
                        editorRef.current?.flushContent();
                        void saveTab(activeTab.id);
                      }}
                      className="inline-flex h-6 items-center gap-1 rounded px-1.5 text-[11px] text-amber-600 hover:bg-accent dark:text-amber-400"
                      title="Chưa lưu — bấm để lưu (Ctrl+S)"
                    >
                      <span className="h-2 w-2 rounded-full bg-amber-500" />
                    </button>
                  )}
                  <Button
                    variant={activeTab.viewMode === "editor" ? "secondary" : "ghost"}
                    size="icon"
                    className="h-6 w-6"
                    title="Chỉ soạn thảo"
                    onClick={() => setTabViewMode(activeTab.id, "editor")}
                  >
                    <PenLine className="h-3.5 w-3.5" />
                  </Button>
                  <Button
                    variant={activeTab.viewMode === "split" ? "secondary" : "ghost"}
                    size="icon"
                    className="h-6 w-6"
                    title="Song song (Ctrl+\)"
                    onClick={() => setTabViewMode(activeTab.id, "split")}
                  >
                    <Columns2 className="h-3.5 w-3.5" />
                  </Button>
                  <Button
                    variant={activeTab.viewMode === "preview" ? "secondary" : "ghost"}
                    size="icon"
                    className="h-6 w-6"
                    title="Chỉ xem trước (Ctrl+Shift+V)"
                    onClick={() => setTabViewMode(activeTab.id, "preview")}
                  >
                    <Eye className="h-3.5 w-3.5" />
                  </Button>
                  <div className="mx-0.5 h-3.5 w-px bg-border" />
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-6 gap-1 px-2 text-[11px]"
                    title="Thoát chế độ tập trung (Esc)"
                    onClick={() => setFocusMode(false)}
                  >
                    <Minimize2 className="h-3 w-3" />
                    <span>Thoát</span>
                  </Button>
                </div>
              )}

              {activeTab.isImage ? (
                <ImageViewer tab={activeTab} />
              ) : (
                <>
                  {(activeTab.viewMode === "editor" || activeTab.viewMode === "split") && (
                    <div
                      style={
                        activeTab.viewMode === "split"
                          ? { width: `${splitRatio}%` }
                          : { flex: 1 }
                      }
                      className="min-w-0 shrink-0 overflow-hidden"
                    >
                      <CodeMirrorEditor
                        ref={editorRef}
                        tab={activeTab}
                        onDirtyChange={() => markTabDirty(activeTab.id)}
                        onContentChange={(next, editLine) => {
                          updateTabContent(activeTab.id, next);
                          setEditTarget((prev) => ({
                            line: editLine,
                            seq: (prev?.seq ?? 0) + 1,
                          }));
                          if (activeTab.autosave && !activeTab.hasConflict) {
                            autosaveRef.current.schedule();
                          }
                        }}
                        onCursorChange={(line, col, inTable) => {
                          setCursorPos((prev) =>
                            prev.line === line && prev.col === col ? prev : { line, col },
                          );
                          setCursorInTable((prev) => (prev === inTable ? prev : inTable));
                        }}
                        onHistoryChange={(canUndo, canRedo) => {
                          setHistoryState((prev) =>
                            prev.canUndo === canUndo && prev.canRedo === canRedo
                              ? prev
                              : { canUndo, canRedo },
                          );
                        }}
                        onSaveShortcut={() => {
                          editorRef.current?.flushContent();
                          void saveTab(activeTab.id);
                        }}
                        onOpenMathPopup={openMathPopupAtCursor}
                        onOpenTablePicker={() => setTablePickerOpen(true)}
                        onOpenLink={handleOpenMarkdownLink}
                        onOpenWikilink={handleOpenWikilink}
                        onHoverWikilink={handleHoverWikilink}
                        onToggleWordWrap={toggleWordWrap}
                      />
                    </div>
                  )}

                  {activeTab.viewMode === "split" && (
                    <div
                      onMouseDown={startSplitResize}
                      className="group relative flex w-1.5 shrink-0 cursor-col-resize items-center justify-center bg-border/60 transition-colors hover:bg-primary/25"
                      title="Kéo để thay đổi tỉ lệ Soạn thảo / Xem trước"
                    >
                      <div className="h-8 w-0.5 rounded-full bg-muted-foreground/40 transition-colors group-hover:bg-primary" />
                    </div>
                  )}

                  {(activeTab.viewMode === "preview" || activeTab.viewMode === "split") && (
                    <div className="min-w-0 flex-1 overflow-hidden">
                      <MarkdownPreviewPane
                        tab={activeTab}
                        followEdit={syncScroll}
                        editTarget={editTarget}
                        onToggleTaskLine={(line, checked) => {
                          if (editorRef.current) {
                            editorRef.current.toggleTaskAtLine(line, checked);
                            return;
                          }
                          const lines = activeTab.content.split("\n");
                          const idx = line - 1;
                          if (idx < 0 || idx >= lines.length) return;
                          const updated = lines[idx].replace(
                            /^(\s*[-*+]\s+\[)([ xX])(\])/,
                            `$1${checked ? "x" : " "}$3`,
                          );
                          if (updated !== lines[idx]) {
                            lines[idx] = updated;
                            updateTabContent(activeTab.id, lines.join("\n"));
                          }
                        }}
                        onOpenLink={handleOpenMarkdownLink}
                        onOpenWikilink={handleOpenWikilink}
                        onHoverWikilink={handleHoverWikilink}
                        onEditAtLine={(line, selectedText) => {
                          if (activeTab.viewMode === "preview") {
                            setTabViewMode(activeTab.id, "split");
                            setTimeout(
                              () => editorRef.current?.jumpToLine(line, selectedText),
                              40,
                            );
                          } else {
                            editorRef.current?.jumpToLine(line, selectedText);
                          }
                        }}
                        onSearchInEditor={(query) => {
                          if (activeTab.viewMode === "preview") {
                            setTabViewMode(activeTab.id, "split");
                            setTimeout(
                              () => editorRef.current?.openSearch(query),
                              40,
                            );
                          } else {
                            editorRef.current?.openSearch(query);
                          }
                        }}
                      />
                    </div>
                  )}
                </>
              )}

              {outlineOpen && !focusMode && !activeTab.isImage && (
                <aside className="flex w-64 shrink-0 flex-col border-l bg-card/40">
                  <div className="flex items-center gap-1 border-b px-2 py-1.5">
                    <Button
                      variant={rightPanelTab === "outline" ? "secondary" : "ghost"}
                      size="sm"
                      className="h-7 flex-1 gap-1 px-2 text-xs"
                      onClick={() => setRightPanelTab("outline")}
                    >
                      <ListTree className="h-3.5 w-3.5" />
                      Mục lục
                    </Button>
                    <Button
                      variant={rightPanelTab === "links" ? "secondary" : "ghost"}
                      size="sm"
                      className="h-7 flex-1 gap-1 px-2 text-xs"
                      onClick={() => setRightPanelTab("links")}
                    >
                      <Link2 className="h-3.5 w-3.5" />
                      Liên kết
                    </Button>
                  </div>
                  <div className="min-h-0 flex-1 overflow-hidden">
                    {rightPanelTab === "outline" ? (
                      <OutlinePanel
                        content={activeTab.content}
                        onJumpToLine={(line) => {
                          if (activeTab.viewMode === "preview") {
                            setEditTarget({ line, seq: Date.now() });
                          } else {
                            editorRef.current?.jumpToLine(line);
                          }
                        }}
                      />
                    ) : (
                      <BacklinksPanel
                        tab={activeTab}
                        onOpenBacklink={handleOpenBacklink}
                        onOpenWikilink={handleOpenWikilink}
                      />
                    )}
                  </div>
                </aside>
              )}
            </div>
          </>
        ) : null}

        {/* Giữ MarkdownLibraryView luôn mounted để không mất vị trí dự án/thư mục và chuyển tab tức thì */}
        <div className={!activeDiff && !activeTab ? "flex min-h-0 flex-1 overflow-hidden" : "hidden"}>
          <MarkdownLibraryView />
        </div>

        {/* Thanh trạng thái đáy (Status Bar) */}
        {!focusMode && (
          <footer className="flex h-7 shrink-0 items-center justify-between border-t bg-muted/30 px-3 text-[11px] text-muted-foreground">
            <div className="flex items-center gap-3">
              {(() => {
                const statusRepoId =
                  activeTab?.sourceKind === "repo" ? activeTab.repoId : repos[0]?.id ?? null;
                const gitInfo = statusRepoId ? gitInfoByRepo[statusRepoId] : undefined;
                if (gitInfo?.isRepo) {
                  return (
                    <button
                      type="button"
                      onClick={() => setSidebarTab("git")}
                      className="inline-flex items-center gap-1.5 font-mono hover:text-foreground"
                      title="Mở Source Control (Ctrl+Shift+G)"
                    >
                      <GitBranch className="h-3 w-3 text-primary" />
                      <span>{gitInfo.branch ?? "HEAD"}</span>
                      <span>
                        ↑{gitInfo.ahead} ↓{gitInfo.behind}
                      </span>
                      {gitInfo.files.length > 0 && (
                        <span className="rounded bg-amber-500/20 px-1 text-[10px] text-amber-600 dark:text-amber-400">
                          {gitInfo.files.length}
                        </span>
                      )}
                    </button>
                  );
                }
                return (
                  <span className="inline-flex items-center gap-1">
                    <GitBranch className="h-3 w-3" />
                    {activeTab?.sourceKind === "repo" ? "Dự án & Git" : "Kho tài liệu"}
                  </span>
                );
              })()}
              {stats && (
                <span>
                  {stats.words} từ · {stats.chars} ký tự · ~{stats.minutes} phút đọc
                </span>
              )}
            </div>
            <div className="flex items-center gap-3">
              {activeDiff ? (
                <span>Đang xem Diff: {activeDiff.relPath}</span>
              ) : activeTab ? (
                <>
                  <span>
                    Ln {cursorPos.line}, Col {cursorPos.col}
                  </span>
                  <button
                    type="button"
                    onClick={() => void toggleTabAutosave(activeTab.id)}
                    className="inline-flex items-center gap-1 hover:text-foreground"
                    title="Bật/tắt Auto-save riêng cho file này"
                  >
                    <RefreshCw
                      className={`h-3 w-3 ${activeTab.autosave ? "text-emerald-500" : "opacity-50"}`}
                    />
                    {activeTab.autosave ? "Auto-save: Bật" : "Lưu thủ công (Ctrl+S)"}
                  </button>
                  <span className={activeTab.isDirty ? "text-amber-600 dark:text-amber-400" : ""}>
                    {activeTab.isDirty ? "Chưa lưu" : "Đã lưu"}
                  </span>
                </>
              ) : (
                <span>Sẵn sàng · Markdown P1</span>
              )}
            </div>
          </footer>
        )}
      </section>

      {/* Cửa sổ nổi nhập công thức toán kiểu MathType (mục 3.7.3) */}
      <MathEditorPopup
        open={mathPopup.open}
        initialLatex={mathPopup.initialLatex}
        initialDisplayMode={mathPopup.displayMode}
        isEditing={mathPopup.replaceRange !== null}
        onInsert={(latex, displayMode) =>
          editorRef.current?.insertMath(latex, displayMode, mathPopup.replaceRange)
        }
        onClose={() => setMathPopup((s) => ({ ...s, open: false }))}
      />

      {/* Nhập Markdown từ URL (có sanitize) */}
      <ImportUrlModal
        open={importUrlOpen}
        canInsertIntoActiveTab={Boolean(activeTab && !activeTab.isImage)}
        onClose={() => setImportUrlOpen(false)}
        onImported={handleImportedFromUrl}
      />

      {/* Hộp thoại Cài đặt viết tắt (mục 3.8) */}
      <SnippetSettings />

      {/* Quick Switcher (Ctrl+O) */}
      <QuickSwitcherModal
        open={quickSwitcherOpen}
        onClose={() => setQuickSwitcherOpen(false)}
        onSelectNote={(note) => openIndexedNote(note)}
        onCreateNote={(name) => void createNoteFromName(name)}
      />

      {/* Command Palette (Ctrl+P) */}
      <CommandPaletteModal
        open={commandPaletteOpen}
        commands={paletteCommands}
        onClose={() => setCommandPaletteOpen(false)}
      />

      {/* Chọn tài liệu khi wikilink trùng tên ngang khoảng cách */}
      <WikilinkDisambigModal
        target={disambigState?.target ?? ""}
        candidates={disambigState?.candidates ?? []}
        onSelect={(note) => {
          const heading = disambigState?.heading ?? null;
          setDisambigState(null);
          openIndexedNote(note, heading);
        }}
        onClose={() => setDisambigState(null)}
      />

      {/* Xem trước nhanh nội dung Wikilink khi rê chuột (Hover Page Preview) */}
      <HoverPreviewPopover
        preview={hoverPreview}
        onMouseEnter={() => {
          if (hoverHideTimerRef.current) {
            clearTimeout(hoverHideTimerRef.current);
            hoverHideTimerRef.current = null;
          }
        }}
        onMouseLeave={() => {
          if (hoverHideTimerRef.current) clearTimeout(hoverHideTimerRef.current);
          hoverHideTimerRef.current = setTimeout(() => setHoverPreview(null), 160);
        }}
        onOpenNote={(note, heading) => openIndexedNote(note, heading)}
        onClose={() => setHoverPreview(null)}
      />

      {/* Xác nhận & báo kết quả cập nhật Wikilinks sau khi Rename / Move */}
      <WikilinkRenameModal
        plan={pendingRenamePlan}
        onApply={applyPendingRenamePlan}
        onClose={dismissPendingRenamePlan}
      />
    </div>
  );
}
