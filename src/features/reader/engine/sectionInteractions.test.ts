import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { attachSectionInteractions } from "@/features/reader/engine/sectionInteractions";

type Listener = (ev: unknown) => void;

class FakeDocument {
  private listeners = new Map<string, Set<Listener>>();
  defaultView: { frameElement?: { getBoundingClientRect: () => DOMRect } } | null = null;
  selectedText = "";
  queryResults: FakeElement[] = [];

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

  dispatch(type: string, ev: Record<string, unknown>) {
    const set = this.listeners.get(type);
    if (!set) return;
    for (const fn of Array.from(set)) {
      fn(ev);
    }
  }

  getSelection() {
    return {
      isCollapsed: this.selectedText.length === 0,
      rangeCount: this.selectedText.length > 0 ? 1 : 0,
      toString: () => this.selectedText,
      getRangeAt: () => ({
        cloneRange: () => ({
          getBoundingClientRect: () => ({ left: 10, top: 20, width: 40, height: 16 }),
          startContainer: { ownerDocument: this },
        }),
      }),
    };
  }

  querySelectorAll() {
    return this.queryResults;
  }
}

class FakeElement {
  tagName: string;
  attrs: Record<string, string>;
  rect: { left: number; top: number; width: number; height: number };
  src?: string;
  currentSrc?: string;
  naturalWidth = 0;
  naturalHeight = 0;

  constructor(
    tagName: string,
    attrs: Record<string, string>,
    rect: { left: number; top: number; width: number; height: number },
  ) {
    this.tagName = tagName.toUpperCase();
    this.attrs = attrs;
    this.rect = rect;
    this.src = attrs.src;
    this.currentSrc = attrs.src;
  }

  getAttribute(name: string) {
    return this.attrs[name] ?? null;
  }

  getBoundingClientRect() {
    return this.rect;
  }

  closest(selector: string) {
    const tag = this.tagName.toLowerCase();
    if (selector.includes("a[href]") && tag === "a" && this.attrs.href) return this;
    if (selector.includes("img") && (tag === "img" || tag === "image" || tag === "svg")) {
      return this;
    }
    return null;
  }

  querySelector() {
    return null;
  }
}

describe("attachSectionInteractions", () => {
  const originalWindow = globalThis.window;

  beforeEach(() => {
    (globalThis as unknown as { window: unknown }).window = {
      innerWidth: 1200,
      innerHeight: 800,
      setTimeout: globalThis.setTimeout.bind(globalThis),
      clearTimeout: globalThis.clearTimeout.bind(globalThis),
    };
  });

  afterEach(() => {
    (globalThis as unknown as { window: unknown }).window = originalWindow;
  });

  function setup() {
    const doc = new FakeDocument();
    const callbacks = {
      onKeyDown: vi.fn(),
      onZoomWheel: vi.fn(),
      onSideMouseDown: vi.fn(),
      onSideMouseUp: vi.fn(),
      onPointerDown: vi.fn(),
      onSelect: vi.fn(),
      onContextMenu: vi.fn(),
      onImageClick: vi.fn(),
      onLinkClick: vi.fn(),
    };
    const cleanup = attachSectionInteractions({
      doc: doc as unknown as Document,
      index: 2,
      getCfiForRange: () => "epubcfi(/6/6!/4/2)",
      isLightboxOpen: () => false,
      ...callbacks,
    });
    return { doc, callbacks, cleanup };
  }

  it("forwards keydown, pointerdown, contextmenu, and link clicks", () => {
    const { doc, callbacks, cleanup } = setup();

    doc.dispatch("keydown", { key: "ArrowRight" });
    expect(callbacks.onKeyDown).toHaveBeenCalledTimes(1);

    doc.dispatch("mousedown", { button: 0 });
    expect(callbacks.onPointerDown).toHaveBeenCalledTimes(1);

    const preventDefault = vi.fn();
    const stopPropagation = vi.fn();
    doc.selectedText = "hello";
    doc.dispatch("contextmenu", {
      clientX: 40,
      clientY: 60,
      preventDefault,
      stopPropagation,
    });
    expect(preventDefault).toHaveBeenCalledTimes(1);
    expect(callbacks.onContextMenu).toHaveBeenCalledWith({
      x: 40,
      y: 60,
      selectedText: "hello",
    });

    const link = new FakeElement("a", { href: "chapter2.xhtml#sec1" }, { left: 0, top: 0, width: 50, height: 20 });
    const linkPrevent = vi.fn();
    doc.dispatch("click", { target: link, preventDefault: linkPrevent, stopPropagation: vi.fn() });
    expect(linkPrevent).toHaveBeenCalledTimes(1);
    expect(callbacks.onLinkClick).toHaveBeenCalledWith({
      anchor: link,
      href: "chapter2.xhtml#sec1",
      index: 2,
    });

    cleanup();
  });

  it("triggers onImageClick for images >= 48px and ignores small icons", () => {
    const { doc, callbacks, cleanup } = setup();

    const smallImg = new FakeElement(
      "img",
      { src: "icon.png" },
      { left: 0, top: 0, width: 24, height: 24 },
    );
    doc.queryResults = [smallImg];
    doc.dispatch("click", { target: smallImg, preventDefault: vi.fn(), stopPropagation: vi.fn() });
    expect(callbacks.onImageClick).not.toHaveBeenCalled();

    const bigImg = new FakeElement(
      "img",
      { src: "diagram.png", alt: "Diagram" },
      { left: 10, top: 20, width: 200, height: 150 },
    );
    doc.queryResults = [bigImg];
    doc.dispatch("click", { target: bigImg, preventDefault: vi.fn(), stopPropagation: vi.fn() });
    expect(callbacks.onImageClick).toHaveBeenCalledTimes(1);
    expect(callbacks.onImageClick.mock.calls[0][0].images).toHaveLength(1);

    cleanup();
  });

  it("only forwards Ctrl/Meta wheel events to onZoomWheel and removes all listeners on cleanup", () => {
    const { doc, callbacks, cleanup } = setup();

    doc.dispatch("wheel", { deltaY: 100, ctrlKey: false, metaKey: false });
    expect(callbacks.onZoomWheel).not.toHaveBeenCalled();

    doc.dispatch("wheel", { deltaY: -100, ctrlKey: true, metaKey: false });
    expect(callbacks.onZoomWheel).toHaveBeenCalledTimes(1);

    cleanup();

    doc.dispatch("keydown", { key: "ArrowRight" });
    doc.dispatch("wheel", { deltaY: -100, ctrlKey: true, metaKey: false });
    doc.dispatch("mousedown", { button: 0 });
    expect(callbacks.onKeyDown).toHaveBeenCalledTimes(0);
    expect(callbacks.onZoomWheel).toHaveBeenCalledTimes(1);
    expect(callbacks.onPointerDown).toHaveBeenCalledTimes(0);
  });
});
