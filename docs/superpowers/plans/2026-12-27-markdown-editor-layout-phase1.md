# Markdown Editor Layout & Experience (Phase 1) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Implement Phase 1 Markdown workspace layout upgrades — Word Wrap (`Alt+Z`), Line Numbers toggle (preserving fold gutter), exact `soạn:xem` Split Ratio presets with persisted ratio & visual divider handle, non-remounting Focus Mode with unsaved-dot floating bar, and a single-row `EditorToolbar` with scrollable left actions and external `⋯` overflow & view-mode dropdowns.

**Architecture:** Reconfigure CodeMirror 6 live via `Compartment` (`wordWrapCompartment`, `lineNumbersCompartment`) synced with `useMarkdownStore.settings` (`editor.wordWrap`, `editor.lineNumbers`, `editor.splitRatio`). Extract pure layout/shortcut helpers into `editorLayoutConfig.ts` for deterministic unit testing, extend `markdownActions.ts` for `h4`–`h6`/`sup`/`sub`/`kbd`, and hide chrome conditionally in `MarkdownWorkspace.tsx` while keeping `<CodeMirrorEditor>` at an invariant React tree position so Focus Mode never remounts the editor or clears undo history.

**Tech Stack:** React 19, TypeScript 5.8, CodeMirror 6 (`@codemirror/state`, `@codemirror/view`, `@codemirror/commands`), Tailwind CSS v4 (app theme tokens), Zustand (`useMarkdownStore`), `unified`/`rehype-sanitize`, Vitest 5.

**Spec:** `docs/superpowers/specs/2026-12-27-markdown-editor-layout-phase1-design.md`

## Global Constraints

- Keep CodeMirror 6, the `unified`/`remark`/`rehype` pipeline, and existing app theme tokens (`bg-background`, `bg-card`, `bg-muted`, `border`, `text-foreground`, `text-muted-foreground`, `bg-primary`, `bg-secondary`, `bg-popover`).
- Persist new preferences through `useMarkdownStore.setSetting(key, value)`: `"editor.wordWrap"`, `"editor.lineNumbers"`, `"editor.splitRatio"`.
- `Alt+Z` global listener must check `event.defaultPrevented` and match `event.code === "KeyZ"` (not `event.key`); `Esc` must also check `event.defaultPrevented`.
- Do NOT bind `F11` to Focus Mode (only `Ctrl+Shift+Enter` to toggle and `Esc` to exit).
- `EditorToolbar` left group must have `min-w-0 flex-1 overflow-x-auto`; the `⋯` overflow button and right-side cluster must sit outside the scrollable region so popovers are never clipped.
- Turning off Line Numbers must keep `foldGutter` active.
- Toggling Focus Mode must ONLY hide chrome and MUST NOT remount `CodeMirrorEditor` (undo stack, cursor, selection, fold state preserved).
- Split ratio presets follow `soạn:xem` (`editorPart : previewPart`) with exact percentage values `(editorPart / (editorPart + previewPart)) * 100`.

## Review Focus

- **Double-toggle on `Alt+Z`:** When focus is inside CodeMirror, CodeMirror's keymap handles `Alt-z` and calls `preventDefault()`, and the window listener must see `defaultPrevented === true` and skip so Word Wrap toggles once, not twice (pinned in Task 1 & Task 3).
- **`Esc` while Search/Modal/Popover is open in Focus Mode:** Pressing `Esc` inside Focus Mode when a popup/modal/search bar is open must close that overlay first (via `defaultPrevented` or modal guard) rather than exiting Focus Mode (pinned in Task 1 & Task 5).
- **ColorPicker / TableGridPicker clipping inside `overflow-x-auto`:** Popovers triggered from buttons inside the scrollable left toolbar group must render outside the `overflow-x-auto` container (or use anchored positioning outside it) so they are not clipped (pinned in Task 4).
- **Invalid/corrupted `editor.splitRatio` in SQLite settings:** Non-numeric or out-of-range values (e.g. `""`, `"NaN"`, `"5"`, `"99"`) must safely fall back/clamp to `[15, 85]` with default `50` (pinned in Task 1).
- **Focus Mode tab switch or dirty state:** Switching to an image tab or closing the last tab while in Focus Mode must not trap the user without navigation; dirty indicator dot on the floating bar must reflect `activeTab.isDirty` and allow quick save (pinned in Task 5).

---

### Task 1: Layout Config & Keyboard Shortcut Helpers

**Files:**
- Create: `src/features/markdown/editor/editorLayoutConfig.ts`
- Test: `src/features/markdown/editor/editorLayoutConfig.test.ts`

