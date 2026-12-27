import { beforeEach, describe, expect, it, vi } from "vitest";
import { history, undo, undoDepth, redo, redoDepth } from "@codemirror/commands";
import { foldEffect, foldState, foldedRanges } from "@codemirror/language";
import { Annotation, Compartment, EditorSelection, EditorState } from "@codemirror/state";
import {
  buildExternalSyncTransactionSpec,
  clearAllTabSessions,
  clearTabSession,
  getTabEditorSession,
  getTabPreviewScrollTop,
  pruneTabSessions,
  restoreEditorStateFromSession,
  saveTabEditorSession,
  saveTabPreviewScrollTop,
} from "./tabSessionCache";

const externalSyncAnnotation = Annotation.define<boolean>();

function createRuntimeState(args: {
  doc: string;
  runtimeCompartment: Compartment;
  onSave: () => void;
  onType: (nextDoc: string) => void;
  onPaste: () => string;
}) {
  const { doc, runtimeCompartment, onSave, onType, onPaste } = args;
  const runtimeMarker = Annotation.define<string>();

  const makeRuntimeExt = (callbacks: {
    onSave: () => void;
    onType: (nextDoc: string) => void;
    onPaste: () => string;
  }) =>
    EditorState.transactionFilter.of((tr) => {
      if (tr.annotation(runtimeMarker) === "save") {
        callbacks.onSave();
      } else if (tr.annotation(runtimeMarker) === "paste") {
        callbacks.onPaste();
      } else if (tr.docChanged && !tr.annotation(externalSyncAnnotation)) {
        callbacks.onType(tr.newDoc.toString());
      }
      return tr;
    });

  const state = EditorState.create({
    doc,
    extensions: [
      history(),
      foldState,
      runtimeCompartment.of(makeRuntimeExt({ onSave, onType, onPaste })),
    ],
  });

  return { state, runtimeMarker, makeRuntimeExt };
}

