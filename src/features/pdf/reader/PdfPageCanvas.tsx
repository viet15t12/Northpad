// Component hiển thị 1 trang PDF ảo hoá: skeleton đúng tỉ lệ + Canvas render theo DPR +
// TextLayer (bôi đen/copy chữ) + bôi sáng từ khoá Ctrl+F + giải phóng canvas khi ra khỏi vùng đệm.

import { memo, useEffect, useRef, useState } from "react";
import * as pdfjsLib from "pdfjs-dist";
import type { RenderTask } from "pdfjs-dist";
import {
  type PdfEngineAdapter,
  type PdfPageLink,
  type PdfPageSize,
} from "@/features/pdf/engine/pdfEngine";
import {
  type CreatePdfAnnotationInput,
  type PdfAnnotation,
  type UpdatePdfAnnotationInput,
} from "@/lib/pdfApi";
import { PdfAnnotationLayer } from "./PdfAnnotationLayer";
import { type HoveredPdfLink } from "./PdfLinkPreview";
import { type PdfAnnotationTool } from "./annotationUtils";

interface RenderedPdfLink {
  link: PdfPageLink;
  left: number;
  top: number;
  width: number;
  height: number;
}

interface PdfPageCanvasProps {
  docId: string;
  engine: PdfEngineAdapter;
  pageNumber: number;
  scale: number;
  rotation: number;
  shouldRender: boolean;
  searchQuery?: string;
  activeMatchIndexInPage?: number | null;
  annotations?: PdfAnnotation[];
  activeTool?: PdfAnnotationTool;
  activeColor?: string;
  pendingImageDataUrl?: string | null;
  onCreateAnnotation?: (input: CreatePdfAnnotationInput) => Promise<PdfAnnotation | null>;
  onUpdateAnnotation?: (input: UpdatePdfAnnotationInput) => Promise<void>;
  onDeleteAnnotation?: (id: string) => Promise<void>;
  onConsumePendingImage?: () => void;
  isPageBookmarked?: boolean;
  onToggleBookmark?: () => void;
  onFitWidth?: () => void;
  onFitPage?: () => void;
  onRotate?: () => void;
  onLinkHover?: (hovered: HoveredPdfLink | null) => void;
  onLinkClick?: (link: PdfPageLink) => void;
}

/** Bôi sáng các đoạn khớp từ khoá tìm kiếm bên trong TextLayer mà không phá vỡ toạ độ span. */
function applySearchHighlights(
  container: HTMLDivElement,
  rawQuery: string,
  activeMatchIndex: number | null,
) {
  // Khôi phục lại text gốc trước khi bôi sáng mới
  const spans = container.querySelectorAll<HTMLSpanElement>("span[data-orig-text]");
  for (const span of spans) {
    span.textContent = span.dataset.origText ?? "";
  }

  const q = rawQuery.trim().toLowerCase();
  if (!q) return;

  const allSpans = container.querySelectorAll<HTMLSpanElement>("span");
  let matchCounter = 0;

  for (const span of allSpans) {
    const orig = span.dataset.origText ?? span.textContent ?? "";
    if (!orig) continue;
    if (span.dataset.origText === undefined) {
      span.dataset.origText = orig;
    }

    const lower = orig.toLowerCase();
    let idx = lower.indexOf(q);
    if (idx === -1) continue;

    const frag = document.createDocumentFragment();
    let cursor = 0;
    while (idx !== -1) {
      if (idx > cursor) {
        frag.appendChild(document.createTextNode(orig.slice(cursor, idx)));
      }
      const mark = document.createElement("mark");
      const isActive = activeMatchIndex !== null && matchCounter === activeMatchIndex;
      mark.className = isActive ? "esach-pdf-search-hit-active" : "esach-pdf-search-hit";
      mark.textContent = orig.slice(idx, idx + q.length);
      frag.appendChild(mark);
      matchCounter += 1;
      cursor = idx + q.length;
      idx = lower.indexOf(q, cursor);
    }
    if (cursor < orig.length) {
      frag.appendChild(document.createTextNode(orig.slice(cursor)));
    }
    span.textContent = "";
    span.appendChild(frag);
  }
}

