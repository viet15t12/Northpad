import { describe, expect, it, vi } from "vitest";
import { createAppCloseHandler, type DirtyTabLike } from "./appCloseGuard";

describe("appCloseGuard", () => {
  it("allows closing immediately without preventDefault when no tabs are dirty", async () => {
    const preventDefault = vi.fn();
    const saveTab = vi.fn(async () => true);
    const closeWindow = vi.fn(async () => {});
    const onSaveError = vi.fn();

    const handler = createAppCloseHandler({
      flushActiveEditor: vi.fn(),
      getTabs: () => [
        { id: "t1", title: "doc.md", isDirty: false, isImage: false },
        { id: "t2", title: "pic.png", isDirty: true, isImage: true },
      ],
      saveTab,
      onSaveError,
      closeWindow,
    });

    const allowed = await handler({ preventDefault });
    expect(allowed).toBe(true);
    expect(preventDefault).not.toHaveBeenCalled();
    expect(saveTab).not.toHaveBeenCalled();
    expect(closeWindow).not.toHaveBeenCalled();
  });

  it("flushes active editor, saves all dirty tabs, and closes window only after saves succeed", async () => {
    const order: string[] = [];
    const tabs: DirtyTabLike[] = [
      { id: "a", title: "A.md", isDirty: false, isImage: false },
      { id: "b", title: "B.md", isDirty: true, isImage: false },
    ];
    const preventDefault = vi.fn(() => order.push("preventDefault"));
    const closeWindow = vi.fn(async () => {
      order.push("closeWindow");
    });

    const handler = createAppCloseHandler({
      flushActiveEditor: () => {
        order.push("flush");
        // Simulate pending keystrokes making tab A dirty right at close time
        tabs[0].isDirty = true;
      },
      getTabs: () => tabs,
      saveTab: async (id) => {
        order.push(`save:${id}`);
        return true;
      },
      onSaveError: vi.fn(),
      closeWindow,
    });

    const closed = await handler({ preventDefault });
    expect(closed).toBe(true);
    expect(order).toEqual(["flush", "preventDefault", "save:a", "save:b", "closeWindow"]);
  });

  it("blocks closing and reports error if any dirty tab fails to save", async () => {
    const preventDefault = vi.fn();
    const closeWindow = vi.fn(async () => {});
    const onSaveError = vi.fn();

    const handler = createAppCloseHandler({
      flushActiveEditor: vi.fn(),
      getTabs: () => [
        { id: "a", title: "Good.md", isDirty: true, isImage: false },
        { id: "b", title: "Conflict.md", isDirty: true, isImage: false },
      ],
      saveTab: async (id) => id === "a",
      onSaveError,
      closeWindow,
    });

    const closed = await handler({ preventDefault });
    expect(closed).toBe(false);
    expect(preventDefault).toHaveBeenCalledTimes(1);
    expect(closeWindow).not.toHaveBeenCalled();
    expect(onSaveError).toHaveBeenCalledWith(expect.stringContaining("Conflict.md"));
  });

  it("prevents duplicate concurrent close attempts while saving is in flight", async () => {
    let resolveSave!: (ok: boolean) => void;
    const savePromise = new Promise<boolean>((r) => {
      resolveSave = r;
    });
    const closeWindow = vi.fn(async () => {});

    const handler = createAppCloseHandler({
      flushActiveEditor: vi.fn(),
      getTabs: () => [{ id: "a", title: "Slow.md", isDirty: true, isImage: false }],
      saveTab: () => savePromise,
      onSaveError: vi.fn(),
      closeWindow,
    });

    const p1 = vi.fn();
    const p2 = vi.fn();
    const first = handler({ preventDefault: p1 });
    const second = await handler({ preventDefault: p2 });

    expect(second).toBe(false);
    expect(p1).toHaveBeenCalledTimes(1);
    expect(p2).toHaveBeenCalledTimes(1);

    resolveSave(true);
    expect(await first).toBe(true);
    expect(closeWindow).toHaveBeenCalledTimes(1);
  });
});
