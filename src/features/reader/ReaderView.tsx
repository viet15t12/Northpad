import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import "foliate-js/view.js";
import "./readerFonts.css";
import { Overlayer } from "foliate-js/overlayer.js";
import {
  ArrowLeft,
  Bookmark,
  ChevronLeft,
  ChevronRight,
  Copy,
  Highlighter,
  Keyboard,
  List,
  Maximize2,
  Minimize2,
  Redo2,
  Search,
  Type,
  Undo2,
} from "lucide-react";
import {
  annotationsToRestoreAfterSearch,
  SEARCH_ACTIVE_COLOR,
  SEARCH_ACTIVE_RGBA,
  SEARCH_ALL_RGBA,
  userAnnotations,
} from "@/features/reader/annotationSync";
import { AppearancePanel } from "@/features/reader/AppearancePanel";
import type {
  FoliateDrawAnnotationDetail,
  FoliateRelocateDetail,
  FoliateShowAnnotationDetail,
  FoliateTocItem,
  FoliateViewElement,
} from "@/features/reader/foliate";
import { HighlightsPanel, type ReaderPanelTab } from "@/features/reader/HighlightsPanel";
import { HighlightToolbar } from "@/features/reader/HighlightToolbar";
import { TranslatePopover } from "@/features/reader/TranslatePopover";
import {
  ImageLightbox,
  type LightboxImageItem,
} from "@/features/reader/ImageLightbox";
import { buildFontFaceCss } from "@/features/reader/readerFonts";
import {
  resolveEffectiveLayout,
  spineGradient,
  type EffectiveLayout,
} from "@/features/reader/readerLayout";
import { type ReaderPopoverId } from "@/features/reader/ReaderPopover";
import { ReaderScrubber } from "@/features/reader/ReaderScrubber";
import { buildReaderCss, READER_THEMES } from "@/features/reader/readerStyles";
import { buildChapterMarks, type ChapterMark } from "@/features/reader/scrubberModel";
import { SearchPopover, type SearchGroup } from "@/features/reader/SearchPopover";
import { ShortcutsModal } from "@/features/reader/ShortcutsModal";
import { TocPopover } from "@/features/reader/TocPopover";
import { api, isTauriRuntime, type Highlight, type HighlightStyle, type Note } from "@/lib/api";
import { useAppStore, type ReaderSettings } from "@/store/useAppStore";

interface ReaderViewProps {
  bookId: string;
}

interface ActiveSelectionPopover {
  x: number;
  y: number;
  cfiRange: string;
  quote: string;
  existingHighlight: Highlight | null;
}

function applyRendererSettings(
  view: FoliateViewElement,
  settings: ReaderSettings,
  effective: EffectiveLayout,
  fontFaceCss: string,
) {
  const renderer = view.renderer;
  if (!renderer) return;
  const isFullWidth = settings.maxWidth === 0;
  const viewWidth = view.getBoundingClientRect().width || window.innerWidth || 1200;

  renderer.setAttribute("flow", effective.flow);
  renderer.setAttribute("max-column-count", String(effective.columns));
  renderer.setAttribute("margin", `${settings.margin}px`);

  if (effective.flow === "paginated" && effective.columns === 2) {
    // In foliate-js, max-inline-size is the max width of ONE column and
    // column count = min(maxColumnCount, ceil(containerWidth / maxInlineSize)).
    // Use ~96% of the available pane width (split in 2) for full-width 2-page spread.
    const targetTotal = isFullWidth
      ? viewWidth * 0.96
      : Math.min(Math.max(settings.maxWidth, 1100), viewWidth * 0.96);
    const perColumn = Math.max(320, Math.floor(targetTotal / 2));
    renderer.setAttribute("gap", "3%");
    renderer.setAttribute("max-inline-size", `${perColumn}px`);
  } else {
    renderer.setAttribute("gap", isFullWidth ? "3%" : "4%");
    renderer.setAttribute("max-inline-size", isFullWidth ? "10000px" : `${settings.maxWidth}px`);
  }

  renderer.setStyles?.(buildReaderCss(settings, fontFaceCss));
}

function restorePositionSilent(view: FoliateViewElement, cfi: string | null) {
  if (!cfi || !view.renderer?.goTo) return;
  try {
    const target = view.resolveCFI(cfi);
    if (target != null) {
      void Promise.resolve(view.renderer.goTo(target)).catch(() => {});
    }
  } catch {
    // Ignore invalid/stale CFI during reflow
  }
}

function getScreenCoordsForRange(range: Range): { x: number; y: number } {
  const rect = range.getBoundingClientRect();
  const doc = range.startContainer.ownerDocument;
  const frameEl = doc?.defaultView?.frameElement;
  const frameRect = frameEl?.getBoundingClientRect();
  return {
    x: (frameRect?.left ?? 0) + rect.left + rect.width / 2,
    y: (frameRect?.top ?? 0) + rect.top,
  };
}

function formatRemainingTime(currentLoc: number, totalLoc: number): string | null {
  if (totalLoc <= 0 || currentLoc >= totalLoc) return null;
  // foliate-js SectionProgress uses ~1500 bytes/location (~1 min reading)
  const mins = Math.max(1, Math.round(totalLoc - currentLoc));
  if (mins < 60) return `~${mins} phút còn lại`;
  const hours = Math.floor(mins / 60);
  const rem = mins % 60;
  return rem > 0 ? `~${hours}g ${rem}p còn lại` : `~${hours} giờ còn lại`;
}

function getCaptionForElement(el: Element): { alt: string; caption: string } {
  const alt = el.getAttribute("alt")?.trim() ?? el.getAttribute("aria-label")?.trim() ?? "";
  const figCaption =
    el.closest("figure")?.querySelector("figcaption")?.textContent?.trim() ?? "";
  const title = el.getAttribute("title")?.trim() ?? "";
  return {
    alt,
    caption: figCaption || alt || title,
  };
}

