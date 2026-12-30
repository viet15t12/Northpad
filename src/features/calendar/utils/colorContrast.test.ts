import { describe, expect, it } from "vitest";
import { getReadableTextColor } from "@/features/calendar/utils/colorContrast";

describe("getReadableTextColor", () => {
  it("picks dark ink on bright/light calendar colors (yellow, lime, cyan, white)", () => {
    expect(getReadableTextColor("#f6bf26")).toBe("#111827");
    expect(getReadableTextColor("#fdd835")).toBe("#111827");
    expect(getReadableTextColor("#86efac")).toBe("#111827");
    expect(getReadableTextColor("#ffffff")).toBe("#111827");
  });

  it("picks white text on dark/saturated calendar colors (google blue, indigo, crimson, black)", () => {
    expect(getReadableTextColor("#1a73e8")).toBe("#ffffff");
    expect(getReadableTextColor("#3f51b5")).toBe("#ffffff");
    expect(getReadableTextColor("#b91c1c")).toBe("#ffffff");
    expect(getReadableTextColor("#000000")).toBe("#ffffff");
  });

  it("handles 3-digit hex and invalid/empty input safely", () => {
    expect(getReadableTextColor("#ff0")).toBe("#111827");
    expect(getReadableTextColor("#00f")).toBe("#ffffff");
    expect(getReadableTextColor("")).toBe("#ffffff");
    expect(getReadableTextColor(null)).toBe("#ffffff");
  });
});
