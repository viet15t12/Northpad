# Thiết kế: Đăng nhập Google & Sao lưu Đám mây lên Google Drive (`appDataFolder`)

- **Ngày**: 2026-12-21
- **Trạng thái**: Đã duyệt (2026-12-21)
- **Phạm vi**: Northpad (`e-sach`) — Tauri 2 (Rust backend) + React 19 (Frontend)

---

## 1. Mục đích & Lý do (Intent & Why)

Người dùng Northpad đang lưu toàn bộ thư viện sách EPUB, tài liệu PDF, ghi chú Markdown và Lịch cục bộ trên máy. Hiện tại ứng dụng chỉ hỗ trợ xuất/nhập thủ công từng file `.zip` (EPUB) và `.json` (PDF) lưu trên ổ cứng.

Tính năng này cho phép người dùng **đăng nhập tài khoản Google** và **sao lưu / khôi phục dữ liệu lên Google Drive cá nhân** (thư mục ẩn `appDataFolder`) chỉ với một nút bấm:
- Bảo vệ toàn bộ dữ liệu học tập/làm việc của 4 phân hệ (**EPUB, PDF, Lịch, Markdown**) cùng các tệp nặng (`.epub`, `.pdf`, ảnh Markdown).
- Tiết kiệm băng thông và thời gian nhờ cơ chế **upload tăng dần theo mã băm SHA-256** kết hợp **Resumable Upload** của Google Drive.
- Giữ vững tính chất **offline-first**: mọi thao tác sao lưu/khôi phục đều do người dùng chủ động bấm nút, không có đồng bộ nền 2 chiều gây xung đột phức tạp.

---

## 2. Mục tiêu, Phi mục tiêu & Chống mục tiêu

### Mục tiêu (Goals)
1. **Đăng nhập Google an toàn trên desktop**: OAuth 2.0 Authorization Code + PKCE với loopback `http://127.0.0.1:<ephemeral_port>` (tương thích `redirect_uris: ["http://localhost"]` của Google Desktop OAuth client). Lưu `refresh_token` trong **OS Keyring** (Linux Secret Service / Windows Credential Manager / macOS Keychain).
2. **Bảo mật OAuth Client Credentials**: Đọc `client_id` và `client_secret` từ tệp cấu hình cục bộ đã được `.gitignore` (không bao giờ commit vào Git).
3. **Sao lưu 4 phân hệ (bỏ Checklist)**:
   - **EPUB**: toàn bộ metadata sách, tiến độ, highlight, ghi chú, bookmark, tag, danh mục, nhãn màu, cài đặt chung + file `.epub`.
   - **PDF**: thư mục ảo, metadata tài liệu, tiến độ, chú thích, bookmark + file `.pdf`.
   - **Lịch (Calendar)**: lịch, sự kiện, nhắc nhở, người tham dự, đính kèm (metadata), thẻ, liên kết, mẫu/chu kỳ ca làm việc, học kỳ, môn học, khung tiết, cài đặt lịch.
   - **Markdown**: thư mục ảo, tài liệu độc lập (`md_vault/`), ảnh đính kèm (`md_vault/assets/`), snippets, cài đặt Markdown.
4. **Kho tệp nặng tăng dần theo SHA-256**: Mỗi tệp nặng chỉ upload một lần theo mã băm SHA-256 bằng **Google Drive Resumable Upload**; lần sao lưu sau chỉ gửi tệp mới hoặc đã thay đổi.
5. **Lưu giữ 3 bản snapshot gần nhất & Dọn rác an toàn**: Giữ tối đa 3 snapshot gần nhất trong `appDataFolder`. Chỉ dọn blob mồ côi **sau khi** snapshot mới đã upload thành công, `manifest.json` đã cập nhật thành công và snapshot cũ nhất (vượt quá 3) đã bị xoá.
6. **Khôi phục an toàn**:
   - Hiển thị hộp thoại xác nhận rõ ràng trước khi ghi đè dữ liệu máy.
   - **Tự động tạo bản sao lưu cục bộ** của dữ liệu 4 phân hệ hiện tại trước khi ghi đè để có thể quay lại nếu cần.
   - Ghi đè dữ liệu 4 phân hệ trong **1 SQLite transaction nguyên tử**, tuyệt đối không chạm vào dữ liệu Checklist.
