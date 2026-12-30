import { describe, expect, it } from "vitest";
import { resolveJumpOffsetInDoc } from "@/features/markdown/preview/previewContextActions";

const SAMPLE_DOC = [
  "# Tiêu đề chính",
  "",
  "Đoạn văn thứ nhất giới thiệu về Northpad.",
  "Đoạn văn thứ hai nói về **tính năng xem trước** và đồng bộ.",
  "- Mục danh sách một",
  "- Mục danh sách hai",
].join("\n");

describe("resolveJumpOffsetInDoc", () => {
  it("jumps to the start of the requested line when no selection text is given", () => {
    const target = resolveJumpOffsetInDoc(SAMPLE_DOC, 4);
    const expectedFrom = SAMPLE_DOC.indexOf("Đoạn văn thứ hai");
    expect(target).toEqual({ line: 4, from: expectedFrom, to: expectedFrom });
  });

  it("clamps out-of-range line numbers cleanly", () => {
    expect(resolveJumpOffsetInDoc(SAMPLE_DOC, -5)).toEqual({ line: 1, from: 0, to: 0 });
    const lastLineStart = SAMPLE_DOC.lastIndexOf("- Mục danh sách hai");
    expect(resolveJumpOffsetInDoc(SAMPLE_DOC, 999)).toEqual({
      line: 6,
      from: lastLineStart,
      to: lastLineStart,
    });
  });

  it("selects the exact matching snippet near the target line when text is highlighted", () => {
    const target = resolveJumpOffsetInDoc(SAMPLE_DOC, 4, "tính năng xem trước");
    const expectedFrom = SAMPLE_DOC.indexOf("tính năng xem trước");
    expect(target).toEqual({
      line: 4,
      from: expectedFrom,
      to: expectedFrom + "tính năng xem trước".length,
    });
  });

  it("matches case-insensitively on a nearby line when exact case is not found", () => {
    const target = resolveJumpOffsetInDoc(SAMPLE_DOC, 4, "northpad");
    const expectedFrom = SAMPLE_DOC.indexOf("Northpad");
    expect(target).toEqual({
      line: 3,
      from: expectedFrom,
      to: expectedFrom + "Northpad".length,
    });
  });

  it("falls back to line start when selected text does not exist nearby", () => {
    const target = resolveJumpOffsetInDoc(SAMPLE_DOC, 3, "không tồn tại");
    const expectedFrom = SAMPLE_DOC.indexOf("Đoạn văn thứ nhất");
    expect(target).toEqual({ line: 3, from: expectedFrom, to: expectedFrom });
  });
});
