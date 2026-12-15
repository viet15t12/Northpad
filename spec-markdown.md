# SPEC: Phân hệ Soạn thảo Markdown & Quản lý Repo Git (Độc lập)

> Thuộc ứng dụng: **Northpad** (phân hệ độc lập song song với EPUB, PDF & Checklist)
> Nền tảng: **Tauri 2**, desktop (Linux / Windows / macOS)
> Trạng thái: **v0.3** — đã chốt các câu hỏi mở của v0.2 (mục 10), bổ sung mô tả thao tác Git trên UI, nút chức năng nâng cao và viết tắt; sẵn sàng triển khai P0
> Nguyên tắc cốt lõi: **Nhẹ · Nhanh · 100% Offline-first**, tách biệt hoàn toàn với EPUB/PDF/Checklist (CSDL, mã nguồn, lưu trữ), trải nghiệm soạn thảo Markdown mượt hơn VS Code cho cả ghi chú cá nhân lẫn repo Git.

### Thay đổi v0.3 (so với v0.2)

| Mục | Thay đổi |
|---|---|
| 3.2b (mới) | Mô tả chi tiết **thao tác Git trên giao diện app**: bố cục panel, từng nút, luồng thao tác, xác nhận, xử lý lỗi. |
| 3.7 (mới) | **Nút chức năng nâng cao**: đổi màu chữ/nền cho đoạn được chọn, chèn bảng bằng lưới chọn như MS Word + thanh công cụ bảng, **giao diện nổi nhập công thức** kiểu MathType. |
| 3.8 (mới) | **Cài đặt viết tắt (Text Expansion)**, ví dụ `/hi` → `hello Viet`. |
| 4 (SQLite) | Thêm bảng `md_snippets`; thêm khoá cài đặt vào `md_settings`. |
| 5, 6 | Thêm lệnh IPC (snippet, stash, amend...) và component mới. |
| 8, 9, 10 | Cập nhật lộ trình, rủi ro (sanitize màu) và câu hỏi cần xác nhận. |

### Thay đổi v0.2 (so với v0.1)

| Mục | Thay đổi |
|---|---|
| 3.1 (Repo) | Bộ lọc mặc định hiện thêm **file ảnh và SVG** (ngoài `.md` / `.mdx` / `.txt`). |
| 3.3 (Lưu file) | Repo mặc định **lưu thủ công**, nhưng **bật/tắt Auto-save riêng cho từng file**. |
| 3.6 (mới) | Hỗ trợ mở rộng Markdown **đầy đủ**, chia thành các giai đoạn nhỏ. |
| 4 (SQLite) | Thêm bảng `md_file_prefs` lưu Auto-save theo từng file. |
| 8 (Lộ trình) | Tách KaTeX/Mermaid/mở rộng thành các bước nhỏ gắn vào P1–P5. |
| 10 | Chuyển từ "câu hỏi mở" thành "quyết định đã chốt". |

---

## 1. Mục tiêu

Xây dựng phân hệ **Markdown** hoạt động độc lập bên trong Northpad (mục riêng trên thanh điều hướng bên trái), phục vụ trọn vẹn 2 kịch bản sử dụng phổ biến nhất của sinh viên, kỹ sư và người viết tài liệu kỹ thuật:

1. **Quản lý 2 loại kho tài liệu rõ ràng trong cùng một không gian làm việc**:
   - **Loại 1 — Tài liệu `.md` độc lập (Vault / Link)**: tổ chức theo cây thư mục ảo (tương tự phân hệ PDF), lưu trong đường dẫn cố định (`md_vault`) hoặc liên kết (`link`) tới file `.md` lẻ trên máy.
   - **Loại 2 — Kho Repo / Thư mục dự án (Git Workspace)**: gắn một hoặc **nhiều thư mục dự án** từ ổ cứng, hiển thị **cây thư mục thực tế** cho từng repo, mở nhiều file cùng lúc trong cùng một repo (hoặc xuyên repo), và **tương tác trực tiếp với Git** (status, diff, stage, commit, branch, pull/push).
2. **Trình soạn thảo CodeMirror 6 tối ưu thao tác hơn VS Code**: hỗ trợ đầy đủ cú pháp Markdown/GFM, phím tắt & thao tác thông minh (dán ảnh tự lưu, căn chỉnh bảng, toggle checklist, outline mục lục), **đa tab (Multi-tab)** mượt mà.
3. **3 chế độ xem trước linh hoạt**:
   - **Song song (Split View)**: 1 bên soạn thảo, 1 bên xem trước thời gian thực có đồng bộ cuộn.
   - **Chuyển đổi (Toggle View)**: soạn thảo tập trung toàn màn hình → nhấn nút/phím tắt để chuyển sang chế độ xem trước.
   - **Xem trên trình duyệt ngoài (Browser Live Preview)**: soạn trên Northpad, xem bản render trực tiếp trên Chrome/Firefox (tự động cập nhật tức thì qua local HTTP + SSE) — rất tiện cho màn hình phụ hoặc in ấn.

### Nguyên tắc độc lập với các phân hệ hiện có

| Lớp hệ thống | EPUB / PDF / Checklist (hiện có) | Phân hệ Markdown (mới) |
|---|---|---|
| Điều hướng UI | `Thư viện`, `Tài liệu PDF`, `Ghi chú`, `Checklist` | `Markdown` (workspace riêng biệt) |
| Frontend code | `src/features/library/`, `pdf/`, `checklist/` | `src/features/markdown/` |
| State & API | `useAppStore.ts`, `usePdfStore.ts` | `useMarkdownStore.ts`, `src/lib/markdownApi.ts` |
| Backend Rust | `src-tauri/src/epub/`, `pdf/`, `commands/` | `src-tauri/src/markdown/`, `commands/markdown.rs` |
| Bảng SQLite | `books`, `pdf_*`, `checklist_*` | Tiền tố `md_*` (Migration `005_markdown_module.sql`) |
| Truyền tải ảnh/asset | `esach-pdf://` | Custom Protocol `esach-md://` (phục vụ ảnh cục bộ trong Vault/Repo an toàn) |
| Thư mục lưu trữ | `books/`, `pdf_vault/` | `app_data_dir/md_vault/` (kèm `assets/`) |

> **Lưu ý về phân hệ `Ghi chú` hiện có (`NotesView`)**: giữ nguyên `NotesView` cho highlight/ghi chú gắn với sách EPUB; phân hệ `Markdown` mới là trình soạn thảo tài liệu `.md` đầy đủ, có thể bổ sung tính năng "Xuất/mở ghi chú sách sang Markdown" ở giai đoạn sau.

### Không nằm trong phạm vi (v1)

- Không thay thế IDE lập trình (không LSP, không debugger, không terminal tích hợp, không hệ thống plugin mở rộng).
- Không xây dựng Graph View hai chiều kiểu Obsidian (có thể cân nhắc wikilink nội bộ ở v2).
- Không giải quyết Git Merge Conflict 3-way phức tạp trong app (chỉ phát hiện file đang conflict, hiển thị cảnh báo và cho phép sửa trực tiếp conflict markers hoặc mở ngoài).
- Không đồng bộ cloud riêng (người dùng đồng bộ qua Git Repo hoặc gói backup cục bộ).
- Không chỉnh sửa ảnh/SVG trong app (chỉ xem; xem mục 3.1).

---

## 2. Kiến trúc công nghệ

| Thành phần | Lựa chọn | Vai trò & Lý do chọn |
|---|---|---|
| Lõi soạn thảo | **CodeMirror 6** (`@codemirror/view`, `@codemirror/state`, `@codemirror/lang-markdown`, `@codemirror/language-data`, `@codemirror/commands`, `@codemirror/search`) | Rất nhẹ, kiến trúc modular, hiệu năng cao với file hàng nghìn dòng, giữ toàn vẹn lịch sử Undo/Redo theo từng tab (`EditorState`), dễ mở rộng keymap/snippet/autocomplete cho Markdown. |
| Render Markdown Preview | **`unified` + `remark-parse` + `remark-gfm` + `remark-math` + `remark-rehype` + `rehype-katex` + `rehype-highlight` + `rehype-sanitize`** (hoặc `markdown-it` + plugins) | Chuẩn hóa GFM (bảng, task list, strikethrough, autolink), công thức toán KaTeX, tô màu cú pháp code block, gắn thuộc tính `data-source-line` cho mọi block để **đồng bộ cuộn 2 chiều** và chống XSS. |
| Biểu đồ | **`mermaid` (lazy-loaded)** | Chỉ nạp động khi tài liệu có block ```` ```mermaid ```` để không làm chậm thời gian mở app. |
| Tương tác Git | **Rust `std::process::Command` gọi CLI `git` hệ thống** (chạy bất đồng bộ trên worker thread) | Tự tận dụng sẵn cấu hình `git config`, SSH key, credential manager, GPG signing của máy người dùng; **không** kéo theo `libgit2` nặng và lỗi xác thực HTTPS/SSH cross-platform. Nếu máy chưa cài `git`, repo vẫn mở và sửa file bình thường (chỉ ẩn/tắt panel Git kèm hướng dẫn). |
| Theo dõi file thay đổi | **Crate `notify` (Rust)** với debounce 200 ms | Tự động cập nhật cây thư mục và trạng thái Git khi file trong Repo thay đổi từ bên ngoài (VS Code, `git pull`, terminal). |
| Phục vụ ảnh cục bộ trong app | **Tauri Custom URI Protocol `esach-md://`** | Cho phép thẻ `<img>` trong Preview hiển thị ảnh tương đối (`./assets/img.png`) thuộc Vault hoặc Repo mà không phải mở rộng `assetProtocol` ra toàn bộ ổ cứng. |
| Xem trước trên trình duyệt | **Local HTTP + SSE server thuần Rust** (`tiny_http` hoặc `axum`/`hyper` nhẹ trên `127.0.0.1:0`) | Khởi động **on-demand** khi người dùng bật "Mở trên trình duyệt", đẩy HTML/sự kiện cập nhật tức thì qua **Server-Sent Events (SSE)**, tự phục vụ ảnh tương đối của tài liệu và tự tắt khi người dùng dừng preview (0 MB RAM khi không dùng). |

