import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createPaginatedEngine } from "@/features/reader/engine/PaginatedEngine";
import type { FoliateViewElement } from "@/features/reader/foliate";
import { DEFAULT_READER_SETTINGS } from "@/features/reader/readerSettings";

type Listener = (ev: unknown) => void;

class FakeTarget {
  private listeners = new Map<string, Set<Listener>>();

  addEventListener(type: string, fn: Listener) {
    let set = this.listeners.get(type);
    if (!set) {
      set = new Set();
      this.listeners.set(type, set);
    }
    set.add(fn);
  }

  removeEventListener(type: string, fn: Listener) {
    this.listeners.get(type)?.delete(fn);
  }

  dispatch(type: string, ev: unknown) {
    const set = this.listeners.get(type);
    if (!set) return;
    for (const fn of Array.from(set)) {
      fn(ev);
    }
  }
}

describe("createPaginatedEngine", () => {
  const originalWindow = globalThis.window;

  beforeEach(() => {
    const fakeWin = new FakeTarget();
    (globalThis as unknown as { window: unknown }).window = {
      innerWidth: 1200,
      location: { href: "http://localhost/" },
      addEventListener: fakeWin.addEventListener.bind(fakeWin),
      removeEventListener: fakeWin.removeEventListener.bind(fakeWin),
      dispatch: fakeWin.dispatch.bind(fakeWin),
      requestAnimationFrame: (cb: () => void) => {
        cb();
        return 1;
      },
      cancelAnimationFrame: () => {},
    };
  });

  afterEach(() => {
    (globalThis as unknown as { window: unknown }).window = originalWindow;
  });

  function createFakeView() {
    const target = new FakeTarget();
    const view = {
      addEventListener: target.addEventListener.bind(target),
      removeEventListener: target.removeEventListener.bind(target),
      dispatch: target.dispatch.bind(target),
      contains: () => true,
      getBoundingClientRect: () => ({ width: 1000 }),
      renderer: {
        setAttribute: vi.fn(),
        setStyles: vi.fn(),
        goTo: vi.fn().mockResolvedValue(undefined),
      },
      lastLocation: null,
      goTo: vi.fn().mockResolvedValue(undefined),
      goToFraction: vi.fn().mockResolvedValue(undefined),
      next: vi.fn().mockResolvedValue(undefined),
      prev: vi.fn().mockResolvedValue(undefined),
      addAnnotation: vi.fn().mockResolvedValue(undefined),
      deleteAnnotation: vi.fn().mockResolvedValue(undefined),
      resolveCFI: vi.fn().mockReturnValue({ index: 0 }),
    };
    return view;
  }

  it("exposes minimal ReaderEngineHandle methods and tracks location on relocate", async () => {
    const view = createFakeView();
    const onRelocate = vi.fn();
    const onSectionLoad = vi.fn();

    const engine = createPaginatedEngine({
      view: view as unknown as FoliateViewElement,
      container: null,
      getSettings: () => DEFAULT_READER_SETTINGS,
      getEffectiveLayout: () => ({ flow: "paginated", columns: 1 }),
      onEffectiveLayoutChange: vi.fn(),
      isLightboxOpen: () => false,
      onWheelTurnStart: vi.fn(),
      callbacks: { onRelocate, onSectionLoad },
    });

    await engine.goTo("ch1.xhtml");
    await engine.goToFraction(0.5);
    await engine.next();
    await engine.prev();
    await engine.addOverlay({ value: "epubcfi(/6/2!/4/2)", color: "yellow" });
    await engine.removeOverlay({ value: "epubcfi(/6/2!/4/2)" });

    expect(view.goTo).toHaveBeenCalledWith("ch1.xhtml");
    expect(view.goToFraction).toHaveBeenCalledWith(0.5);
    expect(view.next).toHaveBeenCalledTimes(1);
    expect(view.prev).toHaveBeenCalledTimes(1);
    expect(view.addAnnotation).toHaveBeenCalledTimes(1);
    expect(view.deleteAnnotation).toHaveBeenCalledTimes(1);

    view.dispatch("relocate", {
      detail: { cfi: "epubcfi(/6/4!/4/2)", fraction: 0.25, location: { current: 2, total: 10 } },
    });
    expect(onRelocate).toHaveBeenCalledTimes(1);
    expect(engine.getLocation()).toEqual({
      cfi: "epubcfi(/6/4!/4/2)",
      fraction: 0.25,
      tocItem: null,
      location: { current: 2, total: 10 },
    });

    engine.destroy();
  });

  it("handles paginated wheel on section docs and cleans up all listeners on destroy", () => {
    const view = createFakeView();
    const onWheelTurnStart = vi.fn();
    const onSectionLoad = vi.fn();

    const engine = createPaginatedEngine({
      view: view as unknown as FoliateViewElement,
      container: null,
      getSettings: () => DEFAULT_READER_SETTINGS,
      getEffectiveLayout: () => ({ flow: "paginated", columns: 1 }),
      onEffectiveLayoutChange: vi.fn(),
      isLightboxOpen: () => false,
      onWheelTurnStart,
      callbacks: { onRelocate: vi.fn(), onSectionLoad },
    });

    const doc = new FakeTarget();
    view.dispatch("load", { detail: { doc, index: 1 } });
    expect(onSectionLoad).toHaveBeenCalledWith({ doc, index: 1 });

    // Ctrl+Wheel is ignored by PaginatedEngine (handled by zoom wheel)
    doc.dispatch("wheel", { deltaY: 120, deltaX: 0, ctrlKey: true, metaKey: false, preventDefault: vi.fn() });
    expect(view.next).not.toHaveBeenCalled();

    // Plain wheel turns page
    const preventDefault = vi.fn();
    doc.dispatch("wheel", { deltaY: 120, deltaX: 0, ctrlKey: false, metaKey: false, preventDefault });
    expect(preventDefault).toHaveBeenCalledTimes(1);
    expect(onWheelTurnStart).toHaveBeenCalledTimes(1);
    expect(view.next).toHaveBeenCalledTimes(1);

    // After destroy, no further events are handled
    engine.destroy();
    doc.dispatch("wheel", { deltaY: -120, deltaX: 0, ctrlKey: false, metaKey: false, preventDefault: vi.fn() });
    expect(view.prev).not.toHaveBeenCalled();
  });

  it("uses isolated overlay key directly on mounted overlayer without touching user annotations", async () => {
    const view = createFakeView();
    const overlayer = { add: vi.fn(), remove: vi.fn(), redraw: vi.fn() };
    const fakeRange = { startContainer: {} } as Range;
    (view as Record<string, unknown>).book = {
      resolveCFI: () => ({ index: 1, anchor: () => fakeRange }),
    };
    (view.renderer as Record<string, unknown>).getContents = () => [
      { index: 1, doc: {} as Document, overlayer },
    ];

    const engine = createPaginatedEngine({
      view: view as unknown as FoliateViewElement,
      container: null,
      getSettings: () => DEFAULT_READER_SETTINGS,
      getEffectiveLayout: () => ({ flow: "paginated", columns: 1 }),
      onEffectiveLayoutChange: vi.fn(),
      isLightboxOpen: () => false,
      onWheelTurnStart: vi.fn(),
      callbacks: { onRelocate: vi.fn(), onSectionLoad: vi.fn() },
    });

    await engine.addOverlay({
      key: "search-all:epubcfi(/6/4!/4/2)",
      value: "epubcfi(/6/4!/4/2)",
      color: "__search_all__",
    });
    expect(view.addAnnotation).not.toHaveBeenCalled();
    expect(overlayer.add).toHaveBeenCalledTimes(1);
    expect(overlayer.add.mock.calls[0][0]).toBe("search-all:epubcfi(/6/4!/4/2)");

    await engine.removeOverlay({
      key: "search-all:epubcfi(/6/4!/4/2)",
      value: "epubcfi(/6/4!/4/2)",
    });
    expect(view.deleteAnnotation).not.toHaveBeenCalled();
    expect(overlayer.remove).toHaveBeenCalledWith("search-all:epubcfi(/6/4!/4/2)");

    engine.destroy();
  });
});
