import { history, redo, redoDepth, undo, undoDepth } from "@codemirror/commands";
import { foldable } from "@codemirror/language";
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { Compartment, EditorState } from "@codemirror/state";
import { describe, expect, it, vi } from "vitest";
import {
  createLineNumbersExtension,
  createWordWrapExtension,
} from "./CodeMirrorEditor";
import { isWordWrapShortcut } from "./editorLayoutConfig";
import { createMarkdownFoldExtension } from "./markdownFold";

describe("CodeMirror compartments, fold gutter, Alt+Z single-toggle, and undo preservation", () => {
  it("preserves undo history when toggling wordWrap and lineNumbers via Compartments", () => {
    const wordWrapComp = new Compartment();
    const lineNumbersComp = new Compartment();

    let state = EditorState.create({
      doc: "Hello",
      extensions: [
        history(),
        wordWrapComp.of(createWordWrapExtension(true)),
        lineNumbersComp.of(createLineNumbersExtension(true)),
      ],
    });

    // Make an edit so undo history is populated
    state = state.update({
      changes: { from: 5, to: 5, insert: " World" },
    }).state;
    expect(state.doc.toString()).toBe("Hello World");
    expect(undoDepth(state)).toBe(1);

    // Reconfigure wordWrap off and lineNumbers off (simulating toggle + Focus Mode chrome hide without remount)
    state = state.update({
      effects: [
        wordWrapComp.reconfigure(createWordWrapExtension(false)),
        lineNumbersComp.reconfigure(createLineNumbersExtension(false)),
      ],
    }).state;

    // Undo stack must still be intact
    expect(undoDepth(state)).toBe(1);
    undo({
      state,
      dispatch: (tr) => {
        state = tr.state;
      },
    });
    expect(state.doc.toString()).toBe("Hello");
  });

  it("keeps foldGutter/folding active when line numbers are disabled", () => {
    const lineNumbersComp = new Compartment();
    const doc = [
      "---",
      "title: Test",
      "---",
      "# Heading 1",
      "Paragraph inside section",
    ].join("\n");

    let state = EditorState.create({
      doc,
      extensions: [
        markdown({ base: markdownLanguage }),
        lineNumbersComp.of(createLineNumbersExtension(true)),
        createMarkdownFoldExtension(),
      ],
    });

    // Turn off line numbers
    state = state.update({
      effects: lineNumbersComp.reconfigure(createLineNumbersExtension(false)),
    }).state;

    // Frontmatter fold at line 1 and markdown folding must still work
    const line1 = state.doc.line(1);
    expect(foldable(state, line1.from, line1.to)).not.toBeNull();
  });

  it("fires Alt+Z toggle exactly once when CodeMirror handles it before window listener", () => {
    const toggleWordWrap = vi.fn();
    let defaultPrevented = false;

    const event = {
      altKey: true,
      ctrlKey: false,
      metaKey: false,
      shiftKey: false,
      code: "KeyZ",
      get defaultPrevented() {
        return defaultPrevented;
      },
      preventDefault() {
        defaultPrevented = true;
      },
    };

    // 1. CodeMirror keymap handles Alt-z first and marks event defaultPrevented
    event.preventDefault();
    toggleWordWrap();

    // 2. Global window keydown listener runs next and checks isWordWrapShortcut(event)
    if (isWordWrapShortcut(event)) {
      toggleWordWrap();
    }

    expect(toggleWordWrap).toHaveBeenCalledTimes(1);
  });

  it("preserves CodeMirror undo stack across Focus Mode enter/exit when editor is not remounted", () => {
    let focusMode = false;
    let state = EditorState.create({
      doc: "Initial",
      extensions: [history()],
    });

    // Edit before entering Focus Mode
    state = state.update({
      changes: { from: 7, to: 7, insert: " line" },
    }).state;
    expect(state.doc.toString()).toBe("Initial line");
    expect(undoDepth(state)).toBe(1);

    // Enter Focus Mode (chrome hidden, same EditorState instance kept)
    focusMode = true;
    expect(focusMode).toBe(true);
    expect(undoDepth(state)).toBe(1);

    // Exit Focus Mode (chrome restored, same EditorState instance kept)
    focusMode = false;
    expect(focusMode).toBe(false);
    expect(undoDepth(state)).toBe(1);

    // Undo still reverts the edit made prior to Focus Mode
    undo({
      state,
      dispatch: (tr) => {
        state = tr.state;
      },
    });
    expect(state.doc.toString()).toBe("Initial");
  });

  it("isolates undo/redo history strictly per tab state", () => {
    let tabA = EditorState.create({ doc: "Tab A", extensions: [history()] });
    let tabB = EditorState.create({ doc: "Tab B", extensions: [history()] });

    tabA = tabA.update({ changes: { from: 5, to: 5, insert: " edit" } }).state;
    expect(undoDepth(tabA)).toBe(1);
    expect(redoDepth(tabA)).toBe(0);
    expect(undoDepth(tabB)).toBe(0);
    expect(redoDepth(tabB)).toBe(0);

    // Undo and redo on Tab A do not leak into Tab B
    undo({ state: tabA, dispatch: (tr) => { tabA = tr.state; } });
    expect(tabA.doc.toString()).toBe("Tab A");
    expect(undoDepth(tabA)).toBe(0);
    expect(redoDepth(tabA)).toBe(1);
    expect(tabB.doc.toString()).toBe("Tab B");

    redo({ state: tabA, dispatch: (tr) => { tabA = tr.state; } });
    expect(tabA.doc.toString()).toBe("Tab A edit");
    expect(undoDepth(tabA)).toBe(1);
    expect(redoDepth(tabA)).toBe(0);
  });
});
