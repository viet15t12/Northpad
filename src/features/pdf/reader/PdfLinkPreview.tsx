// Thành phần hiển thị tooltip & khung xem trước khi rê chuột vào link nội bộ PDF.
// Hỗ trợ độ trễ 380ms, render trang đích ở scale cố định 1.25 cắt lùi 52px lấy ngữ cảnh,
// cache LRU 20 mục gần nhất, huỷ RenderTask khi rời/đổi link và định vị thông minh trên/dưới kèm mũi tên.

import { useEffect, useRef, useState } from "react";
import type { RenderTask } from "pdfjs-dist";
import { ExternalLink, Loader2 } from "lucide-react";
import {
  type PdfEngineAdapter,
  type PdfPageLink,
  type PdfResolvedDest,
} from "@/features/pdf/engine/pdfEngine";

export interface HoveredPdfLink {
  link: PdfPageLink;
  sourcePage: number;
  anchorRect: { left: number; top: number; right: number; bottom: number; width: number; height: number };
  cursorX: number;
  cursorY: number;
}

interface PdfLinkPreviewProps {
  engine: PdfEngineAdapter;
  hovered: HoveredPdfLink | null;
  viewportRef: React.RefObject<HTMLDivElement | null>;
}

const HOVER_DELAY_MS = 380;
const PREVIEW_SCALE = 1.25;
const PREVIEW_MAX_W = 760;
const PREVIEW_H = 320;
const CONTEXT_TOP_PX = 52;

