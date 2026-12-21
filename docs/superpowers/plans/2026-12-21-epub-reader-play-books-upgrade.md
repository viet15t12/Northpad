# EPUB Reader Play Books-style Upgrade Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Nâng cấp phân hệ đọc EPUB (`src/features/reader/`) sang ngôn ngữ thiết kế Google Play Books — Auto Layout có hysteresis, popover nổi, scrubber có tooltip chương, typography sâu với font bundle, ẩn/hiện highlight, tìm kiếm 2 tông — mà không đụng backend Rust/SQLite.

**Architecture:** Tách logic thuần (settings migration, layout resolution, CSS builder, scrubber chapter lookup) ra các module `.ts` nhỏ có unit test bằng Vitest; các component React mỏng gọi vào đó. `ReaderView.tsx` (1734 dòng) chỉ được sửa phần điều phối; UI mới nằm ở component riêng.

**Tech Stack:** React 19, TypeScript strict, Tailwind v4, Zustand, `foliate-js`, `lucide-react`, Vitest (mới, chỉ dev), `@fontsource/*` (mới).

**Spec:** `docs/superpowers/specs/2026-12-21-epub-reader-play-books-upgrade-design.md` (rev 2). Người thực thi đọc cả spec.

## Global Constraints

- Không sửa `src-tauri/**`, không migration SQLite, không đụng `src/features/pdf/**`, `src/features/markdown/**`.
- `ReaderSettings` lưu JSON qua `api.setSetting("reader_settings", ...)`; JSON cũ phải mở không lỗi.
- Giới hạn: `fontSize` 13..28, `lineHeight` 1.2..2.2, `letterSpacing` 0..12 (×0.01em), hysteresis Auto Layout lên 2 cột ở `>= 1024`, xuống 1 cột ở `< 960` (đo khung đọc).
- Font bundle: EB Garamond + Atkinson Hyperlegible Next, subset `latin`, `latin-ext`, `vietnamese`, weight 400/400italic/700, tổng ≤ ~600 KB. Không dùng Google Sans.
- Bảng màu đúng bảng ở spec §5.2 (Sepia `accentSoft = #E6D3AE`).
- Toàn bộ chuỗi UI bằng tiếng Việt, giữ phong cách nhãn hiện có.
- Mỗi task kết thúc bằng `npm run typecheck && npm test` xanh.
- `npm install` cần mạng — chạy ngoài sandbox, chỉ đúng lệnh install.

## Review Focus

1. **EPUB không có TOC / TOC lồng sâu / href có fragment `#id`** → scrubber và TocPopover không crash, tooltip vẫn hiện vị trí + % (test trong Task 7).
2. **Resize liên tục quanh 960–1024px** → không nhấp nháy, không gọi `applyRendererSettings` mỗi frame (test hysteresis Task 3).
3. **Settings JSON cũ lạ** (`fontFamily: "comic"`, `columns: 2` + `flow: "scrolled"`, chuỗi JSON hỏng) → migration ra giá trị hợp lệ (test Task 1).
4. **Tắt highlight khi đang có kết quả tìm kiếm** → overlay tìm kiếm còn nguyên; đóng tìm kiếm khôi phục highlight trùng CFI (test Task 6 qua helper thuần).
5. **Font bundle không tải trong iframe trên WebKitGTK** → kiểm thử thật trong `npm run tauri dev`, có đường dự phòng `data:` URI (Task 2 bước verify).

---

## File Structure