describe("tabSessionCache", () => {
  beforeEach(() => {
    clearAllTabSessions();
  });

  it("preserves cursor, selection, scroll, fold, and independent undo history across tab switches", () => {
    const runtimeCompartment = new Compartment();

    // Tab A: edit mid-document, select a range, fold lines 1..2, scroll editor & preview
    let stateA = EditorState.create({
      doc: "# Section 1\nline 2\nline 3\nline 4\nline 5",
      extensions: [history(), foldState, runtimeCompartment.of([])],
    });
    stateA = stateA.update({
      changes: { from: 19, to: 19, insert: " edited-A" },
      selection: EditorSelection.range(19, 28),
      effects: foldEffect.of({ from: 11, to: 18 }),
    }).state;
    saveTabEditorSession("tab-a", stateA, 420);
    saveTabPreviewScrollTop("tab-a", 680);

    // Tab B: different edit, cursor, scroll, undo stack
    let stateB = EditorState.create({
      doc: "# File B\nalpha\nbeta",
      extensions: [history(), foldState, runtimeCompartment.of([])],
    });
    stateB = stateB.update({
      changes: { from: 14, to: 14, insert: " edited-B" },
      selection: EditorSelection.cursor(23),
    }).state;
    saveTabEditorSession("tab-b", stateB, 110);
    saveTabPreviewScrollTop("tab-b", 250);

    // Switch back to Tab A: verify cursor, selection, scroll, fold, and undo depth
    const restoredA = getTabEditorSession("tab-a")!;
    expect(restoredA.scrollTop).toBe(420);
    expect(getTabPreviewScrollTop("tab-a")).toBe(680);
    expect(restoredA.state.selection.main.from).toBe(19);
    expect(restoredA.state.selection.main.to).toBe(28);
    expect(undoDepth(restoredA.state)).toBe(1);

    const foldsA: Array<{ from: number; to: number }> = [];
    const iter = foldedRanges(restoredA.state).iter();
    while (iter.value) {
      foldsA.push({ from: iter.from, to: iter.to });
      iter.next();
    }
    expect(foldsA).toEqual([{ from: 11, to: 18 }]);

    // Undo in Tab A must NOT affect Tab B
    let undoneA = restoredA.state;
    undo({
      state: undoneA,
      dispatch: (tr) => {
        undoneA = tr.state;
      },
    });
    expect(undoneA.doc.toString()).not.toContain("edited-A");
    expect(redoDepth(undoneA)).toBe(1);

    // Tab B remains completely untouched with its own undo stack & scroll
    const restoredB = getTabEditorSession("tab-b")!;
    expect(restoredB.scrollTop).toBe(110);
    expect(getTabPreviewScrollTop("tab-b")).toBe(250);
    expect(restoredB.state.doc.toString()).toContain("edited-B");
    expect(restoredB.state.selection.main.head).toBe(23);
    expect(undoDepth(restoredB.state)).toBe(1);

    // Redo in Tab A restores A's edit cleanly
    let redoneA = undoneA;
    redo({
      state: redoneA,
      dispatch: (tr) => {
        redoneA = tr.state;
      },
    });
    expect(redoneA.doc.toString()).toContain("edited-A");
  });

  it("reconfigures runtimeCompartment on restore so typing, Ctrl+S, and paste target the active mount/file", () => {
    const runtimeCompartment = new Compartment();

    const staleSave = vi.fn();
    const staleType = vi.fn();
    const stalePaste = vi.fn(() => "stale-asset.png");

    const { state: initialA, runtimeMarker, makeRuntimeExt } = createRuntimeState({
      doc: "Hello A",
      runtimeCompartment,
      onSave: staleSave,
      onType: staleType,
      onPaste: stalePaste,
    });

    // Save Tab A when leaving / unmounting
    saveTabEditorSession("tab-a", initialA, 150);

    // Remount Tab A with fresh callbacks (e.g. after switching tabs or leaving Markdown section)
    const freshSave = vi.fn();
    const freshType = vi.fn();
    const freshPaste = vi.fn(() => "assets/tab-a-image.png");

    const cachedA = getTabEditorSession("tab-a")!;
    let restoredA = restoreEditorStateFromSession({
      cachedState: cachedA.state,
      latestContent: "Hello A",
      reconfigureEffects: [
        runtimeCompartment.reconfigure(
          makeRuntimeExt({
            onSave: freshSave,
            onType: freshType,
            onPaste: freshPaste,
          }),
        ),
      ],
    });

    // 1. Typing after return hits fresh callback for Tab A, never stale
    restoredA = restoredA.update({
      changes: { from: 7, to: 7, insert: "!" },
    }).state;
    expect(freshType).toHaveBeenCalledWith("Hello A!");
    expect(staleType).not.toHaveBeenCalled();

    // 2. Ctrl+S after return hits fresh save callback for Tab A, never stale
    restoredA = restoredA.update({
      annotations: runtimeMarker.of("save"),
    }).state;
    expect(freshSave).toHaveBeenCalledTimes(1);
    expect(staleSave).not.toHaveBeenCalled();

    // 3. Paste image after return hits fresh paste callback for Tab A, never stale
    restoredA = restoredA.update({
      annotations: runtimeMarker.of("paste"),
    }).state;
    expect(freshPaste).toHaveBeenCalledTimes(1);
    expect(stalePaste).not.toHaveBeenCalled();
  });

  it("does not push external reloads (git pull / disk reload) into undo history", () => {
    const runtimeCompartment = new Compartment();
    let state = EditorState.create({
      doc: "v1",
      extensions: [history(), runtimeCompartment.of([])],
    });
    expect(undoDepth(state)).toBe(0);

    // External reload while mounted
    state = state.update(
      buildExternalSyncTransactionSpec({
        currentDocLength: state.doc.length,
        nextContent: "v2-from-git-pull",
        extraAnnotations: [externalSyncAnnotation.of(true)],
      }),
    ).state;
    expect(state.doc.toString()).toBe("v2-from-git-pull");
    expect(undoDepth(state)).toBe(0);

    // External reload while tab was cached in background
    saveTabEditorSession("tab-a", state, 80);
    const restored = restoreEditorStateFromSession({
      cachedState: getTabEditorSession("tab-a")!.state,
      latestContent: "v3-reloaded-while-inactive",
      reconfigureEffects: [],
      extraAnnotations: [externalSyncAnnotation.of(true)],
    });
    expect(restored.doc.toString()).toBe("v3-reloaded-while-inactive");
    expect(undoDepth(restored)).toBe(0);
  });

  it("clears and prunes cached sessions when tabs are closed or workspace reloads", () => {
    const s1 = EditorState.create({ doc: "1" });
    const s2 = EditorState.create({ doc: "2" });
    saveTabEditorSession("t1", s1, 100);
    saveTabPreviewScrollTop("t1", 200);
    saveTabEditorSession("t2", s2, 300);
    saveTabPreviewScrollTop("t2", 400);

    clearTabSession("t1");
    expect(getTabEditorSession("t1")).toBeNull();
    expect(getTabPreviewScrollTop("t1")).toBe(0);
    expect(getTabEditorSession("t2")?.scrollTop).toBe(300);

    pruneTabSessions(["t3"]);
    expect(getTabEditorSession("t2")).toBeNull();
    expect(getTabPreviewScrollTop("t2")).toBe(0);
  });
});