export const PdfPageCanvas = memo(function PdfPageCanvas({
  docId,
  engine,
  pageNumber,
  scale,
  rotation,
  shouldRender,
  searchQuery = "",
  activeMatchIndexInPage = null,
  annotations = [],
  activeTool = "select",
  activeColor = "#FDE047",
  pendingImageDataUrl = null,
  onCreateAnnotation,
  onUpdateAnnotation,
  onDeleteAnnotation,
  onConsumePendingImage,
  isPageBookmarked = false,
  onToggleBookmark,
  onFitWidth,
  onFitPage,
  onRotate,
  onLinkHover,
  onLinkClick,
}: PdfPageCanvasProps) {
  const pageContainerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const textLayerRef = useRef<HTMLDivElement | null>(null);
  const [baseSize, setBaseSize] = useState<PdfPageSize>(() => engine.getDefaultPageSize());
  const [rendered, setRendered] = useState(false);
  const [textLayerVersion, setTextLayerVersion] = useState(0);
  const [renderedLinks, setRenderedLinks] = useState<RenderedPdfLink[]>([]);

  // Tải kích thước thật của trang khi trang nằm trong vùng render
  useEffect(() => {
    if (!shouldRender) return;
    let cancelled = false;
    void engine.getPageSize(pageNumber).then((sz) => {
      if (!cancelled) setBaseSize(sz);
    });
    return () => {
      cancelled = true;
    };
  }, [engine, pageNumber, shouldRender]);

  // Kích thước hiển thị (CSS px) tính theo rotation và scale
  const rotated = rotation % 180 !== 0;
  const cssWidth = Math.round((rotated ? baseSize.height : baseSize.width) * scale);
  const cssHeight = Math.round((rotated ? baseSize.width : baseSize.height) * scale);

  // Render Canvas + TextLayer khi trang nằm trong vùng đệm; giải phóng khi rời vùng đệm
  useEffect(() => {
    const canvas = canvasRef.current;
    const textDiv = textLayerRef.current;

    if (!shouldRender) {
      engine.canvasPool.release(pageNumber);
      if (textDiv) textDiv.innerHTML = "";
      setRendered(false);
      setRenderedLinks([]);
      return;
    }

    if (!canvas || !textDiv) return;

    let cancelled = false;
    let renderTask: RenderTask | null = null;
    let textLayerInstance: pdfjsLib.TextLayer | null = null;

    async function renderPage() {
      try {
        const page = await engine.getPage(pageNumber);
        if (cancelled) return;

        const totalRotation = (page.rotate + rotation) % 360;
        const viewport = page.getViewport({ scale, rotation: totalRotation });
        // Giới hạn DPR thông minh ở mức zoom cao để tránh bitmap > 50MB/trang gây giật khi cuộn
        const maxDpr = scale >= 2.0 ? 1.25 : scale >= 1.5 ? 1.5 : 2;
        const dpr = Math.min(window.devicePixelRatio || 1, maxDpr);

        const targetCanvas = canvasRef.current;
        if (!targetCanvas || cancelled) return;

        targetCanvas.width = Math.max(1, Math.floor(viewport.width * dpr));
        targetCanvas.height = Math.max(1, Math.floor(viewport.height * dpr));
        targetCanvas.style.width = `${Math.floor(viewport.width)}px`;
        targetCanvas.style.height = `${Math.floor(viewport.height)}px`;

        const ctx = targetCanvas.getContext("2d", { alpha: false });
        if (!ctx) return;

        ctx.save();
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, targetCanvas.width, targetCanvas.height);
        ctx.restore();

        const transform = dpr !== 1 ? [dpr, 0, 0, dpr, 0, 0] : undefined;
        renderTask = page.render({
          canvasContext: ctx,
          canvas: targetCanvas,
          viewport,
          transform,
        });
        await renderTask.promise;
        if (cancelled) return;

        engine.canvasPool.touch(pageNumber, targetCanvas, () => {
          setRendered(false);
        });
        setRendered(true);

        // Nạp danh sách Link annotation và quy đổi Rect sang toạ độ viewport
        void engine
          .getPageLinks(pageNumber)
          .then((links) => {
            if (cancelled) return;
            const mapped: RenderedPdfLink[] = [];
            for (const link of links) {
              const [vx1, vy1] = viewport.convertToViewportPoint(link.rect[0], link.rect[1]);
              const [vx2, vy2] = viewport.convertToViewportPoint(link.rect[2], link.rect[3]);
              const left = Math.min(vx1, vx2);
              const top = Math.min(vy1, vy2);
              const width = Math.abs(vx2 - vx1);
              const height = Math.abs(vy2 - vy1);
              if (width > 1 && height > 1) {
                mapped.push({ link, left, top, width, height });
              }
            }
            setRenderedLinks(mapped);
          })
          .catch(() => {});

        // Render TextLayer (cho phép bôi đen/copy chữ và tìm kiếm Ctrl+F)
        const targetTextDiv = textLayerRef.current;
        if (!targetTextDiv || cancelled) return;
        targetTextDiv.innerHTML = "";
        targetTextDiv.style.setProperty("--scale-factor", String(viewport.scale));
        targetTextDiv.style.setProperty("--total-scale-factor", String(viewport.scale));

        const textContent = await page.getTextContent();
        if (cancelled) return;

        textLayerInstance = new pdfjsLib.TextLayer({
          textContentSource: textContent,
          container: targetTextDiv,
          viewport,
        });
        await textLayerInstance.render();
        if (!cancelled) {
          // Thêm phần tử .endOfContent theo chuẩn pdf.js giúp quét chọn nhiều dòng không bị nhảy
          const endDiv = document.createElement("div");
          endDiv.className = "endOfContent";
          targetTextDiv.appendChild(endDiv);
          setTextLayerVersion((v) => v + 1);
        }
      } catch (err: unknown) {
        if (
          typeof err === "object" &&
          err !== null &&
          "name" in err &&
          (err as { name?: string }).name === "RenderingCancelledException"
        ) {
          return;
        }
        // Bỏ qua lỗi khi đã huỷ
      }
    }

    void renderPage();

    return () => {
      cancelled = true;
      if (renderTask) {
        try {
          renderTask.cancel();
        } catch {
          // ignore
        }
      }
      if (textLayerInstance) {
        try {
          textLayerInstance.cancel();
        } catch {
          // ignore
        }
      }
    };
  }, [engine, pageNumber, scale, rotation, shouldRender]);

  // Dọn bộ nhớ canvas khi unmount hẳn
  useEffect(() => {
    return () => {
      engine.canvasPool.release(pageNumber);
    };
  }, [engine, pageNumber]);

  // Kích hoạt .endOfContent khi giữ chuột kéo chọn văn bản trên TextLayer (tránh nhảy vùng chọn giữa các dòng)
  useEffect(() => {
    const textDiv = textLayerRef.current;
    if (!textDiv || !shouldRender) return;
    const onMouseDown = (e: MouseEvent) => {
      if (e.button !== 0) return;
      const endDiv = textDiv.querySelector<HTMLDivElement>(".endOfContent");
      endDiv?.classList.add("active");
    };
    const onMouseUp = () => {
      const endDiv = textDiv.querySelector<HTMLDivElement>(".endOfContent");
      endDiv?.classList.remove("active");
    };
    textDiv.addEventListener("mousedown", onMouseDown);
    window.addEventListener("mouseup", onMouseUp);
    return () => {
      textDiv.removeEventListener("mousedown", onMouseDown);
      window.removeEventListener("mouseup", onMouseUp);
    };
  }, [shouldRender]);

  // Cập nhật highlight tìm kiếm trên TextLayer khi query hoặc vị trí match thay đổi
  useEffect(() => {
    const textDiv = textLayerRef.current;
    if (!textDiv || !shouldRender) return;
    applySearchHighlights(textDiv, searchQuery, activeMatchIndexInPage);
  }, [searchQuery, activeMatchIndexInPage, textLayerVersion, shouldRender]);

  return (
    <div
      ref={pageContainerRef}
      data-pdf-page={pageNumber}
      className="esach-pdf-page relative shrink-0 overflow-hidden select-none bg-white shadow-md"
      style={{ width: cssWidth, height: cssHeight }}
    >
      {!rendered && (
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-1 bg-muted/20 text-xs text-muted-foreground">
          <span>Trang {pageNumber}</span>
        </div>
      )}
      <canvas ref={canvasRef} className="block" />
      <div
        ref={textLayerRef}
        className="esach-pdf-text-layer absolute inset-0 z-10 overflow-clip select-text leading-none text-transparent"
      />
      {shouldRender && activeTool === "select" && renderedLinks.length > 0 && (
        <div className="pointer-events-none absolute inset-0 z-[15]">
          {renderedLinks.map(({ link, left, top, width, height }) => (
            <button
              key={link.id}
              type="button"
              aria-label={link.kind === "external" ? link.url : "Liên kết nội bộ PDF"}
              style={{ left, top, width, height }}
              onMouseEnter={(e) => {
                const r = e.currentTarget.getBoundingClientRect();
                onLinkHover?.({
                  link,
                  sourcePage: pageNumber,
                  anchorRect: {
                    left: r.left,
                    top: r.top,
                    right: r.right,
                    bottom: r.bottom,
                    width: r.width,
                    height: r.height,
                  },
                  cursorX: e.clientX,
                  cursorY: e.clientY,
                });
              }}
              onMouseMove={(e) => {
                const r = e.currentTarget.getBoundingClientRect();
                onLinkHover?.({
                  link,
                  sourcePage: pageNumber,
                  anchorRect: {
                    left: r.left,
                    top: r.top,
                    right: r.right,
                    bottom: r.bottom,
                    width: r.width,
                    height: r.height,
                  },
                  cursorX: e.clientX,
                  cursorY: e.clientY,
                });
              }}
              onMouseLeave={() => onLinkHover?.(null)}
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                onLinkHover?.(null);
                onLinkClick?.(link);
              }}
              className="pointer-events-auto absolute cursor-pointer rounded-[2px] bg-transparent transition-colors hover:bg-primary/10 hover:ring-1 hover:ring-primary/35"
            />
          ))}
        </div>
      )}
      {shouldRender && onCreateAnnotation && onUpdateAnnotation && onDeleteAnnotation && (
        <PdfAnnotationLayer
          docId={docId}
          pageNumber={pageNumber}
          scale={scale}
          pageContainerRef={pageContainerRef}
          annotations={annotations}
          activeTool={activeTool}
          activeColor={activeColor}
          pendingImageDataUrl={pendingImageDataUrl}
          onCreateAnnotation={onCreateAnnotation}
          onUpdateAnnotation={onUpdateAnnotation}
          onDeleteAnnotation={onDeleteAnnotation}
          onConsumePendingImage={onConsumePendingImage}
          isPageBookmarked={isPageBookmarked}
          onToggleBookmark={onToggleBookmark}
          onFitWidth={onFitWidth}
          onFitPage={onFitPage}
          onRotate={onRotate}
        />
      )}
    </div>
  );
});

