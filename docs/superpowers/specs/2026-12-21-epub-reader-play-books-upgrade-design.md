# Thiết kế Nâng cấp Phân hệ EPUB theo phong cách Google Play Books

**Ngày:** 2026-12-21  
**Phạm vi:** `src/features/reader/*`, `src/store/useAppStore.ts` (phần `ReaderSettings`)  
**Trạng thái:** Spec giao việc (rev 2 — đã cập nhật theo review 2026-12-21)

---

## 1. Mục đích & Lý do (Intent & Why)

Phân hệ đọc EPUB hiện tại của Northpad (`src/features/reader/`, chạy trên `foliate-js`) đã có nền tảng tính năng nghiên cứu rất mạnh (highlight 3 kiểu, ghi chú Markdown, tags, bookmark, tìm kiếm toàn văn, image lightbox, phím tắt, chế độ Sepia). Tuy nhiên, trải nghiệm thị giác và tương tác đọc còn mang dáng dấp công cụ kỹ thuật: thanh công cụ có viền chia cắt cứng, bật Mục lục hoặc Tìm kiếm làm co/đẩy khung sách gây giật mạch đọc, thanh tiến độ chưa cho xem trước chương khi rê chuột, chưa hỗ trợ font nguyên gốc của sách hay giãn cách ký tự, và chưa có nút ẩn nhanh lớp highlight khi cần đọc sạch mắt.

Đợt nâng cấp này đưa ngôn ngữ thiết kế tối giản, tự nhiên như sách giấy của **Google Play Books web reader** vào phân hệ EPUB — đồng thời giữ trọn vẹn 100% thế mạnh PKM (ghi chú Markdown, tags, xuất Markdown, Sepia, lightbox, SQLite cục bộ) của Northpad.

---

## 2. Mục tiêu, Không mục tiêu & Phản mục tiêu

### Mục tiêu (Goals)
1. **Không gian đọc hoà nền giấy & Bóng gáy sách**: Thanh trên/dưới hoà màu vào nền giấy đang chọn (Light `#FFFFFF`, Sepia `#F4ECD8`, Dark charcoal `#202124`), chế độ 2 trang có bóng gáy sách (center spine shadow) tinh tế ở giữa.
2. **Bố cục Tự động (Auto Layout / Smart Reflow)**: Tự động hiển thị 2 trang khi **khung đọc** (vùng chứa `<foliate-view>`, không phải cửa sổ) đủ rộng và tự thu gọn về 1 trang khi khung hẹp lại — bao gồm trường hợp mở panel Ghi chú dock bên phải làm khung co lại; vẫn cho phép người dùng chọn cứng 1 trang, 2 trang hoặc Cuộn liên tục.
3. **Phân tách Popover nổi & Panel cố định**:
   - **Mục lục + Dấu trang** (2 tab), **Tìm kiếm**, và **Cài đặt hiển thị** mở dạng **card nổi góc phải** — không đẩy hay reflow trang sách.
   - **Panel Highlight & Ghi chú** giữ dạng **dock bên phải** phục vụ đọc-ghi chép song song, kết hợp Auto Layout để không che chữ.
4. **Thanh tiến độ (Scrubber) có tooltip xem trước**: Rê chuột hoặc kéo trên thanh tiến độ sẽ hiện tooltip nổi hiển thị **tên chương + vị trí/trang ước tính + %** trước khi nhảy.
5. **Typography sâu & trung thực**: Hỗ trợ **Font nguyên gốc của sách**, thêm bộ font dễ đọc có xem trước bằng chính kiểu chữ đó, thêm chỉnh **giãn cách ký tự (`letter-spacing`)**, và thẻ chọn bố cục trực quan.
6. **Tiện ích đánh dấu & tìm kiếm mượt hơn**: Nút **con mắt ẩn/hiện lớp highlight** trên trang sách, tô **2 tông màu** cho kết quả tìm kiếm (tất cả kết quả vs. kết quả đang chọn), và nút **"Tìm trong sách"** trực tiếp trên popup bôi đen chữ.

