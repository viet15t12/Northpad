// Động cơ P4 lazy-loaded (chỉ nạp pdf-lib + @pdf-lib/fontkit khi người dùng Xuất PDF hoặc Ghép PDF):
// 1. Flatten Export: nhúng vĩnh viễn Highlight, Gạch chân/ngang, Ghi chú, Text Box (font tiếng Việt),
//    Vẽ tay, Hình khối và Ảnh/Chữ ký vào bản sao PDF mới.
// 2. Ghép PDF đa định dạng (PDF, PNG, JPG/JPEG, WebP, TXT, MD):
//    - Theo thứ tự file
//    - Theo từng trang (sắp xếp, xoay, xoá trang, chèn 1 trang trắng ở bất kỳ vị trí nào).

import { PDFDocument, rgb, degrees, type PDFFont } from "pdf-lib";
import fontkit from "@pdf-lib/fontkit";
import { pdfApi, pdfDocUrl, type PdfAnnotation } from "@/lib/pdfApi";
import {
  safeParsePayload,
  type HighlightPayload,
  type ImagePayload,
  type InkPayload,
  type NotePayload,
  type ShapePayload,
  type TextBoxPayload,
} from "@/features/pdf/reader/annotationUtils";

const A4_W = 595.28;
const A4_H = 841.89;

let cachedFontBytes: Uint8Array | null = null;

async function loadVietnameseFontBytes(): Promise<Uint8Array | null> {
  if (cachedFontBytes) return cachedFontBytes;
  try {
    const res = await fetch("/fonts/esach-vi-sans.ttf");
    if (!res.ok) return null;
    cachedFontBytes = new Uint8Array(await res.arrayBuffer());
    return cachedFontBytes;
  } catch {
    return null;
  }
}

async function embedUnicodeFont(pdfDoc: PDFDocument): Promise<PDFFont | null> {
  const bytes = await loadVietnameseFontBytes();
  if (!bytes) return null;
  pdfDoc.registerFontkit(fontkit);
  return pdfDoc.embedFont(bytes, { subset: true });
}

function hexToRgb(hex: string) {
  const clean = hex.replace("#", "").trim();
  const full =
    clean.length === 3
      ? clean
          .split("")
          .map((c) => c + c)
          .join("")
      : clean.padEnd(6, "0").slice(0, 6);
  const n = parseInt(full, 16);
  const r = ((n >> 16) & 255) / 255;
  const g = ((n >> 8) & 255) / 255;
  const b = (n & 255) / 255;
  return rgb(r, g, b);
}

function dataUrlToBytes(dataUrl: string): { mime: string; bytes: Uint8Array } | null {
  const match = /^data:([^;]+);base64,(.+)$/.exec(dataUrl);
  if (!match) return null;
  const mime = match[1].toLowerCase();
  const bin = atob(match[2]);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return { mime, bytes };
}

/** Chuyển ảnh bất kỳ (WebP/BMP/GIF...) sang PNG bytes thông qua canvas để pdf-lib nhúng được. */
async function rasterizeImageToPng(bytes: Uint8Array, mime: string): Promise<Uint8Array> {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const blob = new Blob([copy.buffer], { type: mime });
  const url = URL.createObjectURL(blob);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("không đọc được ảnh"));
      el.src = url;
    });
    const canvas = document.createElement("canvas");
    canvas.width = img.naturalWidth || 1;
    canvas.height = img.naturalHeight || 1;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("không khởi tạo được canvas");
    ctx.drawImage(img, 0, 0);
    const pngBlob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
    canvas.width = 0;
    canvas.height = 0;
    if (!pngBlob) throw new Error("không mã hoá được PNG");
    return new Uint8Array(await pngBlob.arrayBuffer());
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Ngắt dòng văn bản Unicode vừa chiều rộng `maxWidth` theo font. */
function wrapLines(text: string, font: PDFFont, fontSize: number, maxWidth: number): string[] {
  const lines: string[] = [];
  for (const para of text.replace(/\r\n/g, "\n").split("\n")) {
    if (para.trim() === "") {
      lines.push("");
      continue;
    }
    const words = para.split(" ");
    let current = "";
    for (const word of words) {
      const test = current ? `${current} ${word}` : word;
      if (font.widthOfTextAtSize(test, fontSize) <= maxWidth) {
        current = test;
      } else {
        if (current) lines.push(current);
        current = word;
      }
    }
    if (current) lines.push(current);
  }
  return lines;
}

