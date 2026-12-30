import { describe, expect, it } from "vitest";
import type { Book } from "@/features/library/api";
import {
  buildSelectionResetKey,
  getSelectionFavoriteAction,
  pruneSelectionToVisible,
  toggleSelectionId,
} from "@/features/library/hooks/useSelection";

function makeBook(id: string, isFavorite: boolean): Book {
  return {
    id,
    hash: `h-${id}`,
    title: `Book ${id}`,
    author: null,
    language: null,
    coverPath: null,
    filePath: null,
    addedAt: 1000,
    lastOpenedAt: null,
    status: "unread",
    progressPercent: 0,
    lastCfi: null,
    categoryIds: [],
    isFavorite,
  };
}

describe("useSelection helpers", () => {
  it("toggles selection IDs immutably", () => {
    const s0 = new Set<string>();
    const s1 = toggleSelectionId(s0, "b1");
    expect(Array.from(s1)).toEqual(["b1"]);
    expect(s0.size).toBe(0);

    const s2 = toggleSelectionId(s1, "b2");
    expect(Array.from(s2).sort()).toEqual(["b1", "b2"]);

    const s3 = toggleSelectionId(s2, "b1");
    expect(Array.from(s3)).toEqual(["b2"]);
  });

  it("prunes hidden or removed book IDs so batch actions never target invisible books", () => {
    const selected = new Set(["b1", "b2", "b3"]);
    const pruned = pruneSelectionToVisible(selected, ["b2", "b4"]);
    expect(Array.from(pruned)).toEqual(["b2"]);

    // Returns same Set reference when nothing changed
    const unchanged = pruneSelectionToVisible(pruned, ["b2", "b4"]);
    expect(unchanged).toBe(pruned);
  });

  it("computes batch favorite action as 'unfavorite' only when all selected books are favorites", () => {
    expect(getSelectionFavoriteAction([])).toBe("favorite");
    expect(getSelectionFavoriteAction([makeBook("b1", false)])).toBe("favorite");
    expect(
      getSelectionFavoriteAction([makeBook("b1", true), makeBook("b2", false)]),
    ).toBe("favorite");
    expect(
      getSelectionFavoriteAction([makeBook("b1", true), makeBook("b2", true)]),
    ).toBe("unfavorite");
  });

  it("produces distinct reset keys when section, status filter, or search query changes", () => {
    const base = buildSelectionResetKey("all", "all", "");
    expect(buildSelectionResetKey("favorites", "all", "")).not.toBe(base);
    expect(buildSelectionResetKey("all", "reading", "")).not.toBe(base);
    expect(buildSelectionResetKey("all", "all", "rust")).not.toBe(base);
    // Case/whitespace-insensitive equivalent query produces same key
    expect(buildSelectionResetKey("all", "all", "  RUST ")).toBe(
      buildSelectionResetKey("all", "all", "rust"),
    );
  });
});
