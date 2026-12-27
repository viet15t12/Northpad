// Tiện ích kiểm tra và chèn ảnh raster vào thư mục assets/ (tái sử dụng md_save_pasted_image, KHÔNG dùng Base64).
// Khớp với `normalize_image_ext` trong `src-tauri/src/markdown/vault.rs`: hỗ trợ png, jpg, webp, gif, avif, bmp (từ chối SVG).

export const MAX_INSERT_IMAGE_BYTES = 15 * 1024 * 1024;
export const ACCEPT_IMAGE_ATTR =
  "image/png,image/jpeg,image/webp,image/gif,image/avif,image/bmp";

const MIME_TO_EXT: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/jpg": "jpg",
  "image/webp": "webp",
  "image/gif": "gif",
  "image/avif": "avif",
  "image/bmp": "bmp",
};

const ALLOWED_EXTS = new Set(["png", "jpg", "jpeg", "webp", "gif", "avif", "bmp"]);

export function extractImageExtension(filename: string, mimeType = ""): string | null {
  const mime = mimeType.trim().toLowerCase();
  if (mime === "image/svg+xml") return null;
  if (mime && MIME_TO_EXT[mime]) {
    return MIME_TO_EXT[mime];
  }
  const dotIdx = filename.lastIndexOf(".");
  if (dotIdx !== -1 && dotIdx < filename.length - 1) {
    const rawExt = filename.slice(dotIdx + 1).trim().toLowerCase();
    if (rawExt === "svg") return null;
    if (ALLOWED_EXTS.has(rawExt)) {
      return rawExt === "jpeg" ? "jpg" : rawExt;
    }
  }
  return null;
}

export function sanitizeImageAlt(filename: string): string {
  const base = filename.replace(/\.[^/.]+$/, "");
  const cleaned = base
    .replace(/[\[\]\r\n]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return cleaned || "image";
}

export type ValidateImageResult =
  | { ok: true; ext: string; alt: string }
  | { ok: false; error: string };

export function validateImageFile(file: {
  name: string;
  type: string;
  size: number;
}): ValidateImageResult {
  if (file.size <= 0) {
    return { ok: false, error: "Tệp ảnh trống, không thể chèn." };
  }
  if (file.size > MAX_INSERT_IMAGE_BYTES) {
    return { ok: false, error: "Ảnh vượt quá giới hạn 15 MB." };
  }
  const ext = extractImageExtension(file.name, file.type);
  if (!ext) {
    return {
      ok: false,
      error: "Chỉ hỗ trợ ảnh raster (PNG, JPG, WebP, GIF, AVIF, BMP); không hỗ trợ SVG.",
    };
  }
  return {
    ok: true,
    ext,
    alt: sanitizeImageAlt(file.name),
  };
}

export function buildImageMarkdown(alt: string, relPath: string): string {
  const safeAlt = alt.replace(/[\[\]\r\n]+/g, " ").trim();
  return `![${safeAlt}](${relPath})`;
}

export function canInsertImageIntoTab(
  capturedTabId: string,
  currentActiveTabId: string | null,
): boolean {
  return Boolean(capturedTabId) && capturedTabId === currentActiveTabId;
}