---

## 3. Tính năng chi tiết

### 3.1 Quản lý 2 loại kho tài liệu ở Sidebar trái

Sidebar của phân hệ Markdown chia thành **2 khu vực rõ ràng** (có thể thu gọn từng khu vực hoặc thu gọn toàn bộ sidebar):

#### Loại 1: Tài liệu `.md` độc lập (Standalone — Cây thư mục ảo)
Hoạt động tương tự phân hệ PDF:
- **Cây thư mục ảo nhiều cấp**: tạo, đổi tên, xoá, lồng thư mục, kéo thả file/thư mục để sắp xếp.
- **Mục truy cập nhanh**: *Tất cả*, *Mở gần đây*, *Yêu thích*, *Chưa phân loại*.
- **2 chế độ lưu trữ file**:
  - **Kho nội bộ (`vault`, mặc định khi tạo mới)**: file lưu tại `app_data_dir/md_vault/<id>.md` (ảnh dán lưu tại `app_data_dir/md_vault/assets/<id>/...`) → không bao giờ gãy đường dẫn, dễ backup.
  - **Liên kết (`link`)**: trỏ tới file `.md` sẵn có bất kỳ trên đĩa (ví dụ `~/Notes/plan.md`). Sửa trực tiếp file gốc; nếu file bị di chuyển ngoài OS sẽ hiện cảnh báo + nút **Định vị lại file (Relink)**.
- Hỗ trợ tạo nhanh file mới (`Ctrl+N`), nhập file `.md` (kéo thả từ OS), đổi tên hiển thị, gắn yêu thích.

#### Loại 2: Kho Repo / Thư mục dự án (Git Workspaces — Cây thư mục thực)
Cho phép gắn **nhiều thư mục / repo cùng lúc** (ví dụ: `docs-backend`, `blog-notes`, `thesis-latex-md`):
- **Mỗi repo có cây thư mục thực riêng** phản ánh đúng cấu trúc file trên đĩa:
  - Hỗ trợ mở rộng/thu gọn đệ quy (lazy-load thư mục con khi bấm mở để nhanh với repo lớn).
  - Thao tác trực tiếp trên đĩa: tạo file `.md` mới, tạo thư mục con, đổi tên, xoá (chuyển vào thùng rác hoặc xác nhận xoá), sao chép đường dẫn tương đối, mở thư mục trong File Manager của OS.
  - **Bộ lọc hiển thị (đã chốt v0.2)**: mặc định hiện:
    - File tài liệu: `.md`, `.mdx`, `.txt`;
    - File ảnh: `.png`, `.jpg`, `.jpeg`, `.gif`, `.webp`, `.avif`, `.bmp`, `.svg`;
    - cùng các thư mục chứa chúng.
    Có nút toggle *"Hiện tất cả tệp"* để xem thêm `.json`, `.yml`, v.v.; tự động ẩn `.git`, `node_modules`, `target`, `dist`, `.DS_Store`.
  - **Mở file ảnh/SVG từ cây thư mục**: bấm vào ảnh mở một tab **xem ảnh chỉ đọc** (zoom, kéo, hiện kích thước/dung lượng; SVG hiển thị qua `<img>` an toàn, không chạy script) và có thao tác nhanh *Sao chép đường dẫn tương đối* / *Chèn vào tài liệu đang mở dưới dạng `![](...)`*. Kéo-thả ảnh từ cây thư mục vào editor cũng chèn link ảnh tương đối.
  - Hỗ trợ **nhiều file trong cùng 1 repo** mở song song trên thanh tab; tự động highlight file đang mở trên cây thư mục (reveal active file).
- **Nhận diện Git tự động**:
  - Nếu thư mục chứa `.git` (hoặc nằm trong một Git repo cha) → bật chế độ **Git Repo** (hiển thị tên nhánh hiện tại + badge trạng thái file).
  - Nếu là thư mục thường chưa có Git → hoạt động như thư mục dự án bình thường, kèm nút tùy chọn *"Khởi tạo Git (`git init`)"*.

---

### 3.2 Tương tác Git tích hợp (cho Loại 2 — Repo)

Thiết kế gọn nhẹ, tập trung vào luồng viết tài liệu (không rườm rà như IDE):

1. **Dấu hiệu trực quan trên cây thư mục & thanh trạng thái**:
   - Badge màu ngay bên cạnh tên file: `M` (Modified - vàng), `A` (Staged/Added - xanh lá), `U` / `?` (Untracked - xanh dương), `D` (Deleted - đỏ), `!` (Conflict - cam đậm). Áp dụng cả cho file ảnh/SVG.
   - Thanh trạng thái đáy (Status Bar) của repo đang chọn: tên nhánh (`main`), số commit `↑ ahead / ↓ behind`, số file đang thay đổi.
2. **Panel Source Control (chuyển nhanh ở sidebar trái hoặc phím tắt `Ctrl+Shift+G`)**:
   - Phân tách 2 nhóm: **Staged Changes** và **Changes** (kèm Untracked).
   - Thao tác nhanh trên từng file hoặc toàn bộ: **Stage (`+`)**, **Unstage (`-`)**, **Discard Changes** (có hộp thoại xác nhận chống mất dữ liệu).
   - **Xem Diff trực quan**: bấm vào file thay đổi mở tab Diff (dùng `@codemirror/merge`) để so sánh `HEAD` vs bản đang sửa. File nhị phân (ảnh) chỉ hiện trạng thái, không diff văn bản.
   - **Commit**: ô nhập commit message + nút **Commit** (và tùy chọn *Commit & Push*).
   - **Sync & Branch**:
     - Nút **Fetch**, **Pull**, **Push** (hiển thị tiến trình & báo lỗi rõ ràng nếu cần cấu hình remote/auth).
     - Chuyển nhánh (Checkout branch), tạo nhánh mới từ nhánh hiện tại.
     - **Lịch sử Commit gọn**: xem 20–50 commit gần nhất (hash ngắn, message, tác giả, thời gian) và danh sách file thay đổi của commit đó.

---

### 3.2b Mô tả chi tiết thao tác Git trên giao diện app

Mục tiêu: mọi thao tác Git thường dùng khi viết tài liệu đều làm được bằng chuột trong 1–3 cú bấm, không cần mở terminal. Chỉ có tác dụng với repo ở chế độ **Git Repo**; thư mục chưa có Git chỉ hiện nút *Khởi tạo Git*.

#### A. Bố cục panel Source Control (`Ctrl+Shift+G`)

```text
┌ SOURCE CONTROL · docs-backend ──────────── [⟳] [↓ Pull] [↑ Push] [⋯] ┐
│ ⎇ main   ↑1 ↓0                                                       │
│ ┌──────────────────────────────────────────────────────────────────┐ │
│ │ Nhập commit message… (Ctrl+Enter để commit)                      │ │
│ └──────────────────────────────────────────────────────────────────┘ │
│ [ ✓ Commit ]  [ ▾ ]   ← ▾: Commit & Push · Amend · Hoàn tác commit  │
│                                                                      │
│ ▾ Staged Changes (2)                                    [− tất cả]   │
│     A  docs/intro.md                                       [−]       │
│     M  README.md                                           [−]       │
│ ▾ Changes (3)                               [↶ huỷ tất cả] [+ tất cả]│
│     M  notes/api.md                                   [↶]  [+]       │
│     U  assets/diagram.svg                             [↶]  [+]       │
│     D  old.md                                         [↶]  [+]       │
│ ▸ Lịch sử commit (50 gần nhất)                                       │
└──────────────────────────────────────────────────────────────────────┘
```

- Nếu mở nhiều repo, đầu panel có bộ chọn repo (hoặc mỗi repo một mục thu gọn được) với tên nhánh và số file thay đổi.
- Tên nhánh ở **Status Bar** đáy cũng bấm được: mở danh sách nhánh (xem mục F).

#### B. Bảng nút chức năng

| Nút | Vị trí | Hành vi | Xác nhận / Lưu ý |
|---|---|---|---|
| **⟳ Làm mới** | Đầu panel | Đọc lại `git status`. Thường tự chạy nhờ File Watcher; nút để ép làm mới. | Không |
| **Fetch** | Menu `⋯` | Tải thông tin remote, cập nhật `↑ahead ↓behind`. | Hiện vòng quay + nút Huỷ |
| **↓ Pull** | Đầu panel | `git pull` nhánh hiện tại. Nếu có thay đổi chưa commit gây xung đột → báo và gợi ý Commit hoặc Stash trước. | Có thể đặt Pull dạng *rebase* trong Cài đặt |
| **↑ Push** | Đầu panel | `git push`. Nhánh mới chưa có upstream → hỏi đặt upstream (`-u origin <nhánh>`) một lần. | Bị từ chối (non-fast-forward) → gợi ý Pull trước; **không** có force push ở v1 |
| **[+] Stage** (từng file / tất cả) | Cạnh mỗi file, đầu nhóm *Changes* | Chuyển file sang *Staged*. | Không |
| **[−] Unstage** | Cạnh mỗi file, đầu nhóm *Staged* | Đưa file về *Changes*. | Không |
| **[↶] Discard** | Cạnh mỗi file *Changes*, đầu nhóm | Bỏ thay đổi, khôi phục bản `HEAD`. File *Untracked* thì xoá (chuyển vào thùng rác nếu có thể). | **Hộp thoại xác nhận** nêu rõ tên file/số file; không hoàn tác được |
| **✓ Commit** | Dưới ô message | Commit các file *Staged*. Nếu *Staged* rỗng mà có *Changes* → hỏi *"Stage tất cả rồi commit?"*. | Message rỗng thì nút bị khoá |
| **▾ Commit & Push** | Menu cạnh Commit | Commit rồi Push liền. | Nếu commit thành công nhưng push lỗi → giữ commit, báo lỗi push riêng |
| **Amend** | Menu cạnh Commit | Sửa commit gần nhất (nạp sẵn message cũ). | Cảnh báo nếu commit đã được push |
| **Hoàn tác commit** | Menu cạnh Commit | `git reset --soft HEAD~1` (giữ nguyên thay đổi ở *Staged*). | Chỉ cho phép khi commit chưa push; có xác nhận |
| **⎇ Nhánh** | Status Bar / menu `⋯` | Mở bộ chọn nhánh (mục F). | Xem mục F |
| **Stash / Stash pop** | Menu `⋯` | Cất thay đổi tạm / lấy lại. | Xem mục G |
| **Khởi tạo Git** | Hiện ở thư mục chưa có `.git` | `git init`, rồi gợi ý thêm remote và tạo commit đầu tiên. | Có xác nhận |
| **Thêm / sửa Remote** | Menu `⋯` | Nhập URL remote `origin`. | Kiểm tra URL hợp lệ |

