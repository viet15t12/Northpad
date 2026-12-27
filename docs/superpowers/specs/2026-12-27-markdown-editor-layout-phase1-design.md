# Design: Nâng cấp Layout & Trải nghiệm Soạn thảo Markdown — Đợt 1

**Ngày:** 2026-12-27  
**Phạm vi:** Đợt 1 trong lộ trình 3 đợt tích hợp tính năng/layout từ `markdownviewer.org/vi` vào phân hệ Markdown của Northpad (giữ nguyên lõi CodeMirror 6, pipeline `unified`/`remark`/`rehype`, và hệ thống theme token của app).

---

## 1. Mục tiêu & Lý do

Phân hệ Markdown hiện tại đã có lõi soạn thảo và PKM mạnh (CodeMirror 6, KaTeX, Mermaid, Git, Wikilinks, Outline, Backlinks, Snippets), nhưng trải nghiệm bố cục khi soạn thảo dài còn một số điểm vướng:
- Thanh công cụ (`EditorToolbar`) hiện dùng `flex-wrap` với >20 nút nên khi cửa sổ hẹp bị gãy thành 2 dòng, chiếm chiều cao khung soạn.
- `Word Wrap` và `Line Numbers` đang bật cứng trong `CodeMirrorEditor`, không thể tắt/bật khi cần xem bảng rộng hoặc muốn không gian tối giản.
- Chia đôi khung soạn/xem chỉ kéo tay, không có preset tỉ lệ nhanh và không nhớ tỉ lệ giữa các phiên.
- Chưa có chế độ tập trung (Focus Mode) để tạm ẩn toàn bộ chrome (TabBar, Sidebar, Outline, StatusBar) khi đọc hoặc viết sâu.

---

## 2. Kiểm tra hiện trạng (Đã có vs. Chưa có cho cả 3 đợt)

| Đợt | Tính năng | Hiện trạng trong app |
| :--- | :--- | :--- |
| **Đợt 1** | Word Wrap (`Alt+Z`) | **Chưa có toggle** (`EditorView.lineWrapping` đang bật cứng trong `CodeMirrorEditor.tsx`) |
| **Đợt 1** | Số dòng (Line Numbers) | **Chưa có toggle** (`lineNumbers()` đang bật cứng trong `CodeMirrorEditor.tsx`) |
| **Đợt 1** | Tỉ lệ chia (Split Ratio) | **Có 1 phần** (đã có kéo tay `splitRatio` trong `MarkdownWorkspace.tsx`, chưa có preset `1:5`→`5:1`, chưa lưu `settings`, vạch kéo chưa có tay nắm trực quan) |
| **Đợt 1** | Chế độ tập trung (Focus Mode) | **Chưa có** |
| **Đợt 1** | Toolbar có menu tràn (`...`) | **Chưa có** (hiện `EditorToolbar.tsx` dàn phẳng toàn bộ nút với `flex-wrap`) |
| **Đợt 2** | Undo / Redo | **Có phím tắt** (`history()` + `historyKeymap`), **chưa có nút** trên toolbar |
| **Đợt 2** | Chèn Mermaid mẫu | **Có render Mermaid** (`markdownRenderer.ts`, `securityLevel: strict`), **chưa có nút** chèn mẫu |
| **Đợt 2** | Chèn ảnh lưu vào `assets/` | **Có backend** `markdownApi.savePastedImage` (khi paste ảnh), **chưa có nút** chọn file ảnh từ toolbar |
| **Đợt 2** | Copy Code trên Preview | **Chưa có** |
| **Đợt 3** | Xuất `.md` / `.html` | **Chưa có** |
| **Đợt 3** | In / PDF | **Chưa có** |
| **Đợt 3** | Sao chép HTML | **Chưa có** |
| **Đợt 3** | Nhập từ URL (có sanitize) | **Chưa có** |

---

## 3. Phạm vi Đợt 1 (Goals, Non-Goals, Constraints)

