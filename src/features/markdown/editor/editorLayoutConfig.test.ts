import { describe, expect, it } from "vitest";
import {
  DEFAULT_SPLIT_RATIO,
  SPLIT_RATIO_PRESETS,
  clampSplitRatio,
  findNearestSplitPreset,
  isWordWrapShortcut,
  parseBooleanSetting,
  parseSplitRatioSetting,
  shouldExitFocusModeOnEscape,
} from "./editorLayoutConfig";

describe("editorLayoutConfig", () => {
  it("defines exact editor:preview split ratio presets from 1:5 to 5:1", () => {
    expect(SPLIT_RATIO_PRESETS.map((p) => p.label)).toEqual([
      "1:5",
      "1:4",
      "1:3",
      "1:2",
      "1:1",
      "2:1",
      "3:1",
      "4:1",
      "5:1",
    ]);
    expect(SPLIT_RATIO_PRESETS[0].percent).toBeCloseTo(100 / 6, 6);
    expect(SPLIT_RATIO_PRESETS[1].percent).toBe(20);
    expect(SPLIT_RATIO_PRESETS[2].percent).toBe(25);
    expect(SPLIT_RATIO_PRESETS[3].percent).toBeCloseTo(100 / 3, 6);
    expect(SPLIT_RATIO_PRESETS[4].percent).toBe(50);
    expect(SPLIT_RATIO_PRESETS[5].percent).toBeCloseTo(200 / 3, 6);
    expect(SPLIT_RATIO_PRESETS[6].percent).toBe(75);
    expect(SPLIT_RATIO_PRESETS[7].percent).toBe(80);
    expect(SPLIT_RATIO_PRESETS[8].percent).toBeCloseTo(500 / 6, 6);
  });

  it("clamps and parses split ratio settings safely", () => {
    expect(DEFAULT_SPLIT_RATIO).toBe(50);
    expect(clampSplitRatio(10)).toBe(15);
    expect(clampSplitRatio(95)).toBe(85);
    expect(clampSplitRatio(50)).toBe(50);
    expect(parseSplitRatioSetting(undefined)).toBe(50);
    expect(parseSplitRatioSetting("")).toBe(50);
    expect(parseSplitRatioSetting("not-a-number")).toBe(50);
    expect(parseSplitRatioSetting("33.3333")).toBeCloseTo(33.3333, 4);
    expect(parseSplitRatioSetting("5")).toBe(15);
    expect(parseSplitRatioSetting("99")).toBe(85);
  });

  it("formats nearest preset label or rounded percentage", () => {
    expect(findNearestSplitPreset(50)).toBe("1:1");
    expect(findNearestSplitPreset(100 / 3)).toBe("1:2");
    expect(findNearestSplitPreset(100 / 6)).toBe("1:5");
    expect(findNearestSplitPreset(58)).toBe("58%");
  });

  it("parses boolean settings with default fallback", () => {
    expect(parseBooleanSetting(undefined, true)).toBe(true);
    expect(parseBooleanSetting(undefined, false)).toBe(false);
    expect(parseBooleanSetting("false", true)).toBe(false);
    expect(parseBooleanSetting("true", false)).toBe(true);
  });

  it("matches Alt+Z via event.code and ignores defaultPrevented events (no double-toggle)", () => {
    expect(
      isWordWrapShortcut({
        defaultPrevented: false,
        altKey: true,
        ctrlKey: false,
        metaKey: false,
        shiftKey: false,
        code: "KeyZ",
      }),
    ).toBe(true);

    expect(
      isWordWrapShortcut({
        defaultPrevented: true,
        altKey: true,
        ctrlKey: false,
        metaKey: false,
        shiftKey: false,
        code: "KeyZ",
      }),
    ).toBe(false);

    expect(
      isWordWrapShortcut({
        defaultPrevented: false,
        altKey: true,
        ctrlKey: true,
        metaKey: false,
        shiftKey: false,
        code: "KeyZ",
      }),
    ).toBe(false);
  });

  it("checks defaultPrevented and open overlays before exiting Focus Mode on Escape", () => {
    expect(
      shouldExitFocusModeOnEscape(
        { defaultPrevented: false, key: "Escape" },
        { focusMode: true, hasOpenOverlay: false },
      ),
    ).toBe(true);

    expect(
      shouldExitFocusModeOnEscape(
        { defaultPrevented: true, key: "Escape" },
        { focusMode: true, hasOpenOverlay: false },
      ),
    ).toBe(false);

    expect(
      shouldExitFocusModeOnEscape(
        { defaultPrevented: false, key: "Escape" },
        { focusMode: true, hasOpenOverlay: true },
      ),
    ).toBe(false);

    expect(
      shouldExitFocusModeOnEscape(
        { defaultPrevented: false, key: "Escape" },
        { focusMode: false, hasOpenOverlay: false },
      ),
    ).toBe(false);
  });
});
