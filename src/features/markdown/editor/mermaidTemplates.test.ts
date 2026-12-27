import { EditorSelection, EditorState, type TransactionSpec } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import DOMPurify from "dompurify";
import mermaid from "mermaid";
import { describe, expect, it } from "vitest";
import { insertBlockAtCursor } from "./markdownActions";
import { formatMermaidBlock, MERMAID_TEMPLATES } from "./mermaidTemplates";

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

describe("mermaidTemplates & insertBlockAtCursor", () => {
  it("parses all built-in Mermaid templates cleanly with mermaid.parse", async () => {
    const dp = DOMPurify as unknown as {
      sanitize?: (s: string) => string;
      addHook?: () => void;
      removeHook?: () => void;
    };
    if (typeof dp.sanitize !== "function") dp.sanitize = (s: string) => s;
    if (typeof dp.addHook !== "function") dp.addHook = () => {};
    if (typeof dp.removeHook !== "function") dp.removeHook = () => {};

    mermaid.initialize({ startOnLoad: false, securityLevel: "strict" });
    expect(MERMAID_TEMPLATES.length).toBeGreaterThanOrEqual(6);
    for (const tpl of MERMAID_TEMPLATES) {
      const parsed = await mermaid.parse(tpl.code);
      expect(parsed, `Template ${tpl.id} should parse cleanly`).toBeTruthy();
    }
  });

  it("formats a fenced mermaid block cleanly", () => {
    const block = formatMermaidBlock("flowchart TD\n  A --> B");
    expect(block).toBe("```mermaid\nflowchart TD\n  A --> B\n```");
  });

  it("inserts a block after the current line WITHOUT overwriting selected text", () => {
    const mock = createMockView("Keep this selected text", 5, 18);
    const block = formatMermaidBlock("flowchart TD\n  A --> B");
    insertBlockAtCursor(mock.view, block);

    const doc = mock.getDoc();
    expect(doc).toContain("Keep this selected text");
    expect(doc).toBe("Keep this selected text\n\n```mermaid\nflowchart TD\n  A --> B\n```\n");
  });

  it("inserts directly on an empty line without extra leading blank lines", () => {
    const mock = createMockView("", 0);
    const block = formatMermaidBlock("flowchart TD\n  A --> B");
    insertBlockAtCursor(mock.view, block);
    expect(mock.getDoc()).toBe("```mermaid\nflowchart TD\n  A --> B\n```\n");
  });
});