**Interfaces:**
- Produces:
  - `SplitRatioPreset = { label: string; editorPart: number; previewPart: number; percent: number }`
  - `SPLIT_RATIO_PRESETS: readonly SplitRatioPreset[]`
  - `DEFAULT_SPLIT_RATIO = 50`
  - `clampSplitRatio(value: number): number`
  - `parseSplitRatioSetting(raw: string | undefined, fallback?: number): number`
  - `findNearestSplitPreset(ratio: number): string`
  - `parseBooleanSetting(raw: string | undefined, defaultValue: boolean): boolean`
  - `isWordWrapShortcut(e: Pick<KeyboardEvent, "defaultPrevented" | "altKey" | "ctrlKey" | "metaKey" | "shiftKey" | "code">): boolean`
  - `shouldExitFocusModeOnEscape(e: Pick<KeyboardEvent, "defaultPrevented" | "key">, opts: { focusMode: boolean; hasOpenOverlay: boolean }): boolean`

- [ ] **Step 1: Write the failing test in `src/features/markdown/editor/editorLayoutConfig.test.ts`**

```ts
import { describe, expect, it } from "vitest";
import {
  SPLIT_RATIO_PRESETS,
  clampSplitRatio,
  findNearestSplitPreset,
  isWordWrapShortcut,
  parseBooleanSetting,
  parseSplitRatioSetting,
  shouldExitFocusModeOnEscape,
} from "./editorLayoutConfig";

describe("editorLayoutConfig", () => {
  it("defines exact editor:preview split ratio presets from 1:5 to 5:1", () => {
    expect(SPLIT_RATIO_PRESETS.map((p) => p.label)).toEqual([
      "1:5", "1:4", "1:3", "1:2", "1:1", "2:1", "3:1", "4:1", "5:1",
    ]);
    expect(SPLIT_RATIO_PRESETS[0].percent).toBeCloseTo(100 / 6, 6);
    expect(SPLIT_RATIO_PRESETS[3].percent).toBeCloseTo(100 / 3, 6);
    expect(SPLIT_RATIO_PRESETS[4].percent).toBe(50);
    expect(SPLIT_RATIO_PRESETS[5].percent).toBeCloseTo(200 / 3, 6);
    expect(SPLIT_RATIO_PRESETS[8].percent).toBeCloseTo(500 / 6, 6);
  });

  it("clamps and parses split ratio settings safely", () => {
    expect(clampSplitRatio(10)).toBe(15);
    expect(clampSplitRatio(95)).toBe(85);
    expect(clampSplitRatio(50)).toBe(50);
    expect(parseSplitRatioSetting(undefined)).toBe(50);
    expect(parseSplitRatioSetting("not-a-number")).toBe(50);
    expect(parseSplitRatioSetting("33.3333")).toBeCloseTo(33.3333, 4);
    expect(parseSplitRatioSetting("5")).toBe(15);
  });

  it("formats nearest preset label or rounded percentage", () => {
    expect(findNearestSplitPreset(50)).toBe("1:1");
    expect(findNearestSplitPreset(100 / 3)).toBe("1:2");
    expect(findNearestSplitPreset(58)).toBe("58%");
  });

  it("parses boolean settings with default fallback", () => {
    expect(parseBooleanSetting(undefined, true)).toBe(true);
    expect(parseBooleanSetting("false", true)).toBe(false);
    expect(parseBooleanSetting("true", false)).toBe(true);
  });

  it("matches Alt+Z via event.code and ignores defaultPrevented events (no double-toggle)", () => {
    expect(
      isWordWrapShortcut({
        defaultPrevented: false,
        altKey: true,
        ctrlKey: false,
        metaKey: false,
        shiftKey: false,
        code: "KeyZ",
      }),
    ).toBe(true);

    expect(
      isWordWrapShortcut({
        defaultPrevented: true,
        altKey: true,
        ctrlKey: false,
        metaKey: false,
        shiftKey: false,
        code: "KeyZ",
      }),
    ).toBe(false);
  });

  it("checks defaultPrevented and open overlays before exiting Focus Mode on Escape", () => {
    expect(
      shouldExitFocusModeOnEscape(
        { defaultPrevented: false, key: "Escape" },
        { focusMode: true, hasOpenOverlay: false },
      ),
    ).toBe(true);

    expect(
      shouldExitFocusModeOnEscape(
        { defaultPrevented: true, key: "Escape" },
        { focusMode: true, hasOpenOverlay: false },
      ),
    ).toBe(false);

    expect(
      shouldExitFocusModeOnEscape(
        { defaultPrevented: false, key: "Escape" },
        { focusMode: true, hasOpenOverlay: true },
      ),
    ).toBe(false);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/features/markdown/editor/editorLayoutConfig.test.ts`