### Không mục tiêu (Non-Goals)
- Không thay đổi backend Rust hay migration schema SQLite.
- Không tích hợp Google Drive sync, cloud collections, hay dịch thuật/từ điển online.
- Không đụng tới phân hệ PDF (`src/features/pdf/`), Thư viện hay Markdown workspace.

### Phản mục tiêu (Anti-Goals)
- Không làm mất hoặc ẩn dữ liệu highlight, ghi chú Markdown, tags, bookmark đã lưu của người dùng.
- Không gây giật/reflow trang sách khi bật tắt các popover tra cứu nhanh (Mục lục, Tìm kiếm, Cài đặt hiển thị).
- Không dùng nền đen gắt `#000000` cho chế độ tối.
- Không làm hỏng các phím tắt hiện có (`T`, `N`, `B`, `F`, `Ctrl+F`, `/`, `←/→`, `Space`, `+/-`, `?`, `Esc`, `Alt+←/→`), lật trang bằng con lăn chuột, nút chuột hông, menu chuột phải hay Image Lightbox.

---

## 3. Ràng buộc kỹ thuật (Constraints)

- Ứng dụng Tauri desktop chạy offline-first (React 19, TypeScript, Tailwind CSS v4, Zustand, `foliate-js`, `lucide-react`).
- Font chữ không phụ thuộc mạng ngoài lúc chạy. **Quyết định: bundle font OFL vào app** (woff2 cục bộ, xem 5.2.1); các font không được phép phân phối (Google Sans) bị loại khỏi stack.
- CSP hiện tại (`font-src 'self' data: blob:`) cho phép font tự host; không cần sửa `tauri.conf.json`.
- `ReaderSettings` lưu dạng JSON trong SQLite qua `api.setSetting`. Mọi trường mới (`layoutMode`, `letterSpacing`, `showHighlights`, giá trị `fontFamily` mới) phải tương thích ngược hoàn toàn với JSON cũ trong `parseReaderSettings`.

---

## 4. Các hướng tiếp cận đã cân nhắc (Approaches)

| Hướng | Mô tả | Đánh đổi |
|---|---|---|
| **Hướng 1 (Đã chọn)** | Nâng cấp trọn bộ UI/UX trong `src/features/reader/` theo phong cách Google Play Books, giữ nguyên lõi `foliate-js` & SQLite. | Đạt ~95% trải nghiệm Play Books, không đụng backend/DB, giữ nguyên 100% tính năng PKM. Dùng Tags + Color Labels thay cho khái niệm "Collections" riêng. |
| **Hướng 2** | Làm mới giao diện nhẹ (giữ nguyên sidebar trái/phải cũ, chỉ chỉnh màu, font, bóng gáy, scrubber). | Ít thay đổi code hơn nhưng bật Mục lục/Tìm kiếm vẫn đẩy trang sách, chưa đạt cảm giác thoáng tối giản của Play Books. |
| **Hướng 3** | Toàn bộ Hướng 1 + thêm metadata "Giới thiệu sách", tra nghĩa/dịch online và migration SQLite thêm Collections. | Phạm vi lớn, phải sửa cả Rust/SQLite và xử lý mạng/dịch thuật cho desktop offline, trong khi Tags đã đáp ứng tốt việc phân loại. |

---

## 5. Thiết kế chi tiết

### 5.1. Schema cài đặt & Tương thích ngược (`src/store/useAppStore.ts`)

Mở rộng `ReaderSettings`:

```ts
export type ReaderTheme = "light" | "dark" | "sepia";
export type ReaderFlow = "paginated" | "scrolled";
export type ReaderLayoutMode = "auto" | "single" | "double" | "scrolled";
export type ReaderFontFamily = "original" | "serif" | "sans" | "legible" | "mono" | "system";
export type ReaderTextAlign = "left" | "justify";

export interface ReaderSettings {
  theme: ReaderTheme;
  layoutMode: ReaderLayoutMode; // mặc định: "auto"
  flow: ReaderFlow;             // giữ lại để tương thích ngược, đồng bộ từ layoutMode
  columns: 1 | 2;               // giữ lại để tương thích ngược
  fontFamily: ReaderFontFamily; // mặc định cho người dùng mới: "original"
  fontSize: number;             // 13..28 px, mặc định 18
  lineHeight: number;           // 1.2..2.2, mặc định 1.65
  letterSpacing: number;        // 0..12 (tương ứng 0.00em..0.12em), mặc định 0
  margin: number;               // px, mặc định 28
  maxWidth: number;             // px (0 = toàn bộ), mặc định 0
  textAlign: ReaderTextAlign;   // mặc định "left"
  showHighlights: boolean;      // mặc định true
}
```

