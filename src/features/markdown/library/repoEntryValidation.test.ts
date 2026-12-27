import { describe, expect, it, vi } from "vitest";
import { EditorState } from "@codemirror/state";
import { createAutosaveScheduler } from "../editor/autosave";
import {
  clearAllTabSessions,
  clearTabSession,
  getTabEditorSession,
  saveTabEditorSession,
} from "../editor/tabSessionCache";
import { validateRepoEntryCreation } from "./repoEntryValidation";

describe("repoEntryValidation", () => {
  it("normalizes .md extension for new files and preserves explicit extensions", () => {
    const r1 = validateRepoEntryCreation({
      rawName: "bai-1",
      kind: "file",
      parentRel: "Thư mục A",
    });
    expect(r1).toEqual({
      ok: true,
      normalizedName: "bai-1.md",
      relPath: "Thư mục A/bai-1.md",
    });

    const r2 = validateRepoEntryCreation({
      rawName: "ghi-chu.md",
      kind: "file",
      parentRel: "",
    });
    expect(r2).toEqual({
      ok: true,
      normalizedName: "ghi-chu.md",
      relPath: "ghi-chu.md",
    });

    const r3 = validateRepoEntryCreation({
      rawName: "Thư mục con",
      kind: "dir",
      parentRel: "Thư mục A",
    });
    expect(r3).toEqual({
      ok: true,
      normalizedName: "Thư mục con",
      relPath: "Thư mục A/Thư mục con",
    });
  });

  it("blocks invalid names, traversal attempts, .git, and duplicate overwrites", () => {
    for (const bad of ["", "   ", "..", ".", "../x.md", "a/b.md", "a\\b.md", ".git", "bad*file", "CON"]) {
      const res = validateRepoEntryCreation({
        rawName: bad,
        kind: "file",
        parentRel: "",
      });
      expect(res.ok).toBe(false);
    }

    const dup = validateRepoEntryCreation({
      rawName: "Bai-1",
      kind: "file",
      parentRel: "Thư mục A",
      existingEntries: [
        { name: "bai-1.md", relPath: "Thư mục A/bai-1.md", isDir: false, isImage: false, size: 10 },
      ],
    });
    expect(dup.ok).toBe(false);
  });

  it("ensures autosave targets renamed path and never recreates a deleted file", async () => {
    vi.useFakeTimers();
    clearAllTabSessions();

    const writtenPaths: string[] = [];
    let tabs = [
      { id: "tab-1", relPath: "Thư mục A/old.md", isDirty: true, autosave: true, hasConflict: false },
    ];
    let activeTabId: string | null = "tab-1";

    saveTabEditorSession("tab-1", EditorState.create({ doc: "hello" }), 120);

    const scheduler = createAutosaveScheduler({
      onSave: async () => {
        const cur = tabs.find((t) => t.id === activeTabId);
        if (cur && cur.isDirty && cur.autosave && !cur.hasConflict) {
          writtenPaths.push(cur.relPath);
        }
      },
    });

    // 1. Rename file while autosave is pending -> autosave writes to NEW path, NOT old path
    scheduler.schedule();
    tabs = tabs.map((t) => (t.id === "tab-1" ? { ...t, relPath: "Thư mục A/new.md" } : t));
    await vi.advanceTimersByTimeAsync(1600);
    expect(writtenPaths).toEqual(["Thư mục A/new.md"]);
    expect(getTabEditorSession("tab-1")).not.toBeNull();

    // 2. Delete file while autosave is pending -> tab is closed & session cleared, autosave does NOT recreate it
    scheduler.schedule();
    tabs = [];
    activeTabId = null;
    clearTabSession("tab-1");
    await vi.advanceTimersByTimeAsync(1600);
    expect(writtenPaths).toEqual(["Thư mục A/new.md"]);
    expect(getTabEditorSession("tab-1")).toBeNull();

    vi.useRealTimers();
  });
});