7. **Hiển thị dung lượng Google Drive (`storageQuota`)**: Hiển thị dung lượng Drive đã dùng / tổng dung lượng + dung lượng bản sao lưu Northpad chiếm trong `appDataFolder`, đồng thời cảnh báo khi Drive sắp đầy hoặc không đủ chỗ cho lần sao lưu sắp tới.

### Phi mục tiêu (Non-goals)
- Không đồng bộ 2 chiều tự động theo thời gian thực (no background sync / conflict merge).
- Không sao lưu phân hệ **Checklist** (`checklist_tasks`, `checklist_settings`).
- Không sao lưu mã nguồn các **Git repo gắn ngoài** (`md_repos`, `md_file_prefs`) và trạng thái tab đang mở (`md_open_tabs`).
- Không sao lưu file SQLite gốc (`esach.sqlite`) nguyên khối.
- Không sao lưu cache thumbnail PDF (`pdf_thumbs/`) vì ứng dụng tự tái tạo được.
- Không tích hợp Google Calendar API hay Google Docs API trong phạm vi này.

### Chống mục tiêu (Anti-goals — những điều khiến tính năng thất bại dù chạy được)
- Làm mất hoặc ghi đè dữ liệu Checklist khi khôi phục.
- Dọn blob mồ côi trước khi snapshot mới hoàn tất (có thể làm hỏng các snapshot cũ nếu rớt mạng giữa chừng).
- Ghi đè dữ liệu máy khi quá trình tải snapshot/blob từ Drive bị lỗi giữa chừng.
- Rò rỉ `client_secret` hoặc `refresh_token` vào Git, log, hoặc file plain-text trong workspace.

---

## 3. Các phương án đã cân nhắc (Approaches)

1. **Phương án A (Đã chọn): `manifest.json` + 1 gói `snapshot-<id>.json.gz` + kho blob theo SHA-256**
   - Dữ liệu cấu trúc 4 phân hệ đóng gói vào 1 file JSON nén gzip; file nặng lưu riêng trong `appDataFolder` theo hash `blob-<sha256>`.
   - *Lý do chọn*: Khôi phục nguyên tử trong 1 transaction SQLite, không sợ lệch phiên bản schema/FTS5 giữa các máy hay khác hệ điều hành, hỗ trợ giữ 3 snapshot gọn gàng dùng chung kho blob, ít API call nhất.
2. **Phương án B (Loại): Tách 4 file JSON riêng theo từng phân hệ + kho blob SHA-256**
   - *Trade-off*: Tiết kiệm thêm vài trăm KB upload nếu một phân hệ không đổi, nhưng phức tạp hoá tính nhất quán chéo (`cal_links`) và tăng số lượng API call khi quản lý 3 mốc lịch sử.
3. **Phương án C (Loại): Xuất file SQLite trung gian chỉ chứa bảng của 4 phân hệ + kho blob SHA-256**
   - *Trade-off*: Giòn khi schema nâng cấp hoặc chạy khác OS (trigger FTS5 `cal_events_fts`, đường dẫn tuyệt đối), vẫn phải viết logic copy/remap khi khôi phục để bảo vệ Checklist.

---

## 4. Kiến trúc chi tiết

### 4.1. Cấu hình OAuth Client & Bảo mật

- **File cấu hình cục bộ**: `src-tauri/google-oauth.json` (được thêm vào `.gitignore`), dùng đúng định dạng JSON chuẩn Google Cloud tải về (`{"installed": { "client_id": ..., "client_secret": ..., "auth_uri": ..., "token_uri": ..., "redirect_uris": [...] }}`).
  - Thứ tự tìm cấu hình lúc chạy (runtime):
    1. Biến môi trường `ESACH_GOOGLE_OAUTH_PATH` (nếu có).
    2. `<app_data_dir>/google-oauth.json` (cho phép người dùng/bản build đóng gói ghi đè trực tiếp).
    3. `src-tauri/google-oauth.json` (khi chạy dev từ thư mục dự án).
    4. Giá trị nhúng lúc biên dịch qua `option_env!("ESACH_GOOGLE_CLIENT_ID")` và `option_env!("ESACH_GOOGLE_CLIENT_SECRET")` (nạp từ GitHub Actions Secrets khi build release).
    5. Nếu không có nguồn nào -> UI hiển thị hướng dẫn cấu hình.
  - Cung cấp file mẫu `src-tauri/google-oauth.example.json` (không chứa secret) được commit vào Git để hướng dẫn cấu hình.
