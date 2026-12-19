# Design: Obsidian-like Navigation & Knowledge Graph (Hướng A)

**Date:** 2026-12-19  
**Scope:** Phân hệ Markdown (`src/features/markdown/`, `src/store/useMarkdownStore.ts`, `src-tauri/src/markdown/`, `src-tauri/src/commands/markdown.rs`)

---

## 1. Mục tiêu

Nâng cấp trải nghiệm điều hướng và liên kết tri thức của phân hệ Markdown lên gần với Obsidian mà vẫn giữ triết lý **nhẹ, nhanh, 100% offline-first** và không phá vỡ mô hình song song **Kho tài liệu (Vault/Link)** + **Git Repo**:

1. **Quick Switcher (`Ctrl+O`)**: Mở nhanh bất kỳ tài liệu `.md` nào xuyên suốt Vault và các Repo bằng fuzzy search, lọc theo nguồn, hỗ trợ tạo nhanh note mới nếu chưa tồn tại.
2. **Command Palette (`Ctrl+P`)**: Thực thi nhanh mọi lệnh của phân hệ Markdown từ bàn phím (đổi chế độ xem, mở/đóng panel, chèn bảng/công thức, thao tác Git, tạo note, v.v.).
3. **Wikilinks `[[...]]`**:
   - Autocomplete khi gõ `[[` trong CodeMirror 6 (gợi ý tất cả note từ index hợp nhất, kèm nguồn).
   - Hỗ trợ đầy đủ `[[tên]]`, `[[tên|alias]]`, `[[tên#heading]]`, `[[tên#heading|alias]]` và dạng escape `[[tên\|alias]]` (để dùng được trong ô bảng GFM mà không bị tách cột).
   - Click (hoặc `Ctrl+Click` / `Cmd+Click` trong Editor) để nhảy tới note đích (và cuộn tới `#heading` nếu có); nếu trùng tên thì ưu tiên đường dẫn gần nhất hoặc mở hộp chọn khi ngang khoảng cách; nếu chưa tồn tại thì tạo note mới (tự làm sạch tên file khỏi ký tự cấm trên Windows như `:`, `?`, `*`, `"`, `<`, `>`, `|`).
   - Render đẹp trong Preview (trong app: click nhảy note; trong **Browser Live Preview**: hiển thị kiểu wikilink chỉ đọc vì server preview hoạt động theo từng tab, không điều hướng xuyên tab/Vault).
4. **Backlinks & Outgoing Links**: Panel xem liên kết ngược (những note nào đang trỏ tới note hiện tại, kèm dòng ngữ cảnh) và liên kết đi từ note hiện tại; cập nhật tức thì khi đang gõ nhờ map chỉ mục sẵn trong store.
5. **`#tag` Index & Tag Pane**: Trích xuất `#tag` (kể cả nested tag `#dev/rust`) từ nội dung và YAML frontmatter; xem cây/danh sách tag kèm số lượng, lọc theo nguồn (`Tất cả` / `Vault` / từng `Repo`), bấm tag để xem và mở nhanh các note chứa tag.

### Không nằm trong phạm vi / Giới hạn đã biết (chặng này)
- **Đổi tên / di chuyển file không tự cập nhật wikilink** ở các file khác (sẽ cân nhắc ở chặng sau).
- **Embed/Transclusion `![[...]]`**, Graph View, Hover Page Preview, Live Preview WYSIWYG, Fold Heading/List, Properties UI, Multi-pane Split.
- **Browser Live Preview**: wikilink chỉ hiển thị trực quan (không bấm chuyển tab/Vault trực tiếp trên trình duyệt ngoài).
- Không thêm bảng SQLite migration mới.

---

## 2. Kiến trúc & Cách tiếp cận đã chọn

### Các phương án đã cân nhắc
- **Cách 1 (Đã chọn): Rust Incremental Index + mtime Cache + Frontend Live RAM Patch.**  
  Không cần migration SQLite, không bao giờ lệch dữ liệu khi file Repo thay đổi ngoài app (`git pull`, `git checkout`, VS Code), quét cực nhanh phía Rust.
- **Cách 2 (Loại): Lưu `md_links` / `md_tags` trong SQLite.**  
  Phức tạp hoá đồng bộ 2 chiều với Git/OS, dễ bị stale và cần cơ chế dọn rác DB.

