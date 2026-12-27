# Design: Nâng cấp Soạn thảo & Preview Markdown — Đợt 2

**Ngày:** 2026-12-27  
**Phạm vi:** Đợt 2 trong lộ trình 3 đợt — bổ sung nút Undo/Redo, chèn mẫu Mermaid, chèn ảnh từ máy (lưu vào `assets/`, không dùng Base64), và nút Copy Code + nhãn ngôn ngữ trên Preview. Giữ nguyên CodeMirror 6, pipeline `unified` và theme token của app.

---

## 1. Mục tiêu & Hiện trạng

| Tính năng | Hiện trạng trong app | Cần làm ở Đợt 2 |
| :--- | :--- | :--- |
| **Undo / Redo** | Đã có `history()` + `historyKeymap` trong `CodeMirrorEditor.tsx` (tạo `EditorState` mới theo từng `tab.id` nên lịch sử tách biệt hoàn toàn giữa các tab) | Expose `undo()`/`redo()` trên `MarkdownEditorHandle`, đọc `undoDepth`/`redoDepth` từ state của tab hiện tại, thêm 2 nút trên `EditorToolbar` |
| **Mermaid mẫu** | Đã render SVG Mermaid trong `markdownRenderer.ts` (`securityLevel: strict`) | Thêm 6 mẫu Mermaid (`mermaidTemplates.ts`, kiểm chứng cú pháp bằng `mermaid.parse`), popover chọn mẫu ngoài vùng cuộn trên `EditorToolbar`, `insertBlock` không ghi đè vùng chọn |
| **Chèn ảnh (`assets/`)** | Đã có `md_save_pasted_image` + `save_image_bytes` trong `src-tauri/src/markdown/vault.rs`: hỗ trợ `png`, `jpg`/`jpeg`, `webp`, `gif`, `avif`, `bmp` (không hỗ trợ `svg`); sinh tên duy nhất `img-{now_ms}-{uuid8}.{ext}` bằng `write_atomic` (không trùng tên) | Thêm nút chọn ảnh raster (loại bỏ SVG) trên `EditorToolbar`, lưu snapshot `tabId`/`docId`/vị trí con trỏ trước `await` để không chèn nhầm tab, chèn `![alt](./assets/...)` |
| **Copy Code** | Chưa có | Gắn thanh đầu khối mã (nhãn ngôn ngữ + nút `Sao chép` / `Đã sao chép` / `Lỗi sao chép`) ở tầng DOM `MarkdownPreviewPane`, giữ nguyên header khi re-render mà `html` không đổi, ẩn khi in (`@media print`) |

---

## 2. Phương án kiến trúc (Đã duyệt Phương án A cho cả hai)

### 2.1. Copy Code trên Preview — Phương án A (DOM enhancement trong `MarkdownPreviewPane`)
- Giữ `markdownRenderer.ts` sinh HTML sạch (không chèn `<button>` tương tác), đảm bảo Browser Preview và Đợt 3 (Xuất `.html`, Copy HTML) không bị dính nút thừa.
- Trong `MarkdownPreviewPane.tsx`:
  - `useEffect` chạy theo `[html]` gọi `enhanceCodeBlocksInContainer(contentRef.current, ...)`.
  - **Không mất header khi re-render mà `html` không đổi**: `useEffect` chỉ phụ thuộc `[html]`, hàm cleanup chỉ hủy các `setTimeout` reset nhãn nút (không gỡ `.md-code-toolbar` khỏi DOM), và `enhanceCodeBlocksInContainer` có tính idempotent (bỏ qua `<pre>` đã gắn `.md-code-block`).
  - **Xử lý lỗi clipboard**: bọc `navigator.clipboard.writeText(code)` trong `try / catch` (và kiểm tra `navigator.clipboard?.writeText`), nếu lỗi hiển thị `"Lỗi sao chép"` trên nút trong 1.8 giây thay vì ném unhandled rejection.
  - Ẩn `.md-code-toolbar` trong `@media print`.