| File | Trạng thái | Trách nhiệm |
|---|---|---|
| `vitest.config.ts` | Tạo | Cấu hình Vitest (env `node`, alias `@`). |
| `src/features/reader/readerSettings.ts` | Tạo | Types `ReaderSettings`, defaults, `parseReaderSettings`, `syncLegacyLayoutFields`. |
| `src/features/reader/readerSettings.test.ts` | Tạo | Test migration. |
| `src/store/useAppStore.ts` | Sửa | Re-export types từ `readerSettings.ts`; dùng parse/sync mới. |
| `src/features/settings/tabs/ReadingSettingsTab.tsx` | Sửa | Chọn `layoutMode` thay vì `flow`/`columns`; danh sách font mới. |
| `src/features/reader/readerFonts.ts` | Tạo | Import URL woff2, `buildFontFaceCss(family, baseHref)`. |
| `src/features/reader/readerFonts.css` | Tạo | `@font-face` cho document chính (preview). |
| `src/features/reader/readerStyles.ts` | Sửa | Palette mới, `READER_FONTS` mới, `buildReaderCss(settings, fontFaceCss)`. |
| `src/features/reader/readerStyles.test.ts` | Tạo | Test CSS builder. |
| `src/features/reader/readerLayout.ts` | Tạo | `resolveEffectiveLayout`. |
| `src/features/reader/readerLayout.test.ts` | Tạo | Test hysteresis. |
| `src/features/reader/ReaderPopover.tsx` | Tạo | Khung popover nổi dùng chung (role dialog, Esc, trả focus). |
| `src/features/reader/TocPopover.tsx` | Tạo (thay `TocSidebar.tsx`, xoá file cũ) | Tab Mục lục + Dấu trang. |
| `src/features/reader/SearchPopover.tsx` | Tạo (thay `SearchPanel.tsx`, xoá file cũ) | Tìm kiếm nổi. |
| `src/features/reader/annotationSync.ts` (+ `.test.ts`) | Tạo | Helper thuần tính annotation cần thêm/gỡ. |
| `src/features/reader/AppearancePanel.tsx` | Viết lại | Popover hiển thị theo spec §5.5.3. |
| `src/features/reader/HighlightsPanel.tsx` | Sửa | Nút Eye/EyeOff, màu nền theo palette. |
| `src/features/reader/HighlightToolbar.tsx` | Sửa | Restyle + nút "Tìm trong sách". |
| `src/features/reader/scrubberModel.ts` (+ `.test.ts`) | Tạo | `buildChapterMarks`, `findChapterAt`, `formatScrubLabel`. |
| `src/features/reader/ReaderScrubber.tsx` | Tạo | Footer scrubber + tooltip + cụm điều hướng. |
| `src/features/reader/ReaderView.tsx` | Sửa | Điều phối: `activePopover`, layout, spine, chrome hoà nền. |
| `src/features/reader/ShortcutsModal.tsx` | Sửa | Cập nhật mô tả `T` (Mục lục & Dấu trang). |

---

### Task 1: Test infra + ReaderSettings schema & migration

**Files:**
- Create: `vitest.config.ts`, `src/features/reader/readerSettings.ts`, `src/features/reader/readerSettings.test.ts`
- Modify: `package.json` (script `"test": "vitest run"`, devDependency `vitest`), `src/store/useAppStore.ts:24-51,110-122,156-166`, `src/features/settings/tabs/ReadingSettingsTab.tsx`

**Interfaces:**
- Produces (in `readerSettings.ts`, re-exported from `useAppStore.ts` so existing imports keep working):
  - `type ReaderTheme = "light" | "dark" | "sepia"`
  - `type ReaderFlow = "paginated" | "scrolled"`
  - `type ReaderLayoutMode = "auto" | "single" | "double" | "scrolled"`
  - `type ReaderFontFamily = "original" | "serif" | "sans" | "legible" | "mono" | "system"`
  - `type ReaderTextAlign = "left" | "justify"`
  - `interface ReaderSettings` exactly as spec §5.1
  - `const DEFAULT_READER_SETTINGS: ReaderSettings` — `theme "light"`, `layoutMode "auto"`, `flow "paginated"`, `columns 1`, `fontFamily "original"`, `fontSize 18`, `lineHeight 1.65`, `letterSpacing 0`, `margin 28`, `maxWidth 0`, `textAlign "left"`, `showHighlights true`
  - `const READER_LIMITS = { fontSize: [13, 28], lineHeight: [1.2, 2.2], letterSpacing: [0, 12] } as const`
  - `function parseReaderSettings(raw: string | undefined): ReaderSettings`
  - `function syncLegacyLayoutFields(s: ReaderSettings): ReaderSettings` — sets `flow`/`columns` from `layoutMode` (`scrolled→scrolled/1`, `single→paginated/1`, `double→paginated/2`, `auto→paginated/1`).

- [ ] **Step 1: Install Vitest** — `npm install -D vitest` (needs network). Add `"test": "vitest run"` to scripts. Create `vitest.config.ts` with `environment: "node"`, `include: ["src/**/*.test.ts"]`, alias `@` → `./src`.

- [ ] **Step 2: Write failing tests** in `readerSettings.test.ts`:

```ts
describe("parseReaderSettings", () => {
  it("returns defaults with fontFamily original for empty", () => {
    expect(parseReaderSettings(undefined)).toEqual(DEFAULT_READER_SETTINGS);
    expect(parseReaderSettings(undefined).fontFamily).toBe("original");
  });
  it("returns defaults for broken JSON", () => {
    expect(parseReaderSettings("{oops")).toEqual(DEFAULT_READER_SETTINGS);
  });
  it("derives layoutMode from legacy flow/columns", () => {
    expect(parseReaderSettings(JSON.stringify({ flow: "scrolled", columns: 2 })).layoutMode).toBe("scrolled");
    expect(parseReaderSettings(JSON.stringify({ flow: "paginated", columns: 2 })).layoutMode).toBe("double");
    expect(parseReaderSettings(JSON.stringify({ flow: "paginated", columns: 1 })).layoutMode).toBe("auto");
  });
  it("keeps explicit layoutMode", () => {
    expect(parseReaderSettings(JSON.stringify({ layoutMode: "single", columns: 2 })).layoutMode).toBe("single");
  });
  it("keeps legacy valid fontFamily, missing → original, invalid → serif", () => {
    for (const f of ["serif", "sans", "mono", "system"]) {
      expect(parseReaderSettings(JSON.stringify({ fontFamily: f })).fontFamily).toBe(f);
    }
    expect(parseReaderSettings(JSON.stringify({ fontSize: 20 })).fontFamily).toBe("original");
    expect(parseReaderSettings(JSON.stringify({ fontFamily: "comic" })).fontFamily).toBe("serif");
  });
  it("fills letterSpacing 0 and showHighlights true; keeps maxWidth 740→0 upgrade", () => {
    const s = parseReaderSettings(JSON.stringify({ maxWidth: 740 }));
    expect(s.letterSpacing).toBe(0);
    expect(s.showHighlights).toBe(true);
    expect(s.maxWidth).toBe(0);
  });
  it("clamps out-of-range numbers", () => {
    const s = parseReaderSettings(JSON.stringify({ fontSize: 99, letterSpacing: -3, lineHeight: 5 }));
    expect([s.fontSize, s.letterSpacing, s.lineHeight]).toEqual([28, 0, 2.2]);
  });
});
describe("syncLegacyLayoutFields", () => {
  it("maps each layoutMode", () => {
    const base = DEFAULT_READER_SETTINGS;
    expect(syncLegacyLayoutFields({ ...base, layoutMode: "double" })).toMatchObject({ flow: "paginated", columns: 2 });
    expect(syncLegacyLayoutFields({ ...base, layoutMode: "scrolled" })).toMatchObject({ flow: "scrolled", columns: 1 });
  });
});
```

- [ ] **Step 3: Run** `npm test` → FAIL (module missing).
- [ ] **Step 4: Implement** `readerSettings.ts`; in `useAppStore.ts` delete local types/defaults/parse, `export * from "@/features/reader/readerSettings"` types and import functions; `updateReaderSettings` stores `syncLegacyLayoutFields({ ...prev, ...patch })`. In `ReadingSettingsTab.tsx`, replace flow/columns buttons with 4 `layoutMode` buttons (`Tự động`, `1 trang`, `2 trang`, `Cuộn`) and font list with the 6 new ids (labels from spec §5.2).
- [ ] **Step 5: Run** `npm test && npm run typecheck` → PASS.
- [ ] **Step 6: Commit** `feat(reader): layoutMode/letterSpacing/showHighlights settings with migration`.

---

### Task 2: Palette, fonts bundle & CSS builder

**Files:**
- Create: `src/features/reader/readerFonts.ts`, `src/features/reader/readerFonts.css`, `src/features/reader/readerStyles.test.ts`
- Modify: `src/features/reader/readerStyles.ts`, `src/main.tsx` (import `readerFonts.css`), `package.json`

**Interfaces:**
- Consumes: `ReaderSettings`, `ReaderFontFamily` (Task 1).
- Produces:
  - `interface ReaderThemePalette { label; bg; popoverBg; fg; muted; border; accent; accentSoft; link; colorScheme }` (drop `surface`; callers migrate to `popoverBg`).
  - `READER_THEMES: Record<ReaderTheme, ReaderThemePalette>` — values from spec §5.2 table; `link` = `accent`.
  - `READER_FONTS: Record<ReaderFontFamily, { label: string; stack: string; bundled: boolean }>` — `original.stack = ""`.
  - `buildFontFaceCss(family: ReaderFontFamily, baseHref: string): string` in `readerFonts.ts` — returns `@font-face` blocks with absolute URLs (`new URL(assetUrl, baseHref).href`) for `serif`/`legible`, `""` otherwise.
  - `buildReaderCss(settings: ReaderSettings, fontFaceCss?: string): string`.