export function PdfLinkPreview({ engine, hovered, viewportRef }: PdfLinkPreviewProps) {
  const [tooltipText, setTooltipText] = useState<string | null>(null);
  const [tooltipIsExternal, setTooltipIsExternal] = useState(false);
  const [previewVisible, setPreviewVisible] = useState(false);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewImageUrl, setPreviewImageUrl] = useState<string | null>(null);
  const [previewMeta, setPreviewMeta] = useState<{ pageLabel: string; pageNumber: number } | null>(
    null,
  );
  const [cursorPos, setCursorPos] = useState<{ x: number; y: number }>({ x: 0, y: 0 });

  const tokenRef = useRef(0);
  const timerRef = useRef<number | null>(null);
  const renderTaskRef = useRef<RenderTask | null>(null);
  const activeLinkIdRef = useRef<string | null>(null);
  const anchorRectRef = useRef<HoveredPdfLink["anchorRect"] | null>(null);

  // Cập nhật vị trí con trỏ mượt khi chuột di chuyển trong cùng 1 link
  useEffect(() => {
    if (!hovered) return;
    setCursorPos({ x: hovered.cursorX, y: hovered.cursorY });
    anchorRectRef.current = hovered.anchorRect;
  }, [hovered]);

  useEffect(() => {
    const cancelPending = () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
      if (renderTaskRef.current) {
        try {
          renderTaskRef.current.cancel();
        } catch {
          // ignore
        }
        renderTaskRef.current = null;
      }
    };

    if (!hovered) {
      activeLinkIdRef.current = null;
      tokenRef.current += 1;
      cancelPending();
      setTooltipText(null);
      setTooltipIsExternal(false);
      setPreviewVisible(false);
      setPreviewLoading(false);
      setPreviewImageUrl(null);
      setPreviewMeta(null);
      return;
    }

    // Nếu vẫn là cùng link đang hover thì không khởi tạo lại timer/render
    if (activeLinkIdRef.current === hovered.link.id) {
      return;
    }

    activeLinkIdRef.current = hovered.link.id;
    const myToken = ++tokenRef.current;
    cancelPending();
    setPreviewVisible(false);
    setPreviewLoading(false);
    setPreviewImageUrl(null);
    setPreviewMeta(null);

    const { link, sourcePage } = hovered;

    // Link ngoài (URI): chỉ hiện tooltip địa chỉ, không có khung xem trước
    if (link.kind === "external") {
      setTooltipIsExternal(true);
      setTooltipText(link.url ?? "");
      return;
    }

    setTooltipIsExternal(false);
    setTooltipText(null);

    // Kiểm tra xem đích đến cùng trang có đang nằm trong vùng nhìn thấy không
    const isDestVisibleOnSamePage = async (dest: PdfResolvedDest): Promise<boolean> => {
      if (dest.pageNumber !== sourcePage) return false;
      const vpEl = viewportRef.current;
      if (!vpEl) return false;
      const pageEl = vpEl.querySelector<HTMLElement>(`[data-pdf-page="${dest.pageNumber}"]`);
      if (!pageEl) return false;

      const pageRect = pageEl.getBoundingClientRect();
      const vpRect = vpEl.getBoundingClientRect();
      if (dest.y === null) {
        return pageRect.top >= vpRect.top - 24 && pageRect.top <= vpRect.bottom - 80;
      }
      try {
        const page = await engine.getPage(dest.pageNumber);
        const baseVp = page.getViewport({ scale: 1 });
        const scaleRatio = pageRect.height / Math.max(1, baseVp.height);
        const [, basePy] = baseVp.convertToViewportPoint(dest.x ?? 0, dest.y);
        const targetScreenY = pageRect.top + basePy * scaleRatio;
        return targetScreenY >= vpRect.top + 8 && targetScreenY <= vpRect.bottom - 48;
      } catch {
        return false;
      }
    };

    // Phân giải đích trước để lấy nhãn trang cho tooltip và chuẩn bị render sau 380ms
    void engine.resolveDestination(link.dest).then(async (dest) => {
      if (tokenRef.current !== myToken || !dest) return;

      setTooltipText(`Đi tới trang ${dest.pageLabel}`);

      const alreadyVisible = await isDestVisibleOnSamePage(dest);
      if (tokenRef.current !== myToken || alreadyVisible) return;

      timerRef.current = window.setTimeout(() => {
        timerRef.current = null;
        if (tokenRef.current !== myToken) return;

        void (async () => {
          const previewW = Math.min(PREVIEW_MAX_W, Math.max(320, window.innerWidth - 32));
          const cacheKey = `${dest.pageNumber}:${Math.round(dest.x ?? -1)}:${Math.round(dest.y ?? -1)}:${previewW}`;
          setPreviewMeta({ pageLabel: dest.pageLabel, pageNumber: dest.pageNumber });

          const cached = engine.getPreviewCache(cacheKey);
          if (cached) {
            if (tokenRef.current !== myToken) return;
            setPreviewImageUrl(cached);
            setPreviewLoading(false);
            setPreviewVisible(true);
            return;
          }

          // Hiện khung chờ nhẹ cho trang nặng
          setPreviewVisible(true);
          setPreviewLoading(true);
          setPreviewImageUrl(null);

          try {
            const page = await engine.getPage(dest.pageNumber);
            if (tokenRef.current !== myToken) return;

            const vp = page.getViewport({ scale: PREVIEW_SCALE });
            const [px, py] =
              dest.x !== null || dest.y !== null
                ? vp.convertToViewportPoint(dest.x ?? 0, dest.y ?? vp.height)
                : [0, 0];

            const maxOffsetY = Math.max(0, vp.height - PREVIEW_H);
            const offsetY =
              dest.y !== null ? Math.max(0, Math.min(maxOffsetY, py - CONTEXT_TOP_PX)) : 0;

            let offsetX = 0;
            if (vp.width <= previewW) {
              offsetX = -(previewW - vp.width) / 2;
            } else if (dest.x !== null) {
              offsetX = Math.max(0, Math.min(vp.width - previewW, px - 24));
            }

            const dpr = Math.min(window.devicePixelRatio || 1, 2);
            const canvas = document.createElement("canvas");
            canvas.width = Math.max(1, Math.floor(previewW * dpr));
            canvas.height = Math.max(1, Math.floor(PREVIEW_H * dpr));

            const ctx = canvas.getContext("2d", { alpha: false });
            if (!ctx) return;

            ctx.fillStyle = "#ffffff";
            ctx.fillRect(0, 0, canvas.width, canvas.height);

            const task = page.render({
              canvasContext: ctx,
              canvas,
              viewport: vp,
              transform: [dpr, 0, 0, dpr, -offsetX * dpr, -offsetY * dpr],
            });
            renderTaskRef.current = task;
            await task.promise;
            if (renderTaskRef.current === task) {
              renderTaskRef.current = null;
            }
            if (tokenRef.current !== myToken) {
              canvas.width = 0;
              canvas.height = 0;
              return;
            }

            const dataUrl = canvas.toDataURL("image/png");
            canvas.width = 0;
            canvas.height = 0;
            engine.setPreviewCache(cacheKey, dataUrl, 20);

            if (tokenRef.current !== myToken) return;
            setPreviewImageUrl(dataUrl);
            setPreviewLoading(false);
          } catch (err: unknown) {
            if (
              typeof err === "object" &&
              err !== null &&
              "name" in err &&
              (err as { name?: string }).name === "RenderingCancelledException"
            ) {
              return;
            }
            if (tokenRef.current === myToken) {
              setPreviewVisible(false);
              setPreviewLoading(false);
            }
          }
        })();
      }, HOVER_DELAY_MS);
    });
  }, [engine, hovered?.link.id]);

  // Dọn dẹp khi unmount
  useEffect(() => {
    return () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
      if (renderTaskRef.current) {
        try {
          renderTaskRef.current.cancel();
        } catch {
          // ignore
        }
      }
    };
  }, []);

  if (!hovered) return null;

  // Tính vị trí khung xem trước (ưu tiên phía trên link, lật xuống dưới nếu sát mép trên)
  const anchor = anchorRectRef.current ?? hovered.anchorRect;
  const popupW = Math.min(PREVIEW_MAX_W, Math.max(320, window.innerWidth - 32));
  const popupTotalH = PREVIEW_H + 30; // header + nội dung ảnh
  const linkCenterX = anchor.left + anchor.width / 2;

  const canPlaceAbove = anchor.top - popupTotalH - 14 >= 10;
  const placement: "above" | "below" = canPlaceAbove ? "above" : "below";
  const popupTop =
    placement === "above"
      ? Math.max(10, anchor.top - popupTotalH - 12)
      : Math.min(window.innerHeight - popupTotalH - 10, anchor.bottom + 12);
  const popupLeft = Math.max(
    12,
    Math.min(window.innerWidth - popupW - 12, linkCenterX - popupW / 2),
  );
  const arrowLeft = Math.max(18, Math.min(popupW - 18, linkCenterX - popupLeft));

  // Vị trí tooltip cạnh con trỏ
  const tooltipLeft = Math.min(window.innerWidth - 260, Math.max(12, cursorPos.x + 14));
  const tooltipTop = Math.min(window.innerHeight - 36, Math.max(12, cursorPos.y + 18));

  return (
    <>
      {/* Tooltip nhỏ cạnh con trỏ */}
      {tooltipText && (
        <div
          style={{ left: tooltipLeft, top: tooltipTop }}
          className="pointer-events-none fixed z-[80] flex max-w-xs items-center gap-1.5 rounded-md border border-border bg-popover/95 px-2.5 py-1 text-[11px] font-medium text-popover-foreground shadow-lg backdrop-blur-xs"
        >
          {tooltipIsExternal && <ExternalLink className="h-3 w-3 shrink-0 text-sky-500" />}
          <span className="truncate">{tooltipText}</span>
        </div>
      )}

      {/* Khung xem trước nội dung tại vị trí đích */}
      {previewVisible && (
        <div
          style={{ left: popupLeft, top: popupTop, width: popupW }}
          className="pointer-events-none fixed z-[75] overflow-visible rounded-xl border border-border bg-popover shadow-2xl"
        >
          {/* Thanh tiêu đề nhỏ */}
          <div className="flex items-center justify-between rounded-t-xl border-b border-border/70 bg-muted/60 px-3 py-1 text-[11px] text-muted-foreground">
            <span className="font-medium text-foreground">
              Xem trước · Trang {previewMeta?.pageLabel ?? ""}
            </span>
            <span>Bấm để nhảy tới vị trí</span>
          </div>

          {/* Vùng ảnh xem trước */}
          <div
            style={{ height: PREVIEW_H }}
            className="relative flex items-center justify-center overflow-hidden rounded-b-xl bg-white"
          >
            {previewLoading || !previewImageUrl ? (
              <div className="flex items-center gap-2 text-xs text-neutral-500">
                <Loader2 className="h-4 w-4 animate-spin" />
                <span>Đang dựng xem trước…</span>
              </div>
            ) : (
              <img
                src={previewImageUrl}
                alt={`Xem trước trang ${previewMeta?.pageLabel ?? ""}`}
                className="block h-full w-full object-cover"
              />
            )}
          </div>

          {/* Mũi tên chỉ đúng về tâm link */}
          <div
            style={{ left: arrowLeft - 6 }}
            className={`absolute h-3 w-3 rotate-45 border-border bg-popover ${
              placement === "above"
                ? "-bottom-1.5 border-r border-b"
                : "-top-1.5 border-t border-l bg-muted/60"
            }`}
          />
        </div>
      )}
    </>
  );
}