### 2.2. Chèn ảnh lưu vào `assets/` (không dùng Base64) — Phương án A (Tái sử dụng `md_save_pasted_image`)
- **Kiểm tra thực tế `src-tauri/src/markdown/vault.rs`**:
  - `normalize_image_ext` hỗ trợ: `png`, `jpg`/`jpeg`, `webp`, `gif`, `avif`, `bmp`. **SVG không nằm trong danh sách** (sẽ bị ép về `.png` và có rủi ro XSS) → **chỉ chấp nhận ảnh raster** (`png`, `jpg`, `jpeg`, `webp`, `gif`, `avif`, `bmp`).
  - `save_image_bytes` tạo tên file `img-{now_ms}-{uuid_v4_8chars}.{clean_ext}` và ghi nguyên tử (`write_atomic`) → **không bị ghi đè khi trùng tên**.
  - Giới hạn dung lượng phía frontend `<= 15 MB` (an toàn dưới ngưỡng 25 MB của Rust).
- **Chống chèn nhầm tab khi `await`**:
  - Trước khi `await file.arrayBuffer()` và `await markdownApi.savePastedImage(...)`, lưu lại snapshot `{ tabId, sourceKind, docId, repoId, relPath }` và khoảng chọn `{ from, to }` của tab hiện tại.
  - Sau khi `await` xong, kiểm tra `useMarkdownStore.getState().activeTabId === snapshot.tabId` (và với paste ảnh trong `CodeMirrorEditor`, kiểm tra `viewRef.current === view`): chỉ chèn nếu người dùng vẫn đang ở đúng tab đó; nếu đã chuyển tab thì bỏ qua chèn (không ghi nhầm sang tab khác).

---

## 3. Thiết kế chi tiết Đợt 2

### 3.1. Undo / Redo (`CodeMirrorEditor.tsx`, `EditorToolbar.tsx`, `MarkdownWorkspace.tsx`)
- `MarkdownEditorHandle` bổ sung:
  - `undo: () => boolean`
  - `redo: () => boolean`
  - `getSelectionRange: () => { from: number; to: number } | null`
  - `insertBlock: (block: string) => void`
- `CodeMirrorEditorProps` bổ sung `onHistoryChange?: (canUndo: boolean, canRedo: boolean) => void`.
  - Đọc `undoDepth(state) > 0` và `redoDepth(state) > 0` trực tiếp từ `EditorState` của tab hiện tại khi mount và sau mỗi `docChanged`.
  - Vì `CodeMirrorEditor` khởi tạo `EditorState` mới (cùng `history()` mới) theo `[tab.id]`, lịch sử undo/redo không bao giờ lẫn giữa các tab.
- `EditorToolbar`: thêm `Undo2` (`Hoàn tác (Ctrl+Z)`) và `Redo2` (`Làm lại (Ctrl+Y / Ctrl+Shift+Z)`) trong cụm trái, `disabled` theo `canUndo`/`canRedo`.

### 3.2. Chèn Mermaid mẫu (`mermaidTemplates.ts`, `markdownActions.ts`, `EditorToolbar.tsx`)
- Tạo `src/features/markdown/editor/mermaidTemplates.ts` với 6 mẫu: `Flowchart`, `Sequence`, `Class`, `State`, `ER Diagram`, `Gantt`.
- `insertBlockAtCursor(view, block)` trong `markdownActions.ts`:
  - **Không ghi đè vùng chọn**: lấy vị trí `anchorPos = selection.main.to`. Nếu dòng chứa `anchorPos` đang có nội dung, chèn sau cuối dòng đó (`line.to`) với tiền tố `\n\n`; nếu dòng trống, chèn trực tiếp tại `line.from`. Con trỏ đặt vào nội dung bên trong khối vừa chèn.
