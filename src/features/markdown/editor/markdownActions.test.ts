import { EditorSelection, EditorState, type TransactionSpec } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import { describe, expect, it } from "vitest";
import { renderMarkdown } from "../preview/markdownRenderer";
import { runMarkdownAction } from "./markdownActions";

function createMockView(doc: string, anchor: number, head = anchor) {
  let state = EditorState.create({
    doc,
    selection: EditorSelection.range(anchor, head),
  });
  const view = {
    get state() {
      return state;
    },
    dispatch(spec: TransactionSpec) {
      state = state.update(spec).state;
    },
    focus() {},
  } as unknown as EditorView;
  return {
    view,
    getDoc: () => state.doc.toString(),
  };
}

describe("extended markdown inline actions", () => {
  it("applies and toggles h4, h5, and h6 headings", () => {
    const h4 = createMockView("Section title", 0);
    runMarkdownAction(h4.view, "h4");
    expect(h4.getDoc()).toBe("#### Section title");
    runMarkdownAction(h4.view, "h4");
    expect(h4.getDoc()).toBe("Section title");

    const h5 = createMockView("## Old heading", 0);
    runMarkdownAction(h5.view, "h5");
    expect(h5.getDoc()).toBe("##### Old heading");

    const h6 = createMockView("Deep", 0);
    runMarkdownAction(h6.view, "h6");
    expect(h6.getDoc()).toBe("###### Deep");
  });

  it("wraps and toggles superscript, subscript, and kbd tags", () => {
    const sup = createMockView("x2", 1, 2);
    runMarkdownAction(sup.view, "superscript");
    expect(sup.getDoc()).toBe("x<sup>2</sup>");
    runMarkdownAction(sup.view, "superscript");
    expect(sup.getDoc()).toBe("x2");

    const sub = createMockView("H2O", 1, 2);
    runMarkdownAction(sub.view, "subscript");
    expect(sub.getDoc()).toBe("H<sub>2</sub>O");

    const kbd = createMockView("Alt+Z", 0, 5);
    runMarkdownAction(kbd.view, "kbd");
    expect(kbd.getDoc()).toBe("<kbd>Alt+Z</kbd>");
  });

  it("preserves sup, sub, and kbd tags in sanitized Markdown preview HTML", async () => {
    const res = await renderMarkdown("H<sub>2</sub>O, x<sup>2</sup>, <kbd>Alt+Z</kbd>");
    expect(res.html).toMatch(/<sub\b[^>]*>2<\/sub>/);
    expect(res.html).toMatch(/<sup\b[^>]*>2<\/sup>/);
    expect(res.html).toMatch(/<kbd\b[^>]*>Alt\+Z<\/kbd>/);
  });
});