/**
 * Tải trọn vẹn byte của 1 PDF từ protocol `esach-pdf:`.
 * Với file > 8 MiB, `serve.rs` trả HTTP 206 từng đoạn 8 MiB nên phải lặp Range cho đủ `total` bytes.
 */
async function fetchFullPdfBytes(docId: string, label?: string): Promise<Uint8Array> {
  const url = pdfDocUrl(docId);
  const first = await fetch(url);
  if (!first.ok) {
    throw new Error(
      label
        ? `Không đọc được PDF "${label}" (${first.status})`
        : `Không tải được file PDF (${first.status})`,
    );
  }
  const firstBuf = new Uint8Array(await first.arrayBuffer());
  if (first.status !== 206) {
    return firstBuf;
  }

  const rangeHeader = first.headers.get("content-range") ?? "";
  const match = /bytes\s+\d+-\d+\/(\d+)/i.exec(rangeHeader);
  const total = match ? Number(match[1]) : firstBuf.byteLength;
  if (!Number.isFinite(total) || total <= firstBuf.byteLength) {
    return firstBuf;
  }

  const full = new Uint8Array(total);
  full.set(firstBuf, 0);
  let offset = firstBuf.byteLength;
  while (offset < total) {
    const res = await fetch(url, {
      headers: { Range: `bytes=${offset}-${total - 1}` },
    });
    if (!res.ok) {
      throw new Error(`Không tải tiếp được file PDF (${res.status})`);
    }
    const chunk = new Uint8Array(await res.arrayBuffer());
    if (chunk.byteLength === 0) break;
    const copyLen = Math.min(chunk.byteLength, total - offset);
    full.set(chunk.subarray(0, copyLen), offset);
    offset += copyLen;
  }
  return full;
}

