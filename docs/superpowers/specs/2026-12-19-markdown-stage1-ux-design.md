# Design: Markdown Stage 1 — Fold, Properties UI, Hover Preview & Rename Link Sync

**Date:** 2026-12-19  
**Scope:** Phân hệ Markdown (`src/features/markdown/`, `src/store/useMarkdownStore.ts`)  
**Tiếp nối:** [2026-12-19-markdown-obsidian-pkm-design.md](./2026-12-19-markdown-obsidian-pkm-design.md)

---

## 1. Mục tiêu & Thứ tự triển khai

Hoàn thiện 4 tính năng theo thứ tự rủi ro từ thấp đến cao (không thêm dependency ngoài hay migration SQLite):

1. **Fold / Collapse** (Heading, List, Code Fence, Frontmatter) + lưu/khôi phục trạng thái gập theo từng tab.
2. **Properties UI** (Frontmatter trực quan, sửa từng dòng/đoạn để không làm mất comment/map lồng nhau, áp dụng qua transaction của CodeMirror).
3. **Hover Page Preview** (sanitized, resolve ảnh theo note đích, tối đa 1 tầng, hỗ trợ `Ctrl+Hover` 200 ms và hover thường 500 ms).
4. **Tự cập nhật Wikilink khi Rename / Move file** (chụp snapshot trước khi rename, lọc theo kết quả `resolveWikilink`, báo rõ file lệch `mtime`).

### Ngoài phạm vi Chặng 1
- Không tự cập nhật link khi **đổi tên / di chuyển thư mục** (chỉ hỗ trợ đổi tên/di chuyển file `.md`/`.mdx`).
- Không tự cập nhật **link Markdown thường** `[chữ](old.md)` (chỉ áp dụng cho wikilink `[[...]]`).

---

## 2. Thiết kế chi tiết

### 2.1 Fold / Collapse (`src/features/markdown/editor/markdownFold.ts`)
- Bật `foldGutter` + `foldKeymap` từ `@codemirror/language`.
- Dùng **syntax tree** (`syntaxTree(state)`) của `@codemirror/lang-markdown` (tránh quét dòng $O(n^2)$ trên file dài):
  - Tận dụng node sẵn có cho `FencedCode`, `Blockquote`, `ListItem`.
  - Bổ sung `foldService` dựa trên `syntaxTree` cho:
    - **Khối YAML Frontmatter (`--- ... ---` ở dòng 1)**: gập nguyên khối frontmatter thành 1 dòng gọn.
    - **Heading ATX (`ATXHeading1..6`)**: duyệt node anh em kế tiếp ở cấp document trong syntax tree đến heading tiếp theo có cấp `<= level` (bỏ dòng trống cuối).
- **Lưu & khôi phục trạng thái gập theo từng tab**:
  - Giữ map `foldedLinesByTab: Map<string, number[]>` (danh sách số dòng đầu của các vùng đang gập) trong module editor; khi chuyển tab và tạo lại `EditorView`, tự động `foldEffect.of(...)` khôi phục đúng các vùng đã gập.
- Thêm 2 lệnh vào **Command Palette**: *Gập tất cả* (`foldAll`) và *Mở tất cả* (`unfoldAll`).

### 2.2 Properties UI (`src/features/markdown/knowledge/frontmatter.ts` + `PropertiesBar.tsx`)
- **Bảo toàn dữ liệu tuyệt đối (Surgical line-range editing)**:
  - Parser phân tích khối YAML đầu file thành danh sách `FrontmatterEntry`, mỗi mục lưu chính xác vị trí byte/ký tự (`from`, `to`) trong tài liệu gốc.
  - Các kiểu chỉnh sửa được: `tags` (`tag`/`tags` — chip list), `list` (mảng đơn giản như `aliases`), `boolean` (`true`/`false` không nháy), `date` (`YYYY-MM-DD`), `text` (chuỗi đơn dòng).
  - **Khoá không hiểu kiểu** (map lồng nhau, block scalar `|`/`>`, mảng object) hiển thị **chỉ đọc** và giữ nguyên từng byte; **comment (`# ...`) và thứ tự khoá được giữ nguyên 100%**.
  - Khi sửa 1 khoá: chỉ tạo một thay đổi `{ from, to, insert }` đúng đoạn của khoá đó (diff đúng 1 dòng/đoạn).
  - **Quoting an toàn**: chuỗi chứa `:`, `#`, ngoặc vuông/nhọn, khoảng trắng đầu/cuối, hoặc trông giống boolean/số (`"true"`, `"false"`, `"2026"`, `"1.0"`) khi có kiểu `text` sẽ được bọc dấu nháy kép `"..."` khi serialize.