#### C. Các luồng thao tác chính

1. **Xem thay đổi**: sửa file (hoặc sửa ngoài app) → badge `M`/`U`/`D` hiện trên cây thư mục, Status Bar cập nhật số file, panel liệt kê file trong 200–400 ms nhờ File Watcher.
2. **Stage / Unstage**: bấm `+` hoặc `−` cạnh file; kéo-thả file giữa 2 nhóm cũng được. Phím tắt khi file đang chọn trong panel: `S` (stage), `U` (unstage).
3. **Xem Diff**: bấm tên file trong panel → mở tab Diff (`@codemirror/merge`), so sánh `HEAD` (trái) và bản đang sửa (phải), có thể đổi sang dạng gộp một cột. Trong tab Diff vẫn **sửa được bản bên phải** và lưu. File Staged thì so sánh `HEAD` với bản đã stage. Ảnh/SVG/nhị phân: chỉ hiện trạng thái và kích thước, không diff văn bản (SVG có thể xem dạng văn bản).
4. **Hủy thay đổi (Discard)**: bấm `↶` → hộp thoại *"Bỏ thay đổi của `notes/api.md`? Hành động này không thể hoàn tác."* → Xác nhận. Nếu file đang mở có sửa chưa lưu, hỏi thêm cách xử lý trước khi discard.
5. **Commit**:
   1. Stage các file cần commit.
   2. Gõ message (dòng đầu ≤ 72 ký tự có bộ đếm; xuống dòng để thêm mô tả).
   3. `Ctrl+Enter` hoặc bấm **Commit**. Thành công → toast *"Đã commit `a1b2c3d`"*, ô message xoá, nhóm *Staged* trống.
   4. Message gần đây được lưu để chọn lại (mũi tên ↑ trong ô message).
6. **Đồng bộ**: *Fetch* → xem `↓behind` → *Pull* → sửa tiếp → *Commit* → *Push*. Trong lúc chạy hiển thị tiến trình ở Status Bar; mọi lệnh có timeout và nút Huỷ (xem rủi ro Git ở mục 9).
7. **Lịch sử commit**: mục *Lịch sử* liệt kê 50 commit gần nhất (hash ngắn, message, tác giả, thời gian tương đối). Bấm commit → xổ danh sách file thay đổi; bấm file → mở Diff của commit đó. Menu chuột phải: *Sao chép hash*, *Xem file tại commit này*.
8. **Khởi tạo Git cho thư mục thường**: bấm *Khởi tạo Git* → xác nhận → gợi ý tạo `.gitignore` mẫu → gợi ý commit đầu tiên → (tuỳ chọn) nhập URL remote.

#### D. Mở file từ cây thư mục (ngữ cảnh Git)

Menu chuột phải một file trong cây Repo có thêm: *Stage* / *Unstage*, *Discard changes*, *Xem Diff*, *Lịch sử file này* (log lọc theo file), *Sao chép đường dẫn tương đối*.

#### E. Xung đột và trạng thái đặc biệt

- **Conflict** (sau Pull/merge): file hiện badge `!` cam, panel có nhóm riêng **Merge Conflicts**. Mở file thấy các vùng `<<<<<<<` / `=======` / `>>>>>>>` được tô màu và có nút nhỏ phía trên mỗi vùng: *Giữ bản của tôi*, *Giữ bản từ remote*, *Giữ cả hai*. Sửa xong bấm *Stage* để đánh dấu đã giải quyết. Không có merge 3-way trực quan trong v1 (xem phạm vi).
- **Đang giữa merge/rebase**: banner đầu panel với nút *Tiếp tục* / *Huỷ (abort)*.
- **Detached HEAD**: Status Bar hiện hash thay vì tên nhánh kèm cảnh báo, gợi ý tạo nhánh.
- **Chưa cài `git`**: ẩn các nút Git, hiện thông báo hướng dẫn cài; soạn thảo vẫn bình thường.
- **Thiếu `user.name`/`user.email`**: khi Commit lần đầu hiện hộp thoại nhập và ghi vào `git config` (toàn cục hoặc riêng repo, người dùng chọn).

#### F. Quản lý nhánh

- Bấm tên nhánh → danh sách nhánh local + remote có ô tìm kiếm, nhánh hiện tại có dấu ✓.
- **Chuyển nhánh**: bấm tên nhánh. Nếu có thay đổi chưa commit gây xung đột → hộp thoại 3 lựa chọn: *Stash rồi chuyển*, *Commit trước*, *Huỷ*.
- **Tạo nhánh mới**: nút `+ Nhánh mới…` → nhập tên → tạo từ nhánh hiện tại và chuyển sang luôn (có tuỳ chọn *không chuyển*).
- Xoá nhánh, merge nhánh: **ngoài phạm vi v1** (làm trong terminal hoặc v2).

#### G. Stash

- *Stash thay đổi…* (có thể đặt tên, tuỳ chọn gồm cả file Untracked) → thay đổi được cất đi, cây thư mục sạch.
- *Stash pop* lấy bản stash gần nhất; nếu xung đột → báo và giữ lại stash, không mất dữ liệu.
- Danh sách stash xem được trong menu `⋯`, mỗi mục có *Áp dụng* / *Xoá*.

#### H. Quy tắc an toàn chung

- Mọi thao tác **không thể hoàn tác** (Discard, Xoá stash, Hoàn tác commit) đều có hộp thoại xác nhận nêu rõ đối tượng.
- Không có force push, không `reset --hard`, không `clean -fd` hàng loạt ở v1.
- Mọi lệnh Git chạy bất đồng bộ trên worker thread, khoá nút tương ứng khi đang chạy để tránh bấm đúp; lỗi hiển thị nguyên văn thông báo của `git` (có nút *Sao chép chi tiết*) kèm gợi ý hướng xử lý ngắn gọn.
- Trong khi Git đang chạy lệnh ghi (commit, pull...), File Watcher tạm gộp sự kiện để không làm giật giao diện.

---

### 3.3 Trình soạn thảo CodeMirror 6 (Cải thiện thao tác hơn VS Code)

1. **Cú pháp & Trải nghiệm gõ**:
   - Highlight cú pháp Markdown/GFM đầy đủ, nhận diện ngôn ngữ bên trong fenced code block (`ts`, `rs`, `py`, `sql`, `bash`, `json`, ...).
   - Tuỳ chỉnh trong cài đặt riêng: cỡ chữ, font chữ (Mono / Sans), độ rộng tối đa dòng (line width / wrap), hiện/ẩn số dòng, khoảng cách dòng, tab size (2/4 spaces).
   - **Tìm & Thay thế trong file (`Ctrl+F` / `Ctrl+H`)** có Regex / Match Case; **Tìm kiếm toàn văn trong Repo (`Ctrl+Shift+F`)** chạy phía Rust (nhanh, bỏ qua `.gitignore`).
2. **Thao tác thông minh chuyên cho Markdown (điểm vượt trội so với VS Code mặc định)**:
   - **Thanh định dạng nhanh (Compact Toolbar)** có thể ẩn/hiện: Heading `H1–H3`, Đậm, Nghiêng, Gạch ngang, Inline Code, Code Block, Trích dẫn, Danh sách, Task List, Bảng (chọn nhanh lưới `RxC`), Link, Ảnh, Đường kẻ ngang.
   - **Phím tắt tự nhiên**: `Ctrl+B` (đậm), `Ctrl+I` (nghiêng), `Ctrl+K` (chèn link), `Ctrl+Shift+X` (gạch ngang), `Ctrl+E` (inline code).
   - **Smart Paste**:
     - Dán ảnh từ clipboard (`Ctrl+V` ảnh chụp màn hình) → tự lưu file `.png`/`.webp` vào thư mục ảnh tương đối (`./assets/<filename>.png` với Repo, hoặc `md_vault/assets/` với Vault) và chèn sẵn `![](...)`.
     - Bôi đen đoạn chữ rồi dán URL (`Ctrl+V`) → tự bọc thành `[đoạn chữ](url)`.
   - **Smart List & Task**: `Enter` tự sinh bullet/số thứ tự/`- [ ]` tiếp theo; `Enter` trên dòng trống tự thoát list; `Tab`/`Shift+Tab` thụt/giảm lề list; **click trực tiếp vào checkbox trong khung Preview** sẽ tự cập nhật `- [ ]` ↔ `- [x]` vào file gốc.
   - **Format bảng GFM (`Alt+Shift+F`)**: tự động căn thẳng các cột `| ... |` trong bảng Markdown.
   - **Outline / Mục lục động (TOC)**: panel nhỏ bên phải (bật/tắt được) liệt kê cây heading `H1–H6` của file hiện tại, click nhảy tới dòng tương ứng và highlight heading đang đọc.
   - **Thống kê nhẹ trên Status Bar**: số từ, số ký tự, thời gian đọc ước tính, vị trí dòng/cột (`Ln X, Col Y`), trạng thái lưu (`Đã lưu` / `Chưa lưu`).
