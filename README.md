<div align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="./docs/assets/northpad-wordmark-dark.svg" />
    <source media="(prefers-color-scheme: light)" srcset="./docs/assets/northpad-wordmark.svg" />
    <img src="./docs/assets/northpad-wordmark.svg" alt="Northpad" width="380" />
  </picture>
  <p>
    <strong>Không gian đọc sách, xử lý PDF &amp; quản lý công việc trong ngày — 100% Offline-first</strong>
    <br />
    Nhẹ · Nhanh · Riêng tư tuyệt đối · Sidecar nhắc việc chỉ ~5 MB RAM
  </p>

  <p>
    <a href="https://github.com/viet15t12/Northpad/releases/latest">
      <img src="https://img.shields.io/github/v/release/viet15t12/Northpad?style=flat-square&color=0284C7" alt="Latest Release" />
    </a>
    <a href="https://github.com/viet15t12/Northpad/actions/workflows/release.yml">
      <img src="https://img.shields.io/github/actions/workflow/status/viet15t12/Northpad/release.yml?style=flat-square&label=build" alt="Release Build" />
    </a>
    <img src="https://img.shields.io/badge/Tauri-2.0-0F172A?style=flat-square&logo=tauri&logoColor=38BDF8" alt="Tauri 2" />
    <img src="https://img.shields.io/badge/React-19-0F172A?style=flat-square&logo=react&logoColor=38BDF8" alt="React 19" />
    <img src="https://img.shields.io/badge/Rust-Workspace-0F172A?style=flat-square&logo=rust&logoColor=F8FAFC" alt="Rust Workspace" />
    <img src="https://img.shields.io/badge/SQLite-WAL_Offline--first-0284C7?style=flat-square&logo=sqlite&logoColor=white" alt="SQLite WAL" />
  </p>

  <p>
    <a href="#tong-quan">Tổng quan</a> ·
    <a href="#phan-he-epub">Sách EPUB</a> ·
    <a href="#phan-he-pdf">Tài liệu PDF</a> ·
    <a href="#phan-he-checklist">Checklist &amp; Nhắc việc</a> ·
    <a href="#kien-truc">Kiến trúc</a> ·
    <a href="#tai-ve">Tải về</a> ·
    <a href="#phim-tat">Phím tắt</a> ·
    <a href="#phat-trien">Phát triển</a>
  </p>

  <br />
  <img src="./docs/assets/hero-banner.jpg" alt="Tổng quan ứng dụng Northpad" width="100%" />
</div>

---

<a id="tong-quan"></a>
## Tổng quan

**Northpad** là ứng dụng desktop mã nguồn mở (Linux / Windows / macOS) dành cho sinh viên, kỹ sư và người tự học — kết hợp **3 phân hệ độc lập** trong một giao diện gọn gàng có thanh điều hướng thu gọn (`Ctrl+B`):

| Phân hệ | Mục tiêu | Công nghệ lõi |
|---|---|---|
| **Sách EPUB & Ghi chú** | Đọc sách kỹ thuật, highlight 6 màu, ghi chú Markdown xuyên sách | `foliate-js`, EPUB CFI, Image Lightbox, xuất `.md/.html/.json` |
| **Tài liệu PDF** | Quản lý & đọc PDF dung lượng lớn (50–300 MB), chú thích & sửa trang | `pdfjs-dist`, HTTP Range `206`, `lopdf`, `pdf-lib` Flatten Export |
| **Checklist & Nhắc việc** | Lên việc chỉ cho **Hôm nay & Ngày mai**, chống ôm đồm, nhắc đúng giờ | Cargo crate `checklist-core`, sidecar Rust `checklist-reminderd` (~5 MB RSS), D-Bus `zbus` |

> **Offline-first & Quyền riêng tư:** 100% dữ liệu nằm cục bộ trên máy trong SQLite (WAL), không tài khoản, không cloud bắt buộc, không telemetry. Chế độ chạy ngầm nhắc việc **không dùng mạng** và **không giữ WebView**.

---

<a id="phan-he-epub"></a>
## 1. Phân hệ Sách EPUB & Ghi chú Markdown

### Thư viện thông minh & Không gian Ghi chú Markdown

<p align="center">
  <img src="./docs/assets/epub-library-showcase.jpg" alt="Thư viện EPUB và Không gian Ghi chú Markdown" width="100%" />
</p>

- **Nhập sách & chống trùng lặp**: thêm file `.epub` lẻ, cả thư mục hoặc kéo thả trực tiếp; tự trích metadata, ảnh bìa và chống trùng lặp bằng **SHA-256**.
- **Cây danh mục đa cấp**: gán một cuốn sách vào nhiều danh mục, lọc theo trạng thái (`Chưa đọc` / `Đang đọc` / `Đã đọc`) và thẻ *Tiếp tục đọc*.
- **Không gian Ghi chú & Sao lưu `.zip`**: tổng hợp toàn bộ highlight/ghi chú theo Tag hoặc sách, xuất `.md`/`.html`/`.json`, sao lưu `.zip` gộp thông minh theo `updated_at` (Last-Writer-Wins).

