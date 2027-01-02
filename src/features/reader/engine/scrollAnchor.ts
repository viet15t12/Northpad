export type ContentAnchor =
  | {
      kind: "range";
      sectionIndex: number;
      /** 1-char Range at the first visible character inside the section iframe */
      range: Range;
      /** Vertical offset of the character rect's top relative to scroll viewport top */
      viewportOffset: number;
    }
  | {
      kind: "element";
      sectionIndex: number;
      /** Fallback DOM element anchor (e.g. image/SVG with no text) */
      element: Element;
      viewportOffset: number;
    };

export interface MountedSectionRef {
  index: number;
  wrapper: HTMLElement;
  iframe: HTMLIFrameElement;
  doc: Document | null;
}

const REPLACED_TAGS = new Set(["img", "svg", "video", "canvas", "hr"]);
const IGNORED_TAGS = new Set(["script", "style", "noscript", "template"]);

/**
 * Get a reliable non-empty bounding rect for a Range (WebKitGTK can return
 * a zero rect on collapsed/line-wrapped ranges unless we check getClientRects).
 */
export function getRangeRect(range: Range): DOMRect {
  const rects = range.getClientRects?.();
  if (rects && rects.length > 0) {
    for (let i = 0; i < rects.length; i++) {
      const r = rects[i];
      if (r.height > 0 || r.width > 0) return r;
    }
    return rects[0];
  }
  return range.getBoundingClientRect();
}

export function getAnchorTopInDoc(anchor: ContentAnchor): number {
  if (anchor.kind === "range") {
    return getRangeRect(anchor.range).top;
  }
  return anchor.element.getBoundingClientRect().top;
}

/**
 * Binary search a text node for the first character offset whose rect is
 * visible at or below `viewportTop` (with `frameTop` as the iframe's top).
 */
export function findFirstVisibleCharRange(
  doc: Document,
  textNode: Text,
  frameTop: number,
  viewportTop: number,
): { range: Range; viewportOffset: number } | null {
  const text = textNode.nodeValue ?? "";
  const len = text.length;
  if (len === 0) return null;

  const charRectAt = (offset: number): DOMRect => {
    const r = doc.createRange();
    r.setStart(textNode, offset);
    r.setEnd(textNode, Math.min(len, offset + 1));
    return getRangeRect(r);
  };

  let lo = 0;
  let hi = len - 1;
  let best = -1;

  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const rect = charRectAt(mid);
    const bottomInViewport = frameTop + rect.bottom - viewportTop;
    if (bottomInViewport > 1) {
      best = mid;
      hi = mid - 1;
    } else {
      lo = mid + 1;
    }
  }

  if (best === -1) return null;

  // Advance past whitespace to land on a visible glyph when possible
  let idx = best;
  while (idx < len - 1 && /\s/.test(text[idx])) {
    const nextRect = charRectAt(idx + 1);
    if (frameTop + nextRect.bottom - viewportTop > 1) {
      idx++;
    } else {
      break;
    }
  }

  const range = doc.createRange();
  range.setStart(textNode, idx);
  range.setEnd(textNode, Math.min(len, idx + 1));
  const rect = getRangeRect(range);
  return {
    range,
    viewportOffset: frameTop + rect.top - viewportTop,
  };
}

/**
 * Find the first visible character Range (or replaced element fallback) inside
 * the currently visible mounted section(s) and record its exact offset relative
 * to the scroll viewport top. Keeps exact reading line even mid-paragraph when
 * font size or container width changes.
 */
