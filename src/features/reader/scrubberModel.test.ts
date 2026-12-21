import { describe, expect, it } from "vitest";
import {
  buildChapterMarks,
  computeTooltipPosition,
  findChapterAt,
  formatScrubLabel,
} from "@/features/reader/scrubberModel";

describe("scrubberModel", () => {
  it("empty TOC → no marks, findChapterAt null", () => {
    expect(buildChapterMarks([0, 0.5], [null, ""])).toEqual([]);
    expect(findChapterAt([], 0.3)).toBeNull();
  });

  it("dedupes consecutive labels and finds chapter", () => {
    const m = buildChapterMarks([0, 0.2, 0.4, 0.7], ["A", "A", "B", "C"]);
    expect(m).toEqual([
      { start: 0, label: "A" },
      { start: 0.4, label: "B" },
      { start: 0.7, label: "C" },
    ]);
    expect(findChapterAt(m, 0.39)).toBe("A");
    expect(findChapterAt(m, 0.7)).toBe("C");
  });

  it("sorts unsorted section fractions and skips whitespace-only labels", () => {
    const m = buildChapterMarks([0.6, 0.1, 0.3], ["Ch 2", "  ", " Ch 1 "]);
    expect(m).toEqual([
      { start: 0.3, label: "Ch 1" },
      { start: 0.6, label: "Ch 2" },
    ]);
    expect(findChapterAt(m, 0.2)).toBeNull();
    expect(findChapterAt(m, 0.3)).toBe("Ch 1");
    expect(findChapterAt(m, 0.99)).toBe("Ch 2");
  });

  it("formats labels", () => {
    expect(formatScrubLabel("Chương 3", 0.24, 589)).toBe("Chương 3 · 141 / 589 (24%)");
    expect(formatScrubLabel(null, 0.24, 589)).toBe("141 / 589 (24%)");
    expect(formatScrubLabel("Chương 3", 0.24, null)).toBe("Chương 3 · 24%");
    expect(formatScrubLabel(null, 0, 589)).toBe("1 / 589 (0%)");
    expect(formatScrubLabel(null, 0.5, null)).toBe("50%");
    expect(formatScrubLabel("", 0.5, 0)).toBe("50%");
  });

  it("clamps tooltip position within track bounds", () => {
    expect(computeTooltipPosition(300, 600, 180)).toEqual({ pillLeft: 210, caretLeft: 90 });
    expect(computeTooltipPosition(10, 600, 180)).toEqual({ pillLeft: 0, caretLeft: 14 });
    expect(computeTooltipPosition(595, 600, 180)).toEqual({ pillLeft: 420, caretLeft: 166 });
    expect(computeTooltipPosition(50, 100, 180)).toEqual({ pillLeft: 0, caretLeft: 50 });
  });
});