- **Scopes yêu cầu**:
  - `https://www.googleapis.com/auth/drive.appdata` (chỉ truy cập thư mục ẩn `appDataFolder` của ứng dụng và gọi `about?fields=storageQuota,user`).
  - `openid email profile` (lấy tên, email, ảnh đại diện hiển thị trong giao diện Cài đặt).
- **Luồng OAuth 2.0 + PKCE (Loopback)**:
  1. Backend tạo `code_verifier` (ngẫu nhiên 64 bytes base64url) + `code_challenge = BASE64URL(SHA256(code_verifier))` + `state` ngẫu nhiên.
  2. Mở TCP listener tạm trên `127.0.0.1:0` (OS cấp port trống, timeout 3 phút).
  3. Tạo URL ủy quyền Google với `redirect_uri=http://127.0.0.1:<port>`, `access_type=offline`, `prompt=consent` (để luôn nhận `refresh_token`), mở trình duyệt mặc định của hệ thống.
  4. Khi Google redirect về `http://127.0.0.1:<port>/?code=...&state=...`, kiểm tra khớp `state`, trả về trang HTML gọn thông báo *"Đăng nhập thành công, bạn có thể đóng tab này và quay lại Northpad"*.
  5. Backend đổi `code` + `code_verifier` + `client_id` + `client_secret` lấy `access_token` và `refresh_token` tại `token_uri`.
  6. Lưu `refresh_token` vào **OS Keyring** (crate `keyring`, service = `com.esach.app`, username = `google_drive_refresh_token`).
  7. Giữ `access_token` và `expires_at` trong RAM (bộ nhớ state của Tauri); tự động làm mới bằng `refresh_token` trước khi hết hạn 60 giây.
  8. Lưu metadata không nhạy cảm của tài khoản (email, tên hiển thị, avatar URL) vào `app_meta` để hiển thị nhanh khi mở lại app.
  9. **Xử lý lỗi `invalid_grant` khi làm mới token**: Khi gọi `token_uri` để refresh nhận lỗi `invalid_grant` (do người dùng thu hồi quyền hoặc refresh token hết hạn sau 7 ngày ở chế độ Testing), backend tự xoá token hỏng khỏi OS Keyring, xoá `access_token` trong RAM, chuyển trạng thái sang **`needsReauth = true`** (`"Cần đăng nhập lại"`) và giữ lại email để UI hiển thị banner thông báo rõ ràng cùng nút *"Đăng nhập lại"*.
  10. **Đăng xuất**: gọi endpoint revoke token của Google (best-effort), xoá `refresh_token` khỏi OS Keyring, xoá `access_token` trong RAM và xoá thông tin tài khoản trong `app_meta`.
- **Xử lý lỗi Keyring (đề xuất của builder)**: Trên Linux không có Secret Service daemon đang chạy (ví dụ một số môi trường tối giản), báo lỗi rõ ràng hướng dẫn người dùng cài/bật `gnome-keyring` hoặc `kwallet`, không âm thầm rơi về lưu plain-text.

---

### 4.2. Cấu trúc dữ liệu trên Google Drive (`appDataFolder`)

Mọi tệp lưu trong không gian `spaces=appDataFolder` (phẳng, dùng `name` và `appProperties` để phân loại):

1. **`manifest.json`** (1 tệp duy nhất, cập nhật in-place qua `PATCH /upload/drive/v3/files/{fileId}`):
   ```json
   {
     "formatVersion": 1,
     "updatedAt": 1766300000000,
     "snapshots": [
       {
         "id": "20261221-133000-a1b2c3",
         "createdAt": 1766300000000,
         "deviceId": "uuid-...",
         "appVersion": "1.5.1",
         "schemaVersion": 6,
         "driveFileId": "1abc...",
         "sizeBytes": 148290,
         "blobHashes": ["sha256_1", "sha256_2"],
         "stats": {
           "epubBooks": 12,
           "epubHighlights": 85,
           "epubNotes": 34,
           "pdfDocuments": 7,
           "pdfAnnotations": 42,
           "calendarCalendars": 4,
           "calendarEvents": 120,
           "markdownDocs": 18,
           "markdownAssets": 25,
           "totalBlobBytes": 52428800
         }
       }
     ]
   }
   ```
   - `snapshots` luôn sắp xếp mới nhất trước, giữ tối đa **3 phần tử**.