**Migration trong `parseReaderSettings`:**
- Nếu JSON cũ chưa có `layoutMode`: suy diễn từ `flow`/`columns` (`flow === "scrolled"` → `"scrolled"`, `columns === 2` → `"double"`, còn lại → `"auto"`).
- Nếu thiếu `letterSpacing` → `0`; nếu thiếu `showHighlights` → `true`.
- `fontFamily`:
  - Không có giá trị lưu (người dùng mới, hoặc JSON cũ thiếu trường) → `"original"`.
  - Giá trị cũ hợp lệ `serif` / `sans` / `mono` / `system` → **giữ nguyên**, không tự chuyển sang `original`.
  - Giá trị lạ/không hợp lệ → fallback `"serif"`.

### 5.2. Bảng màu & Typography (`src/features/reader/readerStyles.ts`)

Thanh top/bottom của trình đọc hoà cùng nền `bookPalette.bg` (không dùng màu khác với trang sách như trước). Popover nổi dùng màu nền nâng cao (`popoverBg`) với viền mảnh và bóng đổ mềm (`shadow-2xl`):

| Theme | Canvas (`bg`) | Popover (`popoverBg`) | Chữ (`fg`) | Muted (`muted`) | Viền (`border`) | Accent (`accent`) | Accent Soft (`accentSoft`) |
|---|---|---|---|---|---|---|---|
| **Sáng** (`light`) | `#FFFFFF` | `#FFFFFF` | `#202124` | `#5F6368` | `#DADCE0` | `#1A73E8` | `#E8F0FE` |
| **Sepia** (`sepia`) | `#F4ECD8` | `#FAF4E6` | `#3B2F20` | `#78664D` | `#DFD0B0` | `#9A4D17` | `#E6D3AE` |
| **Tối** (`dark`) | `#202124` | `#292A2D` | `#E8EAED` | `#9AA0A6` | `#3C4043` | `#8AB4F8` | `rgba(138, 180, 248, 0.16)` |

**Danh sách Font (`READER_FONTS`):**
- `original`: Nhãn `"Nguyên gốc"` — stack rỗng (không ghi đè `font-family` của sách EPUB trong `buildReaderCss`, chỉ giữ `pre, code` dùng mono).
- `serif`: Nhãn `"Serif (Garamond)"` — `"EB Garamond", "Noto Serif", Georgia, Cambria, serif` *(bundle)*
- `sans`: Nhãn `"Sans"` — `Inter, "Noto Sans", system-ui, sans-serif` *(không dùng Google Sans — không được phép phân phối; không bundle Inter ở đợt này, dùng fallback hệ thống)*
- `legible`: Nhãn `"Dễ đọc (Atkinson)"` — `"Atkinson Hyperlegible Next", Verdana, "Noto Sans", sans-serif` *(bundle)*
- `mono`: Nhãn `"Mono"` — `"JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, monospace` *(không bundle, dùng fallback hệ thống)*
- `system`: Nhãn `"Hệ thống"` — `system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`

#### 5.2.1. Chiến lược bundle font

