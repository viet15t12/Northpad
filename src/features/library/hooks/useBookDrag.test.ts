import { describe, expect, it } from "vitest";
import {
  DRAG_THRESHOLD_PX,
  encodeDropTarget,
  hasExceededDragThreshold,
  isSameDropTarget,
  parseDropTargetAttr,
  resolveDraggedBookIds,
} from "@/features/library/hooks/useBookDrag";

describe("useBookDrag helpers", () => {
  it("resolves dragged book IDs: drags full selection when book is selected, otherwise only that book", () => {
    const selected = new Set(["b1", "b2"]);
    expect(resolveDraggedBookIds("b1", selected, ["b1", "b2"])).toEqual(["b1", "b2"]);
    expect(resolveDraggedBookIds("b3", selected, ["b1", "b2"])).toEqual(["b3"]);
    expect(resolveDraggedBookIds("b1", new Set(), [])).toEqual(["b1"]);
  });

  it("checks drag movement threshold accurately", () => {
    expect(hasExceededDragThreshold(100, 100, 102, 102)).toBe(false);
    expect(hasExceededDragThreshold(100, 100, 100 + DRAG_THRESHOLD_PX, 100)).toBe(true);
    expect(hasExceededDragThreshold(100, 100, 105, 105)).toBe(true);
  });

  it("encodes and parses drop target attributes safely", () => {
    expect(parseDropTargetAttr(encodeDropTarget({ kind: "favorites" }))).toEqual({
      kind: "favorites",
    });
    expect(parseDropTargetAttr(encodeDropTarget({ kind: "uncategorized" }))).toEqual({
      kind: "uncategorized",
    });
    expect(
      parseDropTargetAttr(encodeDropTarget({ kind: "category", categoryId: "cat-1" })),
    ).toEqual({ kind: "category", categoryId: "cat-1" });

    expect(parseDropTargetAttr(null)).toBeNull();
    expect(parseDropTargetAttr("")).toBeNull();
    expect(parseDropTargetAttr("category:")).toBeNull();
    expect(parseDropTargetAttr("unknown")).toBeNull();
  });

  it("compares drop targets accurately", () => {
    expect(isSameDropTarget(null, null)).toBe(true);
    expect(isSameDropTarget({ kind: "favorites" }, { kind: "favorites" })).toBe(true);
    expect(isSameDropTarget({ kind: "favorites" }, { kind: "uncategorized" })).toBe(false);
    expect(
      isSameDropTarget(
        { kind: "category", categoryId: "c1" },
        { kind: "category", categoryId: "c1" },
      ),
    ).toBe(true);
    expect(
      isSameDropTarget(
        { kind: "category", categoryId: "c1" },
        { kind: "category", categoryId: "c2" },
      ),
    ).toBe(false);
  });
});
