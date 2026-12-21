import { describe, expect, it } from "vitest";
import {
  AUTO_LAYOUT_DOWN,
  AUTO_LAYOUT_UP,
  resolveEffectiveLayout,
  spineGradient,
} from "@/features/reader/readerLayout";

describe("readerLayout", () => {
  it("exports hysteresis constants", () => {
    expect(AUTO_LAYOUT_UP).toBe(1024);
    expect(AUTO_LAYOUT_DOWN).toBe(960);
  });

  it("fixed modes ignore width", () => {
    expect(resolveEffectiveLayout("double", 300, 1)).toEqual({ flow: "paginated", columns: 2 });
    expect(resolveEffectiveLayout("single", 3000, 2)).toEqual({ flow: "paginated", columns: 1 });
    expect(resolveEffectiveLayout("scrolled", 3000, 2)).toEqual({ flow: "scrolled", columns: 1 });
  });

  it("auto hysteresis", () => {
    expect(resolveEffectiveLayout("auto", 1023, 1)).toEqual({ flow: "paginated", columns: 1 });
    expect(resolveEffectiveLayout("auto", 1024, 1)).toEqual({ flow: "paginated", columns: 2 });
    expect(resolveEffectiveLayout("auto", 990, 2)).toEqual({ flow: "paginated", columns: 2 });
    expect(resolveEffectiveLayout("auto", 960, 2)).toEqual({ flow: "paginated", columns: 2 });
    expect(resolveEffectiveLayout("auto", 959, 2)).toEqual({ flow: "paginated", columns: 1 });
    expect(resolveEffectiveLayout("auto", 990, 1)).toEqual({ flow: "paginated", columns: 1 });
  });

  it("spineGradient returns symmetric linear-gradient for each theme", () => {
    expect(spineGradient("light")).toContain("linear-gradient(to right,");
    expect(spineGradient("sepia")).toContain("linear-gradient(to right,");
    expect(spineGradient("dark")).toContain("linear-gradient(to right,");
  });
});
