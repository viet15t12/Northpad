import { describe, expect, it } from "vitest";
import {
  buildImageMarkdown,
  canInsertImageIntoTab,
  extractImageExtension,
  MAX_INSERT_IMAGE_BYTES,
  sanitizeImageAlt,
  validateImageFile,
} from "./imageInsert";

describe("imageInsert helper", () => {
  it("accepts raster image formats supported by Rust vault (png, jpg, webp, gif, avif, bmp)", () => {
    expect(extractImageExtension("photo.jpeg", "image/jpeg")).toBe("jpg");
    expect(extractImageExtension("anim.gif", "image/gif")).toBe("gif");
    expect(extractImageExtension("pic.webp", "")).toBe("webp");
    expect(extractImageExtension("scan.avif", "image/avif")).toBe("avif");
    expect(extractImageExtension("raw.bmp", "image/bmp")).toBe("bmp");
  });

  it("rejects SVG and non-image files", () => {
    expect(extractImageExtension("icon.svg", "image/svg+xml")).toBeNull();
    expect(extractImageExtension("icon.svg", "")).toBeNull();
    const res = validateImageFile({ name: "diagram.svg", type: "image/svg+xml", size: 512 });
    expect(res.ok).toBe(false);
    const pdf = validateImageFile({ name: "doc.pdf", type: "application/pdf", size: 1024 });
    expect(pdf.ok).toBe(false);
  });

  it("rejects empty files and files exceeding 15 MB", () => {
    expect(validateImageFile({ name: "a.png", type: "image/png", size: 0 }).ok).toBe(false);
    expect(
      validateImageFile({
        name: "huge.png",
        type: "image/png",
        size: MAX_INSERT_IMAGE_BYTES + 1,
      }).ok,
    ).toBe(false);
  });

  it("sanitizes alt text and builds relative assets markdown without Base64", () => {
    expect(sanitizeImageAlt("chart [v2].png")).toBe("chart v2");
    const md = buildImageMarkdown("chart v2", "./assets/img-123-abcd1234.png");
    expect(md).toBe("![chart v2](./assets/img-123-abcd1234.png)");
    expect(md).not.toContain("data:image/");
  });

  it("blocks insertion when user switched to another tab during async save", () => {
    expect(canInsertImageIntoTab("tab-1", "tab-1")).toBe(true);
    expect(canInsertImageIntoTab("tab-1", "tab-2")).toBe(false);
    expect(canInsertImageIntoTab("tab-1", null)).toBe(false);
  });
});