export function captureContentAnchor(
  scroller: HTMLElement,
  sections: Iterable<MountedSectionRef>,
): ContentAnchor | null {
  const scrollerRect = scroller.getBoundingClientRect();
  const viewportTop = scrollerRect.top;
  const viewportBottom = scrollerRect.bottom;
  const viewportHeight = scrollerRect.height;

  const sorted = Array.from(sections).sort((a, b) => a.index - b.index);

  for (const sec of sorted) {
    const doc = sec.doc;
    if (!doc?.body) continue;
    const frameRect = sec.iframe.getBoundingClientRect();
    if (frameRect.bottom <= viewportTop || frameRect.top >= viewportBottom) {
      continue;
    }

    // Use TreeWalker if available (real DOM / WebKitGTK), scanning text + replaced elements
    if (typeof doc.createTreeWalker === "function") {
      const SHOW_ELEMENT = 1;
      const SHOW_TEXT = 4;
      const FILTER_ACCEPT = 1;
      const FILTER_REJECT = 2;
      const FILTER_SKIP = 3;

      const walker = doc.createTreeWalker(doc.body, SHOW_ELEMENT | SHOW_TEXT, {
        acceptNode(node: Node) {
          if (node.nodeType === 1) {
            const tag = (node as Element).tagName.toLowerCase();
            if (IGNORED_TAGS.has(tag)) return FILTER_REJECT;
            const rect = (node as Element).getBoundingClientRect();
            const bottomInVp = frameRect.top + rect.bottom - viewportTop;
            const topInVp = frameRect.top + rect.top - viewportTop;
            if (bottomInVp <= 1 || topInVp >= viewportHeight) return FILTER_REJECT;
            if (REPLACED_TAGS.has(tag) && (rect.height > 0 || rect.width > 0)) {
              return FILTER_ACCEPT;
            }
            return FILTER_SKIP;
          }
          if (node.nodeType === 3) {
            if (!node.nodeValue?.trim()) return FILTER_SKIP;
            return FILTER_ACCEPT;
          }
          return FILTER_SKIP;
        },
      });

      let node = walker.nextNode();
      while (node) {
        if (node.nodeType === 3) {
          const textNode = node as Text;
          const fullRange = doc.createRange();
          fullRange.selectNodeContents(textNode);
          const fullRect = getRangeRect(fullRange);
          const bottomInVp = frameRect.top + fullRect.bottom - viewportTop;
          const topInVp = frameRect.top + fullRect.top - viewportTop;

          if (bottomInVp > 1 && topInVp < viewportHeight) {
            const hit = findFirstVisibleCharRange(doc, textNode, frameRect.top, viewportTop);
            if (hit) {
              return {
                kind: "range",
                sectionIndex: sec.index,
                range: hit.range,
                viewportOffset: hit.viewportOffset,
              };
            }
          }
        } else if (node.nodeType === 1) {
          const el = node as Element;
          const rect = el.getBoundingClientRect();
          const topInVp = frameRect.top + rect.top - viewportTop;
          const bottomInVp = frameRect.top + rect.bottom - viewportTop;
          if (bottomInVp > 1 && topInVp < viewportHeight) {
            return {
              kind: "element",
              sectionIndex: sec.index,
              element: el,
              viewportOffset: topInVp,
            };
          }
        }
        node = walker.nextNode();
      }
    }

    // Fallback to body element if section has no visible text/replaced nodes
    const bodyRect = doc.body.getBoundingClientRect();
    return {
      kind: "element",
      sectionIndex: sec.index,
      element: doc.body,
      viewportOffset: frameRect.top + bodyRect.top - viewportTop,
    };
  }

  return null;
}

/**
 * Compute how much `scroller.scrollTop` must shift so the anchored character
 * Range (or element) remains at its exact previous `viewportOffset`.
 */
export function computeAnchorScrollDelta(
  scroller: HTMLElement,
  anchor: ContentAnchor,
  iframe: HTMLIFrameElement,
): number | null {
  const scrollerRect = scroller.getBoundingClientRect();
  const frameRect = iframe.getBoundingClientRect();

  let topInDoc: number;
  if (anchor.kind === "range") {
    if (!anchor.range.startContainer?.isConnected) return null;
    topInDoc = getRangeRect(anchor.range).top;
  } else {
    if (!anchor.element.isConnected) return null;
    topInDoc = anchor.element.getBoundingClientRect().top;
  }

  const currentViewportOffset = frameRect.top + topInDoc - scrollerRect.top;
  const delta = currentViewportOffset - anchor.viewportOffset;
  if (!Number.isFinite(delta)) return null;
  return delta;
}
