import type { FoliateBook, FoliateBookSection } from "@/features/reader/foliate";
import { buildFontFaceCss } from "@/features/reader/readerFonts";
import { buildReaderCss } from "@/features/reader/readerStyles";
import type { ReaderSettings } from "@/store/useAppStore";
import {
  captureContentAnchor,
  computeAnchorScrollDelta,
  getAnchorTopInDoc,
  type ContentAnchor,
  type MountedSectionRef,
} from "@/features/reader/engine/continuousScrollSpike/scrollAnchor";
import {
  computeLoadWindow,
  estimateSectionHeight,
} from "@/features/reader/engine/continuousScrollSpike/windowing";

export const CONTINUOUS_SCROLL_SPIKE_KEY = "northpad_dev_continuous_scroll";

export function isContinuousScrollSpikeEnabled(): boolean {
  if (typeof window === "undefined") return false;
  try {
    if (
      (window as unknown as Record<string, unknown>).__NORTHPAD_DEV_CONTINUOUS_SCROLL__ === true
    ) {
      return true;
    }
    return window.localStorage?.getItem(CONTINUOUS_SCROLL_SPIKE_KEY) === "1";
  } catch {
    return false;
  }
}

export interface ContinuousScrollSpikeStats {
  totalSections: number;
  mountedIframes: number;
  maxMountedIframes: number;
  totalLoads: number;
  totalUnloads: number;
  anchorRestores: number;
  maxAnchorResidualDriftPx: number;
  lastAnchorDeltaPx: number;
  imageLoadsDetected: number;
  imageLoadsAboveAnchor: number;
  imageLoadsBelowAnchor: number;
  iframeWheelEvents: number;
  iframeWheelScrolledOuterCount: number;
  iframeWheelNoScrollCount: number;
  wheelForwardEnabled: boolean;
  scrollTop: number;
  viewportHeight: number;
  totalScrollHeight: number;
}

export interface ContinuousScrollSpikeHandle {
  applySettings(settings: ReaderSettings): void;
  getStats(): ContinuousScrollSpikeStats;
  setWheelForward(enabled: boolean): void;
  resetStats(): void;
  destroy(): void;
}

interface MountedSectionState extends MountedSectionRef {
  section: FoliateBookSection;
  styleEl: HTMLStyleElement | null;
  resizeObserver: ResizeObserver | null;
  cleanupListeners: () => void;
  loaded: boolean;
}

function setStylesImportant(el: HTMLElement, styles: Record<string, string>) {
  for (const [k, v] of Object.entries(styles)) {
    el.style.setProperty(k, v, "important");
  }
}

/**
 * Minimal pre-Phase 2 spike for continuous vertical scrolling across multiple
 * EPUB sections on WebKitGTK. Reuses foliate-js's exact section load/unload,
 * CSS styling, and iframe sandbox attributes (`allow-same-origin allow-scripts`,
 * `scrolling="no"`). Activated ONLY via dev flag; no user-facing UI changes.
 */
