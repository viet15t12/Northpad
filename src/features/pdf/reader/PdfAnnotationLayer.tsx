// Lớp chú thích không phá huỷ (P3): SVG + HTML overlay theo toạ độ chuẩn hoá 0..1.
// Hỗ trợ: Highlight / Gạch chân / Gạch ngang (bôi đen trên TextLayer), Sticky Note,
// Text Box, Vẽ tay (Ramer–Douglas–Peucker), Hình khối (Khung/Mũi tên/Đường thẳng), Ảnh/Chữ ký.

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  Bookmark,
  Copy,
  Highlighter,
  Maximize2,
  MessageSquare,
  MessageSquarePlus,
  MoveHorizontal,
  Pencil,
  RotateCw,
  Strikethrough,
  Trash2,
  Type,
  Underline,
  X,
} from "lucide-react";
import {
  type CreatePdfAnnotationInput,
  type PdfAnnotation,
  type PdfAnnotationType,
  type UpdatePdfAnnotationInput,
} from "@/lib/pdfApi";
import {
  clamp01,
  PDF_ANNOTATION_COLORS,
  pointsToSvgPath,
  rdpSimplify,
  safeParsePayload,
  type HighlightPayload,
  type ImagePayload,
  type InkPayload,
  type NormPoint,
  type NormRect,
  type NotePayload,
  type PdfAnnotationTool,
  type ShapePayload,
  type TextBoxPayload,
} from "./annotationUtils";

// Con trỏ SVG viền trắng + lõi đen độ tương phản cao, luôn thấy rõ trên cả nền PDF trắng lẫn giao diện tối
// (tránh lỗi mất con trỏ của `cursor-crosshair`/`cursor-copy` trên một số theme Wayland/WebKitGTK).
const CROSSHAIR_CURSOR = `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='24' height='24' viewBox='0 0 24 24'%3E%3Cpath d='M12 2v20M2 12h20' stroke='%23ffffff' stroke-width='3.5' stroke-linecap='round'/%3E%3Cpath d='M12 2v20M2 12h20' stroke='%23111827' stroke-width='1.5' stroke-linecap='round'/%3E%3C/svg%3E") 12 12, default`;
const PEN_CURSOR = `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='24' height='24' viewBox='0 0 24 24'%3E%3Cpath d='M3 21l3.5-1L19 7.5 16.5 5 4 17.5 3 21z' fill='%23111827' stroke='%23ffffff' stroke-width='1.5' stroke-linejoin='round'/%3E%3C/svg%3E") 3 21, default`;
const ERASER_CURSOR = `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='24' height='24' viewBox='0 0 24 24'%3E%3Ccircle cx='12' cy='12' r='8' fill='%23ffffff' fill-opacity='0.85' stroke='%23dc2626' stroke-width='2'/%3E%3C/svg%3E") 12 12, default`;

function distPointToSeg(px: number, py: number, x1: number, y1: number, x2: number, y2: number) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) return Math.hypot(px - x1, py - y1);
  const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / lenSq));
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

function hitsEraser(ann: PdfAnnotation, pt: NormPoint, radius = 0.022): boolean {
  if (ann.type === "highlight" || ann.type === "underline" || ann.type === "strikeout") {
    const p = safeParsePayload<HighlightPayload>(ann.payloadJson);
    if (!p?.rects?.length) return false;
    const pad = 0.008;
    return p.rects.some(
      (r) =>
        pt.x >= r.x - pad &&
        pt.x <= r.x + r.w + pad &&
        pt.y >= r.y - pad &&
        pt.y <= r.y + r.h + pad,
    );
  }
  if (ann.type === "ink") {
    const p = safeParsePayload<InkPayload>(ann.payloadJson);
    if (!p?.points?.length) return false;
    if (p.points.length === 1) {
      return Math.hypot(pt.x - p.points[0].x, pt.y - p.points[0].y) <= radius;
    }
    for (let i = 1; i < p.points.length; i++) {
      const a = p.points[i - 1];
      const b = p.points[i];
      if (distPointToSeg(pt.x, pt.y, a.x, a.y, b.x, b.y) <= radius) return true;
    }
    return false;
  }
  if (ann.type === "shape") {
    const s = safeParsePayload<ShapePayload>(ann.payloadJson);
    if (!s) return false;
    if (s.kind === "rect") {
      const minX = Math.min(s.x1, s.x2);
      const maxX = Math.max(s.x1, s.x2);
      const minY = Math.min(s.y1, s.y2);
      const maxY = Math.max(s.y1, s.y2);
      return (
        distPointToSeg(pt.x, pt.y, minX, minY, maxX, minY) <= radius ||
        distPointToSeg(pt.x, pt.y, maxX, minY, maxX, maxY) <= radius ||
        distPointToSeg(pt.x, pt.y, maxX, maxY, minX, maxY) <= radius ||
        distPointToSeg(pt.x, pt.y, minX, maxY, minX, minY) <= radius
      );
    }
    return distPointToSeg(pt.x, pt.y, s.x1, s.y1, s.x2, s.y2) <= radius;
  }
  return false;
}

interface PdfAnnotationLayerProps {
  docId: string;
  pageNumber: number;
  scale: number;
  pageContainerRef: React.RefObject<HTMLDivElement | null>;
  annotations: PdfAnnotation[];
  activeTool: PdfAnnotationTool;
  activeColor: string;
  pendingImageDataUrl: string | null;
  onCreateAnnotation: (input: CreatePdfAnnotationInput) => Promise<PdfAnnotation | null>;
  onUpdateAnnotation: (input: UpdatePdfAnnotationInput) => Promise<void>;
  onDeleteAnnotation: (id: string) => Promise<void>;
  onConsumePendingImage?: () => void;
  isPageBookmarked?: boolean;
  onToggleBookmark?: () => void;
  onFitWidth?: () => void;
  onFitPage?: () => void;
  onRotate?: () => void;
}

interface PendingSelection {
  quote: string;
  rects: NormRect[];
  anchorX: number; // 0..1
  anchorY: number; // 0..1
}