3. **Lưu file & An toàn dữ liệu**:
   - **Chính sách lưu (đã chốt v0.2)**:
     - **Vault / Link**: Auto-save bật mặc định, debounce `1500 ms`.
     - **File trong Repo**: **lưu thủ công (`Ctrl+S`) là mặc định**, để chủ động kiểm soát Git diff.
     - **Tuỳ chọn Auto-save theo từng file**: mỗi tab có công tắc *"Auto-save file này"* (trên thanh trạng thái hoặc menu chuột phải của tab/cây thư mục). Giá trị được **nhớ lâu dài theo từng file** (bảng `md_file_prefs`, khoá theo `repo_id` + `rel_path`) nên mở lại file lần sau vẫn giữ nguyên.
     - Trong Cài đặt có thêm *"Đặt lại Auto-save của tất cả file"* và (tuỳ chọn) *"Mặc định Auto-save cho Repo mới"* (mặc định tắt).
     - Tab đang Auto-save hiển thị biểu tượng nhỏ khác biệt (ví dụ `⟳`) để người dùng luôn biết file nào đang tự lưu.
   - Ghi file nguyên tử (**atomic write**: ghi file tạm rồi `rename`) phía Rust để tránh hỏng file khi mất điện/crash.
   - Phát hiện xung đột ghi ngoài (external modification): nếu file trên đĩa thay đổi khi tab đang có sửa đổi chưa lưu → hiện thanh thông báo với 3 lựa chọn (*Tải lại từ đĩa*, *Giữ bản đang soạn*, *Xem Diff*). Auto-save tạm dừng cho tới khi người dùng xử lý xung đột.

---

### 3.4 Multi-tab (Đa tab linh hoạt)

- Thanh tab ở đầu vùng soạn thảo (tương tự `PdfTabBar`), hỗ trợ mở song song không giới hạn hợp lý (khuyến nghị tối ưu 15–20 tab; dùng cơ chế giữ `EditorState` trong RAM cho tab đã mở).
- Mỗi tab hiển thị: biểu tượng loại nguồn (Vault / Link / Repo + tên repo nếu trùng tên file như `README.md`), chấm tròn khi `isDirty` (chưa lưu), nút đóng `×`. Tab xem ảnh có biểu tượng ảnh riêng.
- **Trạng thái riêng từng tab**: nội dung đang sửa, Undo/Redo stack, vị trí con trỏ, vị trí cuộn Editor & Preview, chế độ xem (`editor` / `split` / `preview`).
- **Thao tác nhanh**:
  - `Ctrl+Tab` / `Ctrl+Shift+Tab`: chuyển tab.
  - `Ctrl+W` hoặc click chuột giữa: đóng tab (hỏi xác nhận *Lưu / Bỏ thay đổi / Huỷ* nếu đang `isDirty`).
  - Kéo-thả sắp xếp thứ tự tab; menu chuột phải trên tab (*Đóng tab này*, *Đóng các tab khác*, *Đóng tab bên phải*, *Sao chép đường dẫn*, *Mở trên trình duyệt*, *Auto-save file này*).
  - **Khôi phục phiên làm việc**: lưu danh sách tab đang mở vào SQLite (`md_open_tabs`) để lần sau mở Northpad quay lại đúng ngữ cảnh.

---

### 3.5 Ba chế độ Xem trước (View Modes)

| Chế độ | Phím tắt gợi ý | Hành vi chi tiết |
|---|---|---|
| **1. Song song (Split View)** | `Ctrl+\` | Chia đôi màn hình: trái là CodeMirror 6, phải là Live Preview. Có thanh kéo thay đổi tỉ lệ (mặc định 50/50). Hỗ trợ **đồng bộ cuộn 2 chiều** dựa trên `data-source-line` (có nút bật/tắt sync scroll). |
| **2. Chuyển đổi (Toggle: Soạn thảo ↔ Preview)** | `Ctrl+Shift+V` | Chế độ `Editor-only` tập trung toàn màn hình khi viết; bấm nút **Xem trước** (hoặc `Ctrl+Shift+V`) chuyển tức thì sang chế độ `Preview-only` toàn màn hình để đọc/rà soát, bấm lần nữa quay lại soạn thảo đúng dòng đang đọc. |
| **3. Xem trên trình duyệt ngoài (Browser Live Preview)** | `Ctrl+Shift+B` | Bấm nút **"Mở trên trình duyệt"**: backend Rust bật local HTTP + SSE server trên `127.0.0.1:<port>` và mở URL trong trình duyệt mặc định. Khi gõ trên Northpad, trang web trên trình duyệt tự cập nhật trực tiếp (không cần F5), đồng bộ theme Sáng/Tối, hỗ trợ ảnh tương đối, KaTeX, Mermaid, và in/xuất PDF trực tiếp bằng hộp thoại Print của trình duyệt. |

#### Thiết kế kỹ thuật của Browser Live Preview
- **Kiến trúc**:
  1. Khi bật, Rust bind `TcpListener::bind("127.0.0.1:0")` và sinh `session_token` ngẫu nhiên 128-bit.
  2. Endpoints:
     - `GET /preview/<tab_id>?token=<tok>`: trả về trang HTML shell nhẹ (CSS typography sạch, KaTeX CSS, script lắng nghe `EventSource`).
     - `GET /events/<tab_id>?token=<tok>`: luồng **Server-Sent Events (`text/event-stream`)** nhận payload HTML đã render (hoặc tín hiệu scroll line) mỗi khi frontend đẩy cập nhật qua IPC `md_browser_preview_push` (debounce `120 ms`).
     - `GET /assets/<tab_id>/<relative_path>?token=<tok>`: đọc file ảnh tương đối so với thư mục của file `.md` đang preview (kiểm tra `canonicalize()` nằm trong root cho phép, chặn tuyệt đối `..` / symlink thoát root). SVG được phục vụ với `Content-Type: image/svg+xml` kèm header `Content-Security-Policy: sandbox; default-src 'none'` để không chạy script.
  3. **Vòng đời**: server chỉ tồn tại khi có ít nhất 1 phiên Browser Preview đang bật; người dùng có thể bấm nút *"Dừng phát trình duyệt"* trên thanh công cụ (hoặc tự tắt khi đóng app).

---

### 3.6 Hỗ trợ mở rộng Markdown (đã chốt v0.2: đầy đủ, triển khai từng giai đoạn nhỏ)

Mục tiêu: hỗ trợ **đầy đủ** các mở rộng phổ biến, nhưng nạp **theo từng bước nhỏ** và **lazy-load** để không ảnh hưởng thời gian mở app. Thứ tự dưới đây là đề xuất tính toán theo mức độ quan trọng của thao tác và chi phí kỹ thuật (có thể đổi nếu cần):

| Bước | Gắn vào | Nội dung | Ghi chú kỹ thuật |
|---|---|---|---|
| **E0** | P1 | GFM (bảng, task list, strikethrough, autolink) + highlight code block | Nền tảng, bắt buộc có trong bản đầu tiên dùng được. |
| **E1** | P1 | **Công thức toán KaTeX** (`$...$`, `$$...$$`) | Nạp CSS/font KaTeX lazy khi tài liệu có công thức; hiện lỗi cú pháp inline thay vì làm vỡ trang. |
| **E2** | P1 | Frontmatter YAML (hiển thị gọn, không render thô), footnote, bảng định nghĩa/heading anchor | Chỉ xử lý ở pipeline, không thêm phụ thuộc nặng. |
| **E3** | P2 | Callout/admonition kiểu `> [!NOTE]`, `> [!WARNING]`, emoji `:smile:` | Cú pháp tương thích GitHub để file trong Repo hiển thị đúng khi lên GitHub. |
| **E4** | P5 | **Mermaid** (lazy-load) trong app và Browser Preview | Chỉ nạp khi có block ```` ```mermaid ````; theme theo Sáng/Tối; lỗi cú pháp hiện khung báo lỗi tại chỗ. |
| **E5** | P5 | Xuất/in PDF từ Browser Preview, tối ưu CSS `@media print` | Tận dụng hộp thoại Print của trình duyệt. |
| **E6** (v2) | Sau v1 | Wikilink `[[...]]`, backlink | Ngoài phạm vi v1, ghi nhận để cân nhắc. |

Quy tắc chung: mọi mở rộng đều đi qua **cùng một pipeline** `markdownRenderer.ts` (dùng chung giữa app và Browser Preview), luôn qua `rehype-sanitize` trước khi hiển thị.

---

### 3.7 Nút chức năng nâng cao trên thanh công cụ

Các nút nằm trong Compact Toolbar (mục 3.3), đều có phím tắt gợi ý (đổi được trong Cài đặt) và hoạt động trên đoạn đang bôi đen hoặc tại vị trí con trỏ.

#### 3.7.1 Đổi màu chữ / tô nền đoạn được chọn

- **Nút `A▾` (màu chữ)** và **nút bút nổi bật (màu nền)**, phím tắt gợi ý `Alt+C`.
- Cách dùng: bôi đen đoạn chữ → bấm nút → mở bảng màu → chọn màu → đoạn chữ được bao quanh bằng thẻ định dạng.
- **Bảng màu**: 12–16 màu mẫu (tự đổi độ sáng cho phù hợp theme Sáng/Tối), hàng *Màu gần đây*, ô nhập mã HEX, và nút **Xoá màu** để gỡ định dạng khỏi đoạn.
- **Kết quả ghi vào file**:
  - Màu chữ: `<span style="color:#e11d48">đoạn chữ</span>`
  - Tô nền: `<mark style="background-color:#fde68a">đoạn chữ</mark>`