/** Xuất bản sao PDF mới đã nhúng vĩnh viễn toàn bộ chú thích (Flatten Export). */
export async function exportFlattenedPdf(
  docId: string,
  annotations: PdfAnnotation[],
): Promise<Uint8Array> {
  const srcBytes = await fetchFullPdfBytes(docId);

  const pdfDoc = await PDFDocument.load(srcBytes, { ignoreEncryption: true });
  const viFont = await embedUnicodeFont(pdfDoc);
  const pages = pdfDoc.getPages();

  for (const ann of annotations) {
    const page = pages[ann.page - 1];
    if (!page) continue;
    const { width: pw, height: ph } = page.getSize();
    const color = hexToRgb(ann.color);

    if (ann.type === "highlight" || ann.type === "underline" || ann.type === "strikeout") {
      const p = safeParsePayload<HighlightPayload>(ann.payloadJson);
      if (!p?.rects) continue;
      for (const r of p.rects) {
        const x = r.x * pw;
        const w = r.w * pw;
        const h = r.h * ph;
        const y = ph - (r.y + r.h) * ph;
        if (ann.type === "highlight") {
          page.drawRectangle({ x, y, width: w, height: h, color, opacity: ann.opacity });
        } else if (ann.type === "underline") {
          page.drawLine({
            start: { x, y },
            end: { x: x + w, y },
            thickness: 1.5,
            color,
            opacity: 0.95,
          });
        } else {
          const midY = y + h * 0.48;
          page.drawLine({
            start: { x, y: midY },
            end: { x: x + w, y: midY },
            thickness: 1.5,
            color,
            opacity: 0.95,
          });
        }
      }
    } else if (ann.type === "note") {
      const p = safeParsePayload<NotePayload>(ann.payloadJson);
      if (!p) continue;
      const cx = p.x * pw;
      const cy = ph - p.y * ph;
      page.drawCircle({ x: cx, y: cy, size: 7, color, borderColor: rgb(0.2, 0.2, 0.2), borderWidth: 0.8 });
      if (ann.bodyMd.trim() && viFont) {
        const boxW = Math.min(200, pw - cx - 12);
        const lines = wrapLines(ann.bodyMd.trim(), viFont, 9, Math.max(80, boxW - 10));
        const boxH = lines.length * 12 + 10;
        const boxX = Math.min(pw - boxW - 8, Math.max(8, cx + 10));
        const boxY = Math.max(8, cy - boxH);
        page.drawRectangle({
          x: boxX,
          y: boxY,
          width: boxW,
          height: boxH,
          color: rgb(1, 0.99, 0.9),
          borderColor: color,
          borderWidth: 1,
          opacity: 0.95,
        });
        lines.forEach((line, i) => {
          page.drawText(line, {
            x: boxX + 5,
            y: boxY + boxH - 13 - i * 12,
            size: 9,
            font: viFont,
            color: rgb(0.1, 0.1, 0.1),
          });
        });
      }
    } else if (ann.type === "textbox") {
      const p = safeParsePayload<TextBoxPayload>(ann.payloadJson);
      if (!p) continue;
      const x = p.x * pw;
      const w = p.w * pw;
      const h = p.h * ph;
      const y = ph - (p.y + p.h) * ph;
      if (p.bg === "white") {
        page.drawRectangle({ x, y, width: w, height: h, color: rgb(1, 1, 1), opacity: 0.95 });
      }
      if (viFont && ann.bodyMd.trim()) {
        const fontSize = Math.max(8, p.fontSize || 12);
        const lines = wrapLines(ann.bodyMd, viFont, fontSize, Math.max(20, w - 8));
        lines.forEach((line, i) => {
          const ty = ph - p.y * ph - fontSize - 4 - i * (fontSize * 1.3);
          if (ty > 4) {
            page.drawText(line, { x: x + 4, y: ty, size: fontSize, font: viFont, color });
          }
        });
      }
    } else if (ann.type === "ink") {
      const p = safeParsePayload<InkPayload>(ann.payloadJson);
      if (!p?.points || p.points.length < 2) continue;
      for (let i = 1; i < p.points.length; i++) {
        const a = p.points[i - 1];
        const b = p.points[i];
        page.drawLine({
          start: { x: a.x * pw, y: ph - a.y * ph },
          end: { x: b.x * pw, y: ph - b.y * ph },
          thickness: p.strokeWidth || 2,
          color,
          opacity: ann.opacity,
        });
      }
    } else if (ann.type === "shape") {
      const p = safeParsePayload<ShapePayload>(ann.payloadJson);
      if (!p) continue;
      const x1 = p.x1 * pw;
      const y1 = ph - p.y1 * ph;
      const x2 = p.x2 * pw;
      const y2 = ph - p.y2 * ph;
      const sw = p.strokeWidth || 2;
      if (p.kind === "rect") {
        page.drawRectangle({
          x: Math.min(x1, x2),
          y: Math.min(y1, y2),
          width: Math.abs(x2 - x1),
          height: Math.abs(y2 - y1),
          borderColor: color,
          borderWidth: sw,
        });
      } else {
        page.drawLine({ start: { x: x1, y: y1 }, end: { x: x2, y: y2 }, thickness: sw, color });
        if (p.kind === "arrow") {
          const angle = Math.atan2(y2 - y1, x2 - x1);
          const head = 11;
          page.drawLine({
            start: { x: x2, y: y2 },
            end: { x: x2 - head * Math.cos(angle - Math.PI / 6), y: y2 - head * Math.sin(angle - Math.PI / 6) },
            thickness: sw,
            color,
          });
          page.drawLine({
            start: { x: x2, y: y2 },
            end: { x: x2 - head * Math.cos(angle + Math.PI / 6), y: y2 - head * Math.sin(angle + Math.PI / 6) },
            thickness: sw,
            color,
          });
        }
      }
    } else if (ann.type === "image") {
      const p = safeParsePayload<ImagePayload>(ann.payloadJson);
      if (!p?.dataUrl) continue;
      const parsed = dataUrlToBytes(p.dataUrl);
      if (!parsed) continue;
      try {
        const embedded =
          parsed.mime === "image/jpeg" || parsed.mime === "image/jpg"
            ? await pdfDoc.embedJpg(parsed.bytes)
            : parsed.mime === "image/png"
              ? await pdfDoc.embedPng(parsed.bytes)
              : await pdfDoc.embedPng(await rasterizeImageToPng(parsed.bytes, parsed.mime));
        page.drawImage(embedded, {
          x: p.x * pw,
          y: ph - (p.y + p.h) * ph,
          width: p.w * pw,
          height: p.h * ph,
        });
      } catch {
        // bỏ qua ảnh lỗi định dạng
      }
    }
  }

  return pdfDoc.save();
}