export function createContinuousScrollSpike(options: {
  container: HTMLElement;
  book: FoliateBook;
  initialSettings: ReaderSettings;
}): ContinuousScrollSpikeHandle {
  const { container, book } = options;
  let currentSettings = options.initialSettings;
  let destroyed = false;
  let wheelForwardEnabled = false;

  // Filter to linear sections (same convention as foliate-js paginator)
  const sections: FoliateBookSection[] = (book.sections ?? []).filter(
    (s) => s && s.linear !== "no",
  );

  // Scroller element filling container
  const scroller = document.createElement("div");
  scroller.dataset.continuousScrollSpike = "true";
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

  // Per-section heights & placeholder wrappers
  const measuredHeights = new Map<number, number>();
  const heights: number[] = sections.map((sec) =>
    estimateSectionHeight({
      byteSize: sec.size,
      fontSize: currentSettings.fontSize,
      lineHeight: currentSettings.lineHeight,
      containerWidth: lastWidth,
      maxWidth: currentSettings.maxWidth,
    }),
  );

  const wrappers: HTMLDivElement[] = sections.map((_, i) => {
    const div = document.createElement("div");
    div.dataset.sectionIndex = String(i);
    Object.assign(div.style, {
      position: "relative",
      width: "100%",
      height: `${heights[i]}px`,
      flex: "0 0 auto",
      overflow: "hidden",
    });
    stack.appendChild(div);
    return div;
  });

  const mounted = new Map<number, MountedSectionState>();
  const loadingIndices = new Set<number>();
  let activeAnchor: ContentAnchor | null = null;
  let scrollRafId: number | null = null;
  let resizeRafId: number | null = null;

  // Telemetry stats for WebKitGTK verification
  let maxMountedIframes = 0;
  let totalLoads = 0;
  let totalUnloads = 0;
  let anchorRestores = 0;
  let maxAnchorResidualDriftPx = 0;
  let lastAnchorDeltaPx = 0;
  let imageLoadsDetected = 0;
  let imageLoadsAboveAnchor = 0;
  let imageLoadsBelowAnchor = 0;
  let iframeWheelEvents = 0;
  let iframeWheelScrolledOuterCount = 0;
  let iframeWheelNoScrollCount = 0;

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
    anchorRestores++;
    lastAnchorDeltaPx = Math.round(delta * 100) / 100;

    // Measure residual drift immediately after compensation
    const residual = computeAnchorScrollDelta(scroller, anchor, state.iframe);
    if (residual !== null) {
      maxAnchorResidualDriftPx = Math.max(
        maxAnchorResidualDriftPx,
        Math.round(Math.abs(residual) * 100) / 100,
      );
    }
  };

  const applyDocLayout = (state: MountedSectionState, settings: ReaderSettings) => {
    const doc = state.doc;
    if (!doc?.documentElement || !doc.body) return;

    const fontFaceCss = buildFontFaceCss(settings.fontFamily, window.location.href);
    const readerCss = buildReaderCss(settings, fontFaceCss);
    if (state.styleEl) {
      state.styleEl.textContent = readerCss;
    }

    const gap = Math.max(16, settings.margin);
    const columnWidth = settings.maxWidth > 0 ? settings.maxWidth : 10000;

    // Match foliate-js paginator.js View.scrolled()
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

    // Match foliate-js paginator.js View.setImageSize()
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

  const measureAndSyncHeight = (
    state: MountedSectionState,
    preserveAnchor = true,
  ): boolean => {
    if (destroyed || !state.doc?.documentElement) return false;
    const anchorBefore = preserveAnchor
      ? (captureContentAnchor(scroller, mounted.values()) ?? activeAnchor)
      : null;

    // Measure full content height of the section document
    const rectHeight = state.doc.documentElement.getBoundingClientRect().height;
    const scrollHeight = state.doc.documentElement.scrollHeight;
    const measured = Math.max(64, Math.ceil(Math.max(rectHeight, scrollHeight)));
    const prev = heights[state.index];
    if (Math.abs(measured - prev) < 1) return false;

    heights[state.index] = measured;
    measuredHeights.set(state.index, measured);
    state.iframe.style.height = `${measured}px`;
    state.wrapper.style.height = `${measured}px`;

    if (preserveAnchor && anchorBefore) {
      restoreAnchor(anchorBefore);
    }
    return true;
  };

  const unmountSection = (index: number) => {
    const state = mounted.get(index);
    if (!state) return;

    const anchorBefore = captureContentAnchor(scroller, mounted.values()) ?? activeAnchor;

    state.resizeObserver?.disconnect();
    state.cleanupListeners();
    state.iframe.remove();
    mounted.delete(index);
    totalUnloads++;

    try {
      state.section.unload?.();
    } catch {
      // ignore unload errors
    }

    if (anchorBefore && anchorBefore.sectionIndex !== index) {
      restoreAnchor(anchorBefore);
    }
  };

  const mountSection = async (index: number) => {
    if (destroyed || mounted.has(index) || loadingIndices.has(index)) return;
    const section = sections[index];
    if (!section?.load) return;

    loadingIndices.add(index);
    try {
      const src = await section.load();
      if (destroyed || !src) return;

      // Re-check if still within keep window before creating iframe
      const winCheck = computeLoadWindow({
        heights,
        scrollTop: scroller.scrollTop,
        viewportHeight: scroller.clientHeight || lastHeight,
        mountedIndices: new Set(mounted.keys()),
      });
      if (!winCheck.toMount.includes(index)) {
        section.unload?.();
        return;
      }

      const wrapper = wrappers[index];
      const iframe = document.createElement("iframe");
      // Exact foliate-js paginator.js attributes — no extra sandbox permissions
      iframe.setAttribute("sandbox", "allow-same-origin allow-scripts");
      iframe.setAttribute("scrolling", "no");
      Object.assign(iframe.style, {
        overflow: "hidden",
        border: "0",
        display: "block",
        width: "100%",
        height: `${heights[index]}px`,
      });

      const state: MountedSectionState = {
        index,
        section,
        wrapper,
        iframe,
        doc: null,
        styleEl: null,
        resizeObserver: null,
        cleanupListeners: () => {},
        loaded: false,
      };
      mounted.set(index, state);
      totalLoads++;
      maxMountedIframes = Math.max(maxMountedIframes, mounted.size);

      await new Promise<void>((resolve) => {
        const onLoad = () => {
          if (destroyed || !mounted.has(index)) {
            resolve();
            return;
          }
          const doc = iframe.contentDocument;
          if (!doc) {
            resolve();
            return;
          }
          state.doc = doc;
          state.loaded = true;

          // Match foliate-js paginator.js style injection
          if (doc.head) {
            const styleBefore = doc.createElement("style");
            doc.head.prepend(styleBefore);
            const styleAfter = doc.createElement("style");
            doc.head.append(styleAfter);
            state.styleEl = styleAfter;
          }

          applyDocLayout(state, currentSettings);
          measureAndSyncHeight(state, true);

          // Observe body resize (lazy images, font swaps, dynamic layout)
          const ro = new ResizeObserver(() => {
            measureAndSyncHeight(state, true);
          });
          if (doc.body) {
            ro.observe(doc.body);
          }
          state.resizeObserver = ro;

          // Explicit capture listener for lazy-loaded images
          const onImgLoad = (ev: Event) => {
            const target = ev.target as Element | null;
            if (!target || target.tagName.toLowerCase() !== "img") return;
            imageLoadsDetected++;
            const currentAnchor = captureContentAnchor(scroller, mounted.values()) ?? activeAnchor;
            if (currentAnchor) {
              if (index < currentAnchor.sectionIndex) {
                imageLoadsAboveAnchor++;
              } else if (index > currentAnchor.sectionIndex) {
                imageLoadsBelowAnchor++;
              } else {
                const imgTop = target.getBoundingClientRect().top;
                const anchorTop = getAnchorTopInDoc(currentAnchor);
                if (imgTop < anchorTop) imageLoadsAboveAnchor++;
                else imageLoadsBelowAnchor++;
              }
            }
            measureAndSyncHeight(state, true);
          };
          doc.addEventListener("load", onImgLoad, true);

          // Telemetry + optional forwarding for WebKitGTK iframe wheel behavior
          const onDocWheel = (ev: WheelEvent) => {
            if (ev.ctrlKey || ev.metaKey) return;
            iframeWheelEvents++;
            const beforeTop = scroller.scrollTop;
            if (wheelForwardEnabled) {
              ev.preventDefault();
              scroller.scrollTop += ev.deltaY;
              iframeWheelScrolledOuterCount++;
              return;
            }
            window.requestAnimationFrame(() => {
              if (destroyed) return;
              if (Math.abs(scroller.scrollTop - beforeTop) > 0.5) {
                iframeWheelScrolledOuterCount++;
              } else if (
                Math.abs(ev.deltaY) >= 4 &&
                ((ev.deltaY > 0 &&
                  scroller.scrollTop + scroller.clientHeight < scroller.scrollHeight - 2) ||
                  (ev.deltaY < 0 && scroller.scrollTop > 2))
              ) {
                iframeWheelNoScrollCount++;
              }
            });
          };
          doc.addEventListener("wheel", onDocWheel, { passive: false });

          state.cleanupListeners = () => {
            doc.removeEventListener("load", onImgLoad, true);
            doc.removeEventListener("wheel", onDocWheel);
          };

          void doc.fonts?.ready.then(() => {
            if (!destroyed && mounted.has(index)) {
              measureAndSyncHeight(state, true);
            }
          });

          if (!activeAnchor) {
            refreshAnchor();
          }
          resolve();
        };

        iframe.addEventListener("load", onLoad, { once: true });
        iframe.src = src;
        wrapper.appendChild(iframe);
      });
    } finally {
      loadingIndices.delete(index);
    }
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
      unmountSection(idx);
    }
    for (const idx of result.toMount) {
      void mountSection(idx);
    }
  };

  const onScroll = () => {
    if (destroyed) return;
    refreshAnchor();
    if (scrollRafId !== null) return;
    scrollRafId = window.requestAnimationFrame(() => {
      scrollRafId = null;
      updateWindow();
    });
  };
  scroller.addEventListener("scroll", onScroll, { passive: true });

  const invalidateAndReflow = (nextSettings: ReaderSettings, nextWidth: number, nextHeight: number) => {
    const anchorBefore = captureContentAnchor(scroller, mounted.values()) ?? activeAnchor;

    currentSettings = nextSettings;
    lastWidth = nextWidth;
    lastHeight = nextHeight;

    // Drop stale cached heights for unmounted sections and re-estimate
    measuredHeights.clear();
    for (let i = 0; i < sections.length; i++) {
      if (!mounted.has(i)) {
        heights[i] = estimateSectionHeight({
          byteSize: sections[i].size,
          fontSize: currentSettings.fontSize,
          lineHeight: currentSettings.lineHeight,
          containerWidth: lastWidth,
          maxWidth: currentSettings.maxWidth,
        });
        wrappers[i].style.height = `${heights[i]}px`;
      }
    }

    // Re-style and re-measure all currently mounted iframes
    for (const state of mounted.values()) {
      applyDocLayout(state, currentSettings);
      measureAndSyncHeight(state, false);
    }

    // Restore reading anchor after reflow
    restoreAnchor(anchorBefore);
    window.requestAnimationFrame(() => {
      if (destroyed) return;
      for (const state of mounted.values()) {
        measureAndSyncHeight(state, false);
      }
      restoreAnchor(anchorBefore);
      updateWindow();
    });
  };

  const containerResizeObserver = new ResizeObserver((entries) => {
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
      invalidateAndReflow(currentSettings, w, h);
    });
  });
  containerResizeObserver.observe(scroller);

  // Initial load window
  updateWindow();

  const handle: ContinuousScrollSpikeHandle = {
    applySettings(nextSettings: ReaderSettings) {
      if (destroyed) return;
      const layoutMetricsChanged =
        nextSettings.fontSize !== currentSettings.fontSize ||
        nextSettings.fontFamily !== currentSettings.fontFamily ||
        nextSettings.lineHeight !== currentSettings.lineHeight ||
        nextSettings.letterSpacing !== currentSettings.letterSpacing ||
        nextSettings.margin !== currentSettings.margin ||
        nextSettings.maxWidth !== currentSettings.maxWidth;

      if (layoutMetricsChanged) {
        invalidateAndReflow(nextSettings, lastWidth, lastHeight);
      } else {
        currentSettings = nextSettings;
        for (const state of mounted.values()) {
          applyDocLayout(state, currentSettings);
        }
      }
    },
    getStats(): ContinuousScrollSpikeStats {
      return {
        totalSections: sections.length,
        mountedIframes: mounted.size,
        maxMountedIframes,
        totalLoads,
        totalUnloads,
        anchorRestores,
        maxAnchorResidualDriftPx,
        lastAnchorDeltaPx,
        imageLoadsDetected,
        imageLoadsAboveAnchor,
        imageLoadsBelowAnchor,
        iframeWheelEvents,
        iframeWheelScrolledOuterCount,
        iframeWheelNoScrollCount,
        wheelForwardEnabled,
        scrollTop: Math.round(scroller.scrollTop),
        viewportHeight: Math.round(scroller.clientHeight || lastHeight),
        totalScrollHeight: Math.round(scroller.scrollHeight),
      };
    },
    setWheelForward(enabled: boolean) {
      wheelForwardEnabled = enabled;
    },
    resetStats() {
      maxMountedIframes = mounted.size;
      totalLoads = 0;
      totalUnloads = 0;
      anchorRestores = 0;
      maxAnchorResidualDriftPx = 0;
      lastAnchorDeltaPx = 0;
      imageLoadsDetected = 0;
      imageLoadsAboveAnchor = 0;
      imageLoadsBelowAnchor = 0;
      iframeWheelEvents = 0;
      iframeWheelScrolledOuterCount = 0;
      iframeWheelNoScrollCount = 0;
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      if (scrollRafId !== null) window.cancelAnimationFrame(scrollRafId);
      if (resizeRafId !== null) window.cancelAnimationFrame(resizeRafId);
      containerResizeObserver.disconnect();
      scroller.removeEventListener("scroll", onScroll);
      for (const idx of Array.from(mounted.keys())) {
        unmountSection(idx);
      }
      scroller.remove();
      const win = window as unknown as Record<string, unknown>;
      if (win.__continuousScrollSpike === handle) {
        delete win.__continuousScrollSpike;
      }
    },
  };

  (window as unknown as Record<string, unknown>).__continuousScrollSpike = handle;
  return handle;
}