2. **`snapshot-<id>.json.gz`** (`appProperties: { kind: "snapshot", snapshotId: "<id>" }`):
   - File JSON nén gzip chứa `formatVersion`, `schemaVersion` (lấy từ `app_meta.schema_version` hiện tại của ứng dụng) và toàn bộ dữ liệu có cấu trúc của 4 phân hệ.
   - Khi khôi phục, nếu `snapshot.schemaVersion > current_app_schema_version`, ứng dụng **từ chối khôi phục** và báo rõ cần cập nhật Northpad lên phiên bản mới hơn.
3. **`blob-<sha256>`** (`appProperties: { kind: "blob", sha256: "<sha256>", category: "epub|pdf|md_doc|md_asset" }`):
   - Nội dung nhị phân gốc của từng tệp nặng. Không nén lại `.epub`/`.pdf`/ảnh vì đã nén sẵn.

---

### 4.3. Phạm vi dữ liệu trong `snapshot-<id>.json.gz`

Toàn bộ đường dẫn tệp cục bộ phụ thuộc máy (`file_path`, `cover_path`, `thumb_path`) **không dùng để khôi phục trực tiếp**; thay vào đó mỗi tài nguyên gắn với `sha256` (và tên file tương đối cho ảnh Markdown).

| Phân hệ | Bảng SQLite được xuất | Tệp nặng đưa vào kho blob (`sha256`) | Loại trừ |
|---|---|---|---|
| **EPUB** | `books`, `progress`, `highlights`, `notes`, `tags`, `item_tags`, `color_labels`, `categories`, `book_categories`, `settings` | File `.epub` của từng sách (nếu file tồn tại trên đĩa) | `covers/` (tự trích xuất lại từ `.epub` khi khôi phục) |
| **PDF** | `pdf_folders`, `pdf_documents`, `pdf_progress`, `pdf_annotations`, `pdf_bookmarks` | File `.pdf` (cả `vault` lẫn `link` nếu file nguồn tồn tại trên đĩa; khi khôi phục đưa về `pdf_vault/<hash>.pdf` với `storage_mode='vault'`) | `pdf_thumbs/` (cache tự sinh lại) |
| **Calendar** | `cal_calendars`, `cal_events`, `cal_reminders`, `cal_attendees`, `cal_attachments`, `cal_tags`, `cal_event_tags`, `cal_links`, `cal_shift_templates`, `cal_shift_patterns`, `cal_terms`, `cal_courses`, `cal_period_map`, `cal_settings` | Không (chỉ metadata) | `cal_fire_queue` (tái tạo sau khi khôi phục), `cal_events_fts` (trigger tự đồng bộ), `cal_sync_accounts` |
| **Markdown** | `md_folders`, `md_documents`, `md_settings`, `md_snippets` | File `.md` độc lập (nếu tồn tại; khôi phục vào `md_vault/` với `storage_mode='vault'`) + toàn bộ tệp ảnh trong `md_vault/assets/*` (lưu kèm tên tệp gốc `filename` + `sha256`) | `md_repos`, `md_file_prefs`, `md_open_tabs` |
| **Checklist** | **KHÔNG XUẤT** (`checklist_tasks`, `checklist_settings`) | Không | Toàn bộ phân hệ Checklist & `app_meta` |

---

### 4.4. Luồng "Sao lưu ngay" (Backup Pipeline)

Tất cả bước chạy bất đồng bộ ở backend Rust và phát Tauri event `gdrive:progress` (`phase`, `current`, `total`, `bytesSent`, `bytesTotal`, `message`) để UI hiển thị thanh tiến trình trực tiếp:

1. **Kiểm tra dung lượng Drive (`storageQuota`)**:
   - Gọi `GET /drive/v3/about?fields=storageQuota,user`.
   - Tính kích thước cần upload thêm (các blob chưa có trên Drive + ước lượng snapshot JSON).
   - Nếu tài khoản có giới hạn dung lượng (`limit > 0`) và `usage + bytesNeeded > limit`, dừng sớm và báo lỗi rõ ràng *"Google Drive không đủ dung lượng trống"*.