### 2.1 Kiến trúc Knowledge Index phía Rust (`src-tauri/src/markdown/index.rs`)

Giữ một `Mutex<KnowledgeIndexCache>` trong `MarkdownState`:
- **Cấu trúc mỗi mục (`MdIndexedNote`)**:
  - `key`: chuỗi định danh duy nhất (`standalone:<docId>` hoặc `repo:<repoId>:<relPath>`)
  - `sourceKind`: `"standalone"` | `"repo"`
  - `sourceLabel`: `"Vault"` / `"Link"` | tên Repo (`repo.name`)
  - `docId`: `Option<String>`
  - `repoId`: `Option<String>`
  - `relPath`: `Option<String>` (với Repo là đường dẫn tương đối trên đĩa; với Standalone là đường dẫn thư mục ảo trong Vault, ví dụ `Work/Plans/note.md`, dùng để tính khoảng cách thư mục khi phân giải trùng tên)
  - `title`: tên hiển thị (với standalone là `doc.title`; với repo là tên file bỏ `.md`)
  - `stem`: tên file không đuôi `.md` (viết thường để so khớp case-insensitive)
  - `mtimeMs`: `i64`
  - `headings`: `Vec<MdIndexedHeading>` (`text`, `slug`, `lineNumber`)
  - `links`: `Vec<MdExtractedLink>` (`target`, `heading`, `alias`, `lineNumber`, `context`)
  - `tags`: `Vec<String>` (đã chuẩn hoá bỏ `#`, giữ nguyên cấp nested `a/b`, bỏ trùng)
- **Cache `mtime` theo từng loại nguồn**:
  - **Repo files & Standalone `link` docs**: dùng `mtime_ms` thật của file trên đĩa.
  - **Standalone `vault` docs**: dùng `mtime_ms` thật của file trong `md_vault/` (fallback sang `md_documents.updated_at` nếu cần). Đồng thời kiểm tra `title` / đường dẫn thư mục ảo nếu đổi tên/di chuyển trong DB.
- **Hợp đồng trả về của `md_scan_knowledge_index`**:
  - Tham số: `full: bool`, `changedRepoId: Option<String>`, `changedRelPaths: Option<Vec<String>>`, `changedDocId: Option<String>`.
  - **`full = true`**: quét toàn bộ (bỏ qua đọc nội dung các file có `mtime_ms` khớp cache, xoá key không còn tồn tại), sau đó **luôn trả về snapshot đầy đủ** (`isFull: true`, `notes: Vec<MdIndexedNote>`, `removedKeys: []`) lấy từ cache Rust.
  - **`full = false`**: chỉ quét lại đúng các file nằm trong danh sách thay đổi (watcher / save / rename / delete) và **chỉ trả về delta** (`isFull: false`, `notes: updatedNotes`, `removedKeys: Vec<String>`).

### 2.2 Quy tắc Parser (khớp 100% giữa Rust & TypeScript qua bộ Fixture JSON chung)

Để tránh hai parser (Rust & TS) lệch nhau theo thời gian, dùng **bộ fixture chung** tại `docs/superpowers/fixtures/knowledge-parser-fixtures.json` (chứa các trường hợp mẫu đầu vào Markdown và kết quả kỳ vọng `links`, `tags`, `headings`), chạy test cho cả Rust (`cargo test`) và TypeScript (`node`).

Thuật toán quét tuần tự giống hệt nhau ở hai bên:
1. **YAML Frontmatter** (chỉ khi dòng 1 là `---` và có dòng đóng `---`):
   - Đọc cả khoá `tags:` lẫn `tag:` (không phân biệt hoa thường).
   - Hỗ trợ đầy đủ 3 định dạng:
     - Inline list: `tags: [dev, rust/tauri, "#note"]`
     - Inline comma-separated: `tags: dev, rust/tauri, #note`
     - YAML block list:
       ```yaml
       tags:
         - dev
         - "#rust/tauri"
       ```
   - Tự loại dấu `#` ở đầu nếu có, loại ngoặc kép/nháy đơn, chuẩn hoá như quy tắc tag bên dưới.