- Bôi đoạn đã có màu rồi chọn màu khác → **thay màu** (không lồng thêm thẻ). Bôi nhiều dòng/đoạn → mỗi đoạn văn được bao riêng để Markdown không bị vỡ.
- **Trong Editor**: phần bên trong thẻ được tô màu ngay (decoration của CodeMirror) để thấy trước kết quả; thẻ HTML có thể được làm mờ để đỡ rối khi không chỉnh sửa.
- **Bảo mật**: `rehype-sanitize` dùng schema tuỳ chỉnh, chỉ cho phép `span` và `mark` với thuộc tính `style` gồm **duy nhất** `color` và `background-color`, giá trị phải là HEX, `rgb()`, `hsl()` hoặc tên màu hợp lệ; mọi giá trị khác (`url()`, `expression()`, ...) bị loại.
- **Hạn chế cần biết**: GitHub và nhiều trình xem Markdown khác loại bỏ thuộc tính `style`, nên màu chỉ hiển thị trong Northpad, Browser Preview và khi in/xuất từ đây.

#### 3.7.2 Chèn bảng như MS Word (lưới chọn) và chỉnh sửa bảng

- **Nút `Bảng` (phím tắt gợi ý `Alt+T`)** mở **lưới chọn kích thước**: lưới tối đa 10 cột × 8 hàng, rê chuột hiện highlight và nhãn `R × C` (như Word), bấm để chèn ngay. Có mục *Chèn bảng…* dưới lưới để mở hộp thoại nhập số hàng/cột lớn hơn.
- **Hộp thoại Chèn bảng…**: số hàng, số cột, bật/tắt hàng tiêu đề, căn lề từng cột (trái/giữa/phải), chiều rộng ô tối thiểu.
- **Khung được tạo sẵn**: bảng GFM với ô trống đã căn thẳng cột, con trỏ đặt ở ô đầu tiên. Ví dụ 3×2:

```markdown
|          |          |          |
| -------- | -------- | -------- |
|          |          |          |
|          |          |          |
```

- **Điều hướng khi gõ**: `Tab` / `Shift+Tab` nhảy sang ô kế / ô trước; `Tab` ở ô cuối cùng tự thêm hàng mới; `Enter` trong bảng xuống ô cùng cột hàng dưới; bảng tự căn lại cột sau khi rời ô (tuỳ chọn, hoặc dùng `Alt+Shift+F`).
- **Thanh công cụ bảng nổi** (xuất hiện khi con trỏ nằm trong bảng, đồng thời có trong menu chuột phải):
  - Thêm hàng phía trên / phía dưới, thêm cột bên trái / bên phải.
  - Xoá hàng, xoá cột, xoá bảng.
  - Căn lề cột hiện tại (trái / giữa / phải).
  - Di chuyển hàng lên/xuống, cột sang trái/phải.
  - Sắp xếp theo cột hiện tại (A→Z / Z→A).
  - Định dạng lại bảng.
- **Dán từ Excel / Google Sheets / Word / web**: nếu clipboard chứa bảng (TSV hoặc HTML `<table>`), Smart Paste tự chuyển thành bảng Markdown (hỏi *Dán dạng bảng* / *Dán dạng văn bản* ở lần đầu, có thể nhớ lựa chọn).
- **Giới hạn của Markdown (GFM)**: không hỗ trợ **gộp ô** (merge cells) và ô nhiều dòng; xuống dòng trong ô dùng `<br>`. Các hạn chế này được nêu ngay trong hộp thoại để tránh bất ngờ.

#### 3.7.3 Giao diện nổi nhập công thức (kiểu MathType)

Mục tiêu: nhập công thức nhanh bằng chuột và bàn phím mà không phải thuộc lòng LaTeX; kết quả luôn là **LaTeX chuẩn** trong `$...$` hoặc `$$...$$` nên GitHub và các trình xem khác vẫn hiển thị được.

- **Kích hoạt**:
  - Nút **Σ** trên toolbar hoặc `Ctrl+M`: mở trình soạn công thức nổi tại vị trí con trỏ.
  - Con trỏ đang nằm trong `$...$` / `$$...$$` rồi bấm `Ctrl+M` (hoặc bấm công thức trong khung Preview) → mở lại để **sửa công thức đã có**.
  - Gõ `$$` rồi `Enter` cũng mở trình soạn (tắt được trong Cài đặt); xem thêm snippet `/math` ở mục 3.8.
- **Bố cục cửa sổ nổi** (kéo được, đổi cỡ được, có nút ghim để giữ mở khi soạn tiếp, tự tránh che dòng đang gõ):

```text
┌ Công thức ─────────────────────────────── [ghim] [×] ┐
│ [Cơ bản][Hy Lạp][Toán tử][Quan hệ][Mũi tên][Ngoặc]    │
│ [Tích phân/Σ][Ma trận][Hàm][Font]   ← các tab bảng ký hiệu
│ ┌──────────────────────────────────────────────────┐ │
│ │ [ x² ][ xₙ ][ a/b ][ √ ][ ∫ ][ Σ ][ ( ) ][ ⎡⎤ ] ...│ │
│ └──────────────────────────────────────────────────┘ │
│ Nhập LaTeX:                                           │
│ ┌──────────────────────────────────────────────────┐ │
│ │ \frac{-b \pm \sqrt{b^2-4ac}}{2a}                 │ │
│ └──────────────────────────────────────────────────┘ │
│ Xem trước (KaTeX):      x = (-b ± √(b²-4ac)) / 2a     │
│ Gần đây: [..] [..]   Yêu thích: [..]                  │
│ ( ) Inline $…$   (•) Khối $$…$$        [Huỷ] [Chèn]   │
└───────────────────────────────────────────────────────┘
```

- **Bảng ký hiệu**: chữ cái Hy Lạp, toán tử (`±`, `×`, `÷`, `∑`, `∏`), quan hệ (`≤`, `≥`, `≠`, `≈`, `∈`, `⊂`), mũi tên, ngoặc co giãn, hàm (`sin`, `log`, `lim`), kiểu chữ (`\mathbb`, `\mathbf`, `\mathcal`), ma trận/hệ phương trình (chọn cỡ bằng lưới giống chèn bảng).
- **Mẫu có ô trống (template)**: bấm *phân số* chèn `\frac{▢}{▢}`, *căn* `\sqrt{▢}`, *tích phân* `\int_{▢}^{▢} ▢`...; `Tab` / `Shift+Tab` nhảy giữa các ô trống. Đang bôi đen sẵn một biểu thức rồi bấm mẫu → biểu thức được **đưa vào ô trống đầu tiên**.
- **Ô nhập LaTeX**: có tự hoàn thành lệnh (gõ `\fr` gợi ý `\frac`), tự đóng ngoặc `{}`, `()`, `[]`, `\left...\right`; hỗ trợ nhiều dòng.
- **Xem trước KaTeX thời gian thực** (debounce ~100 ms), lỗi cú pháp hiện ngay dưới ô nhập và **không** chặn thao tác chèn nháp.
- **Chèn / Cập nhật**: *Chèn* đặt công thức tại con trỏ (hoặc thay đúng công thức đang sửa), con trỏ nhảy ra sau công thức. `Ctrl+Enter` = Chèn, `Esc` = Huỷ.
- **Gần đây & Yêu thích**: lưu 20 ký hiệu/mẫu dùng gần nhất và danh sách yêu thích (`md_settings`).
- **Chế độ nhập trực quan (tuỳ chọn, lazy-load)**: thay ô LaTeX bằng ô nhập công thức WYSIWYG (ví dụ thư viện MathLive) để gõ/bấm trực tiếp trên công thức rất giống MathType; chỉ tải khi người dùng bật. Cần xác nhận có dùng không (mục 10).
- **Phụ thuộc**: cần bước mở rộng **E1 (KaTeX)** ở mục 3.6 đã hoàn tất.

---

### 3.8 Cài đặt viết tắt (Text Expansion / Snippets)

Cho phép tự định nghĩa từ khoá gõ tắt, khi gõ sẽ được thay bằng đoạn văn đầy đủ. Ví dụ: gõ `/hi` rồi nhấn Space → `hello Viet`.

#### Giao diện cài đặt

Trong **Cài đặt → Markdown → Viết tắt**:

| Từ khoá | Loại | Nội dung mở rộng | Cho phép trong code | Bật |
|---|---|---|---|---|
| `/hi` | Văn bản | `hello Viet` | Không | ✓ |
| `/date` | Văn bản | `{date}` | Không | ✓ |
| `/todo` | Văn bản | `- [ ] {cursor}` | Không | ✓ |
| `/math` | Lệnh | Mở trình soạn công thức (mục 3.7.3) | — | ✓ |
| `/table` | Lệnh | Mở lưới chọn bảng (mục 3.7.2) | — | ✓ |

- Thêm / sửa / xoá / nhân bản mục; ô tìm kiếm; bật/tắt từng mục; sắp xếp theo mức dùng nhiều.
- **Nhập / Xuất JSON** để mang sang máy khác. Tuỳ chọn *Đồng bộ qua Repo*: đọc thêm snippet từ file `.northpad/snippets.json` trong repo đang mở (cần xác nhận, mục 10).
- Mục **Mặc định** (có sẵn, gắn nhãn built-in): chỉ có thể tắt, không xoá.
- Khi lưu, kiểm tra **trùng từ khoá** và từ khoá không hợp lệ (có khoảng trắng, rỗng, chứa ký tự điều khiển).

#### Quy tắc hoạt động