- Bundle **EB Garamond** và **Atkinson Hyperlegible Next** (cả hai giấy phép SIL OFL) qua gói npm `@fontsource/*` (hoặc woff2 tải tay vào `src/assets/fonts/` kèm file `OFL.txt` nếu gói không có).
- Chỉ lấy subset **`latin` + `latin-ext` + `vietnamese`**, trọng lượng **400, 400 italic, 700** → mục tiêu tổng dung lượng ≤ ~600 KB. Người triển khai **phải xác minh** subset `vietnamese` tồn tại cho Atkinson Hyperlegible Next (bản Atkinson Hyperlegible cũ *không* hỗ trợ dấu tiếng Việt); nếu không có thì đổi `legible` sang font OFL khác có tiếng Việt (ví dụ Lexend) và ghi lại trong PR.
- **Lưu ý quan trọng:** sách được render trong iframe (blob) của `foliate-js`, nên `@font-face` khai báo ở document chính **không** có hiệu lực bên trong sách. Phải chèn khối `@font-face` vào chính CSS truyền cho `renderer.setStyles()` (do `buildReaderCss` sinh ra), với `src: url(...)` là **URL tuyệt đối** về origin của app (lấy URL asset bằng `import x from "...woff2?url"` rồi `new URL(x, window.location.href).href`). Chỉ chèn `@font-face` của font đang được chọn để không tải thừa.
- Document chính cũng import CSS `@font-face` để AppearancePanel hiển thị preview tên font bằng chính kiểu chữ đó.
- **Phương án dự phòng (WebKitGTK):** trên Fedora/WebKitGTK, origin app có thể là `tauri://localhost` hoặc `http://tauri.localhost`, và WebKitGTK có thể chặn tải font từ iframe blob. Nếu kiểm thử thật thấy font không tải, chuyển sang nhúng font dạng `data:` URI (base64) trong CSS `setStyles()` — CSP đã cho phép `data:`; đổi lại CSS nặng hơn (chỉ nhúng font đang chọn).

**Ghi chú phát hành:** người dùng cũ đang chọn `sans` sẽ thấy chữ đổi hình dạng nhẹ (trước: Inter qua stack, nay: Inter → Noto Sans → system-ui, không còn Google Sans).

**Quy tắc `buildReaderCss(settings)`:**
- Khi `settings.fontFamily !== "original"`, áp `font-family: ${fontStack} !important;` lên `body, p, li, blockquote, dd, dt, td, th, h1..h6`.
- Khi `settings.fontFamily === "original"`, **không** xuất `font-family` trên các selector văn bản để giữ nguyên font nhúng của EPUB.
- Khi `settings.letterSpacing > 0`, áp `letter-spacing: ${(settings.letterSpacing * 0.01).toFixed(2)}em !important;` lên `body, p, li, blockquote, div, span, dd, dt, td, th` (mở rộng selector vì nhiều EPUB dùng `div`/`span` làm đoạn văn). Không áp cho `pre, code`.
- **Rủi ro đã biết:** EPUB đặt `letter-spacing`/`line-height` inline style hoặc selector có độ ưu tiên cao kèm `!important` có thể không bị ghi đè hoàn toàn. Chấp nhận ở đợt này.

### 5.3. Bố cục Tự động (Smart Reflow) & Bóng gáy sách (`ReaderView.tsx`)

**Tính toán bố cục hiệu lực (`resolveEffectiveLayout(layoutMode, containerWidth, prevColumns)`):**
- `layoutMode === "scrolled"` → `{ flow: "scrolled", columns: 1 }`
- `layoutMode === "single"` → `{ flow: "paginated", columns: 1 }`
- `layoutMode === "double"` → `{ flow: "paginated", columns: 2 }`
- `layoutMode === "auto"` → `{ flow: "paginated", columns }` với **hysteresis**:
  - Đang 1 cột → lên 2 cột khi `containerWidth >= 1024`.
  - Đang 2 cột → xuống 1 cột khi `containerWidth < 960`.
  - Trong khoảng `[960, 1024)` giữ nguyên số cột hiện tại (tránh nhấp nháy khi kéo resize quanh ngưỡng).

`containerWidth` là **chiều rộng khung đọc** (phần tử bao `<foliate-view>`), không phải cửa sổ. Điều kiện "panel Ghi chú đang mở" **không** đưa vào công thức: khi panel dock (~352px) mở, khung đọc tự co lại và ngưỡng chiều rộng tự xử lý (ví dụ cửa sổ 1280px → khung ~930px → 1 cột; cửa sổ 1600px+ vẫn đủ 2 cột cạnh panel). `showHighlights` (cờ ẩn/hiện lớp highlight) **không liên quan** đến bố cục.

