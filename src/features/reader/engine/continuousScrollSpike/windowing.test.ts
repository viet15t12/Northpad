import { describe, expect, it } from "vitest";
import {
  computeLoadWindow,
  DEFAULT_ESTIMATED_SECTION_HEIGHT,
  estimateSectionHeight,
  MAX_ESTIMATED_SECTION_HEIGHT,
  MIN_ESTIMATED_SECTION_HEIGHT,
} from "@/features/reader/engine/continuousScrollSpike/windowing";

describe("continuousScrollSpike/windowing", () => {
  it("estimates section height scaled by byte size, font size, and width", () => {
    expect(
      estimateSectionHeight({
        byteSize: undefined,
        fontSize: 18,
        lineHeight: 1.65,
        containerWidth: 720,
        maxWidth: 720,
      }),
    ).toBe(DEFAULT_ESTIMATED_SECTION_HEIGHT);

    const base = estimateSectionHeight({
      byteSize: 5200,
      fontSize: 18,
      lineHeight: 1.65,
      containerWidth: 720,
      maxWidth: 720,
    });
    const largerFont = estimateSectionHeight({
      byteSize: 5200,
      fontSize: 24,
      lineHeight: 1.65,
      containerWidth: 720,
      maxWidth: 720,
    });
    expect(largerFont).toBeGreaterThan(base);

    expect(
      estimateSectionHeight({
        byteSize: 10,
        fontSize: 18,
        lineHeight: 1.65,
        containerWidth: 720,
        maxWidth: 720,
      }),
    ).toBe(MIN_ESTIMATED_SECTION_HEIGHT);

    expect(
      estimateSectionHeight({
        byteSize: 9_999_999,
        fontSize: 18,
        lineHeight: 1.65,
        containerWidth: 720,
        maxWidth: 720,
      }),
    ).toBe(MAX_ESTIMATED_SECTION_HEIGHT);
  });

  it("loads enough short chapters to cover viewport + buffers (not fixed +-2)", () => {
    // 20 short chapters of 200px each
    const heights = Array.from({ length: 20 }, () => 200);
    const result = computeLoadWindow({
      heights,
      scrollTop: 1000,
      viewportHeight: 800,
      mountedIndices: new Set(),
      loadBufferScreens: 1,
      minLoadBufferPx: 600,
    });

    // Viewport [1000..1800], load band [200..2600] -> indices 1..13 (13 chapters, > +-2)
    expect(result.toMount.length).toBeGreaterThan(10);
    expect(result.visibleRange).toEqual([5, 8]);
  });

  it("loads only 1 chapter when chapter is very long and unmounts distant chapters with hysteresis", () => {
    const heights = [1000, 30000, 1000, 1000, 1000];
    const result = computeLoadWindow({
      heights,
      scrollTop: 15000,
      viewportHeight: 800,
      mountedIndices: new Set([0, 1, 4]),
      loadBufferScreens: 1,
      unloadBufferScreens: 2,
      minLoadBufferPx: 800,
      minUnloadBufferPx: 1600,
    });

    expect(result.toMount).toEqual([]);
    expect(result.toUnmount).toEqual([0, 4]);
    expect(result.visibleRange).toEqual([1, 1]);
  });
});