2. **Thu thập snapshot cục bộ (chỉ đọc) & Cache SHA-256**:
   - Đọc dữ liệu 4 phân hệ từ SQLite -> tạo cấu trúc `CloudSnapshotPayload` (kèm `formatVersion` và `schemaVersion`).
   - Quét danh sách tệp nặng tham chiếu, tra cứu **cache SHA-256 cục bộ** (`<app_data_dir>/gdrive_hash_cache.json`) theo khoá `(đường dẫn, kích thước, mtime_ms)`: nếu khớp thì dùng lại hash đã lưu, chỉ tính streaming SHA-256 cho tệp mới hoặc đã thay đổi, sau đó cập nhật lại file cache.
   - Nén JSON thành `snapshot-<id>.json.gz` trong thư mục tạm.
3. **Đối chiếu kho blob trên Drive**:
   - Liệt kê tất cả tệp trong `appDataFolder` (`spaces=appDataFolder`, phân trang `pageToken`, `fields=nextPageToken,files(id,name,size,appProperties)`).
   - Tập hợp `existing_blob_hashes` từ các tệp có `appProperties.kind == "blob"`.
   - Lọc ra danh sách `missing_blobs` = các blob cần thiết chưa có trong `existing_blob_hashes`.
4. **Upload tăng dần bằng Resumable Upload**:
   - Với từng tệp trong `missing_blobs`:
     - Khởi tạo phiên Resumable Upload (`POST /upload/drive/v3/files?uploadType=resumable` với `parents: ["appDataFolder"]`, `name: "blob-<sha256>"`, `appProperties`).
     - Đẩy từng chunk (mặc định **4 MiB**, bội số của 256 KiB theo chuẩn Google Drive API) với header `Content-Range`.
     - Nếu gặp lỗi mạng tạm thời hoặc HTTP 5xx/429: dùng exponential backoff + truy vấn `Content-Range: bytes */<total>` (HTTP 308 Resume Incomplete) để nối tiếp từ byte cuối cùng đã nhận, tối đa 3 lần retry mỗi chunk.
     - Cập nhật tiến trình `gdrive:progress` sau mỗi chunk.
5. **Upload `snapshot-<id>.json.gz`**:
   - Upload file snapshot nén bằng Resumable Upload vào `appDataFolder`.
6. **Cập nhật `manifest.json` (điểm cam kết — commit point)**:
   - Chèn snapshot mới vào đầu danh sách `snapshots`.
   - Tách ra các snapshot vượt quá giới hạn **3 bản** (ví dụ bản thứ 4 trở đi -> `expired_snapshots`).
   - Ghi đè (hoặc tạo mới nếu lần đầu) `manifest.json` trên Drive chỉ chứa tối đa 3 snapshot mới nhất.
7. **Xoá snapshot cũ nhất, snapshot mồ côi & Dọn blob mồ côi (Strict GC Ordering)**:
   - **Chỉ chạy khi bước 5 và bước 6 đã thành công hoàn toàn**:
     1. Xoá các tệp `snapshot-<old>.json.gz` trong `expired_snapshots` qua `DELETE /drive/v3/files/{fileId}`.
     2. Xoá mọi tệp `snapshot-*` khác trên Drive (`appProperties.kind == "snapshot"` hoặc tên bắt đầu bằng `snapshot-`) có `id` **không nằm trong** danh sách `driveFileId` của 3 snapshot trong `manifest.json` vừa cập nhật (dọn các bản upload dở dang từ lần trước).
     3. Tổng hợp `referenced_hashes` = hợp của `blobHashes` trong **3 snapshot còn lại** trong `manifest.json` vừa cập nhật.
     4. Mọi tệp `blob-<hash>` trên Drive có `hash` **không nằm trong** `referenced_hashes` -> gọi `DELETE /drive/v3/files/{fileId}` (lỗi xoá lẻ không làm fail bản sao lưu, chỉ ghi log cảnh báo).
8. **Hoàn tất**: Trả về kết quả thống kê (số tệp mới upload, số tệp bỏ qua vì đã có, dung lượng mới) và cập nhật lại `storageQuota`.

---

### 4.5. Luồng "Khôi phục" (Restore Pipeline)