`ResizeObserver` theo dõi khung đọc, cập nhật `containerWidth` (gộp qua `requestAnimationFrame`, chỉ `setState` khi số cột hiệu lực thực sự đổi hoặc đang ở 2 cột cần tính lại `max-inline-size`), rồi gọi `applyRendererSettings`.

**Giữ vị trí đọc khi đổi bố cục:** trước khi áp renderer settings làm đổi `flow`/số cột (do resize, mở panel, đổi `layoutMode`, đổi cỡ chữ), lưu `currentCfi`; sau khi áp xong, khôi phục vị trí để trang không nhảy sang chỗ khác. Không làm việc này cho mỗi frame resize — chỉ khi số cột/flow thực sự thay đổi. Việc khôi phục này **không được tạo bản ghi lịch sử** cho `Alt+←/→` (dùng `view.renderer.goTo(view.resolveCFI(cfi))` hoặc cơ chế tương đương bỏ qua `history.pushState`); sự kiện `relocate` phát sinh vẫn được phép ghi tiến độ đọc như bình thường.

**Bóng gáy sách (Center Spine Shadow):**
- Chỉ hiển thị khi bố cục hiệu lực là `paginated` và `columns === 2` và sách không ở trạng thái loading/error.
- Render một `div` `pointer-events-none absolute inset-y-0 left-1/2 -translate-x-1/2 w-10 z-10` dùng linear-gradient mờ đối xứng từ tâm gáy sách (tối nhẹ trong Light/Sepia, sâu mềm trong Dark).

### 5.4. Thanh công cụ trên cùng & Điều phối Popover

- Thanh top cao `h-13` (~52px), nền trùng `bookPalette.bg`, không có viền dưới cứng (hoặc viền cực mảnh `border-transparent` / `opacity-0` khi bình thường).
- **Bên trái**: Nút quay lại Thư viện (`ArrowLeft`), nút lịch sử `Undo2`/`Redo2` (chỉ hiện khi `canGoBack || canGoForward`), và tiêu đề sách cắt gọn 1 dòng.
- **Bên phải** (nhóm nút icon tối giản theo thứ tự quen thuộc của Play Books):
  1. **Tìm kiếm** (`Search`, `Ctrl+F` / `/`) → mở `SearchPopover` nổi góc phải.
  2. **Tùy chọn hiển thị** (`Type`) → mở `AppearancePanel` nổi góc phải.
  3. **Mục lục & Dấu trang** (`List`, `T`) → mở `TocPopover` nổi góc phải (2 tab).
  4. **Highlight & Ghi chú** (`Highlighter` + badge số lượng, `N`) → bật/tắt `HighlightsPanel` dock bên phải.
  5. **Đánh dấu trang nhanh** (`Bookmark`, `B`) → toggle bookmark tại `currentCfi`.
  6. **Phím tắt** (`Keyboard`, `?`) → mở `ShortcutsModal`.
  7. **Chế độ tập trung / Toàn màn hình** (`Maximize2`, `F`) → ẩn toàn bộ chrome.

**Quy tắc điều phối Popover:**
- Duy trì state `activePopover: "toc" | "search" | "appearance" | null` — bật một popover tự động đóng popover kia để không bao giờ chồng chéo.
- Nhấn `Escape` hoặc bấm vào vùng đọc sách (trừ khi đang mở `SearchPopover` mà bấm vào kết quả) sẽ đóng `activePopover`.
- `HighlightsPanel` là state độc lập (`showNotesPanel`), dock cố định bên phải. Khi panel mở, khung đọc co lại và Auto Layout tự tính lại qua `ResizeObserver` (mục 5.3) — trạng thái panel **không** được đọc trực tiếp trong logic bố cục.

### 5.5. Các Popover & Panel chi tiết

