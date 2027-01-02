import { Overlayer } from "foliate-js/overlayer.js";
import { SectionProgress, TOCProgress } from "foliate-js/progress.js";
import {
  isSearchOverlayKey,
  SEARCH_ACTIVE_COLOR,
  SEARCH_ACTIVE_RGBA,
  SEARCH_ALL_COLOR,
  SEARCH_ALL_RGBA,
} from "@/features/reader/annotationSync";
import {
  computeLoadWindow,
  estimateSectionHeight,
} from "@/features/reader/engine/continuousWindowing";
import {
  buildCfiFromRange,
  resolveCfiOnBook,
  toEngineLocation,
} from "@/features/reader/engine/locationCodec";
import {
  captureContentAnchor,
  computeAnchorScrollDelta,
  type ContentAnchor,
  type MountedSectionRef,
} from "@/features/reader/engine/scrollAnchor";
import type {
  ReaderEngineCallbacks,
  ReaderEngineHandle,
  ReaderEngineLocation,
} from "@/features/reader/engine/types";
import type {
  FoliateAnnotation,
  FoliateBook,
  FoliateBookSection,
  FoliateRelocateDetail,
  FoliateShowAnnotationDetail,
} from "@/features/reader/foliate";
import { buildFontFaceCss } from "@/features/reader/readerFonts";
import type { EffectiveLayout } from "@/features/reader/readerLayout";
import { buildReaderCss } from "@/features/reader/readerStyles";
import type { ReaderSettings } from "@/store/useAppStore";

export interface CreateContinuousScrollEngineOptions {
  container: HTMLElement;
  book: FoliateBook;
  initialSettings: ReaderSettings;
  getColorHex: (colorName: string | undefined) => string;
  onShowAnnotation: (detail: FoliateShowAnnotationDetail) => void;
  callbacks: ReaderEngineCallbacks;
}

interface LinearSlot {
  slotIndex: number;
  bookIndex: number;
  section: FoliateBookSection;
}

interface MountedSectionState extends MountedSectionRef {
  slotIndex: number;
  bookIndex: number;
  section: FoliateBookSection;
  styleEl: HTMLStyleElement | null;
  overlayer: Overlayer | null;
  resizeObserver: ResizeObserver | null;
  cleanupListeners: () => void;
  cleanupExternal: (() => void) | null;
}

function setStylesImportant(el: HTMLElement, styles: Record<string, string>) {
  for (const [k, v] of Object.entries(styles)) {
    el.style.setProperty(k, v, "important");
  }
}

function fragmentToRange(doc: Document, frag: Range | Element | null): Range | null {
  if (!frag) return null;
  if ("startContainer" in frag) return frag as Range;
  const range = doc.createRange();
  range.selectNodeContents(frag);
  return range;
}

/**
 * Continuous vertical scroll reading engine.
 * - Height-based virtualized load/unload window (viewport + top/bottom buffers)
 * - Character-level Range scroll anchoring (preserves reading line across
 *   chapter loads above, lazy images, font/size/width changes, window resize)
 * - Progress & scrubber computed via foliate-js SectionProgress + TOCProgress
 * - Exact foliate-js iframe sandbox (`allow-same-origin allow-scripts`, `scrolling="no"`)
 * - Isolated overlay keys so search highlights never collide with user highlights
 * - Does NOT touch SQLite or know about paginated mode.
 */
