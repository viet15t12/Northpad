# Design: Xuất tệp, In/PDF, Sao chép HTML & Nhập từ URL — Đợt 3

**Ngày:** 2026-12-27  
**Phạm vi:** Đợt 3 (cuối) trong lộ trình tích hợp từ `markdownviewer.org/vi` — Xuất `.md`/`.html`, In/PDF, Sao chép HTML, Nhập Markdown từ URL (có sanitize & chống SSRF). Giữ nguyên CodeMirror 6, pipeline `unified` và theme token của app.

---

## 1. Thành phần & Kiến trúc

1. **Xuất `.md` / `.html` (`markdownExport.ts` + Rust `md_write_export_file`)**:
   - `sanitizeExportFilename(title, ext)`: loại bỏ ký tự cấm hệ thống file, tránh trùng đuôi `.md.md` / `.html.html`.
   - `buildStandaloneHtmlDocument({ title, bodyHtml, isDark })`: bọc HTML đã qua `rehypeSanitize` (không có nút Copy Code) trong tài liệu HTML5 độc lập với CSS nhúng gọn và `@media print`, không có `<script>`.
   - Trong Tauri: dùng hộp thoại `save()` (`@tauri-apps/plugin-dialog`) + Rust `md_write_export_file` (chỉ nhận đuôi `.md`/`.html`, ghi nguyên tử bằng `write_atomic`). Ngoài Tauri: tải xuống qua Blob URL.
2. **Sao chép HTML**:
   - Render HTML sạch từ `renderMarkdown(...)`, sao chép qua `copyTextToClipboard(...)`, hiển thị thông báo ngắn (và bắt lỗi clipboard an toàn).
3. **In / Lưu PDF (`printMarkdownDocument`)**:
   - Render bản HTML độc lập nền sáng (`isDark: false`) vào `<iframe>` ẩn (`srcdoc`), gọi `iframe.contentWindow.print()` và dọn dẹp sau `afterprint` — đảm bảo chỉ in đúng nội dung tài liệu, không dính Sidebar/TabBar/Toolbar/Editor của app.
4. **Nhập từ URL có sanitize (`urlImport.ts` + Rust `md_fetch_markdown_url` + `ImportUrlModal.tsx`)**:
   - **Chống SSRF & bảo vệ tài nguyên ở cả client và Rust**: chỉ nhận `http://` / `https://`; chặn `localhost`, `*.local`, `*.internal`, IP loopback/private/link-local/unspecified (cả trước và sau redirect, tối đa 5 redirect); timeout 15 giây; giới hạn 2 MB; từ chối content-type nhị phân.
   - **Sanitize Markdown nhập về (`sanitizeImportedMarkdown`)**: bỏ `\0`, gỡ `<script>`, `<style>`, `<iframe>`, `<object>`, `<embed>`, `<form>`, gỡ inline event handler `on*=`, vô hiệu hóa link `javascript:` / `vbscript:` / `data:text/html`.
   - **UI (`ImportUrlModal`)**: nhập URL, chọn **Tạo tài liệu mới** (mặc định) hoặc **Chèn vào tài liệu hiện tại** (khi đang mở tab Markdown).
5. **Điểm truy cập gọn trên `EditorToolbar` & Command Palette**:
   - Thêm 1 nút dropdown **`Xuất`** (`Download` + `ChevronDown`) ở cụm phải (ngoài vùng cuộn) gom đủ 5 thao tác; đồng thời thêm vào Command Palette (`Ctrl+P`).