function elementToLightboxItem(
  el: Element,
  frameRect: DOMRect | undefined,
): LightboxImageItem | null {
  const rect = el.getBoundingClientRect();
  if (rect.width < 48 && rect.height < 48) return null;

  const originRect = {
    left: (frameRect?.left ?? 0) + rect.left,
    top: (frameRect?.top ?? 0) + rect.top,
    width: rect.width,
    height: rect.height,
  };
  const { alt, caption } = getCaptionForElement(el);

  const tag = el.tagName.toLowerCase();
  if (tag === "img") {
    const img = el as HTMLImageElement;
    const src = img.currentSrc || img.src;
    if (!src) return null;
    return {
      src,
      alt,
      caption,
      originRect,
      naturalWidth: img.naturalWidth || rect.width,
      naturalHeight: img.naturalHeight || rect.height,
      isSvg: src.toLowerCase().includes(".svg") || src.startsWith("data:image/svg+xml"),
    };
  }

  if (tag === "image") {
    const href =
      el.getAttribute("href") ||
      el.getAttributeNS("http://www.w3.org/1999/xlink", "href");
    if (!href) return null;
    return {
      src: href,
      alt,
      caption,
      originRect,
      naturalWidth: rect.width * 2,
      naturalHeight: rect.height * 2,
      isSvg: href.toLowerCase().includes(".svg"),
    };
  }

  if (tag === "svg") {
    const cloned = el.cloneNode(true) as SVGSVGElement;
    if (!cloned.getAttribute("xmlns")) {
      cloned.setAttribute("xmlns", "http://www.w3.org/2000/svg");
    }
    const serialized = new XMLSerializer().serializeToString(cloned);
    const src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(serialized)}`;
    return {
      src,
      alt,
      caption,
      originRect,
      naturalWidth: rect.width * 2,
      naturalHeight: rect.height * 2,
      isSvg: true,
    };
  }

  return null;
}

function collectChapterImages(
  doc: Document,
  clickedEl: Element,
): { images: LightboxImageItem[]; initialIndex: number } | null {
  const frameRect = doc.defaultView?.frameElement?.getBoundingClientRect();
  const clickedItem = elementToLightboxItem(clickedEl, frameRect);
  if (!clickedItem) return null;

  const candidates = Array.from(doc.querySelectorAll("img, svg image, svg"));
  const images: LightboxImageItem[] = [];
  let initialIndex = 0;

  for (const cand of candidates) {
    // Skip <svg> wrapper if it contains an <image> child (avoid duplicates)
    if (cand.tagName.toLowerCase() === "svg" && cand.querySelector("image")) {
      continue;
    }
    const item = elementToLightboxItem(cand, frameRect);
    if (!item) continue;
    if (cand === clickedEl) {
      initialIndex = images.length;
    }
    images.push(item);
  }

  if (images.length === 0) {
    return { images: [clickedItem], initialIndex: 0 };
  }
  return { images, initialIndex };
}

export function ReaderView({ bookId }: ReaderViewProps) {
  const book = useAppStore((s) => s.books.find((b) => b.id === bookId) ?? null);
  const appTheme = useAppStore((s) => s.theme);
  const allHighlights = useAppStore((s) => s.highlights);
  const allNotes = useAppStore((s) => s.notes);
  const allTags = useAppStore((s) => s.tags);
  const colorLabels = useAppStore((s) => s.colorLabels);
  const readerSettings = useAppStore((s) => s.readerSettings);
  const updateReaderSettings = useAppStore((s) => s.updateReaderSettings);
  const closeBook = useAppStore((s) => s.closeBook);
  const consumePendingJumpCfi = useAppStore((s) => s.consumePendingJumpCfi);
  const updateBookProgressLocal = useAppStore((s) => s.updateBookProgressLocal);
  const createHighlight = useAppStore((s) => s.createHighlight);
  const updateHighlight = useAppStore((s) => s.updateHighlight);
  const deleteHighlight = useAppStore((s) => s.deleteHighlight);
  const createNote = useAppStore((s) => s.createNote);
  const updateNote = useAppStore((s) => s.updateNote);
  const deleteNote = useAppStore((s) => s.deleteNote);
  const setItemTags = useAppStore((s) => s.setItemTags);
  const exportNotes = useAppStore((s) => s.exportNotes);

  const bookHighlights = useMemo(
    () => allHighlights.filter((h) => h.bookId === bookId),
    [allHighlights, bookId],
  );
  const bookNotes = useMemo(
    () => allNotes.filter((n) => n.bookId === bookId),
    [allNotes, bookId],
  );
  const bookBookmarks = useMemo(
    () => bookNotes.filter((n) => n.type === "bookmark"),
    [bookNotes],
  );
  const allTagNames = useMemo(() => allTags.map((t) => t.name), [allTags]);

  const viewRef = useRef<FoliateViewElement | null>(null);
  const readingAreaRef = useRef<HTMLDivElement | null>(null);
  const saveTimerRef = useRef<number | null>(null);
  const latestLocationRef = useRef<{ cfi: string | null; fraction: number } | null>(null);
  const searchRunIdRef = useRef(0);
  const settingsRef = useRef(readerSettings);
  settingsRef.current = readerSettings;
  const prevSettingsRef = useRef(readerSettings);
  const bookHighlightsRef = useRef(bookHighlights);
  bookHighlightsRef.current = bookHighlights;
  const colorLabelsRef = useRef(colorLabels);
  colorLabelsRef.current = colorLabels;
  const chapterTitleRef = useRef("");

  const [toc, setToc] = useState<FoliateTocItem[]>([]);
  const [activeHref, setActiveHref] = useState<string | null>(null);
  const [chapterTitle, setChapterTitle] = useState<string>("");
  const [currentCfi, setCurrentCfi] = useState<string | null>(book?.lastCfi ?? null);
  const currentCfiRef = useRef<string | null>(currentCfi);
  currentCfiRef.current = currentCfi;
  const [effectiveLayout, setEffectiveLayout] = useState<EffectiveLayout>(() =>
    resolveEffectiveLayout(
      readerSettings.layoutMode,
      typeof window !== "undefined" ? window.innerWidth : 0,
      readerSettings.columns,
    ),
  );
  const effectiveLayoutRef = useRef<EffectiveLayout>(effectiveLayout);
  effectiveLayoutRef.current = effectiveLayout;
  const [fraction, setFraction] = useState<number>(book?.progressPercent ?? 0);
  const [locationInfo, setLocationInfo] = useState<{ current: number; total: number } | null>(
    null,
  );
  const [chapterMarks, setChapterMarks] = useState<ChapterMark[]>([]);
  const [canGoBack, setCanGoBack] = useState(false);
  const [canGoForward, setCanGoForward] = useState(false);

  const [activePopover, setActivePopover] = useState<ReaderPopoverId | null>(null);
  const activePopoverRef = useRef<ReaderPopoverId | null>(activePopover);
  activePopoverRef.current = activePopover;
  const [showHighlights, setShowHighlights] = useState(false);
  const [showShortcuts, setShowShortcuts] = useState(false);
  const showShortcutsRef = useRef(showShortcuts);
  showShortcutsRef.current = showShortcuts;
  const [panelTab, setPanelTab] = useState<ReaderPanelTab>("highlights");
  const [editingHlNoteId, setEditingHlNoteId] = useState<string | null>(null);
  const tocBtnRef = useRef<HTMLButtonElement | null>(null);
  const searchBtnRef = useRef<HTMLButtonElement | null>(null);
  const appearanceBtnRef = useRef<HTMLButtonElement | null>(null);
  const [focusMode, setFocusMode] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [selectedStyle, setSelectedStyle] = useState<HighlightStyle>("highlight");
  const [popover, setPopover] = useState<ActiveSelectionPopover | null>(null);
  const [translatePopup, setTranslatePopup] = useState<ActiveSelectionPopover | null>(null);
  const [readerCtxMenu, setReaderCtxMenu] = useState<{
    x: number;
    y: number;
    selectedText: string;
  } | null>(null);
  const [fontSizeToast, setFontSizeToast] = useState<number | null>(null);
  const fontSizeToastTimerRef = useRef<number | null>(null);
  const lastWheelTurnRef = useRef<number>(0);
  const wheelTurningRef = useRef<boolean>(false);
  const [lightbox, setLightbox] = useState<{
    images: LightboxImageItem[];
    initialIndex: number;
  } | null>(null);
  const lightboxOpenRef = useRef<boolean>(false);
  const lightboxOriginElRef = useRef<HTMLElement | null>(null);
  lightboxOpenRef.current = lightbox !== null;

  // Full-text search state
  const [searchQuery, setSearchQuery] = useState("");
  const [matchCase, setMatchCase] = useState(false);
  const [matchWholeWords, setMatchWholeWords] = useState(false);
  const [searching, setSearching] = useState(false);
  const [searchProgress, setSearchProgress] = useState(0);
  const [searchGroups, setSearchGroups] = useState<SearchGroup[]>([]);
  const [activeSearchCfi, setActiveSearchCfi] = useState<string | null>(null);
  const activeSearchCfiRef = useRef<string | null>(null);
  const searchMatchCfisRef = useRef<string[]>([]);
  const [searchAutoRunToken, setSearchAutoRunToken] = useState(0);
  const [systemDark, setSystemDark] = useState<boolean>(() =>
    typeof window !== "undefined"
      ? window.matchMedia("(prefers-color-scheme: dark)").matches
      : false,
  );

  useEffect(() => {
    if (typeof window === "undefined") return;
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const listener = (e: MediaQueryListEvent) => setSystemDark(e.matches);
    mq.addEventListener("change", listener);
    return () => mq.removeEventListener("change", listener);
  }, []);

  chapterTitleRef.current = chapterTitle;
  const popoverRef = useRef(popover);
  popoverRef.current = popover;
  const selectedStyleRef = useRef(selectedStyle);
  selectedStyleRef.current = selectedStyle;
  const quickBookmarkRef = useRef<() => Promise<void>>(async () => {});
  const quickHighlightRef = useRef<() => Promise<void>>(async () => {});

  const bookPalette = READER_THEMES[readerSettings.theme];

  const syncAllAnnotations = useCallback((view: FoliateViewElement) => {
    for (const ann of userAnnotations(
      bookHighlightsRef.current,
      settingsRef.current.showHighlights,
    )) {
      void view.addAnnotation(ann);
    }
  }, []);

  const flushProgress = useCallback(async () => {
    if (saveTimerRef.current !== null) {
      window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    const latest = latestLocationRef.current;
    if (!latest || !isTauriRuntime()) return;
    try {
      await api.saveProgress(bookId, latest.cfi, latest.fraction);
    } catch {
      // ignore transient save error on teardown
    }
  }, [bookId]);

  const scheduleProgressSave = useCallback(
    (cfi: string | null, pct: number) => {
      latestLocationRef.current = { cfi, fraction: pct };
      updateBookProgressLocal(bookId, cfi, pct);

      if (saveTimerRef.current !== null) {
        window.clearTimeout(saveTimerRef.current);
      }
      saveTimerRef.current = window.setTimeout(() => {
        saveTimerRef.current = null;
        if (isTauriRuntime()) {
          void api.saveProgress(bookId, cfi, pct);
        }
      }, 600);
    },
    [bookId, updateBookProgressLocal],
  );

  // Đóng menu chuột phải trong trình đọc EPUB khi bấm ra ngoài hoặc nhấn Esc
  useEffect(() => {
    if (!readerCtxMenu) return;
    const close = () => setReaderCtxMenu(null);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
    };
    window.addEventListener("click", close);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("click", close);
      window.removeEventListener("keydown", onKey);
    };
  }, [readerCtxMenu]);

  const selectSearchMatch = useCallback((cfi: string) => {
    const view = viewRef.current;
    const prevCfi = activeSearchCfiRef.current;
    activeSearchCfiRef.current = cfi;
    setActiveSearchCfi(cfi);
    if (!view) return;
    if (prevCfi && prevCfi !== cfi) {
      void view.deleteAnnotation({ value: prevCfi });
    }
    void view.addAnnotation({
      value: cfi,
      color: SEARCH_ACTIVE_COLOR,
      style: "highlight",
    });
    void view.goTo(cfi);
  }, []);

  // Full-text search runner
  const runSearch = useCallback(async () => {
    const view = viewRef.current;
    const q = searchQuery.trim();
    if (!view || !q) return;

    const runId = ++searchRunIdRef.current;
    const prevActiveCfi = activeSearchCfiRef.current;
    const prevMatchCfis = searchMatchCfisRef.current;
    activeSearchCfiRef.current = null;
    searchMatchCfisRef.current = [];

    try {
      view.clearSearch();
      if (prevActiveCfi) {
        void view.deleteAnnotation({ value: prevActiveCfi });
      }
      for (const ann of annotationsToRestoreAfterSearch(
        bookHighlightsRef.current,
        settingsRef.current.showHighlights,
        prevMatchCfis,
      )) {
        void view.addAnnotation(ann);
      }
    } catch {
      // ignore if book not ready
    }

    setSearching(true);
    setSearchProgress(0);
    setSearchGroups([]);
    setActiveSearchCfi(null);

    try {
      const gen = view.search({
        query: q,
        matchCase,
        matchWholeWords,
        draw: Overlayer.highlight,
        drawOptions: { color: SEARCH_ALL_RGBA },
      });

      const collected: SearchGroup[] = [];
      let jumpedFirst = false;

      for await (const res of gen) {
        if (searchRunIdRef.current !== runId) return;
        if (res === "done") break;
        if ("progress" in res) {
          setSearchProgress(res.progress);
        } else if ("subitems" in res && res.subitems.length > 0) {
          collected.push({ label: res.label, subitems: res.subitems });
          for (const item of res.subitems) {
            searchMatchCfisRef.current.push(item.cfi);
          }
          setSearchGroups([...collected]);
          if (!jumpedFirst) {
            jumpedFirst = true;
            selectSearchMatch(res.subitems[0].cfi);
          }
        }
      }
    } catch {
      // ignore search error on closed book
    } finally {
      if (searchRunIdRef.current === runId) {
        setSearching(false);
        setSearchProgress(1);
      }
    }
  }, [searchQuery, matchCase, matchWholeWords, selectSearchMatch]);

  const clearSearch = useCallback(() => {
    searchRunIdRef.current++;
    const prevActiveCfi = activeSearchCfiRef.current;
    const prevMatchCfis = searchMatchCfisRef.current;
    activeSearchCfiRef.current = null;
    searchMatchCfisRef.current = [];

    setSearchQuery("");
    setSearchGroups([]);
    setActiveSearchCfi(null);
    setSearching(false);
    setSearchProgress(0);
    setSearchAutoRunToken(0);
    const view = viewRef.current;
    if (!view) return;
    try {
      view.clearSearch();
      if (prevActiveCfi) {
        void view.deleteAnnotation({ value: prevActiveCfi });
      }
      for (const ann of annotationsToRestoreAfterSearch(
        bookHighlightsRef.current,
        settingsRef.current.showHighlights,
        prevMatchCfis,
      )) {
        void view.addAnnotation(ann);
      }
    } catch {
      // ignore if book already closed
    }
  }, []);

  const closeActivePopover = useCallback(() => {
    if (activePopoverRef.current === null) return;
    if (activePopoverRef.current === "search") {
      clearSearch();
    }
    setActivePopover(null);
  }, [clearSearch]);

  const openPopover = useCallback(
    (id: ReaderPopoverId) => {
      setFocusMode(false);
      if (activePopoverRef.current === "search" && id !== "search") {
        clearSearch();
      }
      setActivePopover(id);
    },
    [clearSearch],
  );

  const togglePopover = useCallback(
    (id: ReaderPopoverId) => {
      setFocusMode(false);
      if (activePopoverRef.current === id) {
        if (id === "search") clearSearch();
        setActivePopover(null);
      } else {
        if (activePopoverRef.current === "search") clearSearch();
        setActivePopover(id);
      }
    },
    [clearSearch],
  );

  const closeActivePopoverRef = useRef(closeActivePopover);
  closeActivePopoverRef.current = closeActivePopover;
  const openPopoverRef = useRef(openPopover);
  openPopoverRef.current = openPopover;
  const togglePopoverRef = useRef(togglePopover);
  togglePopoverRef.current = togglePopover;

  // Open book inside <foliate-view>
  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;

    let cancelled = false;

    const showFontSizeFeedback = (nextSize: number) => {
      setFontSizeToast(nextSize);
      if (fontSizeToastTimerRef.current !== null) {
        window.clearTimeout(fontSizeToastTimerRef.current);
      }
      fontSizeToastTimerRef.current = window.setTimeout(() => {
        fontSizeToastTimerRef.current = null;
        setFontSizeToast(null);
      }, 900);
    };

    const handleWheel = (e: WheelEvent, fromBookDoc = false) => {
      if (lightboxOpenRef.current) return;
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
        if (e.deltaY === 0) return;
        const delta = e.deltaY < 0 ? 1 : -1;
        const nextSize = Math.max(13, Math.min(28, settingsRef.current.fontSize + delta));
        if (nextSize === settingsRef.current.fontSize) return;
        showFontSizeFeedback(nextSize);
        void updateReaderSettings({ fontSize: nextSize });
        return;
      }

      // Plain mouse wheel turns pages in paginated mode (ignore sidebars/modals)
      if (effectiveLayoutRef.current.flow !== "paginated") return;
      if (!fromBookDoc) {
        const target = e.target as Node | null;
        if (!target || !view.contains(target)) return;
      }

      const primaryDelta = Math.abs(e.deltaY) >= Math.abs(e.deltaX) ? e.deltaY : e.deltaX;
      if (Math.abs(primaryDelta) < 4) return;

      e.preventDefault();
      const now = Date.now();
      if (wheelTurningRef.current || now - lastWheelTurnRef.current < 180) return;
      lastWheelTurnRef.current = now;
      wheelTurningRef.current = true;
      setPopover(null);
      const navPromise = primaryDelta > 0 ? view.next() : view.prev();
      void navPromise.finally(() => {
        wheelTurningRef.current = false;
      });
    };

    const handleWindowWheel = (e: WheelEvent) => handleWheel(e, false);
    const handleDocWheel = (e: WheelEvent) => handleWheel(e, true);

    const handleSideMouseDown = (e: MouseEvent) => {
      if (lightboxOpenRef.current) return;
      if (e.button === 3 || e.button === 4) {
        e.preventDefault();
        e.stopPropagation();
      }
    };

    const handleSideMouseUp = (e: MouseEvent) => {
      if (lightboxOpenRef.current) return;
      if (e.button !== 3 && e.button !== 4) return;
      e.preventDefault();
      e.stopPropagation();
      setPopover(null);
      if (e.button === 3) {
        void view.prev();
      } else {
        void view.next();
      }
    };

    const handleKey = (e: KeyboardEvent) => {
      if (lightboxOpenRef.current) return;
      const target = e.target as HTMLElement | null;
      const isTyping =
        target instanceof HTMLInputElement ||
        target instanceof HTMLTextAreaElement ||
        target?.isContentEditable;

      // Ctrl/Cmd+F always opens in-book search
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "f") {
        e.preventDefault();
        openPopoverRef.current("search");
        return;
      }

      if (e.key === "Escape") {
        if (showShortcutsRef.current) {
          e.preventDefault();
          setShowShortcuts(false);
          return;
        }
        if (activePopoverRef.current !== null) {
          e.preventDefault();
          closeActivePopoverRef.current();
          return;
        }
        if (popoverRef.current) {
          setPopover(null);
          return;
        }
        setFocusMode(false);
        return;
      }

      if (isTyping) return;

      if (e.altKey && e.key === "ArrowLeft") {
        e.preventDefault();
        view.history?.back();
        return;
      }
      if (e.altKey && e.key === "ArrowRight") {
        e.preventDefault();
        view.history?.forward();
        return;
      }

      if (e.ctrlKey || e.metaKey || e.altKey) return;

      switch (e.key) {
        case "ArrowRight":
        case "PageDown":
          e.preventDefault();
          setPopover(null);
          void view.goRight();
          break;
        case "ArrowLeft":
        case "PageUp":
          e.preventDefault();
          setPopover(null);
          void view.goLeft();
          break;
        case " ":
          e.preventDefault();
          setPopover(null);
          if (e.shiftKey) void view.prev();
          else void view.next();
          break;
        case "/":
          e.preventDefault();
          openPopoverRef.current("search");
          break;
        case "t":
        case "T":
          e.preventDefault();
          togglePopoverRef.current("toc");
          break;
        case "n":
        case "N":
          e.preventDefault();
          setFocusMode(false);
          setShowHighlights((v) => !v);
          break;
        case "b":
        case "B":
          e.preventDefault();
          void quickBookmarkRef.current();
          break;
        case "h":
        case "H":
          if (popoverRef.current && !popoverRef.current.existingHighlight) {
            e.preventDefault();
            void quickHighlightRef.current();
          }
          break;
        case "f":
        case "F":
          e.preventDefault();
          setFocusMode((v) => {
            if (!v) {
              closeActivePopoverRef.current();
              setShowHighlights(false);
              setPopover(null);
            }
            return !v;
          });
          break;
        case "+":
        case "=": {
          e.preventDefault();
          const nextSize = Math.min(28, settingsRef.current.fontSize + 1);
          showFontSizeFeedback(nextSize);
          void updateReaderSettings({ fontSize: nextSize });
          break;
        }
        case "-": {
          e.preventDefault();
          const nextSize = Math.max(13, settingsRef.current.fontSize - 1);
          showFontSizeFeedback(nextSize);
          void updateReaderSettings({ fontSize: nextSize });
          break;
        }
        case "?":
          e.preventDefault();
          setShowShortcuts((v) => !v);
          break;
      }
    };

    const handleHistoryChange = () => {
      setCanGoBack(Boolean(view.history?.canGoBack));
      setCanGoForward(Boolean(view.history?.canGoForward));
    };

    const handleRelocate = (e: Event) => {
      const detail = (e as CustomEvent<FoliateRelocateDetail>).detail;
      if (!detail) return;
      const nextFraction = typeof detail.fraction === "number" ? detail.fraction : 0;
      const nextCfi = detail.cfi ?? null;
      setFraction(nextFraction);
      setCurrentCfi(nextCfi);
      setActiveHref(detail.tocItem?.href ?? null);
      setChapterTitle(detail.tocItem?.label?.trim() ?? "");
      if (
        typeof detail.location?.current === "number" &&
        typeof detail.location?.total === "number"
      ) {
        setLocationInfo({
          current: detail.location.current + 1,
          total: detail.location.total,
        });
      }
      setPopover(null);
      setLightbox(null);
      scheduleProgressSave(nextCfi, nextFraction);
    };

    const handleDrawAnnotation = (e: Event) => {
      const detail = (e as CustomEvent<FoliateDrawAnnotationDetail>).detail;
      if (!detail) return;
      const { draw, annotation } = detail;
      if (annotation.color === SEARCH_ACTIVE_COLOR) {
        draw(Overlayer.highlight, { color: SEARCH_ACTIVE_RGBA });
        return;
      }
      const colorInfo = colorLabelsRef.current.find((c) => c.color === annotation.color);
      const hex = colorInfo?.hex ?? "#FDE047";
      const drawFn =
        annotation.style === "underline"
          ? Overlayer.underline
          : annotation.style === "squiggly"
            ? Overlayer.squiggly
            : Overlayer.highlight;
      draw(drawFn, { color: hex, width: 2 });
    };

    const handleCreateOverlay = () => {
      syncAllAnnotations(view);
      if (activeSearchCfiRef.current) {
        void view.addAnnotation({
          value: activeSearchCfiRef.current,
          color: SEARCH_ACTIVE_COLOR,
          style: "highlight",
        });
      }
    };

    const handleShowAnnotation = (e: Event) => {
      const detail = (e as CustomEvent<FoliateShowAnnotationDetail>).detail;
      if (!detail) return;
      const existing = bookHighlightsRef.current.find((h) => h.cfiRange === detail.value);
      if (!existing) return;
      const { x, y } = getScreenCoordsForRange(detail.range);
      setPopover({
        x,
        y,
        cfiRange: existing.cfiRange,
        quote: existing.quote ?? "",
        existingHighlight: existing,
      });
    };

    const handleLoad = (e: Event) => {
      const detail = (e as CustomEvent<{ doc?: Document; index?: number }>).detail;
      const doc = detail?.doc;
      const index = detail?.index;
      if (!doc || typeof index !== "number") return;

      doc.addEventListener("keydown", handleKey);
      doc.addEventListener("wheel", handleDocWheel, { passive: false, capture: true });
      doc.addEventListener("mousedown", handleSideMouseDown, { capture: true });
      doc.addEventListener("mouseup", handleSideMouseUp, { capture: true });
      doc.addEventListener("auxclick", handleSideMouseDown, { capture: true });

      const handleSelection = () => {
        const sel = doc.getSelection();
        if (!sel || sel.isCollapsed || sel.rangeCount === 0) {
          return;
        }
        const quote = sel.toString().trim();
        if (!quote) return;
        const range = sel.getRangeAt(0).cloneRange();
        try {
          const cfiRange = view.getCFI(index, range);
          if (!cfiRange) return;
          const { x, y } = getScreenCoordsForRange(range);
          setPopover({
            x,
            y,
            cfiRange,
            quote,
            existingHighlight: null,
          });
        } catch {
          // ignore invalid CFI selection ranges
        }
      };

      doc.addEventListener("mouseup", (ev: MouseEvent) => {
        if (ev.button !== 0) return;
        window.setTimeout(handleSelection, 10);
      });
      doc.addEventListener("mousedown", (ev: MouseEvent) => {
        if (ev.button === 2) return;
        setPopover(null);
        setReaderCtxMenu(null);
        closeActivePopoverRef.current();
      });

      // Menu chuột phải riêng trong khung đọc EPUB (ẩn menu Reload/Inspect của WebKit)
      doc.addEventListener("contextmenu", (ev: MouseEvent) => {
        ev.preventDefault();
        ev.stopPropagation();
        const frameRect = doc.defaultView?.frameElement?.getBoundingClientRect();
        const screenX = (frameRect?.left ?? 0) + ev.clientX;
        const screenY = (frameRect?.top ?? 0) + ev.clientY;
        const selectedText = doc.getSelection()?.toString().trim() ?? "";
        setReaderCtxMenu({
          x: Math.min(screenX, window.innerWidth - 220),
          y: Math.min(screenY, window.innerHeight - 280),
          selectedText,
        });
      });

      // Open Image Lightbox on clicking images/SVGs >= 48px (zero reflow, outside EPUB DOM)
      doc.addEventListener(
        "click",
        (e: MouseEvent) => {
          const target = e.target as Element | null;
          if (!target) return;
          const imgEl = target.closest("img, image, svg");
          if (!imgEl) return;
          // If clicking inside an <svg> that has an <image>, target the <image>
          const resolvedEl =
            imgEl.tagName.toLowerCase() === "svg" && imgEl.querySelector("image")
              ? imgEl.querySelector("image")!
              : imgEl;
          const rect = resolvedEl.getBoundingClientRect();
          if (rect.width < 48 && rect.height < 48) return; // leave small icons/links untouched

          const collected = collectChapterImages(doc, resolvedEl);
          if (!collected) return;

          e.preventDefault();
          e.stopPropagation();
          setPopover(null);
          lightboxOriginElRef.current = resolvedEl as HTMLElement;
          setLightbox(collected);
        },
        { capture: true },
      );
    };

    view.addEventListener("relocate", handleRelocate);
    view.addEventListener("load", handleLoad);
    view.addEventListener("draw-annotation", handleDrawAnnotation);
    view.addEventListener("create-overlay", handleCreateOverlay);
    view.addEventListener("show-annotation", handleShowAnnotation);
    view.history?.addEventListener("index-change", handleHistoryChange);
    window.addEventListener("keydown", handleKey);
    window.addEventListener("wheel", handleWindowWheel, { passive: false, capture: true });
    window.addEventListener("mousedown", handleSideMouseDown, { capture: true });
    window.addEventListener("mouseup", handleSideMouseUp, { capture: true });
    window.addEventListener("auxclick", handleSideMouseDown, { capture: true });

    async function loadBook() {
      setLoading(true);
      setLoadError(null);
      setChapterMarks([]);
      try {
        if (!isTauriRuntime()) {
          throw new Error("Cần chạy trong ứng dụng Tauri desktop để đọc file EPUB cục bộ.");
        }
        const [bytes, savedProgress] = await Promise.all([
          api.readBookFile(bookId),
          api.getProgress(bookId),
        ]);
        if (cancelled) return;

        const blobPart = bytes.buffer.slice(
          bytes.byteOffset,
          bytes.byteOffset + bytes.byteLength,
        ) as ArrayBuffer;
        const file = new File([blobPart], `${bookId}.epub`, {
          type: "application/epub+zip",
        });

        await view!.open(file);
        if (cancelled) {
          view!.close();
          return;
        }

        const areaWidth =
          readingAreaRef.current?.getBoundingClientRect().width ||
          view!.getBoundingClientRect().width ||
          window.innerWidth ||
          0;
        const initialEffective = resolveEffectiveLayout(
          settingsRef.current.layoutMode,
          areaWidth,
          effectiveLayoutRef.current.columns,
        );
        effectiveLayoutRef.current = initialEffective;
        setEffectiveLayout(initialEffective);
        applyRendererSettings(
          view!,
          settingsRef.current,
          initialEffective,
          buildFontFaceCss(settingsRef.current.fontFamily, window.location.href),
        );
        setToc(view!.book?.toc ?? []);

        const jumpCfi = consumePendingJumpCfi();
        const initialLocation = jumpCfi ?? savedProgress?.cfi ?? undefined;

        await view!.init({
          lastLocation: initialLocation,
          showTextStart: !initialLocation,
        });

        if (!cancelled) {
          syncAllAnnotations(view!);
          handleHistoryChange();
          setLoading(false);
          try {
            const fr = view!.getSectionFractions().map((x) => Math.max(0, x - Number.EPSILON));
            const labels = fr.map((_, i) => view!.getProgressOf(i)?.tocItem?.label?.trim() ?? null);
            setChapterMarks(buildChapterMarks(fr, labels));
          } catch {
            setChapterMarks([]);
          }
        }
      } catch (err) {
        if (!cancelled) {
          setLoadError(err instanceof Error ? err.message : String(err));
          setLoading(false);
        }
      }
    }

    void loadBook();

    return () => {
      cancelled = true;
      searchRunIdRef.current++;
      view.removeEventListener("relocate", handleRelocate);
      view.removeEventListener("load", handleLoad);
      view.removeEventListener("draw-annotation", handleDrawAnnotation);
      view.removeEventListener("create-overlay", handleCreateOverlay);
      view.removeEventListener("show-annotation", handleShowAnnotation);
      view.history?.removeEventListener("index-change", handleHistoryChange);
      window.removeEventListener("keydown", handleKey);
      window.removeEventListener("wheel", handleWindowWheel, { capture: true });
      window.removeEventListener("mousedown", handleSideMouseDown, { capture: true });
      window.removeEventListener("mouseup", handleSideMouseUp, { capture: true });
      window.removeEventListener("auxclick", handleSideMouseDown, { capture: true });
      if (fontSizeToastTimerRef.current !== null) {
        window.clearTimeout(fontSizeToastTimerRef.current);
      }
      void flushProgress();
      try {
        view.clearSearch();
        view.close();
      } catch {
        // ignore close errors
      }
    };
  }, [
    bookId,
    consumePendingJumpCfi,
    flushProgress,
    scheduleProgressSave,
    syncAllAnnotations,
    updateReaderSettings,
  ]);

  // Apply live theme/font/layout changes without reloading the book
  useEffect(() => {
    const prevSettings = prevSettingsRef.current;
    prevSettingsRef.current = readerSettings;

    const view = viewRef.current;
    if (!view || !view.renderer) return;

    const width =
      readingAreaRef.current?.getBoundingClientRect().width ||
      view.getBoundingClientRect().width ||
      window.innerWidth ||
      0;
    const prevEffective = effectiveLayoutRef.current;
    const nextEffective = resolveEffectiveLayout(
      readerSettings.layoutMode,
      width,
      prevEffective.columns,
    );
    const layoutChanged =
      nextEffective.flow !== prevEffective.flow ||
      nextEffective.columns !== prevEffective.columns;
    const shouldRestorePosition =
      layoutChanged ||
      prevSettings.fontSize !== readerSettings.fontSize ||
      prevSettings.layoutMode !== readerSettings.layoutMode;

    const savedCfi = shouldRestorePosition
      ? (latestLocationRef.current?.cfi ?? currentCfiRef.current)
      : null;

    if (layoutChanged) {
      effectiveLayoutRef.current = nextEffective;
      setEffectiveLayout(nextEffective);
    }

    applyRendererSettings(
      view,
      readerSettings,
      nextEffective,
      buildFontFaceCss(readerSettings.fontFamily, window.location.href),
    );

    if (savedCfi) {
      restorePositionSilent(view, savedCfi);
    }

    // Close lightbox if font size/layout changes while open so origin rect never drifts
    setLightbox(null);
  }, [readerSettings]);

  // Recalculate layout whenever the reading area resizes (window or sidebars)
  useEffect(() => {
    const area = readingAreaRef.current;
    if (!area) return;
    let rafId: number | null = null;

    const observer = new ResizeObserver((entries) => {
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
      }
      const entryWidth = entries[0]?.contentRect.width;
      rafId = window.requestAnimationFrame(() => {
        rafId = null;
        const view = viewRef.current;
        if (!view || !view.renderer) return;
        const width = area.getBoundingClientRect().width || entryWidth || 0;
        if (!width) return;

        const settings = settingsRef.current;
        const prevEffective = effectiveLayoutRef.current;
        const nextEffective = resolveEffectiveLayout(
          settings.layoutMode,
          width,
          prevEffective.columns,
        );
        const layoutChanged =
          nextEffective.flow !== prevEffective.flow ||
          nextEffective.columns !== prevEffective.columns;

        if (!layoutChanged && nextEffective.columns !== 2) {
          return;
        }

        const savedCfi = layoutChanged
          ? (latestLocationRef.current?.cfi ?? currentCfiRef.current)
          : null;

        if (layoutChanged) {
          effectiveLayoutRef.current = nextEffective;
          setEffectiveLayout(nextEffective);
        }

        applyRendererSettings(
          view,
          settings,
          nextEffective,
          buildFontFaceCss(settings.fontFamily, window.location.href),
        );

        if (savedCfi) {
          restorePositionSilent(view, savedCfi);
        }
      });
    });

    observer.observe(area);
    return () => {
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
      }
      observer.disconnect();
    };
  }, []);

  const handleBack = async () => {
    await flushProgress();
    await closeBook();
  };

  const handleSelectToc = (href: string) => {
    setPopover(null);
    void viewRef.current?.goTo(href);
  };

  const commitSliderSeek = useCallback((value: number) => {
    setFraction(value);
    void viewRef.current?.goToFraction(value);
  }, []);

  const handleScrubberPrev = useCallback(() => {
    void viewRef.current?.goLeft();
  }, []);

  const handleScrubberNext = useCallback(() => {
    void viewRef.current?.goRight();
  }, []);

  const handlePickColor = async (color: string) => {
    const view = viewRef.current;
    if (!popover || !view) return;

    if (popover.existingHighlight) {
      const updated = await updateHighlight({
        id: popover.existingHighlight.id,
        color,
      });
      if (updated) {
        if (settingsRef.current.showHighlights) {
          void view.addAnnotation({
            value: updated.cfiRange,
            color: updated.color,
            style: updated.style,
            id: updated.id,
          });
        }
        setPopover({ ...popover, existingHighlight: updated });
      }
    } else {
      const created = await createHighlight({
        bookId,
        cfiRange: popover.cfiRange,
        quote: popover.quote,
        chapter: chapterTitleRef.current || null,
        color,
        style: selectedStyle,
      });
      if (created && settingsRef.current.showHighlights) {
        void view.addAnnotation({
          value: created.cfiRange,
          color: created.color,
          style: created.style,
          id: created.id,
        });
      }
      setPopover(null);
    }
  };

  const handleSelectStyle = async (style: HighlightStyle) => {
    setSelectedStyle(style);
    const view = viewRef.current;
    if (!popover?.existingHighlight || !view) return;
    const updated = await updateHighlight({
      id: popover.existingHighlight.id,
      style,
    });
    if (updated) {
      if (settingsRef.current.showHighlights) {
        void view.addAnnotation({
          value: updated.cfiRange,
          color: updated.color,
          style: updated.style,
          id: updated.id,
        });
      }
      setPopover({ ...popover, existingHighlight: updated });
    }
  };

  const handleDeleteHighlightById = async (id: string) => {
    const target = bookHighlights.find((h) => h.id === id);
    await deleteHighlight(id);
    if (target && viewRef.current) {
      void viewRef.current.deleteAnnotation({ value: target.cfiRange });
    }
    if (popover?.existingHighlight?.id === id) {
      setPopover(null);
    }
  };

  const handleChangeHighlightColorFromPanel = async (id: string, color: string) => {
    const updated = await updateHighlight({ id, color });
    if (updated && viewRef.current && settingsRef.current.showHighlights) {
      void viewRef.current.addAnnotation({
        value: updated.cfiRange,
        color: updated.color,
        style: updated.style,
        id: updated.id,
      });
    }
  };

  const handleToggleHighlightsVisible = useCallback(() => {
    const nextVisible = !settingsRef.current.showHighlights;
    settingsRef.current = { ...settingsRef.current, showHighlights: nextVisible };
    void updateReaderSettings({ showHighlights: nextVisible });
    const view = viewRef.current;
    if (!view) return;
    if (!nextVisible) {
      for (const h of bookHighlightsRef.current) {
        void view.deleteAnnotation({ value: h.cfiRange });
      }
    } else {
      syncAllAnnotations(view);
    }
  }, [syncAllAnnotations, updateReaderSettings]);

  const handleSearchInBook = useCallback(
    (quote: string) => {
      const trimmed = quote.trim();
      if (!trimmed) return;
      setPopover(null);
      setSearchQuery(trimmed);
      openPopover("search");
      setSearchAutoRunToken((n) => n + 1);
    },
    [openPopover],
  );

  const handleOpenNoteFromToolbar = async () => {
    if (!popover || !viewRef.current) return;
    let target = popover.existingHighlight;
    if (!target) {
      const defaultColor = colorLabels[0]?.color ?? "yellow";
      const created = await createHighlight({
        bookId,
        cfiRange: popover.cfiRange,
        quote: popover.quote,
        chapter: chapterTitleRef.current || null,
        color: defaultColor,
        style: selectedStyle,
      });
      if (!created) return;
      if (settingsRef.current.showHighlights) {
        void viewRef.current.addAnnotation({
          value: created.cfiRange,
          color: created.color,
          style: created.style,
          id: created.id,
        });
      }
      target = created;
    }
    setPopover(null);
    setPanelTab("highlights");
    setEditingHlNoteId(target.id);
    setShowHighlights(true);
  };

  const handleOpenTranslateFromToolbar = () => {
    if (!popover) return;
    setTranslatePopup(popover);
    setPopover(null);
  };

  const handleSaveTranslationToNote = async (translatedText: string, targetLang: string) => {
    if (!translatePopup || !viewRef.current) return;
    let target = translatePopup.existingHighlight;
    if (!target) {
      const defaultColor = colorLabels[0]?.color ?? "yellow";
      const created = await createHighlight({
        bookId,
        cfiRange: translatePopup.cfiRange,
        quote: translatePopup.quote,
        chapter: chapterTitleRef.current || null,
        color: defaultColor,
        style: selectedStyle,
      });
      if (!created) return;
      if (settingsRef.current.showHighlights) {
        void viewRef.current.addAnnotation({
          value: created.cfiRange,
          color: created.color,
          style: created.style,
          id: created.id,
        });
      }
      target = created;
      setTranslatePopup((prev) => (prev ? { ...prev, existingHighlight: created } : null));
    }

    const langLabel = targetLang.toUpperCase();
    const translationBlock = `**Bản dịch (${langLabel}):**\n${translatedText}`;
    const existingNote = bookNotes.find(
      (n) => n.type === "highlight_note" && n.highlightId === target!.id,
    );
    if (existingNote) {
      const nextBody = existingNote.bodyMd.trim()
        ? `${existingNote.bodyMd.trimEnd()}\n\n---\n${translationBlock}`
        : translationBlock;
      await updateNote({ id: existingNote.id, bodyMd: nextBody });
    } else {
      await createNote({
        bookId,
        type: "highlight_note",
        highlightId: target.id,
        cfi: target.cfiRange,
        chapter: target.chapter ?? (chapterTitleRef.current || null),
        bodyMd: translationBlock,
      });
    }
  };

  const handleQuickBookmark = useCallback(async () => {
    if (!currentCfi) return;
    const existing = bookNotes.find((n) => n.type === "bookmark" && n.cfi === currentCfi);
    if (existing) {
      await deleteNote(existing.id);
      return;
    }
    await createNote({
      bookId,
      type: "bookmark",
      cfi: currentCfi,
      chapter: chapterTitle || null,
      title: chapterTitle || `Vị trí ${Math.round(fraction * 100)}%`,
      bodyMd: "",
    });
  }, [bookId, bookNotes, chapterTitle, createNote, currentCfi, deleteNote, fraction]);

  quickBookmarkRef.current = handleQuickBookmark;
  quickHighlightRef.current = async () => {
    const current = popoverRef.current;
    if (!current || current.existingHighlight || !viewRef.current) return;
    const defaultColor = colorLabelsRef.current[0]?.color ?? "yellow";
    const created = await createHighlight({
      bookId,
      cfiRange: current.cfiRange,
      quote: current.quote,
      chapter: chapterTitleRef.current || null,
      color: defaultColor,
      style: selectedStyleRef.current,
    });
    if (created && settingsRef.current.showHighlights) {
      void viewRef.current.addAnnotation({
        value: created.cfiRange,
        color: created.color,
        style: created.style,
        id: created.id,
      });
    }
    setPopover(null);
  };

  const handleSaveHighlightNote = async (
    highlight: Highlight,
    existingNote: Note | null,
    bodyMd: string,
  ) => {
    if (existingNote) {
      if (!bodyMd.trim()) {
        await deleteNote(existingNote.id);
      } else {
        await updateNote({ id: existingNote.id, bodyMd });
      }
    } else if (bodyMd.trim()) {
      await createNote({
        bookId,
        type: "highlight_note",
        highlightId: highlight.id,
        cfi: highlight.cfiRange,
        chapter: highlight.chapter,
        title: null,
        bodyMd,
      });
    }
  };

  const isCurrentBookmarked = Boolean(
    currentCfi && bookNotes.some((n) => n.type === "bookmark" && n.cfi === currentCfi),
  );

  const remainingText = locationInfo
    ? formatRemainingTime(locationInfo.current, locationInfo.total)
    : null;
  const isAppDark = appTheme === "dark" || (appTheme === "system" && systemDark);
  const chromePalette = isAppDark ? READER_THEMES.dark : READER_THEMES.light;
  const chromeHoverBtnClass = isAppDark ? "hover:bg-white/10" : "hover:bg-black/5";

  return (
    <div
      style={{ backgroundColor: chromePalette.bg, color: chromePalette.fg }}
      className="relative flex h-screen w-screen flex-col overflow-hidden select-none"
      onMouseDown={() => {
        setPopover(null);
        closeActivePopover();
      }}
    >
      {/* Top Toolbar */}
      {!focusMode && (
        <header
          style={{
            backgroundColor: chromePalette.popoverBg,
            color: chromePalette.fg,
            borderBottom: `1px solid ${chromePalette.border}`,
            boxShadow:
              effectiveLayout.flow === "scrolled" ? "0 1px 3px rgba(0, 0, 0, 0.08)" : undefined,
          }}
          className="z-20 flex h-12 shrink-0 items-center justify-between gap-3 px-3"
        >
          <div className="flex items-center gap-1 min-w-0">
            <button
              type="button"
              aria-label="Quay lại thư viện"
              onClick={() => void handleBack()}
              className={`flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-sm font-medium ${chromeHoverBtnClass}`}
            >
              <ArrowLeft className="h-4 w-4" />
              <span className="hidden sm:inline">Thư viện</span>
            </button>

            {(canGoBack || canGoForward) && (
              <div className="hidden sm:flex items-center gap-0.5 ml-0.5">
                <button
                  type="button"
                  title="Quay lại vị trí trước (Alt+←)"
                  aria-label="Quay lại"
                  disabled={!canGoBack}
                  onClick={() => viewRef.current?.history?.back()}
                  className={`rounded-md p-1.5 disabled:opacity-30 ${chromeHoverBtnClass}`}
                >
                  <Undo2 className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  title="Tiến tới vị trí sau (Alt+→)"
                  aria-label="Tiến tới"
                  disabled={!canGoForward}
                  onClick={() => viewRef.current?.history?.forward()}
                  className={`rounded-md p-1.5 disabled:opacity-30 ${chromeHoverBtnClass}`}
                >
                  <Redo2 className="h-3.5 w-3.5" />
                </button>
              </div>
            )}

            <div className="ml-1 min-w-0">
              <p className="truncate text-sm font-medium">
                {book?.title ?? "Đang đọc sách"}
              </p>
              {chapterTitle && (
                <p
                  style={{ color: chromePalette.muted }}
                  className="truncate text-[11px]"
                >
                  {chapterTitle}
                </p>
              )}
            </div>
          </div>

          <div className="flex items-center gap-1">
            <button
              ref={searchBtnRef}
              type="button"
              title="Tìm trong sách (Ctrl+F)"
              aria-label="Tìm trong sách"
              aria-expanded={activePopover === "search"}
              onMouseDown={(e) => e.stopPropagation()}
              onClick={() => togglePopover("search")}
              style={
                activePopover === "search"
                  ? { backgroundColor: chromePalette.accentSoft, color: chromePalette.accent }
                  : undefined
              }
              className={`rounded-md p-2 ${chromeHoverBtnClass}`}
            >
              <Search className="h-4 w-4" />
            </button>

            <button
              ref={appearanceBtnRef}
              type="button"
              title="Tuỳ chỉnh giao diện đọc"
              aria-label="Tuỳ chỉnh giao diện đọc"
              aria-expanded={activePopover === "appearance"}
              onMouseDown={(e) => e.stopPropagation()}
              onClick={() => togglePopover("appearance")}
              style={
                activePopover === "appearance"
                  ? { backgroundColor: chromePalette.accentSoft, color: chromePalette.accent }
                  : undefined
              }
              className={`rounded-md p-2 ${chromeHoverBtnClass}`}
            >
              <Type className="h-4 w-4" />
            </button>

            <button
              ref={tocBtnRef}
              type="button"
              title="Mục lục & Dấu trang (T)"
              aria-label="Mục lục và dấu trang"
              aria-expanded={activePopover === "toc"}
              onMouseDown={(e) => e.stopPropagation()}
              onClick={() => togglePopover("toc")}
              style={
                activePopover === "toc"
                  ? { backgroundColor: chromePalette.accentSoft, color: chromePalette.accent }
                  : undefined
              }
              className={`rounded-md p-2 ${chromeHoverBtnClass}`}
            >
              <List className="h-4 w-4" />
            </button>

            <button
              type="button"
              title="Highlight & Ghi chú (N)"
              aria-label="Danh sách highlight và ghi chú"
              aria-pressed={showHighlights}
              onClick={() => setShowHighlights((v) => !v)}
              style={
                showHighlights
                  ? { backgroundColor: chromePalette.accentSoft, color: chromePalette.accent }
                  : undefined
              }
              className={`flex items-center gap-1 rounded-md px-2 py-1.5 text-xs font-medium ${chromeHoverBtnClass}`}
            >
              <Highlighter className="h-4 w-4" />
              {bookHighlights.length + bookNotes.length > 0 && (
                <span className="tabular-nums">{bookHighlights.length + bookNotes.length}</span>
              )}
            </button>

            <button
              type="button"
              title={isCurrentBookmarked ? "Bỏ bookmark (B)" : "Đánh dấu vị trí này (B)"}
              aria-label="Bookmark"
              aria-pressed={isCurrentBookmarked}
              onClick={() => void handleQuickBookmark()}
              className={`rounded-md p-2 ${chromeHoverBtnClass} ${
                isCurrentBookmarked ? "text-amber-500" : ""
              }`}
            >
              <Bookmark className="h-4 w-4" fill={isCurrentBookmarked ? "currentColor" : "none"} />
            </button>

            <button
              type="button"
              title="Phím tắt (?)"
              aria-label="Phím tắt"
              onClick={() => setShowShortcuts(true)}
              className={`rounded-md p-2 ${chromeHoverBtnClass}`}
            >
              <Keyboard className="h-4 w-4" />
            </button>

            <button
              type="button"
              title="Chế độ tập trung (F)"
              aria-label="Chế độ tập trung"
              onClick={() => {
                closeActivePopover();
                setShowHighlights(false);
                setPopover(null);
                setFocusMode(true);
              }}
              className={`rounded-md p-2 ${chromeHoverBtnClass}`}
            >
              <Maximize2 className="h-4 w-4" />
            </button>
          </div>
        </header>
      )}

      {/* Font size feedback toast */}
      {fontSizeToast !== null && (
        <div
          style={{
            backgroundColor: chromePalette.popoverBg,
            borderColor: chromePalette.border,
            color: chromePalette.fg,
          }}
          className="pointer-events-none fixed bottom-16 left-1/2 z-40 -translate-x-1/2 rounded-full border px-3.5 py-1 text-xs font-medium shadow-md tabular-nums"
        >
          Cỡ chữ: {fontSizeToast}px
        </div>
      )}

      {/* Restore button in focus mode */}
      {focusMode && (
        <button
          type="button"
          title="Thoát chế độ tập trung (Esc hoặc F)"
          aria-label="Thoát chế độ tập trung"
          onClick={() => setFocusMode(false)}
          style={{
            backgroundColor: chromePalette.popoverBg,
            borderColor: chromePalette.border,
            color: chromePalette.fg,
          }}
          className="fixed top-3 right-3 z-30 rounded-md border p-2 opacity-35 shadow transition-opacity hover:opacity-100"
        >
          <Minimize2 className="h-4 w-4" />
        </button>
      )}

      {/* TOC & Bookmarks Floating Popover */}
      {activePopover === "toc" && !focusMode && (
        <TocPopover
          toc={toc}
          activeHref={activeHref}
          bookmarks={bookBookmarks}
          currentCfi={currentCfi}
          currentChapter={chapterTitle}
          palette={chromePalette}
          returnFocusTo={tocBtnRef.current}
          onSelectToc={handleSelectToc}
          onJump={(cfi) => void viewRef.current?.goTo(cfi)}
          onCreateBookmark={async (title) => {
            if (!currentCfi) return;
            await createNote({
              bookId,
              type: "bookmark",
              cfi: currentCfi,
              chapter: chapterTitle || null,
              title,
              bodyMd: "",
            });
          }}
          onDeleteBookmark={deleteNote}
          onClose={closeActivePopover}
        />
      )}

      {/* Appearance Popover */}
      {activePopover === "appearance" && !focusMode && (
        <AppearancePanel
          settings={readerSettings}
          palette={chromePalette}
          onChange={(patch) => void updateReaderSettings(patch)}
          onClose={closeActivePopover}
          returnFocusTo={appearanceBtnRef.current}
        />
      )}

      {/* Search Floating Popover */}
      {activePopover === "search" && !focusMode && (
        <SearchPopover
          query={searchQuery}
          matchCase={matchCase}
          matchWholeWords={matchWholeWords}
          searching={searching}
          progress={searchProgress}
          groups={searchGroups}
          activeCfi={activeSearchCfi}
          palette={chromePalette}
          returnFocusTo={searchBtnRef.current}
          autoRunToken={searchAutoRunToken}
          onQueryChange={setSearchQuery}
          onToggleMatchCase={() => setMatchCase((v) => !v)}
          onToggleMatchWholeWords={() => setMatchWholeWords((v) => !v)}
          onSubmitSearch={() => void runSearch()}
          onClearSearch={clearSearch}
          onSelectMatch={selectSearchMatch}
          onClose={closeActivePopover}
        />
      )}

      {/* Keyboard Shortcuts Modal */}
      {showShortcuts && (
        <ShortcutsModal
          onClose={() => setShowShortcuts(false)}
          isDark={isAppDark}
          style={{
            backgroundColor: chromePalette.popoverBg,
            borderColor: chromePalette.border,
            color: chromePalette.fg,
          }}
        />
      )}

      {/* Image Lightbox Overlay (app-level fixed overlay, zero EPUB reflow) */}
      {lightbox && (
        <ImageLightbox
          images={lightbox.images}
          initialIndex={lightbox.initialIndex}
          onClose={() => {
            setLightbox(null);
            lightboxOriginElRef.current?.focus?.();
            lightboxOriginElRef.current = null;
          }}
        />
      )}

      {/* Floating Highlight Toolbar */}
      {popover && (
        <HighlightToolbar
          x={popover.x}
          y={popover.y}
          colorLabels={colorLabels}
          selectedStyle={selectedStyle}
          existingHighlight={popover.existingHighlight}
          quote={popover.quote}
          onSelectStyle={(s) => void handleSelectStyle(s)}
          onPickColor={(c) => void handlePickColor(c)}
          onOpenNote={() => void handleOpenNoteFromToolbar()}
          onTranslate={handleOpenTranslateFromToolbar}
          onSearchInBook={handleSearchInBook}
          onDelete={
            popover.existingHighlight
              ? () => void handleDeleteHighlightById(popover.existingHighlight!.id)
              : undefined
          }
          onClose={() => setPopover(null)}
          isDark={isAppDark}
          style={{
            backgroundColor: chromePalette.popoverBg,
            borderColor: chromePalette.border,
            color: chromePalette.fg,
          }}
        />
      )}

      {/* Floating Translate Popover */}
      {translatePopup && (
        <TranslatePopover
          x={translatePopup.x}
          y={translatePopup.y}
          text={(translatePopup.existingHighlight?.quote ?? translatePopup.quote).trim()}
          onSaveToNote={handleSaveTranslationToNote}
          onClose={() => setTranslatePopup(null)}
          isDark={isAppDark}
          style={{
            backgroundColor: chromePalette.popoverBg,
            borderColor: chromePalette.border,
            color: chromePalette.fg,
          }}
        />
      )}

      {/* Main Content Area: Foliate View + Search/Highlights Panel */}
      <div className="relative flex flex-1 overflow-hidden">
        <div
          ref={readingAreaRef}
          style={{ backgroundColor: bookPalette.bg, color: bookPalette.fg }}
          className="relative flex-1 overflow-hidden"
        >
          {loading && (
            <div className="absolute inset-0 z-10 flex items-center justify-center text-sm opacity-70">
              Đang mở sách...
            </div>
          )}

          {loadError && (
            <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-3 p-6 text-center">
              <p className="text-sm font-medium text-destructive">
                Không thể mở sách: {loadError}
              </p>
              <button
                type="button"
                onClick={() => void handleBack()}
                className="rounded-md border px-3 py-1.5 text-sm"
              >
                Quay lại thư viện
              </button>
            </div>
          )}

          {effectiveLayout.flow === "paginated" &&
            effectiveLayout.columns === 2 &&
            !loading &&
            !loadError && (
              <div
                aria-hidden
                className="pointer-events-none absolute inset-y-0 left-1/2 z-10 w-10 -translate-x-1/2"
                style={{ background: spineGradient(readerSettings.theme) }}
              />
            )}

          <foliate-view
            ref={viewRef}
            className="block h-full w-full"
          />
        </div>

        {showHighlights && !focusMode && (
          <HighlightsPanel
            bookId={bookId}
            bookTitle={book?.title ?? "esach"}
            currentCfi={currentCfi}
            currentChapter={chapterTitle}
            highlights={bookHighlights}
            notes={bookNotes}
            colorLabels={colorLabels}
            allTagNames={allTagNames}
            activeTab={panelTab}
            editingHighlightNoteForId={editingHlNoteId}
            highlightsVisible={readerSettings.showHighlights}
            onToggleHighlightsVisible={handleToggleHighlightsVisible}
            onChangeTab={setPanelTab}
            onClearEditingHighlightNote={() => setEditingHlNoteId(null)}
            onJump={(cfi) => void viewRef.current?.goTo(cfi)}
            onChangeColor={(id, color) => void handleChangeHighlightColorFromPanel(id, color)}
            onDeleteHighlight={(id) => void handleDeleteHighlightById(id)}
            onSetHighlightTags={(id, tags) => void setItemTags(id, "highlight", tags)}
            onSaveHighlightNote={handleSaveHighlightNote}
            onCreateBookmark={async (title) => {
              if (!currentCfi) return;
              await createNote({
                bookId,
                type: "bookmark",
                cfi: currentCfi,
                chapter: chapterTitle || null,
                title,
                bodyMd: "",
              });
            }}
            onCreateFreeNote={async (type, title, bodyMd, tags) => {
              await createNote({
                bookId,
                type,
                chapter: type === "chapter" ? chapterTitle || null : null,
                title,
                bodyMd,
                tags,
              });
            }}
            onUpdateNote={async (id, title, bodyMd, tags) => {
              await updateNote({ id, title, bodyMd, tags });
            }}
            onDeleteNote={deleteNote}
            onExportMarkdown={async () => {
              await exportNotes(bookId, "markdown", book?.title ?? "esach-notes");
            }}
            onClose={() => setShowHighlights(false)}
            isDark={isAppDark}
            style={{
              backgroundColor: chromePalette.popoverBg,
              borderColor: chromePalette.border,
              color: chromePalette.fg,
            }}
          />
        )}
      </div>

      {/* Bottom Progress / Navigation Bar */}
      {!focusMode && (
        <ReaderScrubber
          fraction={fraction}
          locationInfo={locationInfo}
          marks={chapterMarks}
          palette={chromePalette}
          showTopBorder
          remainingText={remainingText}
          onSeek={commitSliderSeek}
          onPrev={handleScrubberPrev}
          onNext={handleScrubberNext}
        />
      )}

      {/* Menu chuột phải cho trình đọc EPUB */}
      {readerCtxMenu && (
        <div
          onMouseDown={(e) => e.stopPropagation()}
          onClick={(e) => e.stopPropagation()}
          style={{
            left: readerCtxMenu.x,
            top: readerCtxMenu.y,
            backgroundColor: chromePalette.popoverBg,
            borderColor: chromePalette.border,
            color: chromePalette.fg,
          }}
          className="fixed z-50 w-52 rounded-lg border p-1 text-xs shadow-xl"
        >
          {readerCtxMenu.selectedText && (
            <>
              <button
                type="button"
                onClick={() => {
                  void navigator.clipboard.writeText(readerCtxMenu.selectedText).catch(() => {});
                  setReaderCtxMenu(null);
                }}
                className={`flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left ${chromeHoverBtnClass}`}
              >
                <Copy className="h-3.5 w-3.5" style={{ color: chromePalette.muted }} />
                <span>Sao chép chữ</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  void quickHighlightRef.current();
                  setReaderCtxMenu(null);
                }}
                className={`flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left ${chromeHoverBtnClass}`}
              >
                <Highlighter className="h-3.5 w-3.5 text-amber-500" />
                <span>Highlight nhanh</span>
              </button>
              <div className="my-1 border-t" style={{ borderColor: chromePalette.border }} />
            </>
          )}
          <button
            type="button"
            onClick={() => {
              void viewRef.current?.goLeft();
              setReaderCtxMenu(null);
            }}
            className={`flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left ${chromeHoverBtnClass}`}
          >
            <ChevronLeft className="h-3.5 w-3.5" style={{ color: chromePalette.muted }} />
            <span>Trang trước</span>
          </button>
          <button
            type="button"
            onClick={() => {
              void viewRef.current?.goRight();
              setReaderCtxMenu(null);
            }}
            className={`flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left ${chromeHoverBtnClass}`}
          >
            <ChevronRight className="h-3.5 w-3.5" style={{ color: chromePalette.muted }} />
            <span>Trang sau</span>
          </button>
          <div className="my-1 border-t" style={{ borderColor: chromePalette.border }} />
          <button
            type="button"
            onClick={() => {
              void quickBookmarkRef.current();
              setReaderCtxMenu(null);
            }}
            className={`flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left ${chromeHoverBtnClass}`}
          >
            <Bookmark className="h-3.5 w-3.5 text-amber-500" />
            <span>Đánh dấu trang (Bookmark)</span>
          </button>
          <button
            type="button"
            onClick={() => {
              togglePopover("toc");
              setReaderCtxMenu(null);
            }}
            className={`flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left ${chromeHoverBtnClass}`}
          >
            <List className="h-3.5 w-3.5" style={{ color: chromePalette.muted }} />
            <span>Mục lục</span>
          </button>
          <button
            type="button"
            onClick={() => {
              togglePopover("search");
              setReaderCtxMenu(null);
            }}
            className={`flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left ${chromeHoverBtnClass}`}
          >
            <Search className="h-3.5 w-3.5" style={{ color: chromePalette.muted }} />
            <span>Tìm kiếm (Ctrl+F)</span>
          </button>
          <button
            type="button"
            onClick={() => {
              togglePopover("appearance");
              setReaderCtxMenu(null);
            }}
            className={`flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left ${chromeHoverBtnClass}`}
          >
            <Type className="h-3.5 w-3.5" style={{ color: chromePalette.muted }} />
            <span>Cài đặt hiển thị</span>
          </button>
        </div>
      )}
    </div>
  );
}