Expected: FAIL because `editorLayoutConfig.ts` does not exist.

- [ ] **Step 3: Implement `src/features/markdown/editor/editorLayoutConfig.ts`**

Implement all exported constants and pure functions matching the Interfaces block above. `SPLIT_RATIO_PRESETS` computes exact `(editorPart / (editorPart + previewPart)) * 100`. `findNearestSplitPreset` returns the matching preset label when `Math.abs(preset.percent - ratio) <= 1.5`, otherwise `${Math.round(ratio)}%`.

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run src/features/markdown/editor/editorLayoutConfig.test.ts`
Expected: PASS (6 tests).

---

### Task 2: Extended Markdown Actions (`h4`–`h6`, `sup`, `sub`, `kbd`) & Preview Verification

**Files:**
- Modify: `src/features/markdown/editor/markdownActions.ts`
- Modify: `src/features/markdown/preview/markdownPreview.css`
- Test: `src/features/markdown/editor/markdownActions.test.ts`

**Interfaces:**
- Produces:
  - Extended `MarkdownInlineAction` union adding `"h4" | "h5" | "h6" | "superscript" | "subscript" | "kbd"`.
  - `setHeadingLevel(view: EditorView, level: 1 | 2 | 3 | 4 | 5 | 6): boolean`
  - `runMarkdownAction(view: EditorView, action: MarkdownInlineAction): boolean`

- [ ] **Step 1: Write the failing test in `src/features/markdown/editor/markdownActions.test.ts`**

Test `runMarkdownAction` using a real CodeMirror `EditorState` + lightweight view harness (`state`, `dispatch`, `focus`) for:
- `h4`, `h5`, `h6` prefixing and toggling headings
- `superscript` wrapping selection with `<sup>...</sup>` and toggling off when already wrapped
- `subscript` wrapping selection with `<sub>...</sub>`
- `kbd` wrapping selection with `<kbd>...</kbd>`
- `renderMarkdown("H<sub>2</sub>O, x<sup>2</sup>, <kbd>Alt+Z</kbd>")` asserting the sanitized HTML output preserves `<sub>2</sub>`, `<sup>2</sup>`, and `<kbd>Alt+Z</kbd>`.

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/features/markdown/editor/markdownActions.test.ts`
Expected: FAIL because `"h4"`, `"superscript"`, `"subscript"`, `"kbd"` are not handled in `runMarkdownAction`.

- [ ] **Step 3: Update `src/features/markdown/editor/markdownActions.ts` and `src/features/markdown/preview/markdownPreview.css`**

- Extend `MarkdownInlineAction` and `setHeadingLevel` to accept levels `1 | 2 | 3 | 4 | 5 | 6`.
- Add cases in `runMarkdownAction`: `"h4"`, `"h5"`, `"h6"`, `"superscript"` (`wrapWithMarkers(view, "<sup>", "</sup>", "chỉ số trên")`), `"subscript"` (`wrapWithMarkers(view, "<sub>", "</sub>", "chỉ số dưới")`), `"kbd"` (`wrapWithMarkers(view, "<kbd>", "</kbd>", "Ctrl")`).
- Add `.md-preview-body kbd` styling in `markdownPreview.css` using app theme tokens (`border`, `bg-muted`, `text-foreground`, `font-mono`).

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run src/features/markdown/editor/markdownActions.test.ts`
Expected: PASS.

---

### Task 3: CodeMirror 6 Dynamic Compartments (`wordWrap`, `lineNumbers`) & `Alt+Z` Single-Toggle

**Files:**
- Modify: `src/features/markdown/editor/CodeMirrorEditor.tsx`
- Test: `src/features/markdown/editor/editorCompartments.test.ts`

**Interfaces:**
- Consumes: `parseBooleanSetting` from `./editorLayoutConfig`
- Produces:
  - New optional prop on `CodeMirrorEditorProps`: `onToggleWordWrap?: () => void`
  - Exported pure extension helpers `createWordWrapExtension(enabled: boolean): Extension` and `createLineNumbersExtension(enabled: boolean): Extension` (for clean unit testing with `EditorState` + `Compartment` + `history()`).

- [ ] **Step 1: Write the failing test in `src/features/markdown/editor/editorCompartments.test.ts`**

Using real `@codemirror/state` (`EditorState`, `Compartment`), `@codemirror/commands` (`history`, `undo`), and `createMarkdownFoldExtension()`:
- Reconfiguring `wordWrapCompartment` and `lineNumbersCompartment` on an existing `EditorState` preserves `undo` history (`undoDepth(state) > 0` and applying `undo` reverts the previous edit).
- When `lineNumbersCompartment` is reconfigured to `createLineNumbersExtension(false)`, `createMarkdownFoldExtension()` remains active (foldable ranges on headings/frontmatter are still reported by `foldable()`).
- Simulated `Alt+Z` flow: when CodeMirror keymap handles `Alt-z` and calls `event.preventDefault()`, passing that same event to `isWordWrapShortcut` returns `false`, so the toggle callback fires **exactly once**.

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/features/markdown/editor/editorCompartments.test.ts`
Expected: FAIL because `createWordWrapExtension` / `createLineNumbersExtension` are not exported yet.