- [ ] **Step 1: Install fonts** — `npm install @fontsource/eb-garamond @fontsource/atkinson-hyperlegible-next` (network). Then verify: `ls node_modules/@fontsource/atkinson-hyperlegible-next/files | grep vietnamese`. If no `vietnamese` files exist, uninstall it, install `@fontsource/lexend`, use family `"Lexend"` for `legible` with label `"Dễ đọc (Lexend)"`, and note it in the commit message.
- [ ] **Step 2: Write failing tests** `readerStyles.test.ts`:

```ts
const base = { ...DEFAULT_READER_SETTINGS };
it("original font emits no font-family on text selectors", () => {
  const css = buildReaderCss({ ...base, fontFamily: "original" });
  expect(css).not.toMatch(/body[^}]*font-family/);
  expect(css).toMatch(/pre, code[^}]*font-family/);
});
it("serif font applies stack with !important", () => {
  expect(buildReaderCss({ ...base, fontFamily: "serif" })).toContain('"EB Garamond"');
});
it("letterSpacing 0 emits no letter-spacing; 5 emits 0.05em on div/span too, not pre", () => {
  expect(buildReaderCss({ ...base, letterSpacing: 0 })).not.toContain("letter-spacing");
  const css = buildReaderCss({ ...base, letterSpacing: 5 });
  expect(css).toContain("letter-spacing: 0.05em !important");
  expect(css).toMatch(/div[^{]*span[^{]*\{[^}]*letter-spacing/);
});
it("prepends fontFaceCss", () => {
  expect(buildReaderCss(base, "@font-face{x}").startsWith("@font-face{x}")).toBe(true);
});
it("palettes match spec", () => {
  expect(READER_THEMES.dark.bg).toBe("#202124");
  expect(READER_THEMES.sepia.accentSoft).toBe("#E6D3AE");
  expect(READER_THEMES.light.accent).toBe("#1A73E8");
});
it("buildFontFaceCss uses absolute URLs and only for bundled fonts", () => {
  expect(buildFontFaceCss("sans", "http://tauri.localhost/")).toBe("");
  expect(buildFontFaceCss("serif", "http://tauri.localhost/")).toMatch(/url\("http:\/\/tauri\.localhost\/[^"]+\.woff2"\)/);
});
```

(`readerFonts.ts` imports `...woff2?url`; in Vitest node env these resolve to path strings — fine for the regex.)

- [ ] **Step 3: Run** `npm test` → FAIL.
- [ ] **Step 4: Implement.** `readerFonts.ts` imports only the 400/400-italic/700 files of the 3 subsets per family. `readerFonts.css` imports the matching `@fontsource/<pkg>/<subset>-<weight>.css` files (or `@font-face` by hand) for main-document preview. Update all `chromePalette.surface` usages in `src/features/reader/**` to `popoverBg`.
- [ ] **Step 5: Run** `npm test && npm run typecheck` → PASS.
- [ ] **Step 6: Verify size** — `npm run build && du -ch dist/assets/*.woff2 | tail -1` → ≤ ~600K (record actual number in commit message).
- [ ] **Step 7: Commit** `feat(reader): Play Books palette, bundled OFL fonts, letter-spacing CSS`.

(Live wiring of `buildFontFaceCss` into the renderer and the WebKitGTK check happen in Task 3.)

---

### Task 3: Auto Layout, position restore, spine shadow, font injection

**Files:**
- Create: `src/features/reader/readerLayout.ts`, `src/features/reader/readerLayout.test.ts`
- Modify: `src/features/reader/ReaderView.tsx` (`applyRendererSettings` L54-81, settings effect L909-916, ResizeObserver L918-930, reading area L1405-1436)

**Interfaces:**
- Consumes: `ReaderSettings`, `buildReaderCss`, `buildFontFaceCss`.
- Produces:
  - `interface EffectiveLayout { flow: ReaderFlow; columns: 1 | 2 }`
  - `resolveEffectiveLayout(mode: ReaderLayoutMode, containerWidth: number, prevColumns: 1 | 2): EffectiveLayout`
  - `const AUTO_LAYOUT_UP = 1024, AUTO_LAYOUT_DOWN = 960`

- [ ] **Step 1: Failing tests** `readerLayout.test.ts`:

```ts
it("fixed modes ignore width", () => {
  expect(resolveEffectiveLayout("double", 300, 1)).toEqual({ flow: "paginated", columns: 2 });
  expect(resolveEffectiveLayout("single", 3000, 2)).toEqual({ flow: "paginated", columns: 1 });
  expect(resolveEffectiveLayout("scrolled", 3000, 2)).toEqual({ flow: "scrolled", columns: 1 });
});
it("auto hysteresis", () => {
  expect(resolveEffectiveLayout("auto", 1023, 1).columns).toBe(1);
  expect(resolveEffectiveLayout("auto", 1024, 1).columns).toBe(2);
  expect(resolveEffectiveLayout("auto", 990, 2).columns).toBe(2);
  expect(resolveEffectiveLayout("auto", 959, 2).columns).toBe(1);
  expect(resolveEffectiveLayout("auto", 990, 1).columns).toBe(1);
});
```

- [ ] **Step 2: Run** → FAIL. **Step 3: Implement** `readerLayout.ts`. **Step 4: Run** → PASS.
- [ ] **Step 5: Wire into ReaderView.**
  - Wrap `<foliate-view>` in a `readingAreaRef` div; `ResizeObserver` on it, coalesced via `requestAnimationFrame`, computes `resolveEffectiveLayout(settings.layoutMode, width, effectiveRef.current.columns)`; only when `flow`/`columns` changed **or** columns === 2 (to recompute `max-inline-size`) call `applyRendererSettings`.
  - `applyRendererSettings(view, settings, effective, fontFaceCss)` uses `effective` instead of `settings.flow/columns`; passes `buildFontFaceCss(settings.fontFamily, window.location.href)` into `buildReaderCss`.
  - Position restore: when `flow`/`columns` actually change (and when `fontSize`/`layoutMode` change), capture `currentCfi` before applying, then `await view.renderer?.goTo?.(view.resolveCFI(cfi))` — **not** `view.goTo` (it pushes history). Add `resolveCFI(cfi: string): unknown` to `FoliateViewElement` in `foliate.d.ts`.
  - Store `effectiveLayout` in state for rendering the spine: when `flow === "paginated" && columns === 2 && !loading && !loadError`, render `<div aria-hidden className="pointer-events-none absolute inset-y-0 left-1/2 z-10 w-10 -translate-x-1/2" style={{ background: spineGradient(theme) }} />` (gradient values: builder's call, subtle, symmetric).
  - Remove the toolbar 1/2-page toggle button (`Columns2`/`Square`, L1206-1235); layout lives in AppearancePanel.
- [ ] **Step 6: Run** `npm test && npm run typecheck` → PASS.
- [ ] **Step 7: Manual verify** in `npm run tauri dev` with a Vietnamese EPUB: (a) widen/narrow window across 960–1024 → no flicker, 2 cols ≥1024; (b) after a column change `Alt+←` does not step back through the auto-restore; (c) select `Serif (Garamond)` and `Dễ đọc` → text `ẳ, ữ, ợ, ệ, ỹ, Đặng Vũ Quỳnh` renders in the bundled face inside the book (check via WebKit inspector Computed → font). If fonts fail to load in the iframe, switch `buildFontFaceCss` to embed `data:font/woff2;base64,...` (fetch asset → base64 once, cache in module) and re-verify.
- [ ] **Step 8: Commit** `feat(reader): auto layout with hysteresis, spine shadow, in-book font faces`.

---

### Task 4: Popover shell + TocPopover (Mục lục & Dấu trang)

**Files:**
- Create: `src/features/reader/ReaderPopover.tsx`, `src/features/reader/TocPopover.tsx`
- Delete: `src/features/reader/TocSidebar.tsx`
- Modify: `src/features/reader/ReaderView.tsx`

**Interfaces:**
- Produces:
  - `ReaderPopover({ label: string; onClose(): void; returnFocusTo?: HTMLElement | null; palette: ReaderThemePalette; className?: string; children })` — renders `role="dialog" aria-label={label}`, positioned `absolute top-14 right-4 z-30 rounded-2xl border shadow-2xl`, focuses first focusable on mount, on unmount calls `returnFocusTo?.focus()`, `onMouseDown` stops propagation, `transition-opacity duration-150`.
  - `type ReaderPopoverId = "toc" | "search" | "appearance"`
  - `TocPopover({ toc: FoliateTocItem[]; activeHref: string | null; bookmarks: Note[]; currentCfi: string | null; currentChapter: string; initialTab?: "toc" | "bookmarks"; palette; onSelectToc(href): void; onJump(cfi): void; onCreateBookmark(title): Promise<void>; onDeleteBookmark(id): Promise<void>; onClose(); returnFocusTo })`

- [ ] **Step 1: Implement `ReaderPopover`.**
- [ ] **Step 2: Implement `TocPopover`** (`w-84 sm:w-96 max-h-[75vh]`): tabs `Mục lục` / `Dấu trang (n)`; TOC rows indented 14px/level, active row `accentSoft` bg + `accent` text + 6px dot; on open `scrollIntoView({ block: "center" })` the active row; bookmark tab = form + list moved from `HighlightsPanel` bookmark tab (keep that tab in HighlightsPanel too — spec keeps 3 tabs). Empty TOC text: `Sách này không có mục lục.`
- [ ] **Step 3: ReaderView coordination** — replace `showToc`/`showSearch`/`showAppearance` with `const [activePopover, setActivePopover] = useState<ReaderPopoverId | null>(null)` and a `togglePopover(id)` helper; keep refs to the three toolbar buttons for `returnFocusTo`. Update key handler: `T` → toggle `"toc"`, `/` & `Ctrl+F` → `"search"`, `Esc` → close popover first (then focus mode). Clicking the reading area closes the active popover (existing `onMouseDown` on root + book doc `mousedown`). Context menu items "Mục lục"/"Tìm kiếm"/"Cài đặt hiển thị" use `togglePopover`. Reorder toolbar per spec §5.4.
- [ ] **Step 4: Run** `npm run typecheck` → PASS. **Manual:** open/close TOC while reading → page CFI unchanged, no reflow; Esc returns focus to the List button.
- [ ] **Step 5: Commit** `feat(reader): floating TOC & bookmarks popover with single-popover coordination`.

---

### Task 5: AppearancePanel rewrite

**Files:** Modify `src/features/reader/AppearancePanel.tsx`, `src/features/reader/ReaderView.tsx`

**Interfaces:**
- Consumes: `ReaderPopover`, `READER_THEMES`, `READER_FONTS`, `READER_LIMITS`.
- Produces: `AppearancePanel({ settings; palette; onChange(patch: Partial<ReaderSettings>): void; onClose(); returnFocusTo })`.

- [ ] **Step 1: Implement** inside `ReaderPopover` (`w-84 max-h-[80vh]`, sticky header `Tùy chọn hiển thị`, scroll body), sections in spec §5.5.3 order. Font options render label with `style={{ fontFamily: stack || "inherit" }}`. Steppers: shared local `Stepper({ label, valueText, onDec, onInc, decDisabled, incDisabled })` with `role="group" aria-label`, value `aria-live="polite"`, step sizes fontSize 1, lineHeight 0.05, letterSpacing 1; letter-spacing shows integer. Layout cards: `Tự động`/`2 trang`/`1 trang`/`Cuộn` → `onChange({ layoutMode })`. Keep width presets + stepper from current file.
- [ ] **Step 2: Run** `npm run typecheck` → PASS. **Manual:** each control updates book live; bounds disable buttons.
- [ ] **Step 3: Commit** `feat(reader): Play Books-style display options popover`.

---

### Task 6: Search popover, two-tone matches, highlight visibility toggle, toolbar "Tìm trong sách"

**Files:**
- Create: `src/features/reader/SearchPopover.tsx`, `src/features/reader/annotationSync.ts`, `src/features/reader/annotationSync.test.ts`
- Delete: `src/features/reader/SearchPanel.tsx`
- Modify: `src/features/reader/ReaderView.tsx` (`runSearch` L392-444, `clearSearch` L446-458, `syncAllAnnotations` L346-355, `handleDrawAnnotation` L668-681, `handleCreateOverlay`), `HighlightsPanel.tsx`, `HighlightToolbar.tsx`

**Interfaces:**
- Produces:
  - `const SEARCH_ACTIVE_COLOR = "__search_active__"`, `SEARCH_ALL_RGBA = "rgba(251, 146, 60, 0.35)"`, `SEARCH_ACTIVE_RGBA = "rgba(249, 115, 22, 0.65)"` (in `annotationSync.ts`)
  - `userAnnotations(highlights: Highlight[], visible: boolean): FoliateAnnotation[]` — `[]` when hidden.
  - `annotationsToRestoreAfterSearch(highlights: Highlight[], visible: boolean, searchCfis: string[]): FoliateAnnotation[]` — user highlights whose `cfiRange` is in `searchCfis` (to re-add after `clearSearch`), `[]` when hidden.
  - `SearchPopover` — same props as old `SearchPanel` plus `palette`, `returnFocusTo`, `autoRunToken?: number` (when changes and `query` non-empty, submit immediately).
  - `HighlightsPanel` new props: `highlightsVisible: boolean; onToggleHighlightsVisible(): void`.
  - `HighlightToolbar` new prop: `onSearchInBook?: (quote: string) => void`.

- [ ] **Step 1: Failing tests** `annotationSync.test.ts`:

```ts
const h = (id: string, cfi: string) => ({ id, cfiRange: cfi, color: "yellow", style: "highlight" }) as Highlight;
it("hidden → no user annotations", () => {
  expect(userAnnotations([h("1", "a")], false)).toEqual([]);
});
it("visible → one per highlight with id/color/style", () => {
  expect(userAnnotations([h("1", "a")], true)).toEqual([{ value: "a", color: "yellow", style: "highlight", id: "1" }]);
});
it("restores only highlights overlapped by search cfis, and only when visible", () => {
  const hs = [h("1", "a"), h("2", "b")];
  expect(annotationsToRestoreAfterSearch(hs, true, ["b", "z"]).map((x) => x.value)).toEqual(["b"]);
  expect(annotationsToRestoreAfterSearch(hs, false, ["b"])).toEqual([]);
});
```

- [ ] **Step 2: Run** → FAIL. **Step 3: Implement** `annotationSync.ts`. **Step 4: Run** → PASS.
- [ ] **Step 5: Wire.**
  - `syncAllAnnotations` iterates `userAnnotations(bookHighlightsRef.current, settingsRef.current.showHighlights)`; `handleCreateOverlay` same. Toggling `showHighlights`: when turning off, `deleteAnnotation({ value })` for each `bookHighlights` cfi only; when on, `syncAllAnnotations`. Creating a highlight while hidden still saves to store but skips `addAnnotation`.
  - Search: `drawOptions: { color: SEARCH_ALL_RGBA }`; on selecting a match: delete previous active (`{ value: prevActiveCfi }`), `addAnnotation({ value: cfi, color: SEARCH_ACTIVE_COLOR, style: "highlight" })`. Note: deleting the previous active annotation removes that CFI's base search mark too — re-add it with `addAnnotation({ value: prevCfi, color: "__search_all__" })` and draw `__search_all__` with `SEARCH_ALL_RGBA`. `handleDrawAnnotation` maps the two sentinel colors before the color-label lookup. `clearSearch` → `view.clearSearch()`, delete active, then re-add `annotationsToRestoreAfterSearch(...)` using collected match cfis.
  - `SearchPopover` (`w-88 sm:w-96 max-h-[75vh]`): header count `N kết quả trong sách`, input with `accent` bottom border on focus, `Aa` / `Nguyên từ`, ↑/↓ stepping, grouped results with `<mark>` pill in `accentSoft`.
  - `HighlightsPanel` header: Eye/EyeOff button (`title` `Ẩn highlight trên trang` / `Hiện highlight trên trang`, `aria-pressed`) before Export; background `palette.popoverBg`.
  - `HighlightToolbar`: restyle `rounded-xl shadow-2xl`; add `Search` button `title="Tìm trong sách"` → `onSearchInBook(quote)`; ReaderView handler: close popover, `setSearchQuery(quote)`, open `"search"`, bump `autoRunToken`.
- [ ] **Step 6: Run** `npm test && npm run typecheck` → PASS. **Manual:** acceptance items for search, eye toggle, "Tìm trong sách" (spec §6).
- [ ] **Step 7: Commit** `feat(reader): search popover with two-tone matches, highlight visibility toggle`.

---

### Task 7: Smart scrubber

**Files:**
- Create: `src/features/reader/scrubberModel.ts`, `src/features/reader/scrubberModel.test.ts`, `src/features/reader/ReaderScrubber.tsx`
- Modify: `src/features/reader/ReaderView.tsx` (footer L1531-1627, `loadBook`), `src/features/reader/foliate.d.ts` (add `getSectionFractions(): number[]`, `getTOCItemOf(target: number): Promise<FoliateTocItem | null>`)

**Interfaces:**
- Produces:
  - `interface ChapterMark { start: number; label: string }`
  - `buildChapterMarks(sectionFractions: number[], labels: (string | null | undefined)[]): ChapterMark[]` — one mark per section with a non-empty label, deduplicating consecutive identical labels, sorted by `start`.
  - `findChapterAt(marks: ChapterMark[], fraction: number): string | null` — last mark with `start <= fraction`.
  - `formatScrubLabel(chapter: string | null, fraction: number, totalLoc: number | null): string` — `"Chương 3 · 141 / 589 (24%)"`; without chapter `"142 / 589 (24%)"`; without total `"Chương 3 · 24%"`; estLoc = `Math.max(1, Math.round(fraction * total))`.
  - `ReaderScrubber({ fraction; locationInfo: { current: number; total: number } | null; marks: ChapterMark[]; palette; remainingText: string | null; onSeek(f: number): void; onPrev(); onNext() })`

- [ ] **Step 1: Failing tests:**

```ts
it("empty TOC → no marks, findChapterAt null", () => {
  expect(buildChapterMarks([0, 0.5], [null, ""])).toEqual([]);
  expect(findChapterAt([], 0.3)).toBeNull();
});
it("dedupes consecutive labels and finds chapter", () => {
  const m = buildChapterMarks([0, 0.2, 0.4, 0.7], ["A", "A", "B", "C"]);
  expect(m).toEqual([{ start: 0, label: "A" }, { start: 0.4, label: "B" }, { start: 0.7, label: "C" }]);
  expect(findChapterAt(m, 0.39)).toBe("A");
  expect(findChapterAt(m, 0.7)).toBe("C");
});
it("formats labels", () => {
  expect(formatScrubLabel("Chương 3", 0.24, 589)).toBe("Chương 3 · 141 / 589 (24%)");
  expect(formatScrubLabel(null, 0.24, 589)).toBe("141 / 589 (24%)");
  expect(formatScrubLabel("Chương 3", 0.24, null)).toBe("Chương 3 · 24%");
  expect(formatScrubLabel(null, 0, 589)).toBe("1 / 589 (0%)");
});
```

- [ ] **Step 2: Run** → FAIL. **Step 3: Implement** model. **Step 4: Run** → PASS.
- [ ] **Step 5: Component + wiring.** After `view.init` in `loadBook`: `const fr = view.getSectionFractions(); const labels = await Promise.all(fr.map((_, i) => view.getTOCItemOf(i).then(t => t?.label?.trim()).catch(() => null)))`; `setChapterMarks(buildChapterMarks(fr, labels))`, wrapped in try/catch → `[]`. `ReaderScrubber`: native `<input type="range">` (keep commit-on-release logic from current footer), `aria-valuetext={formatScrubLabel(...)}`; `onPointerMove` over track computes hover fraction/x; tooltip dark pill with caret, clamped to track bounds, shown while hovering or dragging; right cluster `<` `current / total` `>` plus `%` and remaining time at `md:`. Footer background `palette.bg`, no top border.
- [ ] **Step 6: Run** `npm test && npm run typecheck` → PASS. **Manual:** EPUB without TOC → tooltip shows `vị trí (%)` only.
- [ ] **Step 7: Commit** `feat(reader): scrubber with chapter preview tooltip`.

---

### Task 8: Chrome blend, shortcuts copy, final verification

**Files:** Modify `src/features/reader/ReaderView.tsx` (header L1055-1270, focus-mode button, toast), `src/features/reader/ShortcutsModal.tsx`

- [ ] **Step 1: Header** `h-13`, background `bookPalette.bg`, text `bookPalette.fg`, no bottom border; when `effectiveLayout.flow === "scrolled"` add `box-shadow: 0 1px 3px rgba(0,0,0,.08)`. All chrome (toasts, ctx menu, popovers, panel) now uses `bookPalette` instead of `chromePalette` so bars blend with the page; remove `chromePalette`/`systemDark` if unused. Toolbar buttons get `aria-label` + `aria-expanded` (popovers) / `aria-pressed` (panel, bookmark).
- [ ] **Step 2: ShortcutsModal** — `T`: `Mở / đóng Mục lục & Dấu trang`; others unchanged.
- [ ] **Step 3: Run** `npm test && npm run typecheck && npm run build` → all PASS.
- [ ] **Step 4: Manual acceptance** — walk every box in spec §6 in `npm run tauri dev` (Light, Sepia, Dark; one EPUB with TOC, one without; Vietnamese text). Record any deviation in the PR description, including the actual font bundle size and the `sans` release note line.
- [ ] **Step 5: Commit** `feat(reader): blend reader chrome with page, a11y labels, shortcuts copy`.
