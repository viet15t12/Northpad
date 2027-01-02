import type { LightboxImageItem } from "@/features/reader/ImageLightbox";

export interface SectionSelectionPayload {
  x: number;
  y: number;
  cfiRange: string;
  quote: string;
}

export interface SectionContextMenuPayload {
  x: number;
  y: number;
  selectedText: string;
}

export interface SectionImageClickPayload {
  images: LightboxImageItem[];
  initialIndex: number;
  originElement: HTMLElement;
}

export interface SectionLinkClickPayload {
  anchor: HTMLAnchorElement;
  href: string;
  index: number;
}

export interface AttachSectionInteractionsOptions {
  doc: Document;
  index: number;
  getCfiForRange: (index: number, range: Range) => string | null;
  isLightboxOpen: () => boolean;
  onKeyDown: (event: KeyboardEvent) => void;
  onZoomWheel?: (event: WheelEvent) => void;
  onSideMouseDown: (event: MouseEvent) => void;
  onSideMouseUp: (event: MouseEvent) => void;
  onPointerDown: () => void;
  onSelect: (payload: SectionSelectionPayload) => void;
  onContextMenu: (payload: SectionContextMenuPayload) => void;
  onImageClick: (payload: SectionImageClickPayload) => void;
  onLinkClick?: (payload: SectionLinkClickPayload) => void;
}

export function getScreenCoordsForRange(range: Range): { x: number; y: number } {
  const rect = range.getBoundingClientRect();
  const doc = range.startContainer.ownerDocument;
  const frameEl = doc?.defaultView?.frameElement;
  const frameRect = frameEl?.getBoundingClientRect();
  return {
    x: (frameRect?.left ?? 0) + rect.left + rect.width / 2,
    y: (frameRect?.top ?? 0) + rect.top,
  };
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

export function collectChapterImages(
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

/**
 * Attach shared per-section document interactions (keyboard, zoom wheel,
 * side mouse buttons, text selection, context menu, image lightbox click,
 * and optional link click). Does NOT attach paginated wheel page-turning.
 * Returns a teardown function that removes every listener.
 */
export function attachSectionInteractions(
  options: AttachSectionInteractionsOptions,
): () => void {
  const {
    doc,
    index,
    getCfiForRange,
    isLightboxOpen,
    onKeyDown,
    onZoomWheel,
    onSideMouseDown,
    onSideMouseUp,
    onPointerDown,
    onSelect,
    onContextMenu,
    onImageClick,
    onLinkClick,
  } = options;

  let selectionTimer: number | null = null;

  const handleZoomWheel = (ev: WheelEvent) => {
    if (!onZoomWheel || isLightboxOpen()) return;
    if (!ev.ctrlKey && !ev.metaKey) return;
    onZoomWheel(ev);
  };

  const handleSelection = () => {
    const sel = doc.getSelection();
    if (!sel || sel.isCollapsed || sel.rangeCount === 0) {
      return;
    }
    const quote = sel.toString().trim();
    if (!quote) return;
    const range = sel.getRangeAt(0).cloneRange();
    try {
      const cfiRange = getCfiForRange(index, range);
      if (!cfiRange) return;
      const { x, y } = getScreenCoordsForRange(range);
      onSelect({ x, y, cfiRange, quote });
    } catch {
      // ignore invalid CFI selection ranges
    }
  };

  const handleMouseUp = (ev: MouseEvent) => {
    if (ev.button !== 0) return;
    if (selectionTimer !== null) {
      window.clearTimeout(selectionTimer);
    }
    selectionTimer = window.setTimeout(() => {
      selectionTimer = null;
      handleSelection();
    }, 10);
  };

  const handleMouseDown = (ev: MouseEvent) => {
    if (ev.button === 2) return;
    onPointerDown();
  };

  const handleContextMenu = (ev: MouseEvent) => {
    ev.preventDefault();
    ev.stopPropagation();
    const frameRect = doc.defaultView?.frameElement?.getBoundingClientRect();
    const screenX = (frameRect?.left ?? 0) + ev.clientX;
    const screenY = (frameRect?.top ?? 0) + ev.clientY;
    const selectedText = doc.getSelection()?.toString().trim() ?? "";
    onContextMenu({
      x: Math.min(screenX, window.innerWidth - 220),
      y: Math.min(screenY, window.innerHeight - 280),
      selectedText,
    });
  };

  const handleImageClick = (ev: MouseEvent) => {
    const target = ev.target as Element | null;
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

    ev.preventDefault();
    ev.stopPropagation();
    onImageClick({
      images: collected.images,
      initialIndex: collected.initialIndex,
      originElement: resolvedEl as HTMLElement,
    });
  };

  const handleLinkClick = (ev: MouseEvent) => {
    if (!onLinkClick) return;
    const target = ev.target as Element | null;
    const anchor = target?.closest("a[href]") as HTMLAnchorElement | null;
    if (!anchor) return;
    const href = anchor.getAttribute("href");
    if (!href) return;
    ev.preventDefault();
    onLinkClick({ anchor, href, index });
  };

  doc.addEventListener("keydown", onKeyDown);
  if (onZoomWheel) {
    doc.addEventListener("wheel", handleZoomWheel, { passive: false, capture: true });
  }
  doc.addEventListener("mousedown", onSideMouseDown, { capture: true });
  doc.addEventListener("mouseup", onSideMouseUp, { capture: true });
  doc.addEventListener("auxclick", onSideMouseDown, { capture: true });
  doc.addEventListener("mouseup", handleMouseUp);
  doc.addEventListener("mousedown", handleMouseDown);
  doc.addEventListener("contextmenu", handleContextMenu);
  doc.addEventListener("click", handleImageClick, { capture: true });
  if (onLinkClick) {
    doc.addEventListener("click", handleLinkClick);
  }

  return () => {
    if (selectionTimer !== null) {
      window.clearTimeout(selectionTimer);
      selectionTimer = null;
    }
    doc.removeEventListener("keydown", onKeyDown);
    if (onZoomWheel) {
      doc.removeEventListener("wheel", handleZoomWheel, { capture: true });
    }
    doc.removeEventListener("mousedown", onSideMouseDown, { capture: true });
    doc.removeEventListener("mouseup", onSideMouseUp, { capture: true });
    doc.removeEventListener("auxclick", onSideMouseDown, { capture: true });
    doc.removeEventListener("mouseup", handleMouseUp);
    doc.removeEventListener("mousedown", handleMouseDown);
    doc.removeEventListener("contextmenu", handleContextMenu);
    doc.removeEventListener("click", handleImageClick, { capture: true });
    if (onLinkClick) {
      doc.removeEventListener("click", handleLinkClick);
    }
  };
}