- `EditorToolbar`: thêm nút **Mermaid** (`Workflow`) trong cụm trái; popover chọn mẫu neo ở ngoài vùng `overflow-x-auto` (dùng `anchorLeft`, đóng bằng `Escape` với `e.preventDefault()`).

### 3.3. Chèn ảnh từ máy (`imageInsert.ts`, `EditorToolbar.tsx`, `MarkdownWorkspace.tsx`)
- Tạo `src/features/markdown/editor/imageInsert.ts`:
  - `MAX_INSERT_IMAGE_BYTES = 15 * 1024 * 1024`
  - `ACCEPT_IMAGE_ATTR = "image/png,image/jpeg,image/webp,image/gif,image/avif,image/bmp"`
  - `sanitizeImageAlt(filename)`, `extractImageExtension(filename, mimeType)`, `validateImageFile(file)` (từ chối SVG, file không phải ảnh, hoặc > 15 MB).
  - `buildImageMarkdown(alt, relPath)` → `![${alt}](${relPath})`.
- `EditorToolbar`: thêm nút `ImagePlus` (`Chèn ảnh vào assets/`) + `<input type="file" accept={ACCEPT_IMAGE_ATTR} className="hidden" />`.

### 3.4. Kiểm tra bố cục Toolbar ở cửa sổ hẹp
- Cả 4 nút mới (`Undo`, `Redo`, `Chèn ảnh`, `Mermaid`) đều nằm trong cụm trái `min-w-0 flex-1 overflow-x-auto` (có `shrink-0` trên từng nút).
- Popover của `ColorPicker`, `TableGridPicker` và `Mermaid` đều render **ngoài** vùng `overflow-x-auto` (cùng `anchorLeft` được kẹp theo chiều rộng toolbar), và nút `⋯` + cụm phải (`Sync`, `Chế độ xem`, `Trình duyệt`, `Tập trung`) luôn `shrink-0` không bị đẩy xuống dòng hay cắt mất ở cửa sổ hẹp.

### 3.5. Copy Code trên Preview (`codeBlockEnhance.ts`, `MarkdownPreviewPane.tsx`, `markdownPreview.css`)
- Tạo `src/features/markdown/preview/codeBlockEnhance.ts`:
  - `extractCodeLanguage(className: string): string`
  - `enhanceCodeBlocksInContainer(container: HTMLElement, onCopy: (code: string) => Promise<void>)`: gắn `.md-code-block` + `.md-code-toolbar` (idempotent), xử lý `try / catch` khi copy (`Sao chép` → `Đã sao chép` hoặc `Lỗi sao chép` trong 1.8s), trả về hàm cleanup chỉ hủy timers.
- Cập nhật `markdownPreview.css` theo theme token app + ẩn `.md-code-toolbar` trong `@media print`.

---

## 4. Kiểm chứng & Unit Test
1. `mermaidTemplates.test.ts`: kiểm tra tất cả 6 mẫu Mermaid bằng `mermaid.parse(...)` (hoặc trình phân tích Mermaid), kiểm tra `insertBlockAtCursor` **không ghi đè vùng chọn** đang bôi đen.
2. `imageInsert.test.ts`: kiểm tra hỗ trợ `png/jpg/webp/gif/avif/bmp`, **từ chối `svg`**, từ chối file > 15 MB, làm sạch `alt`, và kiểm tra điều kiện guard chống chèn nhầm tab sau `await`.
3. `codeBlockEnhance.test.ts`: kiểm tra `extractCodeLanguage`, idempotency (gọi lại không nhân đôi header / không mất header), xử lý lỗi clipboard (`Lỗi sao chép`), và xác nhận `renderMarkdown` không chèn `<button>` vào HTML.
4. `editorCompartments.test.ts`: bổ sung test `undo`/`redo` + `undoDepth`/`redoDepth` tách biệt giữa 2 tab độc lập.
5. `npm test && npm run typecheck && npm run build`.