// ============================================================================
// GHÉP PDF ĐA ĐỊNH DẠNG (Theo thứ tự file & Theo từng trang + chèn trang trắng)
// ============================================================================

export type MergeSourceKind = "pdf" | "png" | "jpg" | "webp" | "text";

export interface MergeSourceItem {
  id: string;
  label: string;
  kind: MergeSourceKind;
  /** Nếu là PDF trong thư viện ảo */
  docId?: string;
  /** Nếu là file chọn từ đĩa (PDF, PNG, JPG, WebP, TXT, MD) */
  filePath?: string;
  pageCount: number;
}

export type MergePageItem =
  | {
      id: string;
      kind: "source";
      sourceId: string;
      sourceLabel: string;
      sourceKind: MergeSourceKind;
      /** 0-based page index trong PDF nguồn (hoặc 0 đối với ảnh/text) */
      pageIndex: number;
      rotation: number; // 0 | 90 | 180 | 270
    }
  | {
      id: string;
      kind: "blank";
    };

export function detectMergeKind(filePath: string): MergeSourceKind | null {
  const ext = filePath.split(".").pop()?.toLowerCase() ?? "";
  if (ext === "pdf") return "pdf";
  if (ext === "png") return "png";
  if (ext === "jpg" || ext === "jpeg") return "jpg";
  if (ext === "webp") return "webp";
  if (ext === "txt" || ext === "md" || ext === "markdown") return "text";
  return null;
}

async function loadSourceBytes(src: MergeSourceItem): Promise<Uint8Array> {
  if (src.docId) {
    return fetchFullPdfBytes(src.docId, src.label);
  }
  if (src.filePath) {
    return pdfApi.readRawFile(src.filePath);
  }
  throw new Error(`Nguồn "${src.label}" thiếu đường dẫn`);
}