### Trình đọc EPUB tối ưu cho sách kỹ thuật

<p align="center">
  <img src="./docs/assets/epub-reader-showcase.jpg" alt="Trình đọc EPUB 2 cột, Highlight nhiều màu và Image Lightbox" width="100%" />
</p>

- **Trình đọc cho sách kỹ thuật (`foliate-js`)**: 1 cột / 2 cột song song / cuộn liên tục; tuỳ chỉnh font (Serif / Sans / Mono / Hệ thống), cỡ chữ, giãn dòng, nền đọc riêng (**Sáng / Sepia / Tối**).
- **Highlight & Image Lightbox**: 6 màu tuỳ chỉnh nhãn, 3 kiểu đánh dấu neo bằng EPUB CFI; phóng to hình/sơ đồ/SVG tới `400%` ngay giữa màn hình không làm nhảy trang.

---

<a id="phan-he-pdf"></a>
## 2. Phân hệ Tài liệu PDF

<p align="center">
  <img src="./docs/assets/pdf-features-showcase.jpg" alt="Ba trụ cột của phân hệ PDF: Thư mục ảo, Chú thích và Chỉnh sửa trang" width="100%" />
</p>

- **Cây thư mục ảo kiểu File Explorer**: lồng thư mục nhiều cấp, kéo thả 2 chiều, breadcrumb, 2 chế độ lưu (**Kho nội bộ `vault`** hoặc **Tham chiếu `link`** có định vị lại file).
- **Mở nhiều tab PDF song song**: giữ chính xác vị trí neo cuộn, zoom (`25%–400%`) và góc xoay khi chuyển tab (`Ctrl+Tab`, `Ctrl+W`, chuột giữa để đóng); truyền tải bằng giao thức riêng `esach-pdf://` hỗ trợ **HTTP Range (`206`)**.
- **Chú thích không phá huỷ (toạ độ chuẩn hoá `0..1`)**: Highlight, Gạch chân, Gạch ngang, Sticky Note, Text Box, Vẽ tay tối ưu Ramer–Douglas–Peucker, Hình khối, Chữ ký tay/ảnh, Tẩy nét, **Undo/Redo (`Ctrl+Z` / `Ctrl+Y`)** 50 bước.
- **Chỉnh sửa & Ghép PDF (`lopdf` + `pdf-lib`)**: xoay/xoá/sắp xếp trang, chèn trang trắng A4, tách theo khoảng trang (`1-5, 8, 12-15`), ghép đa định dạng (**PDF, PNG, JPG, WebP, TXT, Markdown**) và Flatten Export hỗ trợ đầy đủ tiếng Việt Unicode.

---

<a id="phan-he-checklist"></a>
## 3. Phân hệ Checklist & Nhắc hẹn giờ

Thiết kế theo triết lý **tầm nhìn ngắn, chống ôm đồm, không tự dồn đống**:

- **4 tab tập trung (chỉ mount tab đang mở)**: **Hôm nay**, **Ngày mai**, **Kho chứa (Backlog)** và **Lịch sử**. Qua nửa đêm, *Ngày mai* tự trở thành *Hôm nay* mà không cần job chuyển dữ liệu.
- **Giới hạn số việc mỗi ngày (`daily_limit`)**: mặc định 7 việc/ngày (chọn nhanh `5 / 7 / Tuỳ chỉnh 1–30 / Tắt` trong trang **Cài đặt**). Đạt trần sẽ gợi ý *Đẩy sang Ngày mai* hoặc *Để vào Kho chứa*.
- **Kho chứa & Nhặt việc**: ghi nhanh từ bất kỳ tab nào bằng `Ctrl+Shift+N`, gắn `hint_date` (nổi bật việc *Nên nhặt*), hộp *+ Nhặt việc từ Kho chứa* ngay trong tab Ngày mai, tìm kiếm và phân trang 50 mục.
- **Kéo-thả mượt không thư viện nặng**: kéo việc thả thẳng lên tiêu đề tab để chuyển vùng; kéo-thả sắp xếp thứ tự trong nhóm không giờ.
- **Rollover cuối ngày (atomic)**: việc chưa xong không tự trôi sang hôm sau — mở hộp thoại để bạn quyết định từng việc (*Hôm nay / Ngày mai / Kho chứa / Bỏ*), kèm gợi ý nhẹ khi việc đã lùi `≥ 3` lần.
- **Hẹn giờ nhắc & Sidecar chạy ngầm ~5 MB RAM**:
  - Gõ `@14:30` hoặc `@14h30` ở cuối tiêu đề để đặt giờ nhắc ngay khi thêm; chọn nhắc trước (`0–60 phút`), hoãn (`+10 phút / +1 giờ / Tối nay`, tối đa 5 lần), nhắc bù gộp nhóm khi lỡ sau lúc máy ngủ, và nhắc rà soát cuối ngày.
  - Tiến trình sidecar Rust thuần `checklist-reminderd` (**không GTK, không WebKit**, 1 thread `tokio`, ~**4.7–5.0 MB RSS** thực đo trên Fedora Linux) phát thông báo gốc qua D-Bus (`zbus`) với nút hành động **Xong / Hoãn 10 phút** trên Linux.
  - Đóng cửa sổ chỉ giữ sidecar khi còn nhắc chờ (hoặc bật nhắc rà soát); nếu không có gì cần nhắc sẽ thoát hẳn. Hỗ trợ tự khởi động Linux XDG `.desktop` trỏ thẳng vào sidecar.