export function createContinuousScrollEngine(
  options: CreateContinuousScrollEngineOptions,
): ReaderEngineHandle {
  const {
    container,
    book,
    getColorHex,
    onShowAnnotation,
    callbacks,
  } = options;

  let currentSettings = options.initialSettings;
  let currentFontFaceCss = buildFontFaceCss(
    currentSettings.fontFamily,
    typeof window !== "undefined" ? window.location.href : "",
  );
  let destroyed = false;
  let lastLocation: ReaderEngineLocation | null = null;
  let suppressingRelocate = false;

  // Build linear section slots preserving original book.sections indices
  const rawSections = book.sections ?? [];
  const slots: LinearSlot[] = [];
  const bookIndexToSlot = new Map<number, number>();
  for (let i = 0; i < rawSections.length; i++) {
    const sec = rawSections[i];
    if (sec && sec.linear !== "no") {
      const slotIndex = slots.length;
      slots.push({ slotIndex, bookIndex: i, section: sec });
      bookIndexToSlot.set(i, slotIndex);
    }
  }

  // Progress calculators (same parameters as foliate-js/view.js)
  const sectionProgress = new SectionProgress(rawSections, 1500, 1600);
  const tocProgress = new TOCProgress();
  if (book.splitTOCHref && book.getTOCFragment) {
    void tocProgress.init({
      toc: book.toc ?? [],
      ids: rawSections.map((s) => s?.id),
      splitHref: book.splitTOCHref.bind(book),
      getFragment: book.getTOCFragment.bind(book),
    });
  }

  // Scroll container
  const scroller = document.createElement("div");
  scroller.dataset.continuousScrollEngine = "true";
  Object.assign(scroller.style, {
    position: "absolute",
    inset: "0",
    overflowY: "auto",
    overflowX: "hidden",
    overflowAnchor: "none",
    width: "100%",
    height: "100%",
  });

  const stack = document.createElement("div");
  Object.assign(stack.style, {
    display: "flex",
    flexDirection: "column",
    width: "100%",
  });
  scroller.appendChild(stack);
  container.appendChild(scroller);

  let lastWidth = scroller.getBoundingClientRect().width || window.innerWidth || 900;
  let lastHeight = scroller.getBoundingClientRect().height || window.innerHeight || 700;

  const heights: number[] = slots.map((slot) =>
    estimateSectionHeight({
      byteSize: slot.section.size,
      fontSize: currentSettings.fontSize,
      lineHeight: currentSettings.lineHeight,
      containerWidth: lastWidth,
      maxWidth: currentSettings.maxWidth,
    }),
  );

  const wrappers: HTMLDivElement[] = slots.map((slot) => {
    const div = document.createElement("div");
    div.dataset.sectionIndex = String(slot.bookIndex);
    Object.assign(div.style, {
      position: "relative",
      width: "100%",
      height: `${heights[slot.slotIndex]}px`,
      flex: "0 0 auto",
      overflow: "hidden",
    });
    stack.appendChild(div);
    return div;
  });

  // Keyed by slotIndex
  const mounted = new Map<number, MountedSectionState>();
  const loadingPromises = new Map<number, Promise<MountedSectionState | null>>();
  let activeAnchor: ContentAnchor | null = null;
  let scrollRafId: number | null = null;
  let resizeRafId: number | null = null;
  let relocateTimerId: number | null = null;

  const getSlotTopOffset = (slotIndex: number): number => {
    let y = 0;
    for (let i = 0; i < slotIndex && i < heights.length; i++) {
      y += heights[i];
    }
    return y;
  };

  const refreshAnchor = () => {
    const next = captureContentAnchor(scroller, mounted.values());
    if (next) {
      activeAnchor = next;
    }
  };

  const restoreAnchor = (anchor: ContentAnchor | null) => {
    if (!anchor) return;
    const state = mounted.get(anchor.sectionIndex);
    if (!state) return;
    const delta = computeAnchorScrollDelta(scroller, anchor, state.iframe);
    if (delta === null || Math.abs(delta) < 0.5) return;
    scroller.scrollTop += delta;
  };

  const emitRelocateNow = () => {
    if (destroyed || suppressingRelocate) return;
    const anchor = captureContentAnchor(scroller, mounted.values()) ?? activeAnchor;
    if (!anchor) return;
    activeAnchor = anchor;

    const state = mounted.get(anchor.sectionIndex);
    if (!state || !state.doc) return;

    const scrollerRect = scroller.getBoundingClientRect();
    const frameRect = state.iframe.getBoundingClientRect();
    const frameHeight = Math.max(1, frameRect.height);
    const sectionFraction = Math.max(
      0,
      Math.min(1, (scrollerRect.top - frameRect.top) / frameHeight),
    );
    const visibleFraction = Math.max(
      0,
      Math.min(1, (scrollerRect.height || lastHeight) / frameHeight),
    );

    const anchorRange =
      anchor.kind === "range"
        ? anchor.range
        : fragmentToRange(state.doc, anchor.element);

    const cfi = buildCfiFromRange(book, state.bookIndex, anchorRange) ?? undefined;
    const prog = sectionProgress.getProgress(
      state.bookIndex,
      sectionFraction,
      visibleFraction,
    );
    const tocItem = tocProgress.getProgress(state.bookIndex, anchorRange ?? undefined);

    const detail: FoliateRelocateDetail = {
      fraction: prog.fraction,
      cfi,
      tocItem,
      location: prog.location,
      section: prog.section,
    };
    lastLocation = toEngineLocation(detail);
    callbacks.onRelocate(detail);
  };

  const scheduleRelocate = () => {
    if (relocateTimerId !== null) {
      window.clearTimeout(relocateTimerId);
    }
    relocateTimerId = window.setTimeout(() => {
      relocateTimerId = null;
      emitRelocateNow();
    }, 120);
  };

  const applyDocLayout = (
    state: MountedSectionState,
    settings: ReaderSettings,
    fontFaceCss: string,
  ) => {
    const doc = state.doc;
    if (!doc?.documentElement || !doc.body) return;

    if (state.styleEl) {
      state.styleEl.textContent = buildReaderCss(settings, fontFaceCss);
    }

    const gap = Math.max(16, settings.margin);
    const columnWidth = settings.maxWidth > 0 ? settings.maxWidth : 10000;

    setStylesImportant(doc.documentElement, {
      "box-sizing": "border-box",
      padding: `0 ${gap}px`,
      "column-width": "auto",
      height: "auto",
      width: "auto",
      overflow: "hidden",
    });
    setStylesImportant(doc.body, {
      "max-width": `${columnWidth}px`,
      margin: "auto",
      "padding-top": `${settings.margin}px`,
      "padding-bottom": `${settings.margin}px`,
    });

    const maxImgHeight = Math.max(200, lastHeight - settings.margin * 2);
    for (const el of Array.from(doc.body.querySelectorAll("img, svg, video"))) {
      const htmlEl = el as HTMLElement;
      const computed = doc.defaultView?.getComputedStyle(htmlEl);
      const maxWidth = computed?.maxWidth;
      setStylesImportant(htmlEl, {
        "max-height": `${maxImgHeight}px`,
        "max-width": maxWidth && maxWidth !== "none" && maxWidth !== "0px" ? maxWidth : "100%",
        "object-fit": "contain",
        "box-sizing": "border-box",
      });
    }
  };

  const syncOverlayerBounds = (state: MountedSectionState, heightPx: number) => {
    if (!state.overlayer) return;
    const el = state.overlayer.element;
    el.style.left = "0";
    el.style.top = "0";
    el.style.width = "100%";
    el.style.height = `${heightPx}px`;
    state.overlayer.redraw();
  };

  const measureAndSyncHeight = (
    state: MountedSectionState,
    preserveAnchor = true,
  ): boolean => {
    if (destroyed || !state.doc?.documentElement) return false;
    const anchorBefore = preserveAnchor
      ? (captureContentAnchor(scroller, mounted.values()) ?? activeAnchor)
      : null;

    const rectHeight = state.doc.documentElement.getBoundingClientRect().height;
    const scrollHeight = state.doc.documentElement.scrollHeight;
    const measured = Math.max(64, Math.ceil(Math.max(rectHeight, scrollHeight)));
    const prev = heights[state.slotIndex];
    if (Math.abs(measured - prev) < 1) {
      syncOverlayerBounds(state, measured);
      return false;
    }

    heights[state.slotIndex] = measured;
    state.iframe.style.height = `${measured}px`;
    state.wrapper.style.height = `${measured}px`;
    syncOverlayerBounds(state, measured);

    if (preserveAnchor && anchorBefore) {
      restoreAnchor(anchorBefore);
    }
    return true;
  };

  const unmountSlot = (slotIndex: number) => {
    const state = mounted.get(slotIndex);
    if (!state) return;

    const anchorBefore = captureContentAnchor(scroller, mounted.values()) ?? activeAnchor;

    state.resizeObserver?.disconnect();
    state.cleanupListeners();
    state.cleanupExternal?.();
    state.overlayer?.element.remove();
    state.iframe.remove();
    mounted.delete(slotIndex);

    try {
      state.section.unload?.();
    } catch {
      // ignore unload errors
    }

    if (anchorBefore && anchorBefore.sectionIndex !== slotIndex) {
      restoreAnchor(anchorBefore);
    }
  };

  const mountSlot = (
    slotIndex: number,
    forceKeep = false,
  ): Promise<MountedSectionState | null> => {
    if (destroyed || slotIndex < 0 || slotIndex >= slots.length) {
      return Promise.resolve(null);
    }
    const existing = mounted.get(slotIndex);
    if (existing) return Promise.resolve(existing);

    const inflight = loadingPromises.get(slotIndex);
    if (inflight) return inflight;

    const slot = slots[slotIndex];
    if (!slot?.section.load) return Promise.resolve(null);

    const promise = (async (): Promise<MountedSectionState | null> => {
      try {
        const src = await slot.section.load!();
        if (destroyed || !src) return null;

        if (!forceKeep) {
          const winCheck = computeLoadWindow({
            heights,
            scrollTop: scroller.scrollTop,
            viewportHeight: scroller.clientHeight || lastHeight,
            mountedIndices: new Set(mounted.keys()),
          });
          if (!winCheck.toMount.includes(slotIndex)) {
            slot.section.unload?.();
            return null;
          }
        }

        const wrapper = wrappers[slotIndex];
        const iframe = document.createElement("iframe");
        // Exact foliate-js paginator.js attributes — no extra sandbox permissions
        iframe.setAttribute("sandbox", "allow-same-origin allow-scripts");
        iframe.setAttribute("scrolling", "no");
        Object.assign(iframe.style, {
          overflow: "hidden",
          border: "0",
          display: "block",
          width: "100%",
          height: `${heights[slotIndex]}px`,
        });

        const state: MountedSectionState = {
          index: slotIndex,
          slotIndex,
          bookIndex: slot.bookIndex,
          section: slot.section,
          wrapper,
          iframe,
          doc: null,
          styleEl: null,
          overlayer: null,
          resizeObserver: null,
          cleanupListeners: () => {},
          cleanupExternal: null,
        };
        mounted.set(slotIndex, state);

        await new Promise<void>((resolve) => {
          const onLoad = () => {
            if (destroyed || !mounted.has(slotIndex)) {
              resolve();
              return;
            }
            const doc = iframe.contentDocument;
            if (!doc) {
              resolve();
              return;
            }
            state.doc = doc;

            if (doc.head) {
              const styleBefore = doc.createElement("style");
              doc.head.prepend(styleBefore);
              const styleAfter = doc.createElement("style");
              doc.head.append(styleAfter);
              state.styleEl = styleAfter;
            }

            // Attach SVG Overlayer for highlights & search matches
            const overlayer = new Overlayer();
            wrapper.appendChild(overlayer.element);
            state.overlayer = overlayer;

            applyDocLayout(state, currentSettings, currentFontFaceCss);
            measureAndSyncHeight(state, !forceKeep);

            const onDocClick = (ev: MouseEvent) => {
              const [key, range] = overlayer.hitTest(ev);
              if (key && range && !isSearchOverlayKey(key)) {
                onShowAnnotation({
                  value: key,
                  index: slot.bookIndex,
                  range,
                });
              }
            };
            doc.addEventListener("click", onDocClick, false);

            const onImgLoad = (ev: Event) => {
              const target = ev.target as Element | null;
              if (!target || target.tagName.toLowerCase() !== "img") return;
              measureAndSyncHeight(state, true);
            };
            doc.addEventListener("load", onImgLoad, true);

            state.cleanupListeners = () => {
              doc.removeEventListener("click", onDocClick, false);
              doc.removeEventListener("load", onImgLoad, true);
            };

            const ro = new ResizeObserver(() => {
              measureAndSyncHeight(state, true);
            });
            if (doc.body) {
              ro.observe(doc.body);
            }
            state.resizeObserver = ro;

            void doc.fonts?.ready.then(() => {
              if (!destroyed && mounted.has(slotIndex)) {
                measureAndSyncHeight(state, true);
              }
            });

            // Notify coordinator to attach shared sectionInteractions & sync overlays
            const extCleanup = callbacks.onSectionLoad({ doc, index: slot.bookIndex });
            if (typeof extCleanup === "function") {
              state.cleanupExternal = extCleanup;
            }

            if (!activeAnchor) {
              refreshAnchor();
            }
            resolve();
          };

          iframe.addEventListener("load", onLoad, { once: true });
          iframe.src = src;
          wrapper.appendChild(iframe);
        });

        return mounted.get(slotIndex) ?? null;
      } finally {
        loadingPromises.delete(slotIndex);
      }
    })();

    loadingPromises.set(slotIndex, promise);
    return promise;
  };

  const updateWindow = () => {
    if (destroyed) return;
    const viewportHeight = scroller.clientHeight || lastHeight;
    const result = computeLoadWindow({
      heights,
      scrollTop: scroller.scrollTop,
      viewportHeight,
      mountedIndices: new Set(mounted.keys()),
    });

    for (const idx of result.toUnmount) {
      unmountSlot(idx);
    }
    for (const idx of result.toMount) {
      void mountSlot(idx, false);
    }
  };

  const onScroll = () => {
    if (destroyed) return;
    refreshAnchor();
    scheduleRelocate();
    if (scrollRafId !== null) return;
    scrollRafId = window.requestAnimationFrame(() => {
      scrollRafId = null;
      updateWindow();
    });
  };
  scroller.addEventListener("scroll", onScroll, { passive: true });

  const invalidateAndReflow = (
    nextSettings: ReaderSettings,
    nextFontFaceCss: string,
    nextWidth: number,
    nextHeight: number,
  ) => {
    const anchorBefore = captureContentAnchor(scroller, mounted.values()) ?? activeAnchor;

    currentSettings = nextSettings;
    currentFontFaceCss = nextFontFaceCss;
    lastWidth = nextWidth;
    lastHeight = nextHeight;

    for (let i = 0; i < slots.length; i++) {
      if (!mounted.has(i)) {
        heights[i] = estimateSectionHeight({
          byteSize: slots[i].section.size,
          fontSize: currentSettings.fontSize,
          lineHeight: currentSettings.lineHeight,
          containerWidth: lastWidth,
          maxWidth: currentSettings.maxWidth,
        });
        wrappers[i].style.height = `${heights[i]}px`;
      }
    }

    for (const state of mounted.values()) {
      applyDocLayout(state, currentSettings, currentFontFaceCss);
      measureAndSyncHeight(state, false);
    }

    restoreAnchor(anchorBefore);
    window.requestAnimationFrame(() => {
      if (destroyed) return;
      for (const state of mounted.values()) {
        measureAndSyncHeight(state, false);
      }
      restoreAnchor(anchorBefore);
      updateWindow();
      emitRelocateNow();
    });
  };

  let containerResizeObserver: ResizeObserver | null = null;
  if (typeof ResizeObserver !== "undefined") {
    containerResizeObserver = new ResizeObserver((entries) => {
      if (resizeRafId !== null) {
        window.cancelAnimationFrame(resizeRafId);
      }
      const entry = entries[0]?.contentRect;
      resizeRafId = window.requestAnimationFrame(() => {
        resizeRafId = null;
        if (destroyed) return;
        const w = scroller.getBoundingClientRect().width || entry?.width || lastWidth;
        const h = scroller.getBoundingClientRect().height || entry?.height || lastHeight;
        if (Math.abs(w - lastWidth) < 2 && Math.abs(h - lastHeight) < 2) return;
        invalidateAndReflow(currentSettings, currentFontFaceCss, w, h);
      });
    });
    containerResizeObserver.observe(scroller);
  }

  const resolveTarget = (
    target: string | number,
  ): { bookIndex: number; anchor?: (doc: Document) => Range | Element } | null => {
    if (typeof target === "number") {
      return { bookIndex: target };
    }
    const cfiResolved = resolveCfiOnBook(book, target);
    if (cfiResolved) {
      return { bookIndex: cfiResolved.index, anchor: cfiResolved.anchor };
    }
    const hrefResolved = book.resolveHref?.(target);
    if (hrefResolved) {
      return { bookIndex: hrefResolved.index, anchor: hrefResolved.anchor };
    }
    return null;
  };

  const scrollToSlotPosition = async (
    slotIndex: number,
    computeOffsetInDoc: (doc: Document, height: number) => number,
  ) => {
    if (destroyed || slotIndex < 0 || slotIndex >= slots.length) return;
    suppressingRelocate = true;
    try {
      scroller.scrollTop = getSlotTopOffset(slotIndex);
      const state = await mountSlot(slotIndex, true);
      if (destroyed || !state || !state.doc) return;

      measureAndSyncHeight(state, false);
      const slotTop = getSlotTopOffset(slotIndex);
      const innerOffset = computeOffsetInDoc(state.doc, heights[slotIndex]);
      scroller.scrollTop = Math.max(0, slotTop + innerOffset);

      updateWindow();
      refreshAnchor();
    } finally {
      suppressingRelocate = false;
    }
    emitRelocateNow();
  };

  const getDrawConfig = (annotation: FoliateAnnotation) => {
    if (annotation.color === SEARCH_ACTIVE_COLOR) {
      return { drawFn: Overlayer.highlight, opts: { color: SEARCH_ACTIVE_RGBA } };
    }
    if (annotation.color === SEARCH_ALL_COLOR) {
      return { drawFn: Overlayer.highlight, opts: { color: SEARCH_ALL_RGBA } };
    }
    const hex = getColorHex(annotation.color);
    const drawFn =
      annotation.style === "underline"
        ? Overlayer.underline
        : annotation.style === "squiggly"
          ? Overlayer.squiggly
          : Overlayer.highlight;
    return { drawFn, opts: { color: hex, width: 2 } };
  };

  return {
    async goTo(target: string | number) {
      if (destroyed) return;
      const resolved = resolveTarget(target);
      if (!resolved) return;
      const slotIndex = bookIndexToSlot.get(resolved.bookIndex);
      if (slotIndex === undefined) return;

      await scrollToSlotPosition(slotIndex, (doc) => {
        if (!resolved.anchor) return 0;
        try {
          const frag = resolved.anchor(doc);
          const range = fragmentToRange(doc, frag);
          if (!range) return 0;
          const rect = range.getBoundingClientRect();
          return Math.max(0, rect.top - 24);
        } catch {
          return 0;
        }
      });
    },

    async goToFraction(fraction: number) {
      if (destroyed) return;
      const clamped = Math.max(0, Math.min(1, fraction));
      const [bookIndex, anchorFrac] = sectionProgress.getSection(clamped);
      const slotIndex = bookIndexToSlot.get(bookIndex);
      if (slotIndex === undefined) return;

      await scrollToSlotPosition(slotIndex, (_doc, h) =>
        Math.max(0, Math.round(anchorFrac * h)),
      );
    },

    async next() {
      if (destroyed) return;
      const step = Math.max(120, Math.round((scroller.clientHeight || lastHeight) * 0.88));
      const maxTop = Math.max(0, scroller.scrollHeight - (scroller.clientHeight || lastHeight));
      scroller.scrollTop = Math.min(maxTop, scroller.scrollTop + step);
    },

    async prev() {
      if (destroyed) return;
      const step = Math.max(120, Math.round((scroller.clientHeight || lastHeight) * 0.88));
      scroller.scrollTop = Math.max(0, scroller.scrollTop - step);
    },

    getLocation() {
      return lastLocation;
    },

    applySettings(
      settings: ReaderSettings,
      _effective: EffectiveLayout,
      fontFaceCss: string,
    ) {
      if (destroyed) return;
      const layoutMetricsChanged =
        settings.fontSize !== currentSettings.fontSize ||
        settings.fontFamily !== currentSettings.fontFamily ||
        settings.lineHeight !== currentSettings.lineHeight ||
        settings.letterSpacing !== currentSettings.letterSpacing ||
        settings.margin !== currentSettings.margin ||
        settings.maxWidth !== currentSettings.maxWidth;

      if (layoutMetricsChanged) {
        invalidateAndReflow(settings, fontFaceCss, lastWidth, lastHeight);
      } else {
        currentSettings = settings;
        currentFontFaceCss = fontFaceCss;
        for (const state of mounted.values()) {
          applyDocLayout(state, currentSettings, currentFontFaceCss);
        }
      }
    },

    async addOverlay(annotation: FoliateAnnotation) {
      if (destroyed) return;
      const resolved = resolveCfiOnBook(book, annotation.value);
      if (!resolved) return;
      const slotIndex = bookIndexToSlot.get(resolved.index);
      if (slotIndex === undefined) return;
      const state = mounted.get(slotIndex);
      if (!state?.doc || !state.overlayer) return;

      try {
        const frag = resolved.anchor(state.doc);
        const range = fragmentToRange(state.doc, frag);
        if (!range) return;
        const key = annotation.key ?? annotation.value;
        const { drawFn, opts } = getDrawConfig(annotation);
        state.overlayer.add(key, range, drawFn, opts);
      } catch {
        // Ignore stale CFI range in unloaded/modified DOM
      }
    },

    async removeOverlay(annotation: FoliateAnnotation) {
      if (destroyed) return;
      const key = annotation.key ?? annotation.value;
      const resolved = resolveCfiOnBook(book, annotation.value);
      if (resolved) {
        const slotIndex = bookIndexToSlot.get(resolved.index);
        if (slotIndex !== undefined) {
          mounted.get(slotIndex)?.overlayer?.remove(key);
          return;
        }
      }
      for (const state of mounted.values()) {
        state.overlayer?.remove(key);
      }
    },

    destroy() {
      if (destroyed) return;
      destroyed = true;
      if (scrollRafId !== null) window.cancelAnimationFrame(scrollRafId);
      if (resizeRafId !== null) window.cancelAnimationFrame(resizeRafId);
      if (relocateTimerId !== null) window.clearTimeout(relocateTimerId);
      containerResizeObserver?.disconnect();
      scroller.removeEventListener("scroll", onScroll);
      for (const slotIndex of Array.from(mounted.keys())) {
        unmountSlot(slotIndex);
      }
      scroller.remove();
    },
  };
}