### Goals
1. **Word Wrap (`Alt+Z`)**: bật/tắt ngắt dòng tức thì trong CodeMirror 6 không làm mất vị trí con trỏ hay lịch sử undo; lưu cấu hình vào `settings`.
2. **Line Numbers**: bật/tắt cột số dòng tức thì trong CodeMirror 6 (giữ nguyên **fold gutter** để vẫn gập/mở tiêu đề & khối); lưu cấu hình vào `settings`.
3. **Split Ratio Presets & Divider**: dropdown chế độ xem hợp nhất (Soạn / Song song / Xem trước) kèm các tỉ lệ chia **Soạn:Xem** chính xác (`1:5`, `1:4`, `1:3`, `1:2`, `1:1`, `2:1`, `3:1`, `4:1`, `5:1`), lưu `splitRatio` vào `settings`, nâng cấp vạch kéo chia cột có tay nắm trực quan.
4. **Focus Mode (Chế độ tập trung)**: chỉ ẩn tạm chrome (TabBar, Sidebar trái, Outline/Backlinks phải, Toolbar, StatusBar) mà **không remount `CodeMirrorEditor`**; hiển thị thanh nổi nhỏ góc trên phải (kèm chấm báo chưa lưu khi `isDirty`) để đổi chế độ xem hoặc thoát nhanh (`Ctrl+Shift+Enter` / `Esc`, không dùng `F11`).
5. **Toolbar 1 hàng có menu tràn (`...`)**: nhóm nút chính bên trái có `min-w-0 flex-1 overflow-x-auto`; nút **`⋯`** và cụm bên phải nằm **ngoài** vùng cuộn để popover/dropdown không bao giờ bị cắt clip. Đẩy định dạng phụ (`H4–H6`, `<sup>`, `<sub>`, `<kbd>`, trích dẫn, đường kẻ ngang) và toggle hiển thị (`Ngắt dòng`, `Hiện số dòng`) vào popover `⋯`.

### Non-Goals (Đợt 1)
- Chưa làm Undo/Redo button, Mermaid mẫu, nút chọn ảnh, Copy Code (Đợt 2).
- Chưa làm Xuất `.md`/`.html`, In/PDF, Copy HTML, Nhập URL (Đợt 3).
- Không làm Drawer `Kiểu`, Custom CSS, xuất PNG, so sánh (Diff ngoài Git), link chia sẻ.
- Không thay thế CodeMirror 6 hay pipeline `unified`.