2. **Bỏ qua Fenced Code Block & Inline Code**:
   - Theo dõi trạng thái fence (```` ``` ```` hoặc `~~~` ở đầu dòng với độ dài ≥ 3). Trong fence bỏ qua hoàn toàn wikilink, tag và heading.
   - Trên từng dòng ngoài fence, tách/bỏ qua mọi đoạn nằm trong inline code (`` `...` `` có cùng số dấu backtick mở/đóng) trước khi quét wikilink và tag.
3. **Trích Heading**:
   - Dòng bắt đầu bằng `#{1,6}\s+(.+)` (ngoài fence) → lưu `text`, `slug`, `lineNumber`.
4. **Trích Wikilink (quét tay, KHÔNG dùng lookbehind)**:
   - Duyệt tìm `[[` trên từng đoạn văn bản ngoài inline code:
     - Kiểm tra ký tự ngay trước `[[`: nếu là `!` (embed `![[...]]`) hoặc `\` (escaped `\[[`) → bỏ qua.
     - Tìm `]]` đóng gần nhất trên cùng dòng. Nội dung bên trong rỗng hoặc chứa `[` → bỏ qua.
     - Hỗ trợ cả `\|` (trong bảng GFM) lẫn `|` thường để tách `alias`: tách theo dấu `|` đầu tiên (nếu trước nó là `\` thì bỏ luôn `\`).
     - Phần trước `|` tách theo `#` đầu tiên thành `target` và `heading` (nếu có). Trim cả hai; nếu `target` rỗng (ví dụ `[[#heading]]` nội bộ hoặc `[[]]`) thì bỏ qua với cross-note link (hoặc ghi nhận tuỳ quy ước: với `[[target]]` yêu cầu `target` khác rỗng).
5. **Trích `#tag` trong nội dung (Unicode chuẩn)**:
   - Chỉ nhận `#` đứng ở đầu dòng hoặc ngay sau khoảng trắng / dấu ngoặc mở `(`, `[`, `{`, `,`, `;`.
   - Thân tag chỉ gồm ký tự thuộc nhóm `[\p{L}\p{N}_/-]` (TS dùng cờ `u`; Rust dùng `char::is_alphabetic() || char::is_numeric() || matches!(c, '_' | '/' | '-')`).
   - Cắt bỏ mọi dấu `-` hoặc `/` ở cuối tag.
   - **Bắt buộc** có ít nhất 1 ký tự không phải chữ số (`\p{L}` hoặc `_`) để loại màu hex `#123456`, số thứ tự `#123`, và loại `#!/bin/bash` hay `# Heading`.

### 2.3 Chống Race Condition & Tối ưu Hiệu năng trong Store

- **Watcher debounce (250 ms)**: Gom `relPaths` theo `repoId` trong 250 ms trước khi gọi `md_scan_knowledge_index(full: false, ...)` để chịu được bão sự kiện `git checkout`.
- **Chống race giữa live RAM patch và kết quả quét Rust**:
  - Khi nhận kết quả từ `md_scan_knowledge_index`, **bỏ qua ghi đè** đối với bất kỳ `key` nào đang mở trong một tab có `isDirty === true` (vì bản trên RAM mới hơn bản đĩa). Khi tab đó được lưu (`saveTab`), `isDirty` trở về `false` và lần quét tăng dần sau save sẽ đồng bộ bình thường.
- **Map tra cứu sẵn cho Backlinks & Wikilink ($O(1)$)**:
  - Trong `useMarkdownStore`, duy trì các cấu trúc phụ được cập nhật cục bộ theo từng note thay đổi (không duyệt toàn bộ index mỗi lần gõ):
    - `notesByKey: Record<string, MdIndexedNote>`
    - `keysByNeedle: Record<string, string[]>` (ánh xạ `stem` / `title.toLowerCase()` → danh sách `key` ứng viên)
    - `backlinksByTarget: Record<string, MdBacklinkHit[]>` (ánh xạ `targetNeedle` → danh sách backlink gồm `sourceKey`, `sourceTitle`, `sourceLabel`, `lineNumber`, `context`, `heading`)
  - Khi live patch tab đang gõ (debounce 250 ms), chỉ gỡ các entry cũ của riêng `activeKey` khỏi `backlinksByTarget` và chèn các entry mới của `activeKey`.

### 2.4 Phân giải Wikilink (`src/features/markdown/knowledge/wikilink.ts`)

Khi mở `[[target#heading|alias]]` từ `sourceNote`:
1. Chuẩn hoá `needle = target.trim().toLowerCase().replace(/\.md$/i, "")`.
2. Tìm ứng viên từ `notesByKey` / `keysByNeedle`:
   - Nếu `target` chứa `/`: khớp theo hậu tố đường dẫn tương đối (`relPath` bỏ `.md`, áp dụng cho cả Repo lẫn đường dẫn thư mục ảo của Vault).
   - Ngược lại: tra trực tiếp `keysByNeedle[needle]`.
3. **Tính khoảng cách thư mục khi trùng tên**:
   - Với **Repo**: dùng `relPath` trên đĩa.
   - Với **Standalone Vault**: dùng đường dẫn cây thư mục ảo (`md_folders`) của tài liệu, không dùng đường dẫn đĩa `md_vault/<uuid>.md`.
   - Ưu tiên: cùng nguồn + độ dài tiền tố thư mục chung lớn nhất > cùng nguồn > khác nguồn.
   - Nếu có 1 ứng viên thắng rõ ràng → mở ngay; nếu ≥ 2 ứng viên ngang điểm cao nhất → mở `WikilinkDisambigModal`.
4. **Tạo note mới khi đích chưa tồn tại**:
   - Làm sạch tên file (loại bỏ/thay thế ký tự cấm trên Windows `<>:"/\|?*` và ký tự điều khiển; nếu `target` có `/` trong Repo thì giữ cấu trúc thư mục hợp lệ sau khi làm sạch từng phân đoạn, chặn `..`).
   - Tạo file `.md` mới trong cùng thư mục của Repo hiện tại (nếu đang ở Repo) hoặc trong cùng thư mục ảo hiện tại của Vault (nếu đang ở Standalone) và mở luôn.

---

## 3. Thiết kế giao diện & Phím tắt

- **Phạm vi phím tắt an toàn**:
  - Chỉ lắng nghe `Ctrl+O` / `Cmd+O` và `Ctrl+P` / `Cmd+P` khi phân hệ Markdown đang active (component `MarkdownWorkspace` đang mount), luôn gọi `e.preventDefault()` để chặn hộp thoại Print mặc định của WebView2/trình duyệt.
  - Trong CodeMirror 6 dùng `Mod-` để tương thích cả Linux/Windows (`Ctrl`) và macOS (`Cmd`).

| Tính năng | Phím tắt / Vị trí | Hành vi chính |
|---|---|---|
| **Quick Switcher** | `Ctrl+O` (và nút kính lúp trên thanh tab) | Modal nổi: ô tìm fuzzy theo tên & đường dẫn, bộ lọc nguồn (`Tất cả` / `Vault` / từng `Repo`), dùng `↑/↓` + `Enter` để mở; có mục *"Tạo ghi chú mới: `<query>`"*. |
| **Command Palette** | `Ctrl+P` | Modal nổi: gom toàn bộ lệnh Markdown (đổi chế độ xem, tạo note, mở Quick Switcher, bật/tắt Outline/Backlinks/Tags/Git/Search, chèn bảng, công thức, Browser Preview, Lưu, Viết tắt...), lọc fuzzy, hiển thị phím tắt. |
| **Wikilink Autocomplete** | Gõ `[[` trong Editor | Tích hợp vào `@codemirror/autocomplete` song song với snippet `/`. Gợi ý note kèm badge nguồn (`Vault` / tên Repo). `Ctrl+Click` / `Cmd+Click` trên `[[...]]` mở link. |
| **Backlinks & Outgoing Links** | Panel phải (tab cạnh **Mục lục**) | 2 mục thu gọn được: **Liên kết đến đây (Backlinks)** kèm ngữ cảnh dòng (bấm nhảy đúng dòng) và **Liên kết đi (Outgoing Links)** phân biệt đã có / chưa có file. |
| **Tag Pane** | Tab mới ở Sidebar trái (`Git` · `Tìm` · `Thẻ`) | Bộ lọc nguồn (`Tất cả` / `Vault` / từng `Repo`), ô lọc tag, danh sách `#tag` kèm số lượng note (hỗ trợ nested tag `a/b`), bấm tag xổ danh sách note để mở nhanh. |