- **Hoàn tác (Undo) 5 giây** cho xoá & chuyển vùng, kèm **menu chuột phải riêng** và bộ phím tắt đầy đủ.

---

<a id="kien-truc"></a>
## Kiến trúc hệ thống

<p align="center">
  <img src="./docs/assets/pdf-architecture.jpg" alt="Kiến trúc truyền tải PDF HTTP Range 206 và SQLite Offline-first" width="100%" />
</p>

```text
Northpad (Cargo Workspace)
├── src/                         # React 19 + TypeScript + Tailwind CSS v4 + Zustand
│   └── features/
│       ├── library/ & reader/   # Phân hệ Sách EPUB (foliate-js)
│       ├── notes/               # Không gian Ghi chú Markdown & Tag
│       ├── pdf/                 # Phân hệ Tài liệu PDF (pdfjs-dist + pdf-lib)
│       ├── checklist/           # Phân hệ Checklist multitab
│       └── settings/            # Trang Cài đặt thống nhất (Giao diện, Checklist/Sidecar, Sao lưu)
├── src-tauri/                   # App chủ Tauri 2 (SQLite WAL + busy_timeout=5000, lopdf, IPC bridge)
├── crates/checklist-core/       # Thư viện dùng chung: schema, nghiệp vụ Checklist, scheduler, D-Bus zbus
└── crates/checklist-reminderd/  # Binary sidecar thuần Rust (~2.5 MB, ~5 MB RSS, Unix socket IPC 0600)
```

---

<a id="tai-ve"></a>
## Tải về & Cài đặt

Tải bộ cài mới nhất tại [**Releases**](https://github.com/viet15t12/Northpad/releases/latest):

| Nền tảng | Định dạng | Lệnh cài đặt nhanh |
|---|---|---|
| **Fedora / RHEL / openSUSE** | `.rpm` | `sudo dnf install ./Northpad-*.rpm` |
| **Ubuntu / Debian / Mint** | `.deb` | `sudo apt install ./Northpad_*.deb` |
| **Windows 10 / 11 (x64)** | `.exe` (NSIS) | Chạy trình cài đặt `Northpad_*_x64-setup.exe` |

---

<a id="phim-tat"></a>
## Phím tắt

| Khu vực | Phím tắt | Chức năng |
|---|---|---|
| **Toàn ứng dụng** | `Ctrl+B` | Thu gọn / mở rộng thanh điều hướng trái |
| **Checklist** | `Ctrl+1` … `Ctrl+4` / `Ctrl+Tab` | Chuyển nhanh tab Hôm nay / Ngày mai / Kho chứa / Lịch sử |
| **Checklist** | `N` / `Ctrl+Shift+N` | Focus ô thêm việc / Ghi nhanh vào Kho chứa từ mọi tab |
| **Checklist** | `↑` `↓` · `Space` · `T` · `Delete` | Chọn việc · Đánh dấu xong · Đặt giờ nhắc · Xoá (có Undo 5s) |
| **Checklist** | `Alt+→` / `Alt+←` | Chuyển việc đang chọn giữa Hôm nay ↔ Ngày mai ↔ Kho chứa |
| **Đọc EPUB / PDF** | `Ctrl+F` · `Ctrl+Z` / `Ctrl+Y` | Tìm kiếm toàn văn · Hoàn tác / Làm lại chú thích PDF |
| **Đọc PDF** | `Ctrl+Tab` · `Ctrl+W` · `Ctrl + Lăn chuột` | Chuyển tab PDF · Đóng tab · Phóng to / thu nhỏ |

---

<a id="phat-trien"></a>
## Phát triển cục bộ

### Yêu cầu môi trường
- **Node.js** `>= 20`, **Rust** `stable` (`cargo`)
- **Linux (Fedora / Ubuntu)**: `webkit2gtk-4.1`, `gtk3`, `dbus-1`

### Chạy & Kiểm thử

```bash
# Cài đặt thư viện frontend
npm ci

# Chạy ứng dụng ở chế độ phát triển
npm run tauri dev

# Kiểm tra TypeScript & build frontend
npm run typecheck && npm run build

# Chạy toàn bộ unit test Rust (bao gồm checklist-core & sidecar)
cargo test --workspace

# Build binary sidecar release tối ưu RAM/kích thước
cargo build --release -p checklist-reminderd
```

---

<div align="center">
  <sub><strong>Northpad</strong> — Xây dựng bằng Tauri 2, React 19, Rust &amp; SQLite.</sub>
</div>