1. **Chọn bản snapshot, kiểm tra tương thích & Xác nhận ghi đè**:
   - UI liệt kê danh sách tối đa 3 snapshot từ `manifest.json` (thời gian, thiết bị, `schemaVersion`, thống kê EPUB/PDF/Lịch/Markdown, tổng dung lượng).
   - Nếu `snapshot.schemaVersion > current_app_schema_version`: vô hiệu hoá hoặc từ chối khôi phục kèm thông báo rõ *"Bản sao lưu được tạo bởi phiên bản Northpad mới hơn (schema vX > vY). Vui lòng cập nhật ứng dụng trước khi khôi phục."* (backend cũng kiểm tra lại lần 2 sau khi tải snapshot).
   - Người dùng bấm **Khôi phục** -> mở **Modal xác nhận** nêu rõ:
     - Dữ liệu hiện tại của 4 phân hệ (EPUB, PDF, Lịch, Markdown) trên máy sẽ bị **ghi đè hoàn toàn** bởi bản snapshot đã chọn.
     - Dữ liệu **Checklist** và các **Git repo gắn ngoài** được giữ nguyên.
     - Ứng dụng sẽ **tự động tạo bản sao lưu cục bộ an toàn** trước khi ghi đè.
2. **Kiểm tra dung lượng trống ổ đĩa & Tải về thư mục staging trước khi đụng dữ liệu máy**:
   - Kiểm tra dung lượng trống trên phân vùng chứa `<app_data_dir>` trước khi tải staging và trước khi tạo bản sao lưu cục bộ an toàn: yêu cầu `available_disk_bytes >= missing_blobs_bytes + snapshot_size * 4 + current_safety_backup_estimate + 100 MiB`. Nếu không đủ, dừng sớm và báo rõ dung lượng còn trống vs dung lượng cần.
   - Tạo thư mục tạm `<app_data_dir>/gdrive_staging/<restore_id>/`.
   - Tải `snapshot-<id>.json.gz` từ Drive, giải nén và kiểm tra `formatVersion` + `schemaVersion <= current_app_schema_version` + cấu trúc JSON.
   - Kiểm tra các blob cần thiết (dùng cache SHA-256 cục bộ): nếu máy đã có tệp cục bộ khớp SHA-256 (trong `books/`, `pdf_vault/`, `md_vault/`, `md_vault/assets/`) thì **không tải lại từ Drive**; chỉ tải những blob còn thiếu về thư mục staging và kiểm tra lại SHA-256 sau khi tải xong.
   - Nếu có bất kỳ lỗi mạng hoặc sai hash nào ở bước này: huỷ bỏ sạch thư mục staging, dữ liệu trên máy **chưa hề thay đổi**.
3. **Tạo bản sao lưu cục bộ an toàn (Pre-restore Local Backup)**:
   - Lưu tại `<app_data_dir>/local_safety_backups/pre-restore-<YYYYMMDD-HHMMSS>/`:
     - `snapshot.json.gz`: toàn bộ dữ liệu SQLite hiện tại của 4 phân hệ (cùng format với snapshot Drive).
     - `files_manifest.json`: đường dẫn/hash các tệp nặng hiện có trên máy (giữ nguyên các tệp hiện có trong `books/`, `pdf_vault/`, `md_vault/` không xoá ngay khi khôi phục, hoặc giữ bản copy cho file bị ghi đè trùng tên trong `md_vault/` và `md_vault/assets/`).
   - Giữ tối đa **3 bản sao lưu cục bộ trước khi khôi phục** gần nhất (tự xoay vòng thư mục cũ hơn) để tránh phình ổ đĩa.
   - Cung cấp thêm nút **"Khôi phục từ bản sao lưu an toàn gần nhất"** (hoặc mở thư mục chứa bản sao lưu an toàn) trong giao diện để người dùng quay lại ngay nếu cần.