- [ ] **Step 3: Update `src/features/markdown/editor/CodeMirrorEditor.tsx`**

- Add `wordWrapCompartment = new Compartment()` and `lineNumbersCompartment = new Compartment()`.
- Export `createWordWrapExtension(enabled: boolean)` and `createLineNumbersExtension(enabled: boolean)`.
- Replace hardcoded `lineNumbers()` and `EditorView.lineWrapping` in `EditorState.create` with those compartments initialized from `useMarkdownStore.getState().settings`.
- Add `useEffect` hooks watching `settings["editor.wordWrap"]` and `settings["editor.lineNumbers"]` to dispatch `reconfigure(...)` on `viewRef.current`.
- Add `{ key: "Alt-z", run: () => { callbacksRef.current.onToggleWordWrap?.(); return true; } }` to `keymap.of([...])`.

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run src/features/markdown/editor/editorCompartments.test.ts`
Expected: PASS.

---

### Task 4: Single-Row `EditorToolbar` with Scrollable Left Group, `⋯` Overflow Popover, View Mode + Split Ratio Dropdown & Focus Button

**Files:**
- Modify: `src/features/markdown/editor/EditorToolbar.tsx`

**Interfaces:**
- Consumes: `SPLIT_RATIO_PRESETS`, `findNearestSplitPreset` from `./editorLayoutConfig`; extended `MarkdownInlineAction` from `./markdownActions`
- Produces:
  - Updated `EditorToolbarProps` adding:
    - `splitRatio: number`
    - `wordWrap: boolean`
    - `showLineNumbers: boolean`
    - `focusMode: boolean`
    - `onSelectSplitRatio: (ratio: number) => void`
    - `onToggleWordWrap: () => void`
    - `onToggleLineNumbers: () => void`
    - `onToggleFocusMode: () => void`

- [ ] **Step 1: Refactor `src/features/markdown/editor/EditorToolbar.tsx`**

- Change root bar to `relative flex h-9 shrink-0 flex-nowrap items-center gap-1 border-b bg-card/40 px-2`.
- Left formatting group: `<div className="flex min-w-0 flex-1 items-center gap-0.5 overflow-x-auto">` containing primary buttons (Save, Search, H1–H3, Bold, Italic, Strikethrough, Inline Code, Text Color, Highlight, Bullet/Numbered/Task lists, Link, Code Block, Table Picker, Math, Snippets).
- Render `ColorPicker` and `TableGridPicker` popovers outside the `overflow-x-auto` container (anchored via button `getBoundingClientRect()` relative to `toolbarRef` or fixed coordinates) so they are never clipped when scrolled.
- Outside the scrollable region (`shrink-0`):
  - **`⋯` Overflow Popover button** (`MoreHorizontal`): opens popover with two sections:
    - *Định dạng mở rộng*: `H4`, `H5`, `H6`, `Trích dẫn`, `Đường kẻ ngang`, `Chỉ số trên (sup)`, `Chỉ số dưới (sub)`, `Phím (kbd)`.
    - *Hiển thị*: `Ngắt dòng (Alt+Z)` (with active check), `Hiện số dòng` (with active check).
  - **Right cluster** (`shrink-0 flex items-center gap-1`):
    - Sync Scroll toggle (only when `tab.viewMode === "split"`).
    - **View Mode & Split Ratio dropdown**: label shows current mode + nearest preset when in split (e.g. `Song song · 1:1`), popover has 3 view mode buttons (`Chỉ soạn thảo`, `Song song`, `Xem trước`) + 3×3 grid of `SPLIT_RATIO_PRESETS` (`soạn:xem` header hint).
    - Browser Preview toggle (existing).
    - **Focus Mode toggle** (`Maximize2` / `Minimize2`, tooltip `Chế độ tập trung (Ctrl+Shift+Enter)`).
- Ensure pressing `Escape` inside an open toolbar popover calls `e.preventDefault()` and closes the popover cleanly.

- [ ] **Step 2: Run typecheck**

Run: `npm run typecheck`
Expected: Will flag missing new props in `MarkdownWorkspace.tsx` (resolved in Task 5).

---

### Task 5: `MarkdownWorkspace` Integration (Persisted Split Ratio, Divider Handle, Non-Remounting Focus Mode, Shortcuts & Command Palette)

**Files:**
- Modify: `src/features/markdown/MarkdownWorkspace.tsx`
- Test: `src/features/markdown/editor/focusMode.test.tsx` (or pure state/tree-invariance test)

**Interfaces:**
- Consumes: `editorLayoutConfig.ts`, updated `CodeMirrorEditorProps`, updated `EditorToolbarProps`

- [ ] **Step 1: Wire `MarkdownWorkspace.tsx`**

- Read `wordWrap`, `showLineNumbers`, and initial `splitRatio` from `settings` via `parseBooleanSetting` and `parseSplitRatioSetting`. Sync `splitRatio` state when `settings["editor.splitRatio"]` loads on bootstrap.
- Add `toggleWordWrap`, `toggleLineNumbers`, `handleSelectSplitRatio(ratio)` (switches to `"split"` if needed, updates `splitRatio`, persists `"editor.splitRatio"`).
- Upgrade `startSplitResize` divider to `group relative flex w-1.5 shrink-0 cursor-col-resize items-center justify-center bg-border/60 transition-colors hover:bg-primary/25` with inner handle `h-8 w-0.5 rounded-full bg-muted-foreground/40 group-hover:bg-primary`, and persist `editor.splitRatio` on `mouseup`.
- Add `focusMode` state (`useState(false)`), and auto-exit `focusMode` if `!activeTab || activeTab.isImage`.
- **Non-remounting Focus Mode**: keep the main editor/preview container and `<CodeMirrorEditor>` at the exact same JSX branch/position; conditionally hide only chrome (`!focusMode && ...` for Sidebar, TabBar row, EditorToolbar/TableToolbar/PropertiesBar, Outline/Backlinks aside, StatusBar footer).
- When `focusMode && activeTab && !activeTab.isImage`: render a compact floating bar at top-right (`absolute right-3 top-3 z-30 flex items-center gap-1 rounded-lg border bg-popover/90 px-2 py-1 shadow-md backdrop-blur-sm opacity-60 transition-opacity hover:opacity-100`) containing:
  - Amber unsaved dot (`h-2 w-2 rounded-full bg-amber-500`) when `activeTab.isDirty` (clickable to save immediately, tooltip `Chưa lưu (Ctrl+S)`).
  - Quick view-mode buttons (`Soạn` / `Song song` / `Xem trước`).
  - `Thoát (Esc)` button.
- Global keyboard listener updates:
  - `Ctrl+Shift+Enter`: toggle `focusMode` (when `activeTab && !activeTab.isImage`). Do NOT bind `F11`.
  - `Alt+Z`: check `isWordWrapShortcut(e)` (which checks `!e.defaultPrevented` and `e.code === "KeyZ"`) → `e.preventDefault(); toggleWordWrap()`.
  - `Esc`: check `shouldExitFocusModeOnEscape(e, { focusMode, hasOpenOverlay })` where `hasOpenOverlay` checks modals/popups AND `Boolean(document.querySelector(".cm-panel.cm-search"))` → `e.preventDefault(); setFocusMode(false)`.
- Add 3 commands to `CommandPaletteModal`: Word Wrap (`Alt+Z`), Line Numbers, Focus Mode (`Ctrl+Shift+Enter`).

- [ ] **Step 2: Write test verifying Focus Mode keeps editor mounted & preserves undo**

Add a test in `src/features/markdown/editor/editorCompartments.test.ts` (or `focusMode.test.ts`) verifying:
- Entering and exiting Focus Mode with the same editor instance preserves CodeMirror `EditorState` and `undo` history (`undoDepth > 0` before and after toggle, and `undo` reverts the edit made before entering Focus Mode).

- [ ] **Step 3: Run full test suite & typecheck**

Run: `npm test && npm run typecheck`
Expected: All Vitest tests pass and `tsc --noEmit` exits with code 0.
