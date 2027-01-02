import { describe, expect, it } from "vitest";
import {
  captureContentAnchor,
  computeAnchorScrollDelta,
  findFirstVisibleCharRange,
  type MountedSectionRef,
} from "@/features/reader/engine/continuousScrollSpike/scrollAnchor";

describe("continuousScrollSpike/scrollAnchor (character-level Range)", () => {
  function makeFakeTextDoc(text: string, lineHeightPx: () => number, charsPerLine: () => number) {
    const textNode = {
      nodeType: 3,
      nodeValue: text,
      isConnected: true,
    } as unknown as Text;

    const getOffsetRect = (start: number, end: number) => {
      const cpl = charsPerLine();
      const lh = lineHeightPx();
      const startLine = Math.floor(start / cpl);
      const endLine = Math.floor(Math.max(start, end - 1) / cpl);
      const top = startLine * lh;
      const bottom = (endLine + 1) * lh;
      return {
        top,
        bottom,
        height: bottom - top,
        width: 10,
        left: 0,
        right: 10,
      } as DOMRect;
    };

    const doc = {
      body: {
        isConnected: true,
        getBoundingClientRect: () => getOffsetRect(0, text.length),
      },
      createRange: () => {
        let start = 0;
        let end = text.length;
        const range = {
          startContainer: textNode,
          setStart: (_node: Node, off: number) => {
            start = off;
          },
          setEnd: (_node: Node, off: number) => {
            end = off;
          },
          selectNodeContents: () => {
            start = 0;
            end = text.length;
          },
          getClientRects: () => [getOffsetRect(start, end)],
          getBoundingClientRect: () => getOffsetRect(start, end),
          get startOffset() {
            return start;
          },
        };
        return range as unknown as Range;
      },
      createTreeWalker: () => {
        let yielded = false;
        return {
          nextNode: () => {
            if (yielded) return null;
            yielded = true;
            return textNode;
          },
        };
      },
    } as unknown as Document;

    return { doc, textNode };
  }

  it("anchors to exact character mid-paragraph and compensates accurately when font size grows", () => {
    // 200-char paragraph: initially 20 chars/line (10 lines) at 30px/line = 300px tall
    const text = "abcdefghij ".repeat(20);
    let lineHeight = 30;
    let charsPerLine = 20;

    const { doc } = makeFakeTextDoc(text, () => lineHeight, () => charsPerLine);
    const scroller = {
      getBoundingClientRect: () => ({ top: 100, bottom: 700, height: 600 }),
    } as unknown as HTMLElement;

    // Frame top is at -50, viewport top is at 100 -> first 150px (5 lines = chars 0..99) are above viewport.
    // Line 5 (chars 100..119) has top=150, bottom=180 -> viewportOffset = -50 + 150 - 100 = 0.
    const iframe = {
      getBoundingClientRect: () => ({ top: -50, bottom: 900 }),
    } as unknown as HTMLIFrameElement;

    const sections: MountedSectionRef[] = [
      { index: 1, wrapper: {} as HTMLElement, iframe, doc },
    ];

    const anchor = captureContentAnchor(scroller, sections);
    expect(anchor?.kind).toBe("range");
    if (anchor?.kind !== "range") return;

    expect(anchor.range.startOffset).toBe(100);
    expect(anchor.viewportOffset).toBe(0);

    // Increase font size: now 10 chars/line and 45px/line -> char 100 moves from line 5 (top=150) to line 10 (top=450)
    charsPerLine = 10;
    lineHeight = 45;

    // Delta should be 450 - 150 = +300px so scrollTop shifts right back to char 100!
    const delta = computeAnchorScrollDelta(scroller, anchor, iframe);
    expect(delta).toBe(300);
  });

  it("binary searches visible character offset and returns 0 delta when nothing above shifts", () => {
    const text = "hello world ".repeat(10);
    const { doc, textNode } = makeFakeTextDoc(text, () => 20, () => 12);
    const hit = findFirstVisibleCharRange(doc, textNode, 0, 60);
    expect(hit).not.toBeNull();
    // Line 3 starts at offset 36 (top=60, bottom=80)
    expect(hit?.range.startOffset).toBe(36);
    expect(hit?.viewportOffset).toBe(0);
  });
});
