import { describe, expect, it } from "vitest";
import {
  annotationsToRestoreAfterSearch,
  SEARCH_ACTIVE_COLOR,
  SEARCH_ACTIVE_RGBA,
  SEARCH_ALL_COLOR,
  SEARCH_ALL_RGBA,
  userAnnotations,
} from "@/features/reader/annotationSync";
import type { Highlight } from "@/lib/api";

const h = (id: string, cfi: string) =>
  ({ id, cfiRange: cfi, color: "yellow", style: "highlight" }) as Highlight;

describe("annotationSync", () => {
  it("exports two-tone search constants", () => {
    expect(SEARCH_ACTIVE_COLOR).toBe("__search_active__");
    expect(SEARCH_ALL_COLOR).toBe("__search_all__");
    expect(SEARCH_ALL_RGBA).toBe("rgba(251, 146, 60, 0.35)");
    expect(SEARCH_ACTIVE_RGBA).toBe("rgba(249, 115, 22, 0.65)");
  });

  it("hidden → no user annotations", () => {
    expect(userAnnotations([h("1", "a")], false)).toEqual([]);
  });

  it("visible → one per highlight with id/color/style", () => {
    expect(userAnnotations([h("1", "a")], true)).toEqual([
      { value: "a", color: "yellow", style: "highlight", id: "1" },
    ]);
  });

  it("restores only highlights overlapped by search cfis, and only when visible", () => {
    const hs = [h("1", "a"), h("2", "b")];
    expect(annotationsToRestoreAfterSearch(hs, true, ["b", "z"]).map((x) => x.value)).toEqual([
      "b",
    ]);
    expect(annotationsToRestoreAfterSearch(hs, false, ["b"])).toEqual([]);
    expect(annotationsToRestoreAfterSearch(hs, true, [])).toEqual([]);
  });
});