1. **`TocPopover.tsx` (thay thế `TocSidebar.tsx`):**
   - Floating card góc phải (`absolute top-14 right-4 z-30 w-84 sm:w-96 max-h-[75vh] rounded-2xl border shadow-2xl flex flex-col overflow-hidden`).
   - Header gồm 2 tab: **Mục lục** và **Dấu trang (số lượng)** + nút đóng `X`.
   - **Tab Mục lục**: danh sách phân cấp đa tầng; mục đang đọc (`activeHref`) có nền `accentSoft`, chữ màu `accent`, và chấm tròn nhỏ màu `accent` bên trái; tự cuộn mục đang đọc vào tầm nhìn khi mở.
   - **Tab Dấu trang**: form thêm nhanh bookmark tại vị trí hiện tại + danh sách bookmark (bấm để nhảy, nút xoá), trạng thái rỗng hướng dẫn bấm icon dấu trang trên thanh công cụ.

2. **`SearchPopover.tsx` (nâng cấp `SearchPanel.tsx`):**
   - Floating card góc phải (`w-88 sm:w-96 max-h-[75vh] rounded-2xl border shadow-2xl`).
   - Ô tìm kiếm gọn với viền dưới màu `accent` khi focus, hiển thị tổng số kết quả (`N kết quả trong sách`), nút `Aa` / `Nguyên từ`, điều hướng kết quả trước/sau (`↑` / `↓`).
   - Danh sách kết quả gom theo chương, từ khớp in đậm trong pill màu mềm.
   - **Tô 2 tông màu trên trang sách**:
     - `view.search()` dùng `drawOptions: { color: "rgba(251, 146, 60, 0.35)" }` (màu cam/đào nhạt cho mọi kết quả).
     - Khi chọn một kết quả (`activeSearchCfi`), gọi `view.addAnnotation({ value: activeSearchCfi, color: "__search_active__", style: "highlight" })` (và xoá annotation `__search_active__` cũ trước đó). Trong `handleDrawAnnotation`, nếu `annotation.color === "__search_active__"` thì tô màu cam đậm `rgba(249, 115, 22, 0.65)`. Dọn sạch khi `clearSearch()`.
     - **Annotation tìm kiếm và annotation highlight người dùng độc lập nhau**: cờ `showHighlights` chỉ ảnh hưởng highlight người dùng (lấy từ `bookHighlights`); việc gỡ/vẽ lại highlight người dùng phải lặp theo danh sách CFI của `bookHighlights`, **không** được xoá overlay tìm kiếm hay `__search_active__`. Ngược lại `clearSearch()` không được gỡ highlight người dùng. Nếu một CFI kết quả tìm kiếm trùng hệt CFI highlight người dùng, chấp nhận annotation sau đè annotation trước (foliate khoá theo `value`), và khôi phục lại highlight người dùng khi `clearSearch()`.

3. **`AppearancePanel.tsx`:**
   - Floating card góc phải (`w-84 max-h-[80vh] rounded-2xl border shadow-2xl flex flex-col overflow-hidden`), header cố định + body cuộn được.
   - Gồm theo thứ tự:
     - **Chủ đề**: 3 thẻ màu (Sáng / Sepia / Tối).
     - **Phông chữ**: Dropdown/danh sách chọn font, mỗi mục hiển thị bằng chính `font-family` của nó (`Nguyên gốc`, `Serif`, `Sans`, `Dễ đọc`, `Mono`, `Hệ thống`).
     - **Cỡ chữ**: Stepper `[T nhỏ]` `18px` `[T lớn]` (disable ở biên `13` / `28`).
     - **Chiều cao dòng**: Stepper `[−]` `1.65` `[+]` (disable ở biên `1.20` / `2.20`).
     - **Giãn cách ký tự**: Stepper `[−]` `0` `[+]` (disable nút giảm khi bằng `0`, tối đa `12`).
     - **Căn lề**: 2 thẻ icon trực quan (Căn trái / Căn đều).
     - **Bố cục trang**: 4 thẻ icon trực quan (Tự động / 2 trang / 1 trang / Cuộn).
     - **Độ rộng vùng đọc**: giữ các nút preset (Vừa / Rộng / Rất rộng / Toàn bộ) + stepper tinh chỉnh.