### Constraints
- Toàn bộ màu sắc, viền, nền, hover phải dùng CSS theme token hiện có của app (`bg-background`, `bg-card`, `bg-muted`, `border`, `text-foreground`, `text-muted-foreground`, `bg-primary`, `bg-secondary`, `bg-popover`).
- Không phá vỡ các phím tắt hiện có (`Ctrl+S`, `Ctrl+F`, `Ctrl+O`, `Ctrl+P`, `Ctrl+\`, `Ctrl+Shift+V`, `Ctrl+Shift+B`, `Alt+T`, `Ctrl+M`, `Alt+Shift+F`).
- Mọi cài đặt mới lưu qua `useMarkdownStore.setSetting(key, value)` (đã persist SQLite trong Tauri và hoạt động an toàn ở browser dev mode).

---

## 4. Các phương án kiến trúc (Approaches)

### Phương án A (Đề xuất): CodeMirror `Compartment` + Toolbar 1 hàng cố định nhóm ưu tiên & Popover `...` + Focus Mode cấp Workspace
- **Editor toggles**: dùng `wordWrapCompartment` và `lineNumbersCompartment` (giống mẫu `highlightCompartment` và `fontSizeCompartment` đang dùng trong `CodeMirrorEditor.tsx`) để reconfigure trực tiếp trên `EditorView` đang sống.
- **Toolbar**: giữ vị trí trên vùng làm việc hiện tại để nhất quán với TabBar (vốn đang chứa 7 nút PKM/Git/Search/Tags/Outline/Backlinks), nhưng thu gọn thành 1 hàng không xuống dòng:
  - Trái: Lưu, Tìm, nhóm H1–H3, Đậm/Nghiêng/Code/Màu, List/Task/Link/CodeBlock/Bảng/Toán/Snippets + nút **`...` (Thêm định dạng & hiển thị)**.
  - Phải: nút Sync Scroll (khi split), **Dropdown Chế độ xem & Tỉ lệ chia**, nút Trình duyệt ngoài, nút **Chế độ tập trung**.
- **Focus Mode**: quản lý bằng state cục bộ trong `MarkdownWorkspace` (không dùng OS Fullscreen API) để ẩn TabBar, Sidebar, Outline/Backlinks, StatusBar và giữ lại nút thoát nổi góc trên phải.
- **Ưu điểm**: không mất undo history / cuộn / trạng thái fold khi đổi wrap/line-numbers; không giật layout; dễ test; hoạt động ổn định trên cả Linux/Windows/macOS trong Tauri WebView.
- **Đánh đổi**: danh sách nút chính vs. nút trong menu `...` được phân loại cố định (chưa có bảng checkbox tự kéo thả từng nút như `markdownviewer.org/vi`, có thể bổ sung sau nếu cần).

### Phương án B: Tách thanh định dạng vào bên trong khung Editor và đẩy View Mode / Focus lên TabBar
- **Ưu điểm**: giống hệt cấu trúc 2 tầng của `markdownviewer.org/vi`.
- **Đánh đổi**: TabBar hiện tại đã có 7 nút chức năng PKM bên phải (Quick Switcher, Command Palette, Git, Search, Tags, Outline, Backlinks). Đẩy thêm View Mode, Sync Scroll, Browser Preview, Focus Mode lên TabBar sẽ làm thanh Tab quá chật khi mở nhiều file cùng lúc.

### Phương án C: Dùng `ResizeObserver` tự động đo chiều rộng để ẩn/hiện nút tràn + Browser `requestFullscreen()` cho Focus Mode
- **Ưu điểm**: tự thích ứng mọi độ rộng màn hình.
- **Đánh đổi**: `ResizeObserver` dễ gây nhảy layout/flicker khi kéo thanh chia cột; `requestFullscreen()` trong Tauri WebView thường xung đột với thanh tiêu đề cửa sổ và không ổn định trên các desktop environment Linux.

**Khuyến nghị:** Chọn **Phương án A** vì sạch, nhất quán với kiến trúc sẵn có của `CodeMirrorEditor.tsx` và `MarkdownWorkspace.tsx`, tránh rủi ro UI khi dùng trong Tauri.

---

## 5. Thiết kế chi tiết Đợt 1

### 5.1. Phác thảo bố cục (Text Sketch)

**Chế độ bình thường (Split):**
```text
┌─────────────────────────────────────────────────────────────────────────┐
│ [Tab 1] [Tab 2] [+]                  [🔍][⌘][Git][Tìm][#][Outline][Link]│
├─────────────────────────────────────────────────────────────────────────┤
│ [💾][🔎] | [H1][H2][H3] | [B][I][`][🎨][🖍] | [•][1.][☑][🔗][</>][⊞][Σ][⋯]  │
│                                  [🔗Sync] [Song song 1:1 ▾] [🌐] [⛶]    │
├─────────────────────────────────╏───────────────────────────────────────┤
│  1  # Topic 101                 ╏  Topic 101                            │
│  2  Nội dung...                 ┃  Nội dung...                          │
│  3                              ╏                                       │
├─────────────────────────────────┴───────────────────────────────────────┤
│ main ↑0 ↓0  ·  2838 từ · 13171 ký tự · ~13 phút đọc    Ln 1, Col 1 · Lưu│
└─────────────────────────────────────────────────────────────────────────┘
```

**Chế độ tập trung (Focus Mode):**
```text
┌─────────────────────────────────────────────────────────────────────────┐
│                                     [● Chưa lưu] [Song song ▾] [Thoát] │
│  1  # Topic 101                 ╏  Topic 101                            │
│  2  Nội dung...                 ┃  Nội dung...                          │
│  3                              ╏                                       │
└─────────────────────────────────────────────────────────────────────────┘
```

### 5.2. Cài đặt & Persistence (`useMarkdownStore.settings`)
Tái sử dụng bảng `settings` hiện có trong `useMarkdownStore` với 3 key mới:
- `"editor.wordWrap"`: `"true"` (mặc định) | `"false"`
- `"editor.lineNumbers"`: `"true"` (mặc định) | `"false"`
- `"editor.splitRatio"`: chuỗi số phần trăm chiều rộng khung **Soạn thảo** (mặc định `"50"`, giới hạn `[15, 85]`)

Helper thuần đặt tại file mới `src/features/markdown/editor/editorLayoutConfig.ts` (dễ viết unit test):
- `SPLIT_RATIO_PRESETS` theo quy ước **`soạn:xem`** (`editorPart : previewPart`), dùng **giá trị chính xác** `(editorPart / (editorPart + previewPart)) * 100`:
  - `1:5` → `100 / 6` (`16.6666666667%`)
  - `1:4` → `20%`
  - `1:3` → `25%`
  - `1:2` → `100 / 3` (`33.3333333333%`)
  - `1:1` → `50%`
  - `2:1` → `200 / 3` (`66.6666666667%`)
  - `3:1` → `75%`
  - `4:1` → `80%`
  - `5:1` → `500 / 6` (`83.3333333333%`)
- `clampSplitRatio(value: number): number` — kẹp trong `[15, 85]`.
- `findNearestSplitPreset(ratio: number): string` — trả về nhãn preset gần nhất nếu sai lệch ≤ `1.5%` (vd `"1:1"`), ngược lại trả về `"${Math.round(ratio)}%"`.
- `parseBooleanSetting(raw: string | undefined, defaultValue: boolean): boolean`.

### 5.3. CodeMirror 6 Compartments & Phím tắt (`CodeMirrorEditor.tsx` & `MarkdownWorkspace.tsx`)
- Thêm 2 `Compartment` trong `CodeMirrorEditor.tsx`:
  - `wordWrapCompartment`: `wordWrap ? EditorView.lineWrapping : []`
  - `lineNumbersCompartment`: `showLineNumbers ? lineNumbers() : []`
  - **Hành vi fold gutter khi tắt số dòng**: `createMarkdownFoldExtension()` (chứa `foldGutter`) nằm độc lập ngoài `lineNumbersCompartment`. Khi tắt `editor.lineNumbers`, **chỉ ẩn cột số dòng, vẫn giữ nguyên fold gutter** (`▾`/`▸`) để người dùng tiếp tục gập/mở tiêu đề, code block và YAML frontmatter.
- Đồng bộ động qua `useEffect` khi `settings["editor.wordWrap"]` hoặc `settings["editor.lineNumbers"]` thay đổi (dispatch `reconfigure(...)` trên `viewRef.current`, không khởi tạo lại `EditorView`).
- **Xử lý `Alt+Z` chống toggle 2 lần**:
  - Trong `CodeMirrorEditor.tsx` keymap: bắt `Alt-z` → gọi `toggleWordWrap()` và trả `true` (CodeMirror tự gọi `event.preventDefault()`).
  - Trong listener `keydown` toàn cục của `MarkdownWorkspace.tsx`:
    - **Kiểm tra `if (e.defaultPrevented) return;` ở đầu xử lý `Alt+Z` và `Esc`** để không xử lý trùng nếu CodeMirror hoặc popup/modal đã xử lý.
    - Dùng `e.code === "KeyZ"` (kèm `e.altKey && !mod && !e.shiftKey`) thay vì `e.key` để hoạt động ổn định trên mọi bộ gõ / macOS (`Option+Z` sinh `Ω`).

### 5.4. Thanh công cụ 1 hàng + Menu tràn `⋯` (`EditorToolbar.tsx`, `markdownActions.ts`, `markdownPreview.css`)
- Bổ sung action mới trong `markdownActions.ts`:
  - `h4`, `h5`, `h6` (mở rộng `setHeadingLevel(view, level: 1 | 2 | 3 | 4 | 5 | 6)`)
  - `superscript` (`wrapWithMarkers(view, "<sup>", "</sup>", "chỉ số trên")`)
  - `subscript` (`wrapWithMarkers(view, "<sub>", "</sub>", "chỉ số dưới")`)
  - `kbd` (`wrapWithMarkers(view, "<kbd>", "</kbd>", "Ctrl")`)
- **Xác nhận sanitize & CSS cho `<sup>` / `<sub>` / `<kbd>`**:
  - Đã kiểm tra `rehype-sanitize` (`defaultSchema.tagNames`) trong `markdownRenderer.ts`: cả 3 thẻ `sup`, `sub`, `kbd` đều đã có sẵn trong whitelist và đi qua `rehypeRaw` → `rehypeSanitize(SANITIZE_SCHEMA)` bình thường.
  - Bổ sung CSS gọn theo theme token cho `.md-preview-body kbd` trong `src/features/markdown/preview/markdownPreview.css` để phím hiển thị rõ ràng ở cả Light/Dark mode.
- **Cấu trúc layout `EditorToolbar` (1 hàng `h-9 flex-nowrap`)**:
  - **Cụm trái cuộn ngang (`min-w-0 flex-1 overflow-x-auto flex items-center gap-0.5`)**: Lưu, Tìm, H1–H3, Đậm, Nghiêng, Gạch ngang, Inline Code, Màu chữ, Tô nền, Danh sách dấu chấm, Đánh số, Task list, Liên kết, Khối mã, Lưới bảng, Công thức Σ, Snippets.
    - *(Lưu ý: ColorPicker và TableGridPicker dùng vị trí neo hoặc đặt trong container ngoài/fixed nếu cần, hoặc đảm bảo popover không bị cắt khi cuộn; nút `⋯` và cụm phải nằm hoàn toàn ngoài vùng `overflow-x-auto`.)*
  - **Nút tràn `⋯` (`shrink-0`, nằm ngoài vùng cuộn)**: mở popover chia 2 mục:
    - *Định dạng mở rộng*: H4, H5, H6, Trích dẫn (`>`), Đường kẻ ngang (`---`), Chỉ số trên (`<sup>`), Chỉ số dưới (`<sub>`), Phím (`<kbd>`).
    - *Hiển thị trình soạn thảo*: toggle **Ngắt dòng (`Alt+Z`)** (có dấu tick), toggle **Hiện số dòng** (có dấu tick).
  - **Cụm phải (`shrink-0`, nằm ngoài vùng cuộn)**:
    - Nút **Sync Scroll** (chỉ hiện khi `viewMode === "split"`).
    - **Dropdown Chế độ xem & Tỉ lệ chia**: hiển thị icon + nhãn hiện tại (vd `Song song · 1:1 ▾` / `Soạn ▾` / `Xem trước ▾`). Khi mở gồm 3 chế độ (`Chỉ soạn thảo`, `Song song`, `Xem trước`) và lưới 3×3 preset `soạn:xem` (`1:5` → `5:1`).
    - Nút **Trình duyệt ngoài** (giữ nguyên).
    - Nút **Chế độ tập trung** (`Maximize2` / `Minimize2`, `Ctrl+Shift+Enter`).

### 5.5. Thanh kéo chia cột & Focus Mode (`MarkdownWorkspace.tsx`)
- **Resize divider**: nâng cấp thành `w-1.5` có thanh tay nắm nhỏ ở giữa (`h-8 w-0.5 rounded-full bg-muted-foreground/30 group-hover:bg-primary`) và lưu `editor.splitRatio` vào `settings` khi thả chuột (`mouseup`).
- **Focus Mode (không remount `CodeMirrorEditor`)**:
  - State `focusMode` trong `MarkdownWorkspace` (mặc định `false`).
  - **Bất biến kiến trúc**: cấu trúc cây React chứa `<CodeMirrorEditor>` và `<MarkdownPreviewPane>` **giữ nguyên vị trí & key** khi bật/tắt `focusMode` — chỉ ẩn có điều kiện các phần chrome xung quanh (TabBar, Sidebar trái, Outline/Backlinks phải, EditorToolbar/TableToolbar/PropertiesBar, StatusBar đáy) nên `EditorView` **không bị unmount/remount**, giữ nguyên 100% lịch sử Undo, vị trí con trỏ, vùng chọn và trạng thái fold.
  - **Thanh nổi góc trên phải khi `focusMode === true`**:
    - Hiển thị **chấm tròn màu hổ phách (`bg-amber-500`) + tooltip `"Chưa lưu (Ctrl+S)"`** khi `activeTab.isDirty` đang `true` (bấm vào có thể lưu nhanh).
    - Nút chuyển nhanh chế độ xem (`Soạn / Song song / Xem trước`).
    - Nút `Thoát (Esc)`.
  - **Phím tắt** (bỏ `F11`):
    - `Ctrl+Shift+Enter`: bật/tắt Focus Mode.
    - `Esc`: thoát Focus Mode — chỉ kích hoạt khi `!e.defaultPrevented`, không có modal/popup nào đang mở (`quickSwitcherOpen`, `commandPaletteOpen`, `mathPopup.open`, `disambigState`, `tablePickerOpen`), và CodeMirror search panel (`.cm-panel.cm-search`) không đang mở.
  - Thêm các lệnh mới vào **Command Palette (`Ctrl+P`)**:
    - `Bật / Tắt ngắt dòng (Word Wrap)` (`Alt+Z`)
    - `Bật / Tắt số dòng (Line Numbers)`
    - `Bật / Tắt chế độ tập trung (Focus Mode)` (`Ctrl+Shift+Enter`)

### 5.6. Kiểm chứng & Unit Test
1. Unit test cho `editorLayoutConfig.ts`: clamp tỉ lệ `[15, 85]`, giá trị chính xác của 9 preset `soạn:xem`, `findNearestSplitPreset`, `parseBooleanSetting`.
2. Unit test cho các action mới trong `markdownActions.ts`: `h4`–`h6`, `superscript`, `subscript`, `kbd`.
3. Unit test cho `markdownRenderer.ts`: xác nhận `<sup>`, `<sub>`, `<kbd>` được giữ nguyên sau `rehypeSanitize`.
4. Unit test cho `Alt+Z` & `Esc` (tách helper xử lý phím tắt thuần): xác nhận khi `event.defaultPrevented === true` thì listener toàn cục bỏ qua (`Alt+Z` chỉ toggle đúng **1 lần**, không bị double-toggle giữa CodeMirror và window listener; `Esc` bỏ qua khi đã bị xử lý trước).
5. Test hành vi Focus Mode: xác nhận bật/tắt Focus Mode không remount `EditorView` / giữ nguyên undo stack của CodeMirror.
6. Chạy `npm test` và `npm run typecheck`, kiểm tra trực quan ở cả Light/Dark theme.
