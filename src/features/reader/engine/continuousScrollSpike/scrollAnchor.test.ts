import { describe, expect, it } from "vitest";
import {
  captureContentAnchor,
  computeAnchorScrollDelta,
  type MountedSectionRef,
} from "@/features/reader/engine/continuousScrollSpike/scrollAnchor";

function makeFakeElement(
  tagName: string,
  rect: { top: number; bottom: number; height: number; width: number },
) {
  return {
    tagName: tagName.toUpperCase(),
    isConnected: true,
    getBoundingClientRect: () => rect,
    querySelector: () => null,
  } as unknown as Element;
}

describe("continuousScrollSpike/scrollAnchor", () => {
  it("captures the first visible block element and computes exact drift compensation", () => {
    const scroller = {
      getBoundingClientRect: () => ({ top: 100, bottom: 700, height: 600 }),
    } as unknown as HTMLElement;

    const p1 = makeFakeElement("p", { top: 0, bottom: 50, height: 50, width: 500 });
    const p2 = makeFakeElement("p", { top: 220, bottom: 280, height: 60, width: 500 });
    let frameTop = -100; // so p1 is at -100..-50 (above viewport top=100), p2 is at 120..180 (viewportOffset = 20)

    const iframe = {
      getBoundingClientRect: () => ({ top: frameTop, bottom: frameTop + 1000 }),
    } as unknown as HTMLIFrameElement;

    const doc = {
      body: {
        querySelectorAll: () => [p1, p2],
        getBoundingClientRect: () => ({ top: 0, bottom: 1000, height: 1000, width: 500 }),
      },
    } as unknown as Document;

    const sections: MountedSectionRef[] = [
      { index: 2, wrapper: {} as HTMLElement, iframe, doc },
    ];

    const anchor = captureContentAnchor(scroller, sections);
    expect(anchor).not.toBeNull();
    expect(anchor?.sectionIndex).toBe(2);
    expect(anchor?.element).toBe(p2);
    expect(anchor?.viewportOffset).toBe(20);

    // Simulate a chapter or lazy image loading above, pushing frameTop down by 350px
    frameTop += 350;
    const delta = computeAnchorScrollDelta(scroller, anchor!, iframe);
    expect(delta).toBe(350);
  });

  it("returns 0 delta when content loads below the anchored element", () => {
    const scroller = {
      getBoundingClientRect: () => ({ top: 50, bottom: 650, height: 600 }),
    } as unknown as HTMLElement;

    const p1 = makeFakeElement("p", { top: 100, bottom: 160, height: 60, width: 500 });
    const iframe = {
      getBoundingClientRect: () => ({ top: 50, bottom: 1200 }),
    } as unknown as HTMLIFrameElement;
    const doc = {
      body: {
        querySelectorAll: () => [p1],
        getBoundingClientRect: () => ({ top: 0, bottom: 1150, height: 1150, width: 500 }),
      },
    } as unknown as Document;

    const anchor = captureContentAnchor(scroller, [
      { index: 0, wrapper: {} as HTMLElement, iframe, doc },
    ]);
    expect(anchor?.viewportOffset).toBe(100);
    expect(computeAnchorScrollDelta(scroller, anchor!, iframe)).toBe(0);
  });
});