4. **`HighlightsPanel.tsx` (Docked bên phải):**
   - Giữ dạng `<aside>` dock bên phải, màu nền đồng bộ `bookPalette.popoverBg` / `border`.
   - Thêm nút **Ẩn/Hiện highlight (Eye / EyeOff)** trên header cạnh nút Export Markdown và nút Đóng:
     - Bấm toggle `readerSettings.showHighlights`.
     - Khi `showHighlights === false`: gỡ toàn bộ annotation highlight người dùng khỏi `foliate-view` (không xoá trong DB/store) và bỏ qua việc vẽ lại trên `create-overlay`.
     - Khi `showHighlights === true`: gọi `syncAllAnnotations(view)` để hiện lại ngay lập tức.
   - Giữ đầy đủ 3 tab (Highlight, Bookmark, Ghi chú), lọc màu, lọc chương, Markdown editor, tags, xuất Markdown.

5. **`HighlightToolbar.tsx` (Popup bôi đen chữ):**
   - Nâng cấp giao diện dạng card bo tròn mềm (`rounded-xl shadow-2xl`), đồng bộ `bookPalette`.
   - Bổ sung nút **"Tìm trong sách"** (`Search` icon) bên cạnh Ghi chú, Sao chép, kiểu tô (Highlight/Underline/Squiggly), Xoá (nếu đã là highlight), và dải chấm tròn màu sắc.
   - Khi bấm **"Tìm trong sách"**: đóng popup, set `searchQuery = quote`, mở `SearchPopover` và tự chạy tìm kiếm ngay.

### 5.6. Thanh tiến độ thông minh (`ReaderScrubber.tsx`)

- Tách thành component riêng gọn gàng đặt trong `<footer>` hoà màu `bookPalette.bg`.
- Khi sách mở xong (`loadBook`), xây dựng danh sách section-to-TOC map từ `view.getSectionFractions()` kết hợp `view.book.toc` (hoặc tra cứu `view.getTOCItemOf(sectionIndex)` cho từng section, cache vào mảng `{ startFraction: number; label: string }[]`).
- **Tương tác Hover & Drag**:
  - Theo dõi vị trí con trỏ `onPointerMove` trên track để tính `hoverFraction` và toạ độ `hoverX`.
  - Tìm mục chương có `startFraction <= fraction` lớn nhất; tính vị trí ước tính `estLoc = Math.max(1, Math.round(fraction * locationInfo.total))`.
  - Hiển thị tooltip nổi tối màu (có mũi tên tam giác nhỏ trỏ xuống track, clamp không tràn mép trái/phải):
    - Ví dụ: `Chương 3: Kiến trúc · 142 / 589 (24%)`
- **Cụm điều hướng bên phải**: `<` `142 / 589` `>` (kèm `%` và thời gian đọc còn lại ở màn hình đủ rộng).

---

### 5.7. Accessibility

- Mỗi popover nổi: `role="dialog"`, `aria-label` tiếng Việt, đóng bằng `Esc`, focus phần tử đầu tiên khi mở và **trả focus về nút gọi** khi đóng (không bắt buộc focus trap đầy đủ).
- Nút toolbar có `aria-label` + `aria-pressed`/`aria-expanded` tương ứng.
- Stepper (cỡ chữ, chiều cao dòng, giãn ký tự): nhóm có nhãn, giá trị hiển thị có `aria-live="polite"`, nút disable ở biên.
- Scrubber: giữ `<input type="range">` gốc (có sẵn `aria-valuenow`), thêm `aria-valuetext` dạng `"Chương 3 · 24%"`.

### 5.8. Chi tiết thị giác cần kiểm tra

- Light: `popoverBg` trùng `bg` (`#FFFFFF`) — popover tách nền nhờ viền + `shadow-2xl`; kiểm tra trực quan.
- Sepia: đổi `accentSoft` sang `#E6D3AE` (đậm hơn `border` `#DFD0B0` theo hướng ấm) và mục đang chọn trong Mục lục dùng thêm chữ màu `accent` + chấm tròn để đủ nổi bật.
- Thanh top không viền: ở chế độ Cuộn liên tục (và khi nội dung nằm sát dưới), hiển thị **bóng đổ nhẹ** dưới thanh top (`box-shadow: 0 1px 3px rgba(0,0,0,.08)`) để người dùng nhận ra ranh giới. Ở chế độ phân trang có thể để không bóng.