/** Chuyển 1 file ảnh hoặc văn bản (TXT/MD) thành PDFDocument tạm để ghép đồng nhất theo file hoặc theo trang. */
async function sourceToPdfDocument(src: MergeSourceItem): Promise<PDFDocument> {
  const bytes = await loadSourceBytes(src);

  if (src.kind === "pdf") {
    return PDFDocument.load(bytes, { ignoreEncryption: true });
  }

  const pdfDoc = await PDFDocument.create();

  if (src.kind === "png" || src.kind === "jpg" || src.kind === "webp") {
    const embedded =
      src.kind === "jpg"
        ? await pdfDoc.embedJpg(bytes)
        : src.kind === "png"
          ? await pdfDoc.embedPng(bytes)
          : await pdfDoc.embedPng(await rasterizeImageToPng(bytes, "image/webp"));

    const imgW = embedded.width;
    const imgH = embedded.height;
    const landscape = imgW > imgH;
    const pageW = landscape ? A4_H : A4_W;
    const pageH = landscape ? A4_W : A4_H;
    const margin = 24;
    const scale = Math.min((pageW - margin * 2) / imgW, (pageH - margin * 2) / imgH);
    const drawW = imgW * scale;
    const drawH = imgH * scale;

    const page = pdfDoc.addPage([pageW, pageH]);
    page.drawImage(embedded, {
      x: (pageW - drawW) / 2,
      y: (pageH - drawH) / 2,
      width: drawW,
      height: drawH,
    });
    return pdfDoc;
  }

  // TXT / Markdown -> ngắt trang A4 với font Unicode tiếng Việt
  const text = new TextDecoder("utf-8").decode(bytes);
  const font = await embedUnicodeFont(pdfDoc);
  const margin = 48;
  const fontSize = 11;
  const lineHeight = 16;
  const maxWidth = A4_W - margin * 2;
  const lines = font
    ? wrapLines(text, font, fontSize, maxWidth)
    : text.replace(/\r\n/g, "\n").split("\n");
  const linesPerPage = Math.max(1, Math.floor((A4_H - margin * 2) / lineHeight));

  for (let start = 0; start < Math.max(1, lines.length); start += linesPerPage) {
    const chunk = lines.slice(start, start + linesPerPage);
    const page = pdfDoc.addPage([A4_W, A4_H]);
    chunk.forEach((line, idx) => {
      if (!line) return;
      page.drawText(line, {
        x: margin,
        y: A4_H - margin - fontSize - idx * lineHeight,
        size: fontSize,
        ...(font ? { font } : {}),
        color: rgb(0.1, 0.1, 0.1),
      });
    });
  }
  return pdfDoc;
}

/** Đếm số trang thật của 1 file nguồn (PDF/Ảnh/TXT/MD) khi nạp vào trình Ghép PDF. */
export async function inspectMergeSourcePages(src: MergeSourceItem): Promise<number> {
  if (src.kind === "png" || src.kind === "jpg" || src.kind === "webp") return 1;
  const doc = await sourceToPdfDocument(src);
  return doc.getPageCount();
}

/** Ghép theo thứ tự file (hỗ trợ PDF, PNG, JPG/JPEG, WebP, TXT, MD). */
export async function mergeSourcesByFileOrder(sources: MergeSourceItem[]): Promise<Uint8Array> {
  if (sources.length === 0) throw new Error("Chưa chọn file nào để ghép");
  const outDoc = await PDFDocument.create();
  for (const src of sources) {
    const srcDoc = await sourceToPdfDocument(src);
    const indices = srcDoc.getPageIndices();
    const copied = await outDoc.copyPages(srcDoc, indices);
    for (const p of copied) outDoc.addPage(p);
  }
  return outDoc.save();
}

/** Ghép theo từng trang: hỗ trợ sắp xếp tự do, xoay, xoá trang và chèn trang trắng. */
export async function mergeByCustomPages(
  sources: MergeSourceItem[],
  pageItems: MergePageItem[],
): Promise<Uint8Array> {
  if (pageItems.length === 0) throw new Error("Danh sách trang ghép đang trống");
  const outDoc = await PDFDocument.create();
  const loadedDocs = new Map<string, PDFDocument>();
  const sourceMap = new Map(sources.map((s) => [s.id, s]));

  for (const item of pageItems) {
    if (item.kind === "blank") {
      outDoc.addPage([A4_W, A4_H]);
      continue;
    }
    let srcDoc = loadedDocs.get(item.sourceId);
    if (!srcDoc) {
      const src = sourceMap.get(item.sourceId);
      if (!src) continue;
      srcDoc = await sourceToPdfDocument(src);
      loadedDocs.set(item.sourceId, srcDoc);
    }
    if (item.pageIndex < 0 || item.pageIndex >= srcDoc.getPageCount()) continue;
    const [copied] = await outDoc.copyPages(srcDoc, [item.pageIndex]);
    if (item.rotation !== 0) {
      const cur = copied.getRotation().angle;
      copied.setRotation(degrees((cur + item.rotation) % 360));
    }
    outDoc.addPage(copied);
  }

  return outDoc.save();
}