export function PdfAnnotationLayer({
  docId,
  pageNumber,
  scale,
  pageContainerRef,
  annotations,
  activeTool,
  activeColor,
  pendingImageDataUrl,
  onCreateAnnotation,
  onUpdateAnnotation,
  onDeleteAnnotation,
  onConsumePendingImage,
  isPageBookmarked = false,
  onToggleBookmark,
  onFitWidth,
  onFitPage,
  onRotate,
}: PdfAnnotationLayerProps) {
  const [selectedAnnId, setSelectedAnnId] = useState<string | null>(null);
  const [noteDraft, setNoteDraft] = useState("");
  const [selectionPopup, setSelectionPopup] = useState<PendingSelection | null>(null);
  const [selStyle, setSelStyle] = useState<"highlight" | "underline" | "strikeout">("highlight");
  const [ctxMenu, setCtxMenu] = useState<{
    x: number;
    y: number;
    normPt: NormPoint;
    targetAnn: PdfAnnotation | null;
    selectedText: string;
  } | null>(null);

  // Trạng thái vẽ tay / tẩy / kéo hình khối trực tiếp
  const [liveInk, setLiveInk] = useState<NormPoint[] | null>(null);
  const [liveShape, setLiveShape] = useState<ShapePayload | null>(null);
  const drawingRef = useRef(false);
  const erasedIdsRef = useRef<Set<string>>(new Set());

  function eraseAtPoint(pt: NormPoint) {
    for (const ann of annotations) {
      if (erasedIdsRef.current.has(ann.id)) continue;
      if (hitsEraser(ann, pt)) {
        erasedIdsRef.current.add(ann.id);
        void onDeleteAnnotation(ann.id);
      }
    }
  }

  // Kéo di chuyển ảnh/chữ ký
  const [dragImg, setDragImg] = useState<{
    id: string;
    payload: ImagePayload;
    offsetX: number;
    offsetY: number;
  } | null>(null);

  // Kéo di chuyển ghi chú dính (phân biệt click mở sửa với kéo đổi vị trí)
  const [dragNote, setDragNote] = useState<{
    id: string;
    x: number;
    y: number;
    startClientX: number;
    startClientY: number;
    moved: boolean;
  } | null>(null);
  const dragNoteRef = useRef<typeof dragNote>(null);
  dragNoteRef.current = dragNote;

  // Xem nhanh nội dung khi rê chuột lên ghi chú dính
  const [hoveredNote, setHoveredNote] = useState<{
    ann: PdfAnnotation;
    x: number;
    y: number;
  } | null>(null);

  // Đồng bộ draft ghi chú khi chọn 1 annotation
  const selectedAnn = annotations.find((a) => a.id === selectedAnnId) ?? null;
  useEffect(() => {
    if (selectedAnn) {
      setNoteDraft(selectedAnn.bodyMd);
      setHoveredNote(null);
    }
  }, [selectedAnn?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // Xử lý kéo thả Sticky Note trên window để mượt kể cả khi rê nhanh
  useEffect(() => {
    if (!dragNote) return;
    const onMove = (e: PointerEvent) => {
      const pageEl = pageContainerRef.current;
      const cur = dragNoteRef.current;
      if (!pageEl || !cur) return;
      const r = pageEl.getBoundingClientRect();
      if (r.width <= 0 || r.height <= 0) return;
      const dist = Math.hypot(e.clientX - cur.startClientX, e.clientY - cur.startClientY);
      const moved = cur.moved || dist > 4;
      if (!moved) return;
      setDragNote({
        ...cur,
        x: clamp01((e.clientX - r.left) / r.width),
        y: clamp01((e.clientY - r.top) / r.height),
        moved: true,
      });
    };
    const onUp = () => {
      const cur = dragNoteRef.current;
      setDragNote(null);
      if (!cur) return;
      if (cur.moved) {
        void onUpdateAnnotation({
          id: cur.id,
          payloadJson: JSON.stringify({ x: cur.x, y: cur.y } satisfies NotePayload),
        });
      } else {
        setSelectedAnnId(cur.id);
      }
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
  }, [dragNote?.id, pageContainerRef, onUpdateAnnotation]);

  // Tính vị trí màn hình cho popup ghi chú (luôn bám sát annotation và không bao giờ tràn/bị cắt ngoài khung nhìn)
  function getAnnotationAnchorScreen(ann: PdfAnnotation): { x: number; y: number } | null {
    const pageEl = pageContainerRef.current;
    if (!pageEl) return null;
    const r = pageEl.getBoundingClientRect();
    let nx = 0.5;
    let ny = 0.2;
    if (ann.type === "note") {
      const p = safeParsePayload<NotePayload>(ann.payloadJson);
      if (p) {
        nx = p.x;
        ny = p.y;
      }
    } else if (ann.type === "highlight" || ann.type === "underline" || ann.type === "strikeout") {
      const p = safeParsePayload<HighlightPayload>(ann.payloadJson);
      const first = p?.rects[0];
      if (first) {
        nx = first.x + first.w / 2;
        ny = first.y;
      }
    } else if (ann.type === "ink") {
      const p = safeParsePayload<InkPayload>(ann.payloadJson);
      if (p?.points[0]) {
        nx = p.points[0].x;
        ny = p.points[0].y;
      }
    } else if (ann.type === "shape") {
      const p = safeParsePayload<ShapePayload>(ann.payloadJson);
      if (p) {
        nx = (p.x1 + p.x2) / 2;
        ny = Math.min(p.y1, p.y2);
      }
    }
    return { x: r.left + nx * r.width, y: r.top + ny * r.height };
  }

  // Đóng popup ghi chú bằng phím Escape
  useEffect(() => {
    if (!selectedAnnId) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setSelectedAnnId(null);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [selectedAnnId]);

  // Đóng menu chuột phải khi bấm ra ngoài hoặc nhấn Esc
  useEffect(() => {
    if (!ctxMenu) return;
    const close = () => setCtxMenu(null);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
    };
    window.addEventListener("click", close);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("click", close);
      window.removeEventListener("keydown", onKey);
    };
  }, [ctxMenu]);

  // Bắt sự kiện chuột phải trên toàn bộ trang PDF (mở menu ngữ cảnh riêng thay cho menu WebKit)
  useEffect(() => {
    const pageEl = pageContainerRef.current;
    if (!pageEl) return;

    const onContextMenu = (e: MouseEvent) => {
      e.preventDefault();
      e.stopPropagation();
      const rect = pageEl.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const normPt: NormPoint = {
        x: clamp01((e.clientX - rect.left) / rect.width),
        y: clamp01((e.clientY - rect.top) / rect.height),
      };

      // Tìm xem chuột phải có trúng vào chú thích nào (Highlight/Gạch chân/Gạch ngang/Vẽ tay/Hình khối/Ghi chú) không
      const hitAnn =
        annotations.find((a) => {
          if (hitsEraser(a, normPt, 0.018)) return true;
          if (a.type === "note") {
            const p = safeParsePayload<NotePayload>(a.payloadJson);
            return p ? Math.hypot(normPt.x - p.x, normPt.y - p.y) <= 0.03 : false;
          }
          if (a.type === "textbox") {
            const p = safeParsePayload<TextBoxPayload>(a.payloadJson);
            return p
              ? normPt.x >= p.x && normPt.x <= p.x + p.w && normPt.y >= p.y && normPt.y <= p.y + p.h
              : false;
          }
          if (a.type === "image") {
            const p = safeParsePayload<ImagePayload>(a.payloadJson);
            return p
              ? normPt.x >= p.x && normPt.x <= p.x + p.w && normPt.y >= p.y && normPt.y <= p.y + p.h
              : false;
          }
          return false;
        }) ?? null;

      const selectedText = window.getSelection()?.toString().trim() ?? "";
      setCtxMenu({
        x: Math.max(8, Math.min(e.clientX, window.innerWidth - 220)),
        y: Math.max(8, Math.min(e.clientY, window.innerHeight - 300)),
        normPt,
        targetAnn: hitAnn,
        selectedText,
      });
    };

    pageEl.addEventListener("contextmenu", onContextMenu);
    return () => pageEl.removeEventListener("contextmenu", onContextMenu);
  }, [pageContainerRef, annotations]);

  // Bắt sự kiện bôi đen chữ trên TextLayer ở chế độ `select`
  useEffect(() => {
    const pageEl = pageContainerRef.current;
    if (!pageEl || activeTool !== "select") {
      setSelectionPopup(null);
      return;
    }

    const onMouseUp = (e: MouseEvent) => {
      if (e.button !== 0) return;
      const sel = window.getSelection();
      if (!sel || sel.isCollapsed || !sel.rangeCount) {
        setSelectionPopup(null);
        return;
      }
      const text = sel.toString().trim();
      if (!text) {
        setSelectionPopup(null);
        return;
      }
      const range = sel.getRangeAt(0);
      if (!pageEl.contains(range.commonAncestorContainer)) {
        return;
      }
      const pageRect = pageEl.getBoundingClientRect();
      if (pageRect.width <= 0 || pageRect.height <= 0) return;

      const clientRects = Array.from(range.getClientRects()).filter(
        (r) => r.width > 1 && r.height > 1,
      );
      if (clientRects.length === 0) return;

      const rects: NormRect[] = clientRects.map((r) => ({
        x: clamp01((r.left - pageRect.left) / pageRect.width),
        y: clamp01((r.top - pageRect.top) / pageRect.height),
        w: clamp01(r.width / pageRect.width),
        h: clamp01(r.height / pageRect.height),
      }));

      const first = rects[0];
      setSelectionPopup({
        quote: text.slice(0, 500),
        rects,
        anchorX: Math.min(0.85, Math.max(0.15, first.x + first.w / 2)),
        anchorY: Math.max(0.03, first.y),
      });
    };

    const onDocMouseDown = (e: MouseEvent) => {
      // Giữ nguyên vùng chọn & popup khi người dùng bấm chuột phải
      if (e.button === 2) return;
      setSelectionPopup(null);
    };

    window.addEventListener("mouseup", onMouseUp);
    document.addEventListener("mousedown", onDocMouseDown);
    return () => {
      window.removeEventListener("mouseup", onMouseUp);
      document.removeEventListener("mousedown", onDocMouseDown);
    };
  }, [pageContainerRef, activeTool]);

  function getNormPoint(e: React.PointerEvent): NormPoint | null {
    const pageEl = pageContainerRef.current;
    if (!pageEl) return null;
    const r = pageEl.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) return null;
    return {
      x: clamp01((e.clientX - r.left) / r.width),
      y: clamp01((e.clientY - r.top) / r.height),
    };
  }

  async function createFromSelection(
    color: string,
    type: PdfAnnotationType = selStyle,
    openNoteEditor = false,
  ) {
    if (!selectionPopup) return;
    const payload: HighlightPayload = { rects: selectionPopup.rects };
    const created = await onCreateAnnotation({
      docId,
      page: pageNumber,
      type,
      color,
      opacity: type === "highlight" ? 0.42 : 0.9,
      payloadJson: JSON.stringify(payload),
      quote: selectionPopup.quote,
      bodyMd: "",
    });
    window.getSelection()?.removeAllRanges();
    setSelectionPopup(null);
    if (openNoteEditor && created) {
      setSelectedAnnId(created.id);
    }
  }

  function handlePointerDown(e: React.PointerEvent) {
    if (activeTool === "select") return;
    if (e.button !== 0) return;
    const pt = getNormPoint(e);
    if (!pt) return;

    if (activeTool === "note") {
      e.preventDefault();
      const payload: NotePayload = { x: pt.x, y: pt.y };
      void onCreateAnnotation({
        docId,
        page: pageNumber,
        type: "note",
        color: activeColor,
        opacity: 1,
        payloadJson: JSON.stringify(payload),
        bodyMd: "",
      }).then((created) => {
        if (created) setSelectedAnnId(created.id);
      });
      return;
    }

    if (activeTool === "textbox") {
      e.preventDefault();
      const payload: TextBoxPayload = {
        x: Math.min(0.75, pt.x),
        y: Math.min(0.9, pt.y),
        w: 0.28,
        h: 0.08,
        fontSize: 13,
        bg: "white",
      };
      void onCreateAnnotation({
        docId,
        page: pageNumber,
        type: "textbox",
        color: "#111827",
        opacity: 1,
        payloadJson: JSON.stringify(payload),
        bodyMd: "Nhập văn bản…",
      }).then((created) => {
        if (created) setSelectedAnnId(created.id);
      });
      return;
    }

    if (activeTool === "image" && pendingImageDataUrl) {
      e.preventDefault();
      const payload: ImagePayload = {
        x: Math.max(0, Math.min(0.75, pt.x - 0.12)),
        y: Math.max(0, Math.min(0.85, pt.y - 0.05)),
        w: 0.24,
        h: 0.1,
        dataUrl: pendingImageDataUrl,
      };
      void onCreateAnnotation({
        docId,
        page: pageNumber,
        type: "image",
        color: activeColor,
        opacity: 1,
        payloadJson: JSON.stringify(payload),
        bodyMd: "",
      }).then(() => {
        onConsumePendingImage?.();
      });
      return;
    }

    if (activeTool === "eraser") {
      e.preventDefault();
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
      drawingRef.current = true;
      erasedIdsRef.current.clear();
      eraseAtPoint(pt);
      return;
    }

    if (activeTool === "ink") {
      e.preventDefault();
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
      drawingRef.current = true;
      setLiveInk([pt]);
      return;
    }

    if (activeTool === "rect" || activeTool === "arrow" || activeTool === "line") {
      e.preventDefault();
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
      drawingRef.current = true;
      setLiveShape({
        kind: activeTool,
        x1: pt.x,
        y1: pt.y,
        x2: pt.x,
        y2: pt.y,
        strokeWidth: 2.5,
      });
    }
  }

  function handlePointerMove(e: React.PointerEvent) {
    if (dragImg) {
      const pt = getNormPoint(e);
      if (!pt) return;
      setDragImg((prev) =>
        prev
          ? {
              ...prev,
              payload: {
                ...prev.payload,
                x: clamp01(pt.x - prev.offsetX),
                y: clamp01(pt.y - prev.offsetY),
              },
            }
          : null,
      );
      return;
    }

    if (!drawingRef.current) return;
    const pt = getNormPoint(e);
    if (!pt) return;

    if (activeTool === "eraser") {
      eraseAtPoint(pt);
      return;
    }

    if (activeTool === "ink") {
      setLiveInk((prev) => (prev ? [...prev, pt] : [pt]));
    } else if (liveShape) {
      setLiveShape((prev) => (prev ? { ...prev, x2: pt.x, y2: pt.y } : null));
    }
  }

  function handlePointerUp(e?: React.PointerEvent) {
    if (e) {
      try {
        if ((e.currentTarget as HTMLElement).hasPointerCapture(e.pointerId)) {
          (e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId);
        }
      } catch {
        // ignore
      }
    }
    if (dragImg) {
      const { id, payload } = dragImg;
      setDragImg(null);
      void onUpdateAnnotation({ id, payloadJson: JSON.stringify(payload) });
      return;
    }

    if (!drawingRef.current) return;
    drawingRef.current = false;

    if (activeTool === "eraser") {
      erasedIdsRef.current.clear();
      return;
    }

    if (activeTool === "ink" && liveInk && liveInk.length >= 2) {
      const simplified = rdpSimplify(liveInk, 0.0022);
      const payload: InkPayload = { points: simplified, strokeWidth: 2.5 };
      setLiveInk(null);
      void onCreateAnnotation({
        docId,
        page: pageNumber,
        type: "ink",
        color: activeColor,
        opacity: 0.9,
        payloadJson: JSON.stringify(payload),
        bodyMd: "",
      });
      return;
    }
    setLiveInk(null);

    if (liveShape) {
      const dist = Math.hypot(liveShape.x2 - liveShape.x1, liveShape.y2 - liveShape.y1);
      const shapeToSave = liveShape;
      setLiveShape(null);
      if (dist > 0.01) {
        void onCreateAnnotation({
          docId,
          page: pageNumber,
          type: "shape",
          color: activeColor,
          opacity: 0.95,
          payloadJson: JSON.stringify(shapeToSave),
          bodyMd: "",
        });
      }
    }
  }

  function renderShapeSvg(shape: ShapePayload, color: string, key: string, onClick?: () => void) {
    const x1 = shape.x1 * 1000;
    const y1 = shape.y1 * 1000;
    const x2 = shape.x2 * 1000;
    const y2 = shape.y2 * 1000;
    const sw = (shape.strokeWidth || 2.5) * 1.4;

    if (shape.kind === "rect") {
      return (
        <rect
          key={key}
          x={Math.min(x1, x2)}
          y={Math.min(y1, y2)}
          width={Math.abs(x2 - x1)}
          height={Math.abs(y2 - y1)}
          fill="transparent"
          stroke={color}
          strokeWidth={sw}
          className="pointer-events-auto cursor-pointer"
          onClick={onClick}
        />
      );
    }

    if (shape.kind === "arrow") {
      const angle = Math.atan2(y2 - y1, x2 - x1);
      const headLen = 18;
      const p1x = x2 - headLen * Math.cos(angle - Math.PI / 6);
      const p1y = y2 - headLen * Math.sin(angle - Math.PI / 6);
      const p2x = x2 - headLen * Math.cos(angle + Math.PI / 6);
      const p2y = y2 - headLen * Math.sin(angle + Math.PI / 6);
      return (
        <g key={key} className="pointer-events-auto cursor-pointer" onClick={onClick}>
          <line x1={x1} y1={y1} x2={x2} y2={y2} stroke={color} strokeWidth={sw} strokeLinecap="round" />
          <polygon points={`${x2},${y2} ${p1x},${p1y} ${p2x},${p2y}`} fill={color} />
        </g>
      );
    }

    return (
      <line
        key={key}
        x1={x1}
        y1={y1}
        x2={x2}
        y2={y2}
        stroke={color}
        strokeWidth={sw}
        strokeLinecap="round"
        className="pointer-events-auto cursor-pointer"
        onClick={onClick}
      />
    );
  }

  const interactiveCapture = activeTool !== "select" || dragImg !== null;
  const activeCursor =
    !interactiveCapture
      ? undefined
      : activeTool === "ink"
        ? PEN_CURSOR
        : activeTool === "eraser"
          ? ERASER_CURSOR
          : activeTool === "rect" || activeTool === "arrow" || activeTool === "line"
            ? CROSSHAIR_CURSOR
            : "pointer";

  return (
    <div
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      style={activeCursor ? { cursor: activeCursor } : undefined}
      className={`absolute inset-0 z-20 ${
        interactiveCapture ? "pointer-events-auto" : "pointer-events-none"
      }`}
    >
      {/* Lớp SVG: Highlight / Underline / Strikeout / Ink / Shape */}
      <svg
        viewBox="0 0 1000 1000"
        preserveAspectRatio="none"
        className="pointer-events-none absolute inset-0 h-full w-full"
      >
        {annotations.map((ann) => {
          if (ann.type === "highlight" || ann.type === "underline" || ann.type === "strikeout") {
            const p = safeParsePayload<HighlightPayload>(ann.payloadJson);
            if (!p?.rects) return null;
            return (
              <g
                key={ann.id}
                className="pointer-events-auto cursor-pointer"
                onClick={(e) => {
                  e.stopPropagation();
                  setSelectedAnnId(ann.id);
                }}
              >
                {p.rects.map((r, idx) => {
                  if (ann.type === "highlight") {
                    return (
                      <rect
                        key={idx}
                        x={r.x * 1000}
                        y={r.y * 1000}
                        width={r.w * 1000}
                        height={r.h * 1000}
                        fill={ann.color}
                        fillOpacity={ann.opacity}
                      />
                    );
                  }
                  if (ann.type === "underline") {
                    const y = (r.y + r.h) * 1000;
                    return (
                      <g key={idx}>
                        <rect
                          x={r.x * 1000}
                          y={r.y * 1000}
                          width={r.w * 1000}
                          height={r.h * 1000}
                          fill="transparent"
                        />
                        <line
                          x1={r.x * 1000}
                          y1={y}
                          x2={(r.x + r.w) * 1000}
                          y2={y}
                          stroke={ann.color}
                          strokeWidth={3}
                        />
                      </g>
                    );
                  }
                  const midY = (r.y + r.h * 0.52) * 1000;
                  return (
                    <g key={idx}>
                      <rect
                        x={r.x * 1000}
                        y={r.y * 1000}
                        width={r.w * 1000}
                        height={r.h * 1000}
                        fill="transparent"
                      />
                      <line
                        x1={r.x * 1000}
                        y1={midY}
                        x2={(r.x + r.w) * 1000}
                        y2={midY}
                        stroke={ann.color}
                        strokeWidth={3}
                      />
                    </g>
                  );
                })}
              </g>
            );
          }

          if (ann.type === "ink") {
            const p = safeParsePayload<InkPayload>(ann.payloadJson);
            if (!p?.points?.length) return null;
            return (
              <path
                key={ann.id}
                d={pointsToSvgPath(p.points)}
                fill="none"
                stroke={ann.color}
                strokeWidth={(p.strokeWidth || 2.5) * 1.4}
                strokeOpacity={ann.opacity}
                strokeLinecap="round"
                strokeLinejoin="round"
                className="pointer-events-auto cursor-pointer"
                onClick={(e) => {
                  e.stopPropagation();
                  setSelectedAnnId(ann.id);
                }}
              />
            );
          }

          if (ann.type === "shape") {
            const p = safeParsePayload<ShapePayload>(ann.payloadJson);
            if (!p) return null;
            return renderShapeSvg(p, ann.color, ann.id, () => setSelectedAnnId(ann.id));
          }

          return null;
        })}

        {/* Xem trước nét vẽ tay / hình khối đang kéo */}
        {liveInk && liveInk.length >= 2 && (
          <path
            d={pointsToSvgPath(liveInk)}
            fill="none"
            stroke={activeColor}
            strokeWidth={3.5}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        )}
        {liveShape && renderShapeSvg(liveShape, activeColor, "__live_shape__")}
      </svg>

      {/* Lớp HTML: Sticky Notes, Biểu tượng ghi chú trên Highlight, Text Boxes, Images/Signatures */}
      {annotations.map((ann) => {
        if (
          (ann.type === "highlight" || ann.type === "underline" || ann.type === "strikeout") &&
          ann.bodyMd.trim().length > 0
        ) {
          const p = safeParsePayload<HighlightPayload>(ann.payloadJson);
          const first = p?.rects[0];
          if (!first) return null;
          return (
            <button
              key={`${ann.id}-badge`}
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setSelectedAnnId(ann.id);
              }}
              onMouseEnter={(e) => {
                const r = e.currentTarget.getBoundingClientRect();
                setHoveredNote({ ann, x: r.left + r.width / 2, y: r.top });
              }}
              onMouseLeave={() => setHoveredNote(null)}
              style={{
                left: `${Math.min(0.98, first.x + first.w) * 100}%`,
                top: `${first.y * 100}%`,
                backgroundColor: ann.color,
              }}
              title="Xem / sửa ghi chú đính kèm"
              className="pointer-events-auto absolute -translate-x-1/2 -translate-y-1/2 rounded-full border border-black/25 p-1 text-neutral-900 shadow-sm transition-transform hover:scale-115"
            >
              <MessageSquare className="h-2.5 w-2.5" />
            </button>
          );
        }

        if (ann.type === "note") {
          const parsed = safeParsePayload<NotePayload>(ann.payloadJson);
          if (!parsed) return null;
          const pos = dragNote?.id === ann.id ? { x: dragNote.x, y: dragNote.y } : parsed;
          const hasText = ann.bodyMd.trim().length > 0;
          return (
            <button
              key={ann.id}
              type="button"
              onPointerDown={(e) => {
                if (activeTool !== "select" || e.button !== 0) return;
                e.stopPropagation();
                setHoveredNote(null);
                setDragNote({
                  id: ann.id,
                  x: pos.x,
                  y: pos.y,
                  startClientX: e.clientX,
                  startClientY: e.clientY,
                  moved: false,
                });
              }}
              onMouseEnter={(e) => {
                if (dragNote || selectedAnnId === ann.id || !hasText) return;
                const r = e.currentTarget.getBoundingClientRect();
                setHoveredNote({ ann, x: r.left + r.width / 2, y: r.top });
              }}
              onMouseLeave={() => setHoveredNote(null)}
              onClick={(e) => {
                e.stopPropagation();
                if (activeTool !== "select") setSelectedAnnId(ann.id);
              }}
              style={{
                left: `${pos.x * 100}%`,
                top: `${pos.y * 100}%`,
                backgroundColor: ann.color,
              }}
              title={hasText ? "Bấm để sửa · Kéo để di chuyển" : "Ghi chú dính (bấm để nhập · kéo để di chuyển)"}
              className={`pointer-events-auto absolute -translate-x-1/2 -translate-y-1/2 rounded-full border border-black/25 p-1.5 text-neutral-900 shadow-md transition-transform hover:scale-110 ${
                activeTool === "select" ? "cursor-grab active:cursor-grabbing" : "cursor-pointer"
              } ${selectedAnnId === ann.id ? "ring-2 ring-primary ring-offset-1" : ""}`}
            >
              <MessageSquare className="h-3.5 w-3.5" />
            </button>
          );
        }

        if (ann.type === "textbox") {
          const p = safeParsePayload<TextBoxPayload>(ann.payloadJson);
          if (!p) return null;
          const isEditing = selectedAnnId === ann.id;
          return (
            <div
              key={ann.id}
              onClick={(e) => {
                e.stopPropagation();
                setSelectedAnnId(ann.id);
              }}
              style={{
                left: `${p.x * 100}%`,
                top: `${p.y * 100}%`,
                width: `${p.w * 100}%`,
                minHeight: `${p.h * 100}%`,
                fontSize: `${Math.max(10, Math.round(p.fontSize * scale))}px`,
                color: ann.color,
                backgroundColor: p.bg === "white" ? "rgba(255,255,255,0.92)" : "transparent",
              }}
              className={`pointer-events-auto absolute rounded border px-1.5 py-1 leading-snug ${
                isEditing
                  ? "border-primary shadow-md ring-1 ring-primary"
                  : "border-dashed border-neutral-400/70 hover:border-primary"
              }`}
            >
              {isEditing ? (
                <div className="flex flex-col gap-1">
                  <textarea
                    autoFocus
                    rows={2}
                    value={noteDraft}
                    onChange={(e) => setNoteDraft(e.target.value)}
                    onKeyDown={(e) => {
                      if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
                        e.preventDefault();
                        void onUpdateAnnotation({ id: ann.id, bodyMd: noteDraft });
                        setSelectedAnnId(null);
                      } else if (e.key === "Escape") {
                        e.preventDefault();
                        setSelectedAnnId(null);
                      }
                    }}
                    className="w-full resize-both bg-transparent text-inherit outline-none"
                  />
                  <div className="flex items-center justify-between gap-1 border-t border-neutral-200 pt-1 text-[11px] text-neutral-700">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        const nextBg = p.bg === "white" ? "transparent" : "white";
                        void onUpdateAnnotation({
                          id: ann.id,
                          payloadJson: JSON.stringify({ ...p, bg: nextBg }),
                        });
                      }}
                      className="rounded border border-neutral-300 px-1.5 py-0.5 hover:bg-neutral-100"
                    >
                      {p.bg === "white" ? "Nền trắng" : "Trong suốt"}
                    </button>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          void onUpdateAnnotation({ id: ann.id, bodyMd: noteDraft });
                          setSelectedAnnId(null);
                        }}
                        className="rounded bg-neutral-900 px-2 py-0.5 text-white hover:bg-neutral-700"
                      >
                        Lưu
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          void onDeleteAnnotation(ann.id);
                          setSelectedAnnId(null);
                        }}
                        className="rounded p-0.5 text-red-600 hover:bg-red-50"
                        title="Xoá Text Box"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="whitespace-pre-wrap">{ann.bodyMd || "Text Box"}</div>
              )}
            </div>
          );
        }

        if (ann.type === "image") {
          const parsed = safeParsePayload<ImagePayload>(ann.payloadJson);
          if (!parsed) return null;
          const p = dragImg?.id === ann.id ? dragImg.payload : parsed;
          return (
            <div
              key={ann.id}
              onPointerDown={(e) => {
                if (activeTool !== "select") return;
                e.stopPropagation();
                const pt = getNormPoint(e);
                if (!pt) return;
                setDragImg({
                  id: ann.id,
                  payload: p,
                  offsetX: pt.x - p.x,
                  offsetY: pt.y - p.y,
                });
              }}
              style={{
                left: `${p.x * 100}%`,
                top: `${p.y * 100}%`,
                width: `${p.w * 100}%`,
                height: `${p.h * 100}%`,
              }}
              className="group pointer-events-auto absolute cursor-move rounded border border-transparent hover:border-primary/70"
            >
              <img
                src={p.dataUrl}
                alt="Chữ ký / Ảnh chèn"
                draggable={false}
                className="h-full w-full object-contain"
              />
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  void onDeleteAnnotation(ann.id);
                }}
                title="Xoá ảnh/chữ ký"
                className="absolute -right-2 -top-2 hidden rounded-full bg-destructive p-1 text-white shadow group-hover:block"
              >
                <X className="h-3 w-3" />
              </button>
            </div>
          );
        }

        return null;
      })}

      {/* Thanh nổi khi bôi đen chữ trên TextLayer (portal ra document.body để không bị cắt mép trên hay đảo màu Dark mode) */}
      {selectionPopup &&
        (() => {
          const pageEl = pageContainerRef.current;
          if (!pageEl) return null;
          const r = pageEl.getBoundingClientRect();
          const rawX = r.left + selectionPopup.anchorX * r.width;
          const rawY = r.top + selectionPopup.anchorY * r.height;
          const barW = 310;
          const left = Math.max(12, Math.min(window.innerWidth - barW - 12, rawX - barW / 2));
          const placeAbove = rawY - 48 >= 12;
          const top = placeAbove
            ? rawY - 44
            : Math.min(window.innerHeight - 48, rawY + 24);
          return createPortal(
            <div
              onMouseDown={(e) => e.stopPropagation()}
              style={{ left, top }}
              className="pointer-events-auto fixed z-[85] flex items-center gap-1.5 rounded-lg border border-border bg-popover px-2 py-1.5 text-popover-foreground shadow-xl"
            >
              <div className="flex items-center gap-0.5 border-r border-border pr-1.5">
                <button
                  type="button"
                  onClick={() => setSelStyle("highlight")}
                  title="Highlight"
                  className={`rounded p-1 ${selStyle === "highlight" ? "bg-secondary" : "hover:bg-accent"}`}
                >
                  <Highlighter className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setSelStyle("underline")}
                  title="Gạch chân"
                  className={`rounded p-1 ${selStyle === "underline" ? "bg-secondary" : "hover:bg-accent"}`}
                >
                  <Underline className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setSelStyle("strikeout")}
                  title="Gạch ngang"
                  className={`rounded p-1 ${selStyle === "strikeout" ? "bg-secondary" : "hover:bg-accent"}`}
                >
                  <Strikethrough className="h-3.5 w-3.5" />
                </button>
              </div>
              <div className="flex items-center gap-1">
                {PDF_ANNOTATION_COLORS.map((c) => (
                  <button
                    key={c.hex}
                    type="button"
                    title={c.label}
                    onClick={() => void createFromSelection(c.hex)}
                    style={{ backgroundColor: c.hex }}
                    className="h-4 w-4 rounded-full border border-black/20 transition-transform hover:scale-125"
                  />
                ))}
              </div>
              <div className="border-l border-border pl-1.5">
                <button
                  type="button"
                  onClick={() => void createFromSelection(activeColor, selStyle, true)}
                  title="Đánh dấu & thêm ghi chú ngay"
                  className="flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium hover:bg-accent"
                >
                  <MessageSquarePlus className="h-3.5 w-3.5 text-primary" />
                  <span>Ghi chú</span>
                </button>
              </div>
              <button
                type="button"
                onClick={() => setSelectionPopup(null)}
                className="rounded p-0.5 text-muted-foreground hover:bg-accent"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>,
            document.body,
          );
        })()}

      {/* Menu chuột phải trên trang PDF (render qua portal ra document.body để không bị lệch bởi contain/filter trên trang) */}
      {ctxMenu &&
        createPortal(
          <div
            onClick={(e) => e.stopPropagation()}
            onMouseDown={(e) => e.stopPropagation()}
            style={{ left: ctxMenu.x, top: ctxMenu.y }}
            className="pointer-events-auto fixed z-[90] w-52 rounded-lg border border-border bg-popover p-1 text-xs text-popover-foreground shadow-xl"
          >
          {ctxMenu.targetAnn && (
            <>
              {ctxMenu.targetAnn.type !== "image" && (
                <button
                  type="button"
                  onClick={() => {
                    setSelectedAnnId(ctxMenu.targetAnn!.id);
                    setCtxMenu(null);
                  }}
                  className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left hover:bg-accent"
                >
                  <Pencil className="h-3.5 w-3.5 text-muted-foreground" />
                  <span>Sửa ghi chú / Đổi màu</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  void onDeleteAnnotation(ctxMenu.targetAnn!.id);
                  setCtxMenu(null);
                }}
                className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-destructive hover:bg-destructive/15"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>
                  {ctxMenu.targetAnn.type === "highlight"
                    ? "Xoá Highlight"
                    : ctxMenu.targetAnn.type === "underline"
                      ? "Xoá Gạch chân"
                      : ctxMenu.targetAnn.type === "strikeout"
                        ? "Xoá Gạch ngang"
                        : "Xoá chú thích này"}
                </span>
              </button>
              <div className="my-1 border-t border-border/70" />
            </>
          )}

          {ctxMenu.selectedText && (
            <>
              <button
                type="button"
                onClick={() => {
                  void navigator.clipboard.writeText(ctxMenu.selectedText).catch(() => {});
                  setCtxMenu(null);
                }}
                className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left hover:bg-accent"
              >
                <Copy className="h-3.5 w-3.5 text-muted-foreground" />
                <span>Sao chép chữ</span>
              </button>
              {selectionPopup && (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      void createFromSelection(activeColor, "highlight");
                      setCtxMenu(null);
                    }}
                    className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left hover:bg-accent"
                  >
                    <Highlighter className="h-3.5 w-3.5 text-amber-500" />
                    <span>Highlight đoạn chọn</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      void createFromSelection(activeColor, "underline");
                      setCtxMenu(null);
                    }}
                    className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left hover:bg-accent"
                  >
                    <Underline className="h-3.5 w-3.5 text-sky-500" />
                    <span>Gạch chân đoạn chọn</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      void createFromSelection(activeColor, "strikeout");
                      setCtxMenu(null);
                    }}
                    className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left hover:bg-accent"
                  >
                    <Strikethrough className="h-3.5 w-3.5 text-rose-500" />
                    <span>Gạch ngang đoạn chọn</span>
                  </button>
                </>
              )}
              <div className="my-1 border-t border-border/70" />
            </>
          )}

          <button
            type="button"
            onClick={() => {
              const payload: NotePayload = { x: ctxMenu.normPt.x, y: ctxMenu.normPt.y };
              void onCreateAnnotation({
                docId,
                page: pageNumber,
                type: "note",
                color: activeColor,
                opacity: 1,
                payloadJson: JSON.stringify(payload),
                bodyMd: "",
              }).then((created) => {
                if (created) setSelectedAnnId(created.id);
              });
              setCtxMenu(null);
            }}
            className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left hover:bg-accent"
          >
            <MessageSquarePlus className="h-3.5 w-3.5 text-muted-foreground" />
            <span>Thêm ghi chú tại đây</span>
          </button>

          <button
            type="button"
            onClick={() => {
              const payload: TextBoxPayload = {
                x: Math.min(0.75, ctxMenu.normPt.x),
                y: Math.min(0.9, ctxMenu.normPt.y),
                w: 0.28,
                h: 0.08,
                fontSize: 13,
                bg: "white",
              };
              void onCreateAnnotation({
                docId,
                page: pageNumber,
                type: "textbox",
                color: "#111827",
                opacity: 1,
                payloadJson: JSON.stringify(payload),
                bodyMd: "Nhập văn bản…",
              }).then((created) => {
                if (created) setSelectedAnnId(created.id);
              });
              setCtxMenu(null);
            }}
            className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left hover:bg-accent"
          >
            <Type className="h-3.5 w-3.5 text-muted-foreground" />
            <span>Chèn Text Box tại đây</span>
          </button>

          {onToggleBookmark && (
            <button
              type="button"
              onClick={() => {
                onToggleBookmark();
                setCtxMenu(null);
              }}
              className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left hover:bg-accent"
            >
              <Bookmark
                className={`h-3.5 w-3.5 ${isPageBookmarked ? "fill-amber-500 text-amber-500" : "text-muted-foreground"}`}
              />
              <span>{isPageBookmarked ? "Bỏ bookmark trang này" : "Bookmark trang này"}</span>
            </button>
          )}

          {(onFitWidth || onFitPage || onRotate) && (
            <>
              <div className="my-1 border-t border-border/70" />
              {onFitWidth && (
                <button
                  type="button"
                  onClick={() => {
                    onFitWidth();
                    setCtxMenu(null);
                  }}
                  className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left hover:bg-accent"
                >
                  <MoveHorizontal className="h-3.5 w-3.5 text-muted-foreground" />
                  <span>Vừa chiều ngang</span>
                </button>
              )}
              {onFitPage && (
                <button
                  type="button"
                  onClick={() => {
                    onFitPage();
                    setCtxMenu(null);
                  }}
                  className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left hover:bg-accent"
                >
                  <Maximize2 className="h-3.5 w-3.5 text-muted-foreground" />
                  <span>Vừa khung trang</span>
                </button>
              )}
              {onRotate && (
                <button
                  type="button"
                  onClick={() => {
                    onRotate();
                    setCtxMenu(null);
                  }}
                  className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left hover:bg-accent"
                >
                  <RotateCw className="h-3.5 w-3.5 text-muted-foreground" />
                  <span>Xoay góc nhìn 90°</span>
                </button>
              )}
            </>
          )}
        </div>,
          document.body,
        )}

      {/* Xem nhanh nội dung khi rê chuột lên ghi chú dính / highlight có ghi chú */}
      {hoveredNote &&
        !selectedAnn &&
        createPortal(
          <div
            style={{
              left: Math.max(12, Math.min(window.innerWidth - 260, hoveredNote.x - 120)),
              top: Math.max(12, hoveredNote.y - 76),
            }}
            className="pointer-events-none fixed z-[80] w-60 rounded-lg border border-border bg-popover/95 p-2.5 text-xs text-popover-foreground shadow-xl backdrop-blur-xs"
          >
            <div className="mb-1 flex items-center gap-1.5 text-[10px] font-medium text-muted-foreground">
              <span
                className="h-2.5 w-2.5 rounded-full border border-black/20"
                style={{ backgroundColor: hoveredNote.ann.color }}
              />
              <span>Ghi chú · Trang {pageNumber}</span>
            </div>
            <p className="line-clamp-4 whitespace-pre-wrap leading-relaxed text-foreground">
              {hoveredNote.ann.bodyMd}
            </p>
          </div>,
          document.body,
        )}

      {/* Popup xem/sửa ghi chú cho Highlight / Note / Ink / Shape (neo ngay cạnh annotation qua portal) */}
      {selectedAnn &&
        selectedAnn.type !== "textbox" &&
        selectedAnn.type !== "image" &&
        (() => {
          const anchor = getAnnotationAnchorScreen(selectedAnn);
          const popupW = 296;
          const popupEstH = selectedAnn.quote ? 250 : 210;
          const left = anchor
            ? Math.max(12, Math.min(window.innerWidth - popupW - 12, anchor.x - popupW / 2))
            : Math.max(12, window.innerWidth - popupW - 24);
          const canPlaceBelow = anchor ? anchor.y + popupEstH + 24 <= window.innerHeight : true;
          const top = anchor
            ? canPlaceBelow
              ? Math.max(12, anchor.y + 16)
              : Math.max(12, anchor.y - popupEstH - 14)
            : 80;
          const isDirty = noteDraft !== selectedAnn.bodyMd;

          const saveAndClose = () => {
            if (isDirty) {
              void onUpdateAnnotation({ id: selectedAnn.id, bodyMd: noteDraft });
            }
            setSelectedAnnId(null);
          };

          return createPortal(
            <div
              className="fixed inset-0 z-[88]"
              onMouseDown={() => saveAndClose()}
            >
              <div
                onClick={(e) => e.stopPropagation()}
                onMouseDown={(e) => e.stopPropagation()}
                style={{ left, top, width: popupW }}
                className="pointer-events-auto fixed rounded-xl border border-border bg-popover p-3.5 text-xs text-popover-foreground shadow-2xl"
              >
                <div className="mb-2 flex items-center justify-between">
                  <div className="flex items-center gap-1.5">
                    <span
                      className="h-2.5 w-2.5 rounded-full border border-black/20"
                      style={{ backgroundColor: selectedAnn.color }}
                    />
                    <span className="font-semibold">
                      {selectedAnn.type === "note" ? "Ghi chú dính" : "Ghi chú"} · Trang{" "}
                      {pageNumber}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSelectedAnnId(null)}
                    title="Đóng (Esc)"
                    className="rounded p-0.5 text-muted-foreground hover:bg-accent hover:text-foreground"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>

                {selectedAnn.quote && (
                  <blockquote className="mb-2.5 line-clamp-2 border-l-2 border-primary/60 pl-2 italic text-muted-foreground">
                    “{selectedAnn.quote}”
                  </blockquote>
                )}

                <div className="mb-2.5 flex items-center gap-1.5">
                  {PDF_ANNOTATION_COLORS.map((c) => (
                    <button
                      key={c.hex}
                      type="button"
                      title={c.label}
                      onClick={() => void onUpdateAnnotation({ id: selectedAnn.id, color: c.hex })}
                      style={{ backgroundColor: c.hex }}
                      className={`h-4 w-4 rounded-full border transition-transform hover:scale-115 ${
                        selectedAnn.color === c.hex
                          ? "scale-110 border-foreground ring-1 ring-ring"
                          : "border-black/20"
                      }`}
                    />
                  ))}
                </div>

                <textarea
                  autoFocus
                  rows={4}
                  placeholder="Nhập ghi chú… (Ctrl+Enter để lưu)"
                  value={noteDraft}
                  onChange={(e) => setNoteDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
                      e.preventDefault();
                      saveAndClose();
                    } else if (e.key === "Escape") {
                      e.preventDefault();
                      setSelectedAnnId(null);
                    }
                  }}
                  className="mb-2.5 w-full resize-y rounded-md border border-input bg-background p-2 text-xs leading-relaxed outline-none focus:ring-1 focus:ring-ring"
                />

                <div className="flex items-center justify-between">
                  <button
                    type="button"
                    onClick={() => {
                      void onDeleteAnnotation(selectedAnn.id);
                      setSelectedAnnId(null);
                    }}
                    className="flex items-center gap-1 rounded px-2 py-1 text-destructive hover:bg-destructive/15"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    <span>Xoá</span>
                  </button>
                  <div className="flex items-center gap-1.5">
                    <span className="text-[10px] text-muted-foreground">Ctrl+Enter</span>
                    <button
                      type="button"
                      onClick={saveAndClose}
                      className="rounded-md bg-primary px-2.5 py-1 font-medium text-primary-foreground hover:opacity-90"
                    >
                      Lưu ghi chú
                    </button>
                  </div>
                </div>
              </div>
            </div>,
            document.body,
          );
        })()}
    </div>
  );
}