- **Sửa qua Transaction của CodeMirror**:
  - `CodeMirrorEditor` cung cấp method `replaceRange(from, to, insert)` dispatch một `Transaction` duy nhất lên `EditorView` → giữ trọn vẹn lịch sử Undo/Redo (`Ctrl+Z`) và vị trí con trỏ của người dùng.
- **Một nguồn sự thật cho frontmatter tag**:
  - `src/features/markdown/knowledge/parser.ts` gọi trực tiếp `parseFrontmatterTags` từ `frontmatter.ts` và vẫn chạy qua bộ fixture chung với Rust (`knowledge-parser-fixtures.json`).

### 2.3 Hover Page Preview (`src/features/markdown/components/HoverPreviewPopover.tsx`)
- **Kích hoạt**:
  - `Ctrl+Hover` / `Cmd+Hover` trên `.md-wikilink` (Preview) hoặc `.cm-md-wikilink` (Editor): độ trễ **200 ms**.
  - Hover thường (không giữ phím, bật mặc định và tắt/bật được trong Command Palette): độ trễ **500 ms** để dễ khám phá mà không gây phiền khi lướt chuột.
- **Bảo mật XSS & đường dẫn ảnh**:
  - Render qua đúng pipeline `renderMarkdown(...)` có `rehype-sanitize` chặt chẽ như Preview chính (`browserPreviewMode: true` để các wikilink bên trong popover chỉ hiển thị tĩnh, **tối đa 1 tầng**, không kích hoạt hover lồng nhau).
  - `resolveAssetUrl` tính theo `targetNote` (`targetNote.sourceKind === "standalone" ? targetNote.docId : targetNote.repoId`), không dùng scope của note nguồn.
- **Cache nhẹ**:
  - Tab đích đang mở → lấy thẳng `tab.content` từ RAM.
  - Note chưa mở → đọc bằng `markdownApi.readFile`, cache theo cặp `(targetNote.key, targetNote.mtimeMs)` lấy sẵn từ `knowledgeNotesByKey` (không cần gọi `stat` thêm).

### 2.4 Tự cập nhật Wikilink khi Rename / Move (`src/features/markdown/knowledge/renameLinks.ts` + `WikilinkRenameModal.tsx`)
- **Chụp snapshot TRƯỚC khi đổi tên**:
  - Trước khi gọi `markdownApi.renameDoc` / `markdownApi.repoRenameEntry`, chụp lại `(oldNote, preNotesByKey, preKeysByNeedle, preBacklinksByTarget)` để không bị mất dữ liệu khi File Watcher bắn sự kiện làm key cũ biến mất.
- **Chỉ sửa link thực sự trỏ tới note bị đổi tên (theo kết quả resolve)**:
  - Với mỗi note nguồn trong danh sách backlinks đã chụp, duyệt từng wikilink (dùng bộ quét tay bỏ qua code fence & inline code, giữ nguyên `#heading`, `|alias`, `\|alias`):
    - Gọi `resolveWikilink(link.target, sourceNote, preNotesByKey, preKeysByNeedle)`.
    - **Chỉ sửa** khi kết quả là `{ status: "resolved", note }` và `note.key === oldNote.key`.
    - Nếu chỉ **move mà không đổi tên** và `link.target` không chứa `/` (ví dụ `[[old]]`), kiểm tra lại xem sau khi move `[[old]]` có vẫn resolve duy nhất tới note đích không; nếu vẫn đúng thì **không cần sửa**.
  - Nếu tổng số link thực sự cần sửa = 0 → **không hiện modal**.
- **Bảo vệ cú pháp tên Vault doc**:
  - Khi đổi tên Standalone doc, cảnh báo / loại bỏ ký tự phá cú pháp wikilink (`|`, `#`, `[`, `]`) nếu người dùng nhập vào title.
- **Ghi an toàn & xử lý lệch `expectedMtimeMs`**:
  - Tab đang mở & **dirty**: patch trên RAM (giữ `isDirty = true`).
  - Tab đang mở & **sạch**: patch và lưu (`saveTab`).
  - File đang đóng: đọc → rewrite → ghi với `expectedMtimeMs`. Nếu gặp lỗi `CONFLICT:` (file vừa đổi ngoài đĩa) → **bỏ qua file đó** (không tự retry) và hiển thị rõ trong danh sách **"Không cập nhật được"** ngay trên modal.