## 6. Tiêu chí nghiệm thu (Acceptance Checklist)

- [ ] `npm run typecheck` và `npm run build` sạch lỗi.
- [ ] Mở/đóng popover Mục lục, Tìm kiếm, Cài đặt hiển thị **không** làm reflow/đổi trang sách (CFI hiện tại không đổi).
- [ ] Chỉ một popover mở tại một thời điểm; `Esc` đóng popover và trả focus về nút gọi.
- [ ] Auto Layout: khung đọc ≥ 1024px → 2 trang + bóng gáy; mở panel Ghi chú làm khung < 960px → 1 trang; kéo resize quanh ngưỡng không nhấp nháy; đổi số cột không làm mất vị trí đọc.
- [ ] Chọn cứng 1 trang / 2 trang / Cuộn hoạt động đúng; bóng gáy chỉ hiện ở 2 trang phân trang.
- [ ] Settings JSON cũ (thiếu `layoutMode`, `letterSpacing`, `showHighlights`; `fontFamily` cũ `serif/sans/mono/system`) mở không lỗi và suy diễn đúng.
- [ ] Font `Nguyên gốc` giữ font nhúng của EPUB; `Serif (Garamond)` và `Dễ đọc` hiển thị đúng font bundle **bên trong sách**, chữ tiếng Việt có dấu đầy đủ, khi không có mạng.
- [ ] Dung lượng font bundle thực tế (tổng woff2 trong `dist/`) ≤ ~600 KB; nếu vượt thì ghi số liệu và lý do trong PR.
- [ ] Font `Dễ đọc` và `Serif (Garamond)` hiển thị đúng chuỗi có dấu `"ẳ, ữ, ợ, ệ, ỹ, Đặng Vũ Quỳnh"` bên trong sách (không rơi về font fallback cho từng ký tự).
- [ ] Đổi số cột do resize/mở panel không tạo thêm bước lịch sử `Alt+←`.
- [ ] Giãn ký tự 0–12 có hiệu lực trên đoạn văn thường.
- [ ] Nút con mắt ẩn/hiện toàn bộ highlight người dùng tức thì, không xoá dữ liệu, không ảnh hưởng overlay tìm kiếm; trạng thái được lưu.
- [ ] Tìm kiếm: tô cam nhạt mọi kết quả, cam đậm kết quả đang chọn; `↑/↓` chuyển kết quả; đóng tìm kiếm dọn sạch overlay mà không mất highlight người dùng.
- [ ] Nút "Tìm trong sách" trên popup bôi đen chữ mở tìm kiếm và chạy ngay với đoạn chọn.
- [ ] Scrubber: hover/kéo hiện tooltip chương + vị trí + %, không tràn mép; EPUB **không có TOC** không crash (tooltip chỉ hiện vị trí + %).
- [ ] Mọi phím tắt cũ (`T`, `N`, `B`, `F`, `H`, `Ctrl+F`, `/`, `←/→`, `PageUp/PageDown`, `Space`, `Shift+Space`, `+/-`, `Ctrl+cuộn`, `?`, `Esc`, `Alt+←/→`), lật trang bằng con lăn, nút chuột hông, menu chuột phải, Image Lightbox vẫn hoạt động.
- [ ] Highlight 3 kiểu, ghi chú Markdown, tags, bookmark, xuất Markdown, theme Sepia hoạt động như trước.

## 7. Phần để ngỏ cho người triển khai (Left to the Builder)

- Cách tổ chức helper nhỏ cho việc flatten TOC / map section fractions sang tên chương (miễn xử lý tốt cả EPUB không có TOC hoặc TOC lồng nhiều cấp).
- Chi tiết animation CSS nhẹ khi mở/đóng popover (`transition-opacity`/`duration-150`) và styling thanh track/thumb của `<input type="range">` trên WebKit/Linux.
- Cập nhật nội dung `ShortcutsModal.tsx` nếu cần phản ánh chính xác phím tắt hiện có.
