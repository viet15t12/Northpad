export interface ContentAnchor {
  sectionIndex: number;
  /** Direct DOM reference to the anchored element inside the section iframe */
  element: Element;
  /** Vertical offset of the element's top edge relative to the scroll viewport top */
  viewportOffset: number;
}

export interface MountedSectionRef {
  index: number;
  wrapper: HTMLElement;
  iframe: HTMLIFrameElement;
  doc: Document | null;
}

const ANCHOR_SELECTOR =
  "p, h1, h2, h3, h4, h5, h6, li, blockquote, pre, figure, img, tr, div";

/**
 * Find the first visible content element inside the currently visible mounted
 * section(s) and record its exact offset relative to the scroll viewport top.
 * Does NOT rely on `sectionTop < scrollTop` heuristics.
 */
export function captureContentAnchor(
  scroller: HTMLElement,
  sections: Iterable<MountedSectionRef>,
): ContentAnchor | null {
  const scrollerRect = scroller.getBoundingClientRect();
  const viewportTop = scrollerRect.top;
  const viewportBottom = scrollerRect.bottom;

  // Sort mounted sections by index so we scan top-to-bottom
  const sorted = Array.from(sections).sort((a, b) => a.index - b.index);

  for (const sec of sorted) {
    if (!sec.doc?.body) continue;
    const frameRect = sec.iframe.getBoundingClientRect();
    if (frameRect.bottom <= viewportTop || frameRect.top >= viewportBottom) {
      continue;
    }

    const candidates = sec.doc.body.querySelectorAll(ANCHOR_SELECTOR);
    let fallbackEl: Element | null = null;
    let fallbackOffset = 0;

    for (const el of Array.from(candidates)) {
      // Skip container divs that wrap other block candidates so we anchor to leaf blocks
      if (el.tagName.toLowerCase() === "div" && el.querySelector("p, h1, h2, h3, li, img")) {
        continue;
      }
      const rect = el.getBoundingClientRect();
      if (rect.height <= 0 && rect.width <= 0) continue;

      const elTopInViewport = frameRect.top + rect.top - viewportTop;
      const elBottomInViewport = frameRect.top + rect.bottom - viewportTop;

      // Completely above viewport
      if (elBottomInViewport <= 2) continue;
      // Below viewport
      if (elTopInViewport >= scrollerRect.height) break;

      // Prefer the first element whose top is inside the viewport, or spanning the top edge
      if (elTopInViewport >= 0) {
        return {
          sectionIndex: sec.index,
          element: el,
          viewportOffset: elTopInViewport,
        };
      }
      if (!fallbackEl) {
        fallbackEl = el;
        fallbackOffset = elTopInViewport;
      }
    }

    if (fallbackEl) {
      return {
        sectionIndex: sec.index,
        element: fallbackEl,
        viewportOffset: fallbackOffset,
      };
    }

    // Fallback to body itself if section has only bare text nodes
    const bodyRect = sec.doc.body.getBoundingClientRect();
    return {
      sectionIndex: sec.index,
      element: sec.doc.body,
      viewportOffset: frameRect.top + bodyRect.top - viewportTop,
    };
  }

  return null;
}

/**
 * Compute how much `scroller.scrollTop` must shift so the anchored element
 * remains at its exact previous `viewportOffset`.
 * Returns `null` if the anchored element is no longer connected.
 */
export function computeAnchorScrollDelta(
  scroller: HTMLElement,
  anchor: ContentAnchor,
  iframe: HTMLIFrameElement,
): number | null {
  if (!anchor.element.isConnected) return null;
  const scrollerRect = scroller.getBoundingClientRect();
  const frameRect = iframe.getBoundingClientRect();
  const elRect = anchor.element.getBoundingClientRect();
  const currentViewportOffset = frameRect.top + elRect.top - scrollerRect.top;
  const delta = currentViewportOffset - anchor.viewportOffset;
  if (!Number.isFinite(delta)) return null;
  return delta;
}
