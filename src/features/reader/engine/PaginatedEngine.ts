import { Overlayer } from "foliate-js/overlayer.js";
import {
  SEARCH_ACTIVE_COLOR,
  SEARCH_ACTIVE_RGBA,
  SEARCH_ALL_COLOR,
  SEARCH_ALL_RGBA,
} from "@/features/reader/annotationSync";
import type {
  FoliateAnnotation,
  FoliateRelocateDetail,
  FoliateViewElement,
} from "@/features/reader/foliate";
import {
  resolveCfiOnBook,
  toEngineLocation,
} from "@/features/reader/engine/locationCodec";
import type {
  ReaderEngineCallbacks,
  ReaderEngineHandle,
  ReaderEngineLocation,
} from "@/features/reader/engine/types";
import { buildFontFaceCss } from "@/features/reader/readerFonts";
import {
  resolveEffectiveLayout,
  type EffectiveLayout,
} from "@/features/reader/readerLayout";
import { buildReaderCss } from "@/features/reader/readerStyles";
import type { ReaderSettings } from "@/store/useAppStore";

export interface CreatePaginatedEngineOptions {
  view: FoliateViewElement;
  container: HTMLElement | null;
  getSettings: () => ReaderSettings;
  getEffectiveLayout: () => EffectiveLayout;
  onEffectiveLayoutChange: (next: EffectiveLayout) => void;
  isLightboxOpen: () => boolean;
  onWheelTurnStart: () => void;
  callbacks: ReaderEngineCallbacks;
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

/**
 * Paginated reading engine wrapping <foliate-view>.
 * Owns renderer settings, silent CFI restoration on reflow/resize,
 * ResizeObserver for responsive 1/2-column spread, and paginated wheel paging.
 * Does NOT know about continuous scroll mode, search execution, or SQLite.
 */
export function createPaginatedEngine(
  options: CreatePaginatedEngineOptions,
): ReaderEngineHandle {
  const {
    view,
    container,
    getSettings,
    getEffectiveLayout,
    onEffectiveLayoutChange,
    isLightboxOpen,
    onWheelTurnStart,
    callbacks,
  } = options;

  let destroyed = false;
  let lastLocation: ReaderEngineLocation | null = null;
  let prevSettings: ReaderSettings | null = null;
  let prevEffective: EffectiveLayout | null = null;
  let lastWheelTurn = 0;
  let wheelTurning = false;
  let resizeRafId: number | null = null;
  const docWheelCleanups: Array<() => void> = [];

  const handlePaginatedWheel = (e: WheelEvent, fromBookDoc: boolean) => {
    if (destroyed || isLightboxOpen()) return;
    if (e.ctrlKey || e.metaKey) return;
    if (getEffectiveLayout().flow !== "paginated") return;

    if (!fromBookDoc) {
      const target = e.target as Node | null;
      if (!target || !view.contains(target)) return;
    }

    const primaryDelta = Math.abs(e.deltaY) >= Math.abs(e.deltaX) ? e.deltaY : e.deltaX;
    if (Math.abs(primaryDelta) < 4) return;

    e.preventDefault();
    const now = Date.now();
    if (wheelTurning || now - lastWheelTurn < 180) return;
    lastWheelTurn = now;
    wheelTurning = true;
    onWheelTurnStart();
    const navPromise = primaryDelta > 0 ? view.next() : view.prev();
    void navPromise.finally(() => {
      wheelTurning = false;
    });
  };

  const handleWindowWheel = (e: WheelEvent) => handlePaginatedWheel(e, false);
  const handleDocWheel = (e: WheelEvent) => handlePaginatedWheel(e, true);

  const handleRelocate = (e: Event) => {
    const detail = (e as CustomEvent<FoliateRelocateDetail>).detail;
    if (!detail) return;
    lastLocation = toEngineLocation(detail);
    callbacks.onRelocate(detail);
  };

  const handleLoad = (e: Event) => {
    const detail = (e as CustomEvent<{ doc?: Document; index?: number }>).detail;
    const doc = detail?.doc;
    const index = detail?.index;
    if (!doc || typeof index !== "number") return;

    doc.addEventListener("wheel", handleDocWheel, { passive: false, capture: true });
    docWheelCleanups.push(() => {
      doc.removeEventListener("wheel", handleDocWheel, { capture: true });
    });

    const extCleanup = callbacks.onSectionLoad({ doc, index });
    if (typeof extCleanup === "function") {
      docWheelCleanups.push(extCleanup);
    }
  };

  view.addEventListener("relocate", handleRelocate);
  view.addEventListener("load", handleLoad);
  window.addEventListener("wheel", handleWindowWheel, { passive: false, capture: true });

  let resizeObserver: ResizeObserver | null = null;
  if (container && typeof ResizeObserver !== "undefined") {
    resizeObserver = new ResizeObserver((entries) => {
      if (resizeRafId !== null) {
        window.cancelAnimationFrame(resizeRafId);
      }
      const entryWidth = entries[0]?.contentRect.width;
      resizeRafId = window.requestAnimationFrame(() => {
        resizeRafId = null;
        if (destroyed || !view.renderer) return;
        const width = container.getBoundingClientRect().width || entryWidth || 0;
        if (!width) return;

        const settings = getSettings();
        const currentEffective = getEffectiveLayout();
        const nextEffective = resolveEffectiveLayout(
          settings.layoutMode,
          width,
          currentEffective.columns,
        );
        const layoutChanged =
          nextEffective.flow !== currentEffective.flow ||
          nextEffective.columns !== currentEffective.columns;

        if (!layoutChanged && nextEffective.columns !== 2) {
          return;
        }

        const savedCfi = layoutChanged
          ? (lastLocation?.cfi ?? view.lastLocation?.cfi ?? null)
          : null;

        if (layoutChanged) {
          onEffectiveLayoutChange(nextEffective);
        }

        prevSettings = settings;
        prevEffective = nextEffective;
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
    resizeObserver.observe(container);
  }

  return {
    goTo(target: string | number) {
      return view.goTo(target);
    },
    goToFraction(fraction: number) {
      return view.goToFraction(fraction);
    },
    next() {
      return view.next();
    },
    prev() {
      return view.prev();
    },
    getLocation() {
      return lastLocation ?? toEngineLocation(view.lastLocation);
    },
    applySettings(
      settings: ReaderSettings,
      effective: EffectiveLayout,
      fontFaceCss: string,
    ) {
      if (!view.renderer) return;

      const layoutChanged =
        prevEffective !== null &&
        (effective.flow !== prevEffective.flow ||
          effective.columns !== prevEffective.columns);
      const shouldRestorePosition =
        prevSettings !== null &&
        (layoutChanged ||
          prevSettings.fontSize !== settings.fontSize ||
          prevSettings.layoutMode !== settings.layoutMode);

      const savedCfi = shouldRestorePosition
        ? (lastLocation?.cfi ?? view.lastLocation?.cfi ?? null)
        : null;

      prevSettings = settings;
      prevEffective = effective;

      applyRendererSettings(view, settings, effective, fontFaceCss);

      if (savedCfi) {
        restorePositionSilent(view, savedCfi);
      }
    },
    addOverlay(annotation: FoliateAnnotation) {
      if (annotation.key) {
        const resolved = resolveCfiOnBook(view.book, annotation.value);
        if (!resolved) return Promise.resolve();
        const content = view.renderer
          ?.getContents?.()
          .find((c) => c.index === resolved.index && c.overlayer);
        if (!content?.overlayer) return Promise.resolve();
        const frag = resolved.anchor(content.doc);
        let range: Range;
        if (frag && "startContainer" in frag) {
          range = frag as Range;
        } else {
          range = content.doc.createRange();
          range.selectNodeContents(frag as Element);
        }
        const rgba =
          annotation.color === SEARCH_ACTIVE_COLOR
            ? SEARCH_ACTIVE_RGBA
            : annotation.color === SEARCH_ALL_COLOR
              ? SEARCH_ALL_RGBA
              : (annotation.color ?? SEARCH_ALL_RGBA);
        content.overlayer.add(annotation.key, range, Overlayer.highlight, {
          color: rgba,
        });
        return Promise.resolve();
      }
      return view.addAnnotation(annotation);
    },
    removeOverlay(annotation: FoliateAnnotation) {
      if (annotation.key) {
        const contents = view.renderer?.getContents?.() ?? [];
        for (const content of contents) {
          content.overlayer?.remove(annotation.key);
        }
        return Promise.resolve();
      }
      return view.deleteAnnotation(annotation);
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      if (resizeRafId !== null) {
        window.cancelAnimationFrame(resizeRafId);
        resizeRafId = null;
      }
      resizeObserver?.disconnect();
      resizeObserver = null;
      for (const cleanup of docWheelCleanups) {
        cleanup();
      }
      docWheelCleanups.length = 0;
      view.removeEventListener("relocate", handleRelocate);
      view.removeEventListener("load", handleLoad);
      window.removeEventListener("wheel", handleWindowWheel, { capture: true });
    },
  };
}