4. **Áp dụng khôi phục nguyên tử**:
   - Đưa các tệp blob đã tải từ staging vào đúng thư mục đích (`books/<hash>.epub`, `pdf_vault/<hash>.pdf`, `md_vault/<doc_id>.md`, `md_vault/assets/<filename>`) bằng ghi nguyên tử (`.tmp` -> `rename`). Trích xuất lại ảnh bìa EPUB vào `covers/<hash>.<ext>`.
   - Mở **1 SQLite transaction** duy nhất (`BEGIN IMMEDIATE`):
     - Xoá sạch dữ liệu cũ của các bảng thuộc 4 phân hệ theo thứ tự khoá ngoại an toàn (**tuyệt đối không đụng** `checklist_tasks`, `checklist_settings`, `app_meta`, `md_repos`, `md_file_prefs`).
     - Chèn toàn bộ dữ liệu từ snapshot vào các bảng của 4 phân hệ, ánh xạ lại `file_path` theo `<app_data_dir>` của máy hiện tại.
     - `COMMIT`. Nếu có lỗi -> `ROLLBACK` hoàn toàn.
   - Tái tạo `cal_fire_queue` bằng `calendar::reminders::rebuild_fire_queue`.
   - Xoá thư mục staging.
5. **Nạp lại trạng thái Frontend**:
   - Gọi refresh các store (EPUB `bootstrap()`, PDF `refresh()`, Markdown, Calendar) để giao diện phản ánh dữ liệu mới ngay lập tức.

---

### 4.6. Hiển thị Dung lượng Google Drive (`storageQuota`) & Cảnh báo

- Lấy từ `GET https://www.googleapis.com/drive/v3/about?fields=storageQuota,user`:
  - `limit`: tổng dung lượng Drive (bytes; nếu không có nghĩa là tài khoản không giới hạn).
  - `usage`: tổng dung lượng Drive đã dùng.
  - `usageInDrive`: dung lượng chiếm bởi Drive (bao gồm `appDataFolder`).
  - `northpadBytes`: tổng `size` của tất cả tệp thuộc Northpad trong `appDataFolder` (tính từ danh sách tệp trong `appDataFolder`).
- Hiển thị trong card Google Drive tại `BackupSettingsTab.tsx`:
  - Thanh tiến trình dung lượng Drive: ví dụ `12.4 GB / 15.0 GB (83%) — Northpad đang dùng 145 MB`.
  - **Ngưỡng cảnh báo**:
    - `>= 85%` (và `< 95%`): Banner cảnh báo màu vàng (*"Google Drive sắp đầy (85%). Nên dọn bớt dung lượng trước khi sao lưu tệp nặng."*).
    - `>= 95%` hoặc còn dưới `200 MB`: Banner cảnh báo màu đỏ (*"Google Drive gần hết dung lượng trống. Sao lưu có thể thất bại."*).
    - Trước khi upload: nếu `bytesNeeded > remainingQuota`, chặn upload và báo rõ cần thêm bao nhiêu MB.

---

### 4.7. Giao diện người dùng (`BackupSettingsTab.tsx`)

Thay thế mục *"Tài khoản & Đồng bộ đám mây (Sắp có)"* bằng section **Sao lưu Google Drive**:
- **Khi chưa cấu hình `google-oauth.json`**: Hiện hướng dẫn ngắn nơi đặt tệp `google-oauth.json` (kèm đường dẫn `<app_data_dir>/google-oauth.json`).
- **Khi chưa đăng nhập**: Nút **"Đăng nhập bằng Google"** (có trạng thái đang chờ trình duyệt + nút Huỷ).
- **Khi phiên đăng nhập hết hạn (`needsReauth = true`, lỗi `invalid_grant`)**: Hiện banner cảnh báo rõ ràng (*"Phiên đăng nhập Google đã hết hạn hoặc bị thu hồi. Vui lòng đăng nhập lại để tiếp tục sao lưu/khôi phục."*) kèm nút **"Đăng nhập lại"** và **"Đăng xuất"**.
- **Khi đã đăng nhập**:
  - Hàng thông tin tài khoản: Avatar, Tên, Email, nút **"Đăng xuất"**.
  - Khối **Dung lượng Google Drive**: thanh progress `usage / limit`, dung lượng Northpad, cảnh báo vàng/đỏ khi sắp đầy, nút làm mới.
  - Hàng hành động chính: Nút **"Sao lưu ngay"** + thanh tiến trình real-time (giai đoạn, số tệp, MB/MB) khi đang chạy.
  - **Danh sách bản sao lưu trên Drive** (tối đa 3 bản mới nhất): hiển thị thời gian, thiết bị, tóm tắt số lượng (EPUB / PDF / Lịch / Markdown), tổng dung lượng blob, nút **"Khôi phục"** (mở modal xác nhận ghi đè).
  - Khối nhỏ **Bản sao lưu cục bộ trước khi khôi phục** (chỉ hiện khi có ít nhất 1 bản): hiển thị thời gian bản gần nhất + nút **"Quay lại bản trước khi khôi phục"** (có xác nhận).