1. **Tiền tố mặc định `/`** (đổi được sang `;`, `\`, `::`...). Từ khoá chỉ gồm chữ, số, `-`, `_`; mặc định không phân biệt hoa/thường.
2. **Kích hoạt**: gõ từ khoá rồi nhấn **Space**, **Tab** hoặc **Enter** (chọn phím nào được dùng trong Cài đặt; mặc định Space và Tab). Từ khoá được thay bằng nội dung mở rộng, con trỏ đặt tại `{cursor}` nếu có.
3. **Gợi ý khi gõ**: vừa gõ `/` hiện danh sách các mục khớp (tên + xem trước nội dung); `↑` `↓` chọn, `Enter`/`Tab` áp dụng, `Esc` đóng. Nếu một từ khoá là tiền tố của từ khoá khác (`/h` và `/hi`), **không tự mở rộng** mà chờ người dùng chọn hoặc nhấn phím kích hoạt.
4. **Chỉ kích hoạt khi tiền tố đứng đầu "từ"**: trước tiền tố phải là đầu dòng, khoảng trắng hoặc ngoặc mở. Nhờ vậy đường dẫn/URL như `http://a/hi` không bị thay nhầm.
5. **Hoàn tác an toàn**: `Ctrl+Z` ngay sau khi mở rộng sẽ **trả lại đúng từ khoá đã gõ** (không phải xoá cả đoạn).
6. **Mặc định không mở rộng trong code block / inline code / frontmatter**; từng mục có thể bật *Cho phép trong code*.
7. **Biến dùng trong nội dung mở rộng**:

| Biến | Ý nghĩa |
|---|---|
| `{date}` | Ngày hiện tại (định dạng chỉnh được, mặc định `YYYY-MM-DD`) |
| `{time}` | Giờ hiện tại (`HH:mm`) |
| `{datetime}` | Ngày giờ hiện tại |
| `{filename}` | Tên file đang mở |
| `{clipboard}` | Nội dung clipboard (văn bản) |
| `{selection}` | Đoạn đang bôi đen khi kích hoạt |
| `{cursor}` | Vị trí đặt con trỏ sau khi mở rộng |

8. **Nhiều dòng** được hỗ trợ (xuống dòng trong ô nội dung); thụt lề tự theo cấp danh sách hiện tại.
9. **Loại "Lệnh"** gọi một chức năng có sẵn (mở trình soạn công thức, lưới bảng, bảng màu...) thay vì chèn chữ.

#### Triển khai kỹ thuật

- Extension CodeMirror 6 `snippetExpansion` kết hợp `@codemirror/autocomplete` cho popup gợi ý và `inputHandler`/`keymap` để bắt phím kích hoạt; thực hiện một transaction duy nhất để `Ctrl+Z` hoàn tác gọn.
- Nạp danh sách snippet vào bộ nhớ khi mở phân hệ (bảng nhỏ), tra cứu bằng cấu trúc `Map`/trie nên độ trễ kích hoạt dưới 16 ms, không ảnh hưởng 60 FPS khi gõ.
- Lưu trong SQLite bảng `md_snippets` (mục 4); thiết lập chung (tiền tố, phím kích hoạt, định dạng ngày) lưu ở `md_settings`.

---

## 4. Mô hình dữ liệu SQLite độc lập (`005_markdown_module.sql`)

Không sửa đổi bất kỳ bảng nào của EPUB, PDF hay Checklist. Toàn bộ dùng tiền tố `md_` và idempotent (`IF NOT EXISTS`):

```sql
-- Migration 005: Independent Markdown Workspace (Vault/Link + Git Repos + Multi-tab)

-- 1. Cây thư mục ảo cho tài liệu Markdown độc lập (Loại 1)
CREATE TABLE IF NOT EXISTS md_folders (
  id TEXT PRIMARY KEY,              -- UUID
  name TEXT NOT NULL,
  parent_id TEXT,                   -- NULL = gốc
  sort INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  deleted_at INTEGER,
  FOREIGN KEY (parent_id) REFERENCES md_folders(id) ON DELETE CASCADE
);

-- 2. Tài liệu Markdown độc lập (Loại 1: Vault cố định hoặc Link file lẻ)
CREATE TABLE IF NOT EXISTS md_documents (
  id TEXT PRIMARY KEY,              -- UUID
  folder_id TEXT,                   -- NULL = Chưa phân loại
  title TEXT NOT NULL,
  storage_mode TEXT NOT NULL DEFAULT 'vault' CHECK (storage_mode IN ('vault', 'link')),
  file_path TEXT NOT NULL,          -- Đường dẫn trong md_vault hoặc đường dẫn gốc
  is_favorite INTEGER NOT NULL DEFAULT 0,
  word_count INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  last_opened_at INTEGER,
  updated_at INTEGER NOT NULL,
  deleted_at INTEGER,
  FOREIGN KEY (folder_id) REFERENCES md_folders(id) ON DELETE SET NULL
);

-- 3. Danh sách Repo / Thư mục dự án đã gắn (Loại 2)
CREATE TABLE IF NOT EXISTS md_repos (
  id TEXT PRIMARY KEY,              -- UUID
  name TEXT NOT NULL,               -- Tên hiển thị (mặc định tên thư mục gốc)
  root_path TEXT UNIQUE NOT NULL,   -- Đường dẫn tuyệt đối trên đĩa
  is_git INTEGER NOT NULL DEFAULT 0,-- 1 nếu phát hiện repo Git
  sort INTEGER NOT NULL DEFAULT 0,
  expanded INTEGER NOT NULL DEFAULT 1,
  show_all_files INTEGER NOT NULL DEFAULT 0, -- 1 = bỏ bộ lọc, hiện tất cả tệp
  added_at INTEGER NOT NULL,
  last_opened_at INTEGER,
  updated_at INTEGER NOT NULL,
  deleted_at INTEGER
);

-- 4. Khôi phục phiên làm việc Multi-tab & vị trí con trỏ/cuộn
CREATE TABLE IF NOT EXISTS md_open_tabs (
  id TEXT PRIMARY KEY,              -- UUID tab
  source_kind TEXT NOT NULL CHECK (source_kind IN ('standalone', 'repo')),
  doc_id TEXT,                      -- ID trong md_documents (nếu source_kind = 'standalone')
  repo_id TEXT,                     -- ID trong md_repos (nếu source_kind = 'repo')
  rel_path TEXT,                    -- Đường dẫn tương đối trong repo (nếu source_kind = 'repo')
  view_mode TEXT NOT NULL DEFAULT 'split' CHECK (view_mode IN ('editor', 'split', 'preview')),
  cursor_line INTEGER NOT NULL DEFAULT 1,
  cursor_col INTEGER NOT NULL DEFAULT 1,
  scroll_top REAL NOT NULL DEFAULT 0,
  sort INTEGER NOT NULL DEFAULT 0,
  is_active INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL
);

-- 5. Cài đặt riêng cho phân hệ Markdown (key-value)
CREATE TABLE IF NOT EXISTS md_settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);

-- 6. Tuỳ chọn theo từng file trong Repo (Auto-save riêng từng file)
CREATE TABLE IF NOT EXISTS md_file_prefs (
  repo_id TEXT NOT NULL,
  rel_path TEXT NOT NULL,           -- Đường dẫn tương đối trong repo
  autosave INTEGER NOT NULL DEFAULT 0, -- 1 = Auto-save file này
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (repo_id, rel_path),
  FOREIGN KEY (repo_id) REFERENCES md_repos(id) ON DELETE CASCADE
);

-- 7. Từ khoá viết tắt (Text Expansion)
CREATE TABLE IF NOT EXISTS md_snippets (
  id TEXT PRIMARY KEY,              -- UUID
  keyword TEXT NOT NULL UNIQUE,     -- Từ khoá không gồm tiền tố, ví dụ 'hi' (tiền tố cấu hình ở md_settings)
  kind TEXT NOT NULL DEFAULT 'text' CHECK (kind IN ('text', 'command')),
  body TEXT NOT NULL,               -- Nội dung mở rộng (kind='text') hoặc tên lệnh (kind='command')
  allow_in_code INTEGER NOT NULL DEFAULT 0,
  is_enabled INTEGER NOT NULL DEFAULT 1,
  is_builtin INTEGER NOT NULL DEFAULT 0,
  use_count INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_md_folders_parent ON md_folders(parent_id);
CREATE INDEX IF NOT EXISTS idx_md_documents_folder ON md_documents(folder_id);
CREATE INDEX IF NOT EXISTS idx_md_documents_last_opened ON md_documents(last_opened_at);
CREATE INDEX IF NOT EXISTS idx_md_open_tabs_sort ON md_open_tabs(sort);
```

> Khoá cài đặt mới trong `md_settings` (v0.3): `snippet.prefix` (mặc định `/`), `snippet.trigger_keys` (mặc định `space,tab`), `snippet.date_format`, `color.recent`, `math.recent`, `math.favorites`, `table.paste_as_table`, `math.auto_open_on_dollars`.

> Ghi chú: khi đổi tên/di chuyển file trong Repo qua app, cập nhật `rel_path` tương ứng trong `md_file_prefs` và `md_open_tabs`. Với thay đổi từ bên ngoài app, bản ghi mồ côi được dọn khi mở lại repo.

---

## 5. Kiến trúc hệ thống & Luồng dữ liệu

```text
┌─────────────────────────────────────────────────────────────────────────┐
│                     React 19 Frontend (src/features/markdown/)          │
│                                                                         │
│  ┌──────────────────┐  ┌─────────────────────────────────────────────┐  │
│  │ Left Sidebar     │  │ TabBar (Multi-tab: Vault / Link / Repo)     │  │
│  │ - Tab: Files     │  ├──────────────────────┬──────────────────────┤  │
│  │   • Vault/Link   │  │ CodeMirror 6 Editor  │ Live Preview Pane    │  │
│  │     Virtual Tree │  │ (GFM, Smart Paste,   │ (remark/rehype,      │  │
│  │   • Git Repos    │  │  Shortcuts, Search)  │  KaTeX, Mermaid,     │  │
│  │     Real Trees   │  │                      │  Bidirectional Sync) │  │
│  │ - Tab: Git Panel │  └──────────────────────┴──────────────────────┘  │
│  │   (Stage/Diff/   │  ┌─────────────────────────────────────────────┐  │
│  │    Commit/Sync)  │  │ Status Bar (Branch, Sync, Ln/Col, Words,    │  │
│  └──────────────────┘  │ Auto-save toggle)                           │  │
│                        └─────────────────────────────────────────────┘  │
└───────────────────┬───────────────────────────────┬─────────────────────┘
                    │ Tauri IPC (invoke / events)   │ esach-md:// (ảnh)
┌───────────────────▼───────────────────────────────▼─────────────────────┐
│                  Rust Backend (src-tauri/src/markdown/)                 │
│                                                                         │
│  • vault.rs / fs.rs      : CRUD file atomic write, dán ảnh, relink      │
│  • repo.rs / watcher.rs  : Đọc cây thư mục thực, notify file watcher    │
│  • git.rs                : Wrapper CLI `git` (status, diff, commit...)  │
│  • protocol.rs           : Custom scheme `esach-md://` phục vụ ảnh      │
│  • preview_server.rs     : Local HTTP + SSE server (127.0.0.1, on-demand)│
└─────────────────────────────────────────────────────────────────────────┘
                                                    │ HTTP + SSE
                                                    ▼
                                     ┌─────────────────────────────┐
                                     │ Trình duyệt ngoài           │
                                     │ (Chrome / Firefox Live View)│
                                     └─────────────────────────────┘
```

### Danh sách Tauri Commands cốt lõi (`commands/markdown.rs`)

- **Loại 1 (Standalone Vault / Link)**:
  - `md_list_workspace`, `md_create_folder`, `md_rename_folder`, `md_move_folder`, `md_delete_folder`
  - `md_create_doc`, `md_import_docs`, `md_rename_doc`, `md_move_doc`, `md_delete_doc`, `md_relink_doc`, `md_toggle_favorite`
- **Loại 2 (Repo & File System)**:
  - `md_add_repo`, `md_remove_repo`, `md_list_repo_tree` (lazy theo thư mục con, nhận tham số `show_all_files`), `md_repo_create_file`, `md_repo_create_dir`, `md_repo_rename_entry`, `md_repo_delete_entry`, `md_search_in_repo`
  - `md_set_repo_show_all`, `md_get_file_pref`, `md_set_file_autosave`
- **Đọc / Ghi / Ảnh**:
  - `md_read_file` (trả về nội dung + `mtime_ms` + `sha256` để phát hiện sửa ngoài)
  - `md_write_file` (atomic write, kiểm tra `expected_mtime_ms` chống ghi đè mù)
  - `md_save_pasted_image` (lưu binary ảnh clipboard vào `assets/`, trả về đường dẫn tương đối)
  - `md_image_info` (kích thước, dung lượng cho tab xem ảnh)
- **Git (chạy async trên worker thread)**:
  - `md_git_info` (có git không, branch hiện tại, ahead/behind, danh sách file status)
  - `md_git_diff` (trả về nội dung `HEAD` và bản working tree cho `@codemirror/merge`)
  - `md_git_stage`, `md_git_unstage`, `md_git_discard`, `md_git_commit`
  - `md_git_fetch`, `md_git_pull`, `md_git_push`
  - `md_git_branches`, `md_git_checkout`, `md_git_create_branch`, `md_git_log`, `md_git_init`
  - `md_git_amend`, `md_git_undo_last_commit` (soft reset, chỉ khi chưa push), `md_git_stash`, `md_git_stash_list`, `md_git_stash_pop`, `md_git_stash_drop`
  - `md_git_remote_get`, `md_git_remote_set`, `md_git_config_user_get`, `md_git_config_user_set`, `md_git_file_log` (lịch sử theo file), `md_git_show_file_at` (nội dung file tại một commit), `md_git_resolve_conflict` (chọn bản của tôi / remote / cả hai), `md_git_abort_operation`
- **Browser Preview & Session**:
  - `md_browser_preview_start`, `md_browser_preview_push`, `md_browser_preview_stop`
  - `md_save_open_tabs`, `md_load_open_tabs`, `md_get_settings`, `md_set_setting`
- **Viết tắt (Snippets)**:
  - `md_list_snippets`, `md_upsert_snippet`, `md_delete_snippet`, `md_toggle_snippet`, `md_import_snippets` (JSON), `md_export_snippets` (JSON), `md_bump_snippet_use`

---

## 6. Cấu trúc thư mục dự kiến

```text
src/
├── lib/
│   └── markdownApi.ts                 # Wrapper Tauri invoke + kiểu dữ liệu TypeScript
├── store/
│   └── useMarkdownStore.ts            # Zustand store: folders, docs, repos, tabs, git state
└── features/
    └── markdown/
        ├── MarkdownWorkspace.tsx      # Entry point chính (Layout Sidebar + Tabs + Editor/Preview)
        ├── sidebar/
        │   ├── StandaloneTree.tsx     # Cây thư mục ảo Vault / Link
        │   ├── RepoTree.tsx           # Cây thư mục thực nhiều Repo + Git badges + lọc file
        │   ├── GitPanel.tsx           # Panel Source Control (Stage, Commit, Branch, Push/Pull)
        │   └── RepoSearchPanel.tsx    # Tìm kiếm toàn văn trong Repo (Ctrl+Shift+F)
        ├── tabs/
        │   └── MarkdownTabBar.tsx     # Multi-tab bar (dirty dot, drag reorder, context menu)
        ├── editor/
        │   ├── CodeMirrorEditor.tsx   # Component CodeMirror 6 + extensions + keymaps
        │   ├── EditorToolbar.tsx      # Thanh công cụ định dạng nhanh + chuyển View Mode
        │   ├── markdownActions.ts     # Lệnh format (bold, link, table align, smart paste/list)
        │   ├── autosave.ts            # Logic Auto-save theo từng file (debounce, tạm dừng khi xung đột)
        │   ├── ColorPicker.tsx        # Bảng màu chữ/nền cho đoạn được chọn (span/mark có style)
        │   ├── TableGridPicker.tsx    # Lưới chọn kích thước bảng kiểu Word + hộp thoại Chèn bảng
        │   ├── TableToolbar.tsx       # Thanh công cụ bảng nổi (thêm/xoá/di chuyển hàng cột, căn lề, sắp xếp)
        │   ├── tableActions.ts        # Thuật toán thao tác bảng GFM, dán TSV/HTML thành bảng
        │   ├── MathEditorPopup.tsx    # Giao diện nổi nhập công thức (bảng ký hiệu, mẫu, xem trước KaTeX)
        │   ├── mathSymbols.ts         # Dữ liệu ký hiệu/mẫu công thức và tự hoàn thành LaTeX
        │   ├── snippetExpansion.ts    # Extension CodeMirror: mở rộng viết tắt, popup gợi ý, biến {date}...
        │   ├── OutlinePanel.tsx       # Mục lục động H1–H6
        │   ├── ImageViewer.tsx        # Tab xem ảnh/SVG chỉ đọc
        │   └── GitDiffView.tsx        # Xem Diff bằng @codemirror/merge
        ├── settings/
        │   └── SnippetSettings.tsx    # Cài đặt viết tắt: bảng từ khoá, nhập/xuất JSON
        └── preview/
            ├── MarkdownPreviewPane.tsx # Render GFM + KaTeX + Mermaid + Sync Scroll
            ├── markdownRenderer.ts    # Pipeline unified/remark/rehype (dùng chung app & browser)
            └── scrollSync.ts          # Thuật toán đồng bộ cuộn 2 chiều theo data-source-line

src-tauri/src/
├── db/migrations/
│   └── 005_markdown_module.sql
├── commands/
│   └── markdown.rs                    # IPC commands
└── markdown/
    ├── mod.rs
    ├── vault.rs                       # Quản lý md_vault, lưu ảnh clipboard, atomic write
    ├── repo.rs                        # Duyệt cây thư mục thực, lọc file, thao tác FS an toàn trong root
    ├── watcher.rs                     # File watcher (notify) + emit event về frontend
    ├── git.rs                         # Wrapper CLI `git` (porcelain v2, diff, commit, sync)
    ├── protocol.rs                    # Custom scheme `esach-md://`
    └── preview_server.rs              # Local HTTP + SSE server cho Browser Live Preview
```

---

## 7. Yêu cầu phi chức năng (KPI hiệu năng & bảo mật)

| Hạng mục | Mục tiêu |
|---|---|
| Mở phân hệ Markdown | `< 100 ms` (lazy-load CodeMirror & renderer khi lần đầu vào tab) |
| Mở một file `.md` 5.000 dòng | `< 80 ms` cho Editor, gõ chữ 60 FPS không khựng |
| Live Preview debounce | `100–150 ms` (không chặn luồng gõ của CodeMirror) |
| Browser Preview cập nhật qua SSE | `< 150 ms` sau khi dừng gõ; 0 MB RAM khi tắt server |
| Mở Repo 10.000 file | `< 150 ms` nhờ lazy-load từng cấp thư mục + bỏ qua `.git`/`node_modules` (lọc đuôi file thực hiện phía Rust) |
| KaTeX / Mermaid | Không làm tăng thời gian mở app: chỉ nạp khi tài liệu thực sự có công thức / biểu đồ |
| Bảo mật FS & Path Traversal | Mọi thao tác đọc/ghi/ảnh trong Repo và `esach-md://` phải kiểm tra `canonicalize().starts_with(repo_root)`. Browser server chỉ bind `127.0.0.1` + yêu cầu `session_token`. |
| Bảo mật HTML/SVG Preview | Bắt buộc sanitize HTML đầu ra (chặn `<script>`, inline `onerror=...`, `javascript:` URL). SVG chỉ hiển thị qua `<img>`/`image/svg+xml` có CSP sandbox, không nhúng inline. |

---

## 8. Lộ trình triển khai (Milestones)

- **P0 — Nền tảng & Khung phân hệ**:
  - Migration `005_markdown_module.sql`, thêm mục `Markdown` vào `App.tsx`, `useMarkdownStore.ts`, `markdownApi.ts`, đăng ký protocol `esach-md://`.
  - Dựng bố cục Workspace (Sidebar + TabBar + vùng Editor trống) và lưu/khôi phục `md_open_tabs`.
- **P1 — Lõi CodeMirror 6, Multi-tab & 2 chế độ xem trong app**:
  - Tích hợp CodeMirror 6 + GFM syntax + Toolbar + phím tắt + Smart List/Paste + Format bảng.
  - Xây dựng `MarkdownPreviewPane` (GFM + highlight code) + chế độ **Split View** (có sync scroll) & **Toggle View** (`Ctrl+Shift+V`) + Outline TOC.
  - Mở rộng **E0, E1, E2** (GFM, KaTeX, frontmatter/footnote).
  - Logic lưu: lưu thủ công mặc định cho Repo, Auto-save theo từng file (`md_file_prefs`).
  - Nút chức năng (mục 3.7): **đổi màu chữ/nền** và **lưới chèn bảng + thanh công cụ bảng** (đưa vào P1 vì dùng hằng ngày); **giao diện nổi nhập công thức** làm ngay sau bước E1 (KaTeX).
  - **Viết tắt (mục 3.8)**: bảng `md_snippets`, extension mở rộng, popup gợi ý và trang Cài đặt cơ bản (làm cuối P1 hoặc đầu P2).
- **P2 — Kho Loại 1 (Standalone Vault / Link)**:
  - Cây thư mục ảo (tạo/sửa/xoá/kéo thả), chế độ lưu `vault` & `link` (có relink), kéo thả file `.md` từ OS, lưu ảnh dán từ clipboard.
  - Mở rộng **E3** (callout, emoji).
- **P3 — Kho Loại 2 (Multi-Repo & File Watcher)**:
  - Gắn nhiều thư mục/repo, cây thư mục thực lazy-load với bộ lọc mặc định (`.md`/`.mdx`/`.txt` + ảnh + SVG), CRUD file/folder trên đĩa, tab xem ảnh/SVG, File Watcher (`notify`) báo xung đột sửa ngoài, tìm kiếm toàn văn trong repo (`Ctrl+Shift+F`).
- **P4 — Tích hợp Git**:
  - Wrapper CLI `git` (porcelain v2), badge trạng thái trên cây thư mục, Panel Source Control (Stage/Unstage/Discard/Commit/Pull/Push/Branch/Log) và Diff View (`@codemirror/merge`).
  - Hoàn thiện đầy đủ luồng thao tác trên UI theo mục 3.2b: Amend, Hoàn tác commit, Stash, xử lý Conflict, nhập `user.name`/`user.email`, menu chuột phải trên cây thư mục.
- **P5 — Browser Live Preview & Hoàn thiện**:
  - Local HTTP + SSE server trên Rust, mở trình duyệt ngoài đồng bộ live + hỗ trợ ảnh/SVG tương đối.
  - Mở rộng **E4, E5** (Mermaid lazy-load, in/xuất PDF), hoàn thiện phím tắt & unit test Rust/TS.

---

## 9. Rủi ro kỹ thuật & Phương án xử lý

1. **Xác thực Git (SSH passphrase / HTTPS credential prompt) khi chạy nền**:
   - *Rủi ro*: gọi `git push`/`git pull` từ tiến trình con không có TTY có thể bị treo nếu Git chờ nhập mật khẩu.
   - *Giải pháp*: đặt biến môi trường `GIT_TERMINAL_PROMPT=0` + timeout rõ ràng; nếu lỗi auth, thông báo rõ cho người dùng thiết lập SSH agent / credential helper thay vì treo UI.
2. **Đường dẫn ảnh tương đối giữa Repo và Vault**:
   - *Rủi ro*: file `.md` trong Repo dùng `./img/a.png` hoặc `../assets/b.png`, nhưng WebView Tauri không đọc trực tiếp `file://`.
   - *Giải pháp*: trong pipeline Preview, rewrite mọi `src` ảnh tương đối thành `esach-md://asset/<tab_id>/<encoded_rel_path>` (trong app) hoặc `/assets/<tab_id>/<encoded_rel_path>?token=...` (trên Browser Preview).
3. **Sync Scroll lệch vị trí khi tài liệu có nhiều ảnh/Mermaid chưa tải xong**:
   - *Giải pháp*: gắn `data-source-line` trên từng block top-level và nội suy tuyến tính giữa 2 block gần nhất, cập nhật lại bảng ánh xạ vị trí khi ảnh load xong (`onLoad`).
4. **Auto-save theo từng file gây diff rác ngoài ý muốn**:
   - *Rủi ro*: người dùng bật Auto-save cho một file rồi quên, Git diff liên tục thay đổi.
   - *Giải pháp*: biểu tượng Auto-save luôn hiện trên tab; Auto-save tạm dừng khi có xung đột sửa ngoài; có nút *"Đặt lại Auto-save của tất cả file"* trong Cài đặt.
5. **SVG chứa script độc hại**:
   - *Giải pháp*: không bao giờ nhúng SVG inline; chỉ hiển thị qua `<img>` hoặc `Content-Type: image/svg+xml` kèm CSP sandbox (mục 3.5 và 7).
6. **Cho phép `style` để đổi màu chữ mở đường cho chèn CSS độc hại**:
   - *Rủi ro*: nới `rehype-sanitize` cho `style` có thể bị lợi dụng (`url()`, `position:fixed` che giao diện...).
   - *Giải pháp*: allow-list chặt, chỉ `span`/`mark` và hai thuộc tính `color`, `background-color` với giá trị được kiểm tra bằng regex (HEX/`rgb()`/`hsl()`/tên màu); thêm unit test cho các chuỗi tấn công phổ biến.
7. **Viết tắt thay nhầm hoặc làm hỏng nội dung**:
   - *Rủi ro*: từ khoá trùng chuỗi trong URL, code hoặc văn bản bình thường.
   - *Giải pháp*: chỉ kích hoạt khi tiền tố đứng đầu từ, bỏ qua code block/inline code mặc định, `Ctrl+Z` trả lại từ khoá gốc, phát hiện trùng/tiền tố chung khi lưu (mục 3.8).

---

## 10. Các quyết định đã chốt (v0.2)

| # | Câu hỏi | Quyết định |
|---|---|---|
| 1 | Auto-save cho file trong Git Repo | **Mặc định lưu thủ công (`Ctrl+S`)**, nhưng cho phép **chọn riêng từng file để Auto-save** (nhớ lâu dài theo `repo_id` + `rel_path`). Vault/Link vẫn Auto-save mặc định. |
| 2 | Mức hỗ trợ mở rộng Markdown (KaTeX, Mermaid) | **Hỗ trợ đầy đủ**, chia thành **các giai đoạn nhỏ** (E0–E5, mục 3.6); thứ tự do thiết kế đề xuất theo mức quan trọng và chi phí kỹ thuật. |
| 3 | Tệp hiển thị mặc định trong cây Repo | **`.md` / `.mdx` / `.txt` + file hình ảnh và SVG** (+ thư mục chứa chúng); có nút *"Hiện tất cả tệp"* để mở rộng. |

### Điểm cần xác nhận thêm (không chặn P0)

1. **Tên giao thức**: spec dùng thương hiệu **Northpad** nhưng scheme là `esach-md://` (và `esach-pdf://` ở phân hệ PDF). Giữ nguyên `esach-*` cho nhất quán với code hiện có, hay đổi sang `northpad-*`?
2. **Mức xem ảnh trong cây Repo**: spec hiện chỉ cho **xem** (không sửa) ảnh/SVG. Có cần thao tác thêm như đổi tên/xoá ảnh ngay trên cây (đã có sẵn qua CRUD chung) hay mở bằng ứng dụng mặc định của OS?
3. **Thứ tự mở rộng E0–E5**: đang đề xuất KaTeX ở P1, Mermaid ở P5. Nếu bạn dùng Mermaid nhiều hơn công thức toán, có thể đảo thứ tự.
4. **Giao diện nhập công thức**: v1 dùng ô nhập LaTeX có bảng ký hiệu, mẫu ô trống và xem trước KaTeX (nhẹ). Có muốn thêm **chế độ nhập trực quan WYSIWYG** (kiểu MathType thật sự, dùng thư viện như MathLive nạp lazy, tăng dung lượng app) không?
5. **Đổi màu chữ**: Markdown không có màu gốc nên spec dùng `<span style="color:...">`. Chấp nhận việc **GitHub không hiển thị màu** (chỉ hiển thị trong Northpad/Browser Preview), hay muốn thêm cú pháp thay thế?
6. **Viết tắt**: giữ tiền tố `/` làm mặc định (có thể xung đột khi gõ đường dẫn như `/usr/bin`, đã giảm bằng quy tắc "chỉ kích hoạt khi gõ rồi nhấn Space/Tab") hay dùng tiền tố khác như `;`? Có muốn đồng bộ snippet qua file `.northpad/snippets.json` trong repo không?
7. **Git**: v1 cố ý **không** có force push, merge/xoá nhánh và merge 3-way trực quan. Có cần đưa *merge nhánh* và *stage từng đoạn (hunk) trong Diff* vào v1 không?