---

## 5. Tổ chức mã nguồn & Phụ thuộc dự kiến (Builder's Scope)

### Crate Rust mới trong `src-tauri/Cargo.toml`
- `reqwest` (với `rustls-tls`, `json`, `stream` hoặc blocking/async với `tokio` — dùng `rustls-tls` để đóng gói gọn trên Linux/Windows không phụ thuộc OpenSSL hệ thống).
- `tokio` (nếu chưa có trực tiếp trong `src-tauri/Cargo.toml`, feature tối thiểu: `rt-multi-thread`, `macros`, `net`, `time`, `io-util`).
- `flate2` (nén/giải nén gzip cho `snapshot.json.gz`).
- `keyring` (lưu `refresh_token` an toàn trong OS Keyring).
- `base64`, `rand`, `url` (cho PKCE & OAuth URL).
- `fs4` (hoặc `sysinfo` / `libc::statvfs` + Windows `GetDiskFreeSpaceExW` — dùng `fs4::available_space` gọn nhẹ, đa nền tảng) để kiểm tra dung lượng trống ổ đĩa trước khi staging và tạo bản sao lưu an toàn.
- `open` crate (hoặc `tauri-plugin-opener`) để mở URL đăng nhập Google trên trình duyệt mặc định.

### Cấu trúc module đề xuất
- `src-tauri/src/sync/` (nâng cấp từ stub hiện tại):
  - `mod.rs`: cấu trúc trạng thái `GoogleSyncState`, các kiểu dữ liệu chung, `SyncStatus`.
  - `oauth.rs`: đọc `google-oauth.json`, PKCE, loopback HTTP server `127.0.0.1:0`, đổi/làm mới/thu hồi token, lưu/đọc OS Keyring.
  - `drive.rs`: Google Drive API v3 client (`about.get`, `files.list` trong `appDataFolder`, `files.get?alt=media`, `files.delete`, `Resumable Upload` với chunk 4 MiB + retry 308).
  - `snapshot.rs`: xuất/nhập JSON 4 phân hệ (EPUB, PDF, Calendar, Markdown), quét & hash blob SHA-256, nén/giải nén gzip, tạo/khôi phục bản sao lưu an toàn cục bộ (`local_safety_backups/`), khôi phục SQLite nguyên tử (bỏ qua Checklist).
  - `backup_runner.rs`: điều phối luồng Backup (check quota -> upload blob tăng dần -> upload snapshot -> update manifest -> xoá snapshot thừa -> GC blob mồ côi) và Restore (staging -> safety backup -> atomic apply), phát event `gdrive:progress`.
- `src-tauri/src/commands/gdrive.rs`: các Tauri commands đăng ký vào `lib.rs` (`gdrive_get_status`, `gdrive_sign_in`, `gdrive_cancel_sign_in`, `gdrive_sign_out`, `gdrive_refresh_quota_and_snapshots`, `gdrive_backup_now`, `gdrive_restore_snapshot`, `gdrive_list_local_safety_backups`, `gdrive_restore_local_safety_backup`).
- Frontend:
  - `src/lib/gdriveApi.ts`: wrapper typed gọi các Tauri commands + lắng nghe event `gdrive:progress`.
  - `src/features/settings/components/GoogleDriveBackupSection.tsx`: UI đầy đủ gắn vào `BackupSettingsTab.tsx`, kèm modal xác nhận ghi đè.

### Những quyết định để lại cho giai đoạn lập kế hoạch / triển khai (Left to the builder)
- Chi tiết layout CSS/Tailwind và icon cụ thể trong `GoogleDriveBackupSection.tsx`.
- Chi tiết cấu trúc unit test (mock Drive HTTP server bằng `tokio::net::TcpListener` cục bộ để test resumable upload, 308 resume, thứ tự GC blob mồ côi, và test SQLite roundtrip đảm bảo Checklist không bị ảnh hưởng).
- Cách tích hợp tải lại state của 4 store trên frontend sau khi khôi phục xong.
