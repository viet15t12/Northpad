# SPEC: Phân hệ Lịch (Calendar) – giao diện và chức năng theo Google Calendar

Phiên bản: v1.0 (đã chốt)
Ngôn ngữ tài liệu: Tiếng Việt
Nền tảng: Tauri 2 + React 19 + Tailwind CSS v4 + Zustand + SQLite (cùng app Northpad với các phân hệ EPUB, PDF, Checklist, Markdown)

---

## 1. Mục tiêu và phạm vi

### 1.1 Mục tiêu
Xây dựng phân hệ Lịch độc lập trong app, có giao diện và thao tác quen thuộc như Google Calendar, nhưng chạy offline, dữ liệu lưu cục bộ trong SQLite, và nhập/xuất được lịch chuẩn `.ics`.

Phân hệ phục vụ:
- Lịch hẹn, đặt lịch họp
- Quản lý ca làm việc
- Lịch học, thời khoá biểu, lịch thi, deadline
- Lập kế hoạch theo ngày, tuần, tháng, năm
- Nhập lịch từ file, xuất file lịch

### 1.2 Nguyên tắc thiết kế
1. **Quen tay**: bố cục, thao tác kéo thả, phím tắt bám theo Google Calendar để không phải học lại.
2. **Offline trước**: mọi chức năng cốt lõi chạy không cần mạng. Đồng bộ Google là tuỳ chọn.
3. **Dữ liệu mở**: lưu theo mô hình iCalendar (RFC 5545) để nhập/xuất không mất thông tin.
4. **Nhẹ**: không materialize hàng loạt sự kiện lặp; nhắc hẹn chạy ngầm tiết kiệm RAM.
5. **Độc lập nhưng liên thông**: bảng dữ liệu riêng tiền tố `cal_*`, có điểm tích hợp với Checklist.

### 1.3 Ngoài phạm vi (bản đầu)
- Trang đặt lịch công khai kiểu Calendly / Appointment schedule có link chia sẻ (cần server)
- Gửi lời mời và nhận RSVP qua email thật (chỉ lưu danh sách người tham dự ở giai đoạn đầu)
- Phòng họp, tài nguyên dùng chung
- Chia sẻ lịch nhiều người dùng thời gian thực

---

## 2. Kiến trúc tổng quan

| Thành phần | Công nghệ | Ghi chú |
|---|---|---|
| Giao diện | React 19 + Tailwind v4 + `lucide-react` + Zustand | Tự dựng lưới ngày/tuần/tháng (không dùng thư viện lịch ngoài) |
| Lõi nghiệp vụ | Rust (Tauri commands) | Phân tích RRULE, nhập/xuất .ics, tìm giờ rảnh, phát hiện trùng |
| Lưu trữ | SQLite, bảng `cal_*` (migration `005_calendar.sql`) | Chỉ mục theo thời gian |
| Nhắc hẹn | Sidecar `checklist-reminderd` (Rust thuần, không webview) dùng chung với Checklist | Lịch ghi hàng đợi `cal_fire_queue`, sidecar đọc và bắn thông báo |
| Đồng bộ (GĐ3) | Google Calendar API (OAuth) | Tuỳ chọn; hiện `src-tauri/src/sync/mod.rs` mới là trait stub, chưa có OAuth sẵn |

Thư viện Rust đề xuất: `rrule` (mở rộng chuỗi lặp), `icalendar` hoặc `ical` (đọc/ghi .ics), `chrono` + `chrono-tz` (múi giờ).

---

## 3. Bố cục giao diện

Bố cục 3 vùng giống Google Calendar:

```
┌────────────────────────────────────────────────────────────────────┐
│ ☰  [Lịch]  [Hôm nay] ‹ › Tháng 12, 2026   🔍  ⚙   [Tuần ▾]  [Avatar]│  ← Thanh trên
├───────────────┬────────────────────────────────────────────────────┤
│ [+ Tạo]       │                                                    │
│               │                                                    │
│ Lịch mini     │          Vùng lịch chính                           │
│ (tháng)       │          (Ngày / Tuần / Tháng / Năm / Lịch biểu)   │
│               │                                                    │
│ Tìm người     │                                                    │
│ Lịch của tôi  │                                                    │
│  ☑ Công việc  │                                                    │
│  ☑ Học tập    │                                                    │
│  ☑ Ca làm     │                                                    │
│ Lịch khác     │                                                    │
│  ☑ Ngày lễ VN │                                                    │
└───────────────┴────────────────────────────────────────────────────┘
```

### 3.1 Thanh trên (Header, cao `64px` / `h-16`)
- Nút menu thu/gập thanh bên trái.
- Biểu tượng ngày hiện tại + tên phân hệ **"Lịch"**.
- Nút **Hôm nay**: nhảy về ngày hiện tại.
- Nút **‹ ›**: lùi/tiến một đơn vị theo chế độ xem hiện tại (1 ngày, 1 tuần, 1 tháng, 1 năm).
- Tiêu đề khoảng thời gian đang xem (ví dụ "Tháng 12, 2026"). Bấm vào để mở bộ chọn nhanh tháng/năm.
- Nút/ô **Tìm kiếm** (mục 12), nút **Trợ giúp / Phím tắt**, nút **Cài đặt** (mục 16).
- Bộ chọn chế độ xem (mục 4).
- Bộ chọn nhanh Tasks / Lịch (nếu bật hiển thị việc Checklist, mục 15).

### 3.2 Thanh bên trái (rộng `256px` / `w-64`, gập/mở được)
1. Nút **+ Tạo** nổi bật dạng pill/bo tròn lớn (dropdown: Sự kiện, Việc cần làm, Vắng mặt, Thời gian tập trung, Địa điểm làm việc).
2. **Lịch mini** (tháng, lưới 7 cột): bấm ngày để nhảy tới ngày đó; ngày hôm nay tô tròn nổi bật; tuần đang xem được tô nền nhẹ; ngày có sự kiện có chấm nhỏ (tuỳ chọn); mũi tên đổi tháng độc lập với lịch chính.
3. **Lịch của tôi** (nhóm gập/mở): danh sách lịch, mỗi mục có hộp tích vuông bo góc theo màu lịch để bật/tắt hiển thị, menu "⋮" hiện khi hover (xem mục 8.2).
4. **Lịch khác** (nhóm gập/mở): lịch nhập từ file/URL, lịch ngày lễ, lịch âm.
5. Nút **+** cạnh tiêu đề nhóm để thêm lịch mới / nhập lịch.

### 3.3 Vùng chính
Hiển thị theo chế độ xem đã chọn. Ở chế độ Ngày/Tuần/N ngày: cột trục giờ bên trái rộng `64px` (`w-16`, đầu cột hiện nhãn múi giờ như `GMT+7`), độ cao mặc định `48px` (`h-12`) mỗi giờ (thu/phóng được), vạch giờ hiện tại màu đỏ kèm chấm tròn đầu dòng. Cuộn dọc tự động về giờ hiện tại khi mở chế độ Ngày/Tuần.

### 3.4 Thanh bên phải (thanh icon mỏng `56px` / `w-14`, mở ngăn chi tiết khi bấm)
Thanh icon dọc bên phải để mở nhanh ngăn **Việc cần làm** (từ Checklist) và **Ghi chú nhanh** (Markdown). Có thể kéo việc từ ngăn này thả vào lưới lịch để xếp lịch.

### 3.5 Giao diện chung
- Chế độ sáng/tối đồng bộ theo theme hiện tại của Northpad (dùng CSS theme tokens, không hardcode màu cố định).
- Màu sự kiện lấy từ màu lịch, cho phép đổi màu riêng từng sự kiện.
- Thiết kế co giãn: khi cửa sổ hẹp, thanh bên tự thu thành lớp phủ.

---

## 4. Các chế độ xem

Chuyển bằng bộ chọn góc phải thanh trên hoặc phím tắt (mục 17).

| Chế độ | Mô tả |
|---|---|
| **Ngày** (D) | Một cột, trục giờ bên trái, vạch "bây giờ" màu đỏ. Hàng trên cùng chứa sự kiện cả ngày. |
| **Tuần** (W) | 7 cột (bắt đầu từ Thứ 2 hoặc Chủ nhật theo cài đặt). Hiển thị số tuần nếu bật. Có thể ẩn cuối tuần. |
| **Tháng** (M) | Lưới 5–6 hàng. Mỗi ô tối đa N sự kiện, phần dư hiện "+n nữa", bấm để mở danh sách ngày. Sự kiện nhiều ngày vẽ thành thanh ngang xuyên các ô. |
| **Năm** (Y) | 12 lịch mini; ngày có sự kiện được tô đậm theo mật độ; bấm một ngày để nhảy sang chế độ Ngày. |
| **Lịch biểu** (A) | Danh sách dọc theo ngày (Agenda/Schedule), chỉ liệt kê ngày có sự kiện, cuộn vô hạn. |
| **N ngày** (tuỳ chọn) | Xem 2–7 ngày liên tiếp (mặc định 4 ngày). |

### 4.1 Hành vi chung của lưới thời gian (Ngày/Tuần)
- Trục giờ 00:00–24:00, độ cao một giờ chỉnh được (thu/phóng bằng Ctrl + lăn chuột).
- Sự kiện trùng giờ xếp cạnh nhau theo cột (thuật toán xếp cột giống Google Calendar).
- **Tạo nhanh**: bấm hoặc bấm-kéo trên lưới để chọn khoảng giờ, hiện popover tạo nhanh.
- **Kéo thả** sự kiện để đổi ngày/giờ; bám lưới 15 phút (cài được 5/10/15/30 phút).
- **Kéo cạnh dưới** để đổi thời lượng; kéo cạnh trên để đổi giờ bắt đầu.
- Giữ `Ctrl` khi thả để **sao chép** thay vì di chuyển.
- Sự kiện đã qua hiển thị mờ nhẹ (tuỳ chọn).
- Hiển thị múi giờ phụ ở cột trục giờ (tuỳ chọn, mục 16).

---

## 5. Tạo và chỉnh sửa sự kiện

### 5.1 Popover tạo nhanh
Hiện khi bấm vào ô trống hoặc nút **Tạo**:
- Ô tiêu đề (có gợi ý và nhận dạng ngôn ngữ tự nhiên cơ bản, ví dụ "Họp nhóm 14h ngày mai" tự điền giờ, giai đoạn sau).
- Tab: **Sự kiện** | **Việc cần làm** | **Vắng mặt** (tuỳ chọn thêm).
- Ngày, giờ bắt đầu, giờ kết thúc, hộp "Cả ngày".
- Chọn lịch (mặc định lịch đầu tiên hoặc lịch lần trước dùng).
- Nút **Lưu** và nút **Tuỳ chọn khác** (mở trang chi tiết).

### 5.2 Trang chi tiết sự kiện (toàn màn hình)
Các trường:

| Nhóm | Trường |
|---|---|
| Cơ bản | Tiêu đề, loại, ngày/giờ bắt đầu và kết thúc, cả ngày, múi giờ (bắt đầu/kết thúc riêng) |
| Lặp lại | Xem mục 6 |
| Người tham dự | Danh sách email, vai trò (bắt buộc/tuỳ chọn), trạng thái phản hồi (lưu cục bộ) |
| Địa điểm | Văn bản tự do, nút mở bản đồ |
| Cuộc họp | Link họp (Google Meet / Zoom / khác), nút sao chép, nút mở |
| Nhắc nhở | Nhiều lần nhắc, mỗi lần: phương thức (thông báo) + số phút/giờ/ngày/tuần trước |
| Lịch & màu | Chọn lịch, đổi màu riêng |
| Trạng thái | Bận / Rảnh; Hiển thị: mặc định / công khai / riêng tư |
| Mô tả | Soạn thảo văn bản có định dạng cơ bản (đậm, nghiêng, danh sách, link) |
| Tệp đính kèm | Đính kèm đường dẫn hoặc sao chép tệp vào thư mục dữ liệu app |
| Liên kết | Liên kết tới việc Checklist hoặc ghi chú Markdown (mục 15) |

### 5.3 Các loại mục (giống Google Calendar)
1. **Sự kiện (Event)**: loại thường.
2. **Việc cần làm (Task)**: có hộp đánh dấu hoàn thành, có thể có hạn chót; hiển thị trong lưới như sự kiện với ô tích. Đồng bộ hai chiều với Checklist (mục 15).
3. **Vắng mặt (Out of office)**: tô nền sọc, tự đánh dấu "Bận", có thể tự từ chối cuộc họp trùng (giai đoạn sau).
4. **Thời gian tập trung (Focus time)**: khối giờ tập trung, tắt thông báo khác trong khoảng đó (tuỳ chọn, giai đoạn sau).
5. **Địa điểm làm việc (Working location)**: Văn phòng / Nhà / Nơi khác, hiện thành thanh nhỏ ở đầu cột ngày.

### 5.4 Thao tác trên sự kiện đã có
- Bấm một lần: mở **popover xem nhanh** (tiêu đề, giờ, lịch, địa điểm, link họp, nhắc nhở, nút Sửa, Xoá, Sao chép, Gửi email ngày) .
- Bấm đúp: mở trang chi tiết.
- Chuột phải: menu ngữ cảnh (Sửa, Nhân bản, Xoá, Đổi màu, Chuyển sang lịch khác, Xuất .ics).
- Phím `Delete`: xoá sự kiện đang chọn, có thông báo "Đã xoá" kèm **Hoàn tác** trong 10 giây.
- `Ctrl+Z` / `Ctrl+Shift+Z`: hoàn tác/làm lại các thao tác gần nhất (tối thiểu 20 bước trong phiên).

---

## 6. Sự kiện lặp lại (Recurrence)

### 6.1 Tuỳ chọn lặp
Danh sách chọn nhanh, giống Google Calendar:
- Không lặp
- Hằng ngày
- Hằng tuần vào [thứ của ngày đã chọn]
- Hằng tháng vào [ngày thứ N] hoặc [thứ X thứ N của tháng]
- Hằng năm vào [ngày/tháng]
- Mọi ngày trong tuần (Thứ 2 – Thứ 6)
- **Tuỳ chỉnh…**

### 6.2 Hộp thoại lặp tuỳ chỉnh
- Lặp mỗi **N** (ngày | tuần | tháng | năm)
- Khi chọn tuần: chọn các thứ trong tuần (T2…CN)
- Khi chọn tháng: "vào ngày N" hoặc "vào thứ X thứ N / thứ cuối"
- **Kết thúc**: Không bao giờ | Vào ngày … | Sau N lần
- Hiển thị tóm tắt bằng chữ ("Hằng tuần vào Thứ Hai, Thứ Tư, cho đến 30 thg 6, 2027")

### 6.3 Sửa và xoá một chuỗi lặp
Khi sửa/xoá một sự kiện thuộc chuỗi lặp, hỏi:
1. **Chỉ sự kiện này** → tạo ngoại lệ (exception).
2. **Sự kiện này và các sự kiện sau** → cắt chuỗi cũ (`UNTIL`), tạo chuỗi mới từ ngày đó.
3. **Tất cả sự kiện** → sửa chuỗi gốc.

Kéo thả một lần xuất hiện cũng hỏi như trên.

### 6.4 Quy tắc kỹ thuật
- Lưu `rrule` dạng chuỗi RFC 5545 trong bản ghi gốc.
- **Không** tạo sẵn từng lần lặp. Khi hiển thị, mở rộng chuỗi trong khoảng thời gian đang xem (cộng đệm 1 tháng mỗi phía) bằng thư viện `rrule` ở Rust, kết quả cache theo khoảng.
- Ngoại lệ lưu thành bản ghi riêng có `parent_id` + `original_start`; bản gốc lưu `exdates` cho các lần bị thay thế/xoá.
- Xử lý đúng chuyển đổi giờ mùa hè (DST) theo múi giờ gốc của sự kiện: giờ treo tường giữ nguyên, thời điểm UTC thay đổi.
- Chuỗi lặp vô hạn chỉ mở rộng đến giới hạn hiển thị; tìm kiếm và xuất .ics dùng RRULE gốc.

---

## 7. Nhắc nhở và thông báo

- Mỗi sự kiện/việc có **nhiều** lần nhắc. Mặc định: 10 phút trước (cài được).
- Đơn vị: phút, giờ, ngày, tuần; sự kiện cả ngày: "N ngày trước lúc hh:mm".
- Thông báo hệ điều hành gồm: tiêu đề, giờ, địa điểm, nút **Mở**, **Báo lại** (5/10/30 phút/1 giờ), **Bỏ qua**, và nút **Tham gia** nếu có link họp.
- Thông báo vẫn bắn khi cửa sổ chính đã đóng (do sidecar).
- **Nhắc mặc định theo lịch**: mỗi lịch đặt được nhắc mặc định cho sự kiện mới (ví dụ lịch Ca làm: nhắc 1 giờ trước).

### 7.1 Cơ chế chạy ngầm tiết kiệm RAM
- Dùng chung sidecar `checklist-reminderd` (Rust thuần, không webview) với phân hệ Checklist, cùng đọc một file SQLite.
- Phân hệ Lịch ghi vào bảng `cal_fire_queue` các lần nhắc sắp tới (cửa sổ 48 giờ, tính lại khi sự kiện đổi, khi qua nửa đêm, và khi app mở).
- **Đồng nhất mốc thời gian**: `crates/checklist-core/src/scheduler.rs` hiện tính lịch theo `NaiveDateTime` giờ local, còn `cal_fire_queue` lưu `fire_at_utc` (Unix giây). Khi mở rộng sidecar, `compute_sleep_duration` và vòng lặp bắn thông báo sẽ so sánh mốc UTC hiện tại với `cal_fire_queue.fire_at_utc` song song với hàng đợi Checklist, sau đó gọi `wake_or_spawn` qua IPC socket khi dữ liệu Lịch thay đổi.
- Sidecar ngủ đến đúng thời điểm nhắc kế tiếp (không polling), chỉ đọc bảng hàng đợi và bắn thông báo.
- Nhắc bị bỏ lỡ lúc máy tắt: khi khởi động, hiển thị tổng hợp "Bạn đã bỏ lỡ N nhắc nhở" (tuỳ chọn).

---

## 8. Nhiều lịch và tổ chức

### 8.1 Lịch (Calendar)
Mỗi lịch có: tên, mô tả, màu, múi giờ mặc định, loại, nhắc mặc định, trạng thái hiển thị.

Loại lịch:
- **Cá nhân** (mặc định)
- **Ca làm việc** (mục 10)
- **Lịch học** (mục 11)
- **Nhập từ file / theo dõi URL .ics** (chỉ đọc nếu theo dõi URL)
- **Ngày lễ** (gói Việt Nam có sẵn, người dùng có thể thêm quốc gia khác)
- **Âm lịch** (hiển thị ngày âm, ngày rằm, mùng một, tiết khí, mục 14)
- **Google** (giai đoạn 3)

### 8.2 Thao tác trên lịch (menu "⋮" cạnh tên lịch)
- Chỉ hiển thị lịch này (ẩn các lịch khác)
- Đổi màu (bảng màu giống Google + chọn màu tự do)
- Cài đặt và chia sẻ → mở trang cài đặt lịch
- Xuất lịch này ra .ics
- Ẩn khỏi danh sách / Xoá lịch (hỏi xác nhận, nêu số sự kiện sẽ mất)

### 8.3 Nhãn và tìm lọc
Mỗi sự kiện có thể gắn **nhãn** (tag) độc lập với lịch; lọc theo nhãn ở ô tìm kiếm.

---

## 9. Quản lý lịch hẹn và đặt lịch họp

### 9.1 Phát hiện trùng lịch
- Khi tạo/sửa/kéo thả mà trùng giờ với sự kiện "Bận" khác, hiện cảnh báo nhẹ trong popover ("Trùng với: …") nhưng không chặn.
- Chế độ xem Tuần hiển thị sự kiện trùng cạnh nhau.

### 9.2 Tìm khung giờ rảnh
- Màn hình **Tìm giờ** (như "Find a time" của Google): chọn khoảng ngày, thời lượng cần, giờ làm việc; hệ thống liệt kê các khung giờ rảnh dựa trên các lịch đang bật.
- Bấm một khung giờ để tạo sự kiện ngay với khung giờ đó.
- Với người tham dự nhập tay: có thể dán lịch rảnh/bận của họ (.ics) để đối chiếu cục bộ (giai đoạn 3 nếu có Google thì đọc free/busy qua API).

### 9.3 Giờ làm việc
Cài đặt **Giờ làm việc** theo từng ngày trong tuần; khung ngoài giờ làm việc được tô nền khác nhẹ trong lưới.

### 9.4 Lịch hẹn (Appointment schedule) – giai đoạn sau
Tạo các khung hẹn rảnh có thể đặt trước, xuất trang đặt lịch (cần dịch vụ ngoài), nằm ngoài bản đầu.

---

## 10. Quản lý ca làm việc

Dành cho **lịch loại "Ca làm việc"**, thiết kế cho **cá nhân** (tự quản lý ca làm của bản thân, thống kê giờ làm/tăng ca; không quản lý phân ca nhiều nhân viên).

### 10.1 Mẫu ca (Shift template)
- Tên ca (Sáng, Chiều, Tối, Đêm, Nghỉ…), giờ bắt đầu, giờ kết thúc (cho phép ca qua đêm), màu, nhắc mặc định, hệ số tính công (tuỳ chọn).

### 10.2 Xếp ca
- **Xếp tay**: bấm một ô ngày, chọn mẫu ca từ danh sách; hoặc kéo mẫu ca từ bảng bên vào ngày.
- **Xếp theo chu kỳ**: định nghĩa chu kỳ N ngày (ví dụ Sáng–Sáng–Chiều–Chiều–Đêm–Nghỉ–Nghỉ), chọn ngày bắt đầu và ngày kết thúc, hệ thống sinh chuỗi sự kiện lặp.
- **Sao chép tuần**: sao chép toàn bộ ca của một tuần sang các tuần sau.
- **Đổi ca / hoán đổi**: đổi ca hai ngày cho nhau.

### 10.3 Thống kê ca
- Tổng giờ làm theo tuần/tháng, số ca từng loại, số giờ làm đêm, số ngày nghỉ, hiển thị ở cuối chế độ xem Tháng hoặc trong bảng tổng hợp riêng.
- Xuất bảng tổng hợp ra CSV.

---

## 11. Lịch học

Dành cho **lịch loại "Lịch học"**.

### 11.1 Học kỳ
- Tạo **học kỳ**: tên, ngày bắt đầu, ngày kết thúc, danh sách tuần nghỉ/ngày nghỉ.
- Nhiều học kỳ; chuyển nhanh học kỳ hiện tại.

### 11.2 Môn học và thời khoá biểu
- Môn học: tên, mã môn, giảng viên, phòng, màu.
- Mỗi môn có một hoặc nhiều **buổi học lặp theo tuần** (thứ, giờ bắt đầu/kết thúc, phòng); hệ thống sinh chuỗi lặp trong phạm vi học kỳ, loại trừ ngày nghỉ.
- Nhập nhanh thời khoá biểu bằng bảng (hàng = môn, cột = thứ/tiết) hoặc nhập từ CSV.
- Quy đổi **tiết học → giờ** theo bảng tiết có thể cấu hình (ví dụ tiết 1 = 07:00–07:50).

### 11.3 Mốc học tập
- **Deadline bài tập**, **lịch thi**, **ngày nộp đồ án**: loại việc có hạn chót, hiển thị nổi bật (viền đậm), nhắc trước nhiều mốc (7 ngày, 1 ngày, 2 giờ).
- Trang tổng hợp **Sắp tới** liệt kê deadline/lịch thi trong 30 ngày.

---

## 12. Tìm kiếm

- Ô tìm kiếm trên thanh trên, tìm theo tiêu đề, mô tả, địa điểm, người tham dự, nhãn.
- Bộ lọc nâng cao: lịch, khoảng ngày, loại mục, có/không có link họp, trạng thái.
- Kết quả dạng danh sách (như chế độ Lịch biểu), bấm để nhảy tới sự kiện trong lưới.
- Tìm không dấu tiếng Việt (ví dụ gõ "hop" khớp "họp").
- Dùng bảng ảo FTS5 của SQLite (`cal_events_fts`).

---

## 13. Nhập và xuất lịch

### 13.1 Nhập
Định dạng hỗ trợ:
| Định dạng | Ghi chú |
|---|---|
| **.ics / .ical** (iCalendar) | Chính. Đọc VEVENT, VTODO, VTIMEZONE, VALARM, RRULE, EXDATE, RDATE, RECURRENCE-ID, ATTENDEE, ORGANIZER, URL, CATEGORIES |
| **.csv** | Có bước **ánh xạ cột** (tiêu đề, ngày bắt đầu, giờ bắt đầu, ngày kết thúc, giờ kết thúc, địa điểm, mô tả, cả ngày); hỗ trợ mẫu CSV của Google Calendar |
| **URL .ics** (đăng ký) | Theo dõi lịch từ liên kết, làm mới định kỳ (mặc định 12 giờ), chỉ đọc |
| **Kéo thả tệp** vào cửa sổ | Mở thẳng hộp thoại nhập |

Quy trình nhập:
1. Chọn tệp (hoặc kéo thả).
2. **Xem trước**: số sự kiện, khoảng ngày, danh sách có thể bỏ chọn từng mục.
3. Chọn **lịch đích** (có sẵn hoặc tạo lịch mới từ tệp).
4. Chọn cách xử lý trùng (khớp theo `UID`, nếu không có thì theo tiêu đề + giờ): **Bỏ qua** | **Ghi đè** | **Giữ cả hai**.
5. Báo cáo kết quả: đã nhập N, bỏ qua M, lỗi K (kèm danh sách lỗi và dòng gây lỗi).

Nhập an toàn: giới hạn kích thước tệp, không chạy bất kỳ nội dung nào trong tệp, bỏ qua thuộc tính không hỗ trợ nhưng giữ lại trong trường `raw_ical` để xuất lại không mất.

### 13.2 Xuất
| Định dạng | Phạm vi |
|---|---|
| **.ics** | Một sự kiện / một lịch / nhiều lịch / một khoảng ngày; kèm VTIMEZONE, RRULE, VALARM |
| **.csv** | Khoảng ngày + lịch chọn; cột mô tả như mục 13.1 |
| **PDF / ảnh in** | Bản in chế độ Ngày/Tuần/Tháng/Lịch biểu đang xem (có tuỳ chọn khổ giấy, hướng giấy) |
| **Bảng tổng hợp ca/giờ làm** | CSV (mục 10.3) |

### 13.3 Sao lưu
Tích hợp vào sao lưu cục bộ chung của app; cho phép xuất toàn bộ phân hệ ra một tệp `.zip` (.ics từng lịch + tệp đính kèm + cài đặt). Đồng bộ sao lưu đám mây (Google Drive) sẽ tích hợp ở giai đoạn sau khi hoàn thiện hạ tầng `src-tauri/src/sync`.

---

## 14. Ngày lễ và lịch âm (cho người dùng Việt Nam)

- Gói **Ngày lễ Việt Nam** cài sẵn ở nhóm **Lịch khác** và **bật mặc định** (dương lịch cố định và âm lịch như Tết Nguyên Đán, Giỗ Tổ Hùng Vương), có thể ẩn hoặc cập nhật bằng tệp `.ics`.
- **Hiển thị ngày âm** nhỏ trong mỗi ô ngày của chế độ Tháng là **tuỳ chọn bật/tắt** trong Cài đặt (GĐ2): "1/1", "15/8"… kèm ngày mùng 1 và rằm tô đặc biệt.
- Tính âm lịch cục bộ bằng thuật toán chuyển đổi dương–âm (Hồ Ngọc Đức), múi giờ UTC+7.
- Cho phép tạo sự kiện **lặp theo âm lịch** (ví dụ giỗ hằng năm) bằng cách lưu ngày âm và tự sinh ngày dương tương ứng mỗi năm (GĐ2).

---

## 15. Tích hợp với các phân hệ khác

### 15.1 Checklist
- Việc có hạn chót trong Checklist hiển thị trên lịch dưới dạng "Việc cần làm", có thể bật/tắt trong thanh bên.
- Kéo việc từ **Kho chứa** (Backlog) ở thanh bên phải thả vào một ngày để xếp lịch; việc đó sẽ có ngày tương ứng bên Checklist.
- Đánh dấu hoàn thành ở bên nào cũng cập nhật bên kia.
- Giới hạn số việc mỗi ngày của Checklist vẫn được áp dụng; nếu vượt, hiện cảnh báo giống bên Checklist.

### 15.2 Markdown
Một sự kiện có thể liên kết tới một tệp ghi chú Markdown (biên bản họp); bấm liên kết mở tệp ở tab của phân hệ Markdown.

### 15.3 Điều hướng giữa các phân hệ
Có menu ở thanh trên để chuyển phân hệ; trạng thái xem (ngày đang xem, chế độ xem, bộ lọc lịch) được nhớ khi quay lại.

---

## 16. Cài đặt

| Nhóm | Tuỳ chọn |
|---|---|
| Chung | Ngôn ngữ, định dạng ngày (dd/mm/yyyy), định dạng giờ (24h/12h) |
| Hiển thị | Tuần bắt đầu từ Thứ 2 / Chủ nhật; hiện/ẩn cuối tuần; hiện số tuần; hiện sự kiện đã từ chối/đã xoá; hiện ngày âm; độ cao một giờ |
| Múi giờ | Múi giờ chính (mặc định Asia/Ho_Chi_Minh), múi giờ phụ hiện ở trục giờ |
| Giờ làm việc | Theo từng ngày trong tuần |
| Sự kiện mặc định | Thời lượng mặc định (30/45/60 phút), nhắc mặc định, lịch mặc định, bám lưới (5/10/15/30 phút) |
| Thông báo | Bật/tắt thông báo, âm thanh, nhắc bỏ lỡ lúc khởi động |
| Nhập/xuất | Quy tắc xử lý trùng mặc định, tần suất làm mới lịch theo URL |
| Giao diện | Sáng/tối/theo hệ thống, mật độ hiển thị (Thoải mái/Gọn) |
| Nâng cao | Xoá vĩnh viễn thùng rác, dọn tệp đính kèm mồ côi |

---

## 17. Phím tắt (giống Google Calendar)

Quy tắc phạm vi:
- Phím tắt 1 ký tự (`C`, `T`, `D`, `W`, `M`, ...) chỉ kích hoạt khi đang ở phân hệ **Lịch**, không mở modal/popover nhập liệu và focus không nằm trong `input` / `textarea` / `contentEditable`.
- Phối hợp với listener toàn cục trong `src/App.tsx` (giữ nguyên `Ctrl+B` thu gọn thanh điều hướng chính, `Alt+Wheel` chuyển phân hệ; sự kiện `contextmenu` trên mục lịch gọi menu ngữ cảnh riêng thay vì menu trình duyệt).

| Phím | Hành động |
|---|---|
| `C` | Tạo sự kiện mới |
| `T` | Về hôm nay |
| `J` / `←` / `P` | Lùi một kỳ |
| `K` / `→` / `N` | Tiến một kỳ |
| `D` hoặc `1` | Chế độ Ngày |
| `W` hoặc `2` | Chế độ Tuần |
| `M` hoặc `3` | Chế độ Tháng |
| `X` hoặc `4` | Chế độ N ngày |
| `Y` hoặc `5` | Chế độ Năm |
| `A` hoặc `6` | Chế độ Lịch biểu |
| `/` | Focus ô tìm kiếm |
| `Delete` | Xoá sự kiện đang chọn |
| `Enter` | Mở sự kiện đang chọn |
| `Esc` | Đóng popover / hộp thoại |
| `S` | Mở cài đặt |
| `G` | Nhảy tới ngày (hộp nhập ngày) |
| `Ctrl+Z` / `Ctrl+Shift+Z` | Hoàn tác / làm lại |
| `?` | Hiện bảng phím tắt |

---

## 18. Mô hình dữ liệu SQLite

Migration: `src-tauri/src/db/migrations/005_calendar.sql` (tiếp nối `004_checklist.sql`).

Quy ước thời gian:
- Sự kiện có giờ: lưu `start_utc`, `end_utc` (Unix giây, có chỉ mục) **và** `tzid` (múi giờ gốc) **và** `start_local`, `end_local` (chuỗi giờ treo tường `YYYY-MM-DDTHH:MM`) để xử lý lặp và DST đúng.
- Sự kiện cả ngày: lưu `start_date`, `end_date` (`YYYY-MM-DD`, `end` loại trừ như iCalendar), không chuyển UTC.
- Khóa ngoại lệ `original_start`: dùng `TEXT NOT NULL DEFAULT ''` (sự kiện gốc không phải ngoại lệ lưu chuỗi rỗng `''`) để ràng buộc `UNIQUE(calendar_id, uid, original_start)` hoạt động đúng trong SQLite (tránh hành vi `NULL != NULL`).

```sql
CREATE TABLE cal_calendars (
  id            INTEGER PRIMARY KEY,
  name          TEXT NOT NULL,
  description   TEXT,
  type          TEXT NOT NULL DEFAULT 'personal',
                -- personal | shift | study | imported | subscribed | holiday | lunar | google
  color         TEXT NOT NULL,
  tzid          TEXT NOT NULL DEFAULT 'Asia/Ho_Chi_Minh',
  visible       INTEGER NOT NULL DEFAULT 1,
  read_only     INTEGER NOT NULL DEFAULT 0,
  source_url    TEXT,            -- lịch theo dõi URL .ics
  refresh_min   INTEGER,         -- chu kỳ làm mới
  default_reminder_min INTEGER,  -- nhắc mặc định
  sort_order    INTEGER NOT NULL DEFAULT 0,
  external_id   TEXT,            -- id bên Google (GĐ3)
  created_at    INTEGER NOT NULL,
  updated_at    INTEGER NOT NULL
);

CREATE TABLE cal_events (
  id            INTEGER PRIMARY KEY,
  calendar_id   INTEGER NOT NULL REFERENCES cal_calendars(id) ON DELETE CASCADE,
  uid           TEXT NOT NULL,           -- iCalendar UID, dùng khớp khi nhập
  kind          TEXT NOT NULL DEFAULT 'event',
                -- event | task | ooo | focus | workloc
  title         TEXT NOT NULL,
  description   TEXT,
  location      TEXT,
  meet_url      TEXT,
  all_day       INTEGER NOT NULL DEFAULT 0,
  tzid          TEXT,
  start_utc     INTEGER,
  end_utc       INTEGER,
  start_local   TEXT,
  end_local     TEXT,
  start_date    TEXT,
  end_date      TEXT,
  rrule         TEXT,                    -- chuỗi RFC 5545, NULL nếu không lặp
  exdates       TEXT,                    -- JSON mảng ngày bị loại
  parent_id     INTEGER REFERENCES cal_events(id) ON DELETE CASCADE,
  original_start TEXT NOT NULL DEFAULT '', -- khoá ngoại lệ (RECURRENCE-ID); '' với sự kiện gốc
  status        TEXT NOT NULL DEFAULT 'confirmed',  -- confirmed | tentative | cancelled
  busy          INTEGER NOT NULL DEFAULT 1,
  visibility    TEXT NOT NULL DEFAULT 'default',
  color         TEXT,                    -- màu riêng, NULL = theo lịch
  done          INTEGER,                 -- dùng cho kind = task
  due_date      TEXT,
  raw_ical      TEXT,                    -- giữ thuộc tính chưa hỗ trợ để xuất lại
  sequence      INTEGER NOT NULL DEFAULT 0,
  created_at    INTEGER NOT NULL,
  updated_at    INTEGER NOT NULL,
  deleted_at    INTEGER,                 -- thùng rác (xoá mềm, 30 ngày)
  UNIQUE(calendar_id, uid, original_start)
);
CREATE INDEX idx_cal_events_range ON cal_events(start_utc, end_utc);
CREATE INDEX idx_cal_events_cal   ON cal_events(calendar_id);
CREATE INDEX idx_cal_events_date  ON cal_events(start_date, end_date);

CREATE TABLE cal_reminders (
  id          INTEGER PRIMARY KEY,
  event_id    INTEGER NOT NULL REFERENCES cal_events(id) ON DELETE CASCADE,
  minutes_before INTEGER NOT NULL,       -- 0 = đúng giờ; cả ngày: tính từ 00:00 ngày diễn ra
  method      TEXT NOT NULL DEFAULT 'notification'
);

CREATE TABLE cal_fire_queue (            -- sidecar đọc bảng này
  id          INTEGER PRIMARY KEY,
  event_id    INTEGER NOT NULL,
  occurrence_start TEXT NOT NULL,        -- lần xuất hiện cụ thể của chuỗi lặp
  fire_at_utc INTEGER NOT NULL,
  snoozed_until INTEGER,
  fired       INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX idx_cal_fire ON cal_fire_queue(fired, fire_at_utc);

CREATE TABLE cal_attendees (
  id        INTEGER PRIMARY KEY,
  event_id  INTEGER NOT NULL REFERENCES cal_events(id) ON DELETE CASCADE,
  email     TEXT NOT NULL,
  name      TEXT,
  role      TEXT NOT NULL DEFAULT 'required',  -- required | optional | organizer
  rsvp      TEXT NOT NULL DEFAULT 'needs-action' -- accepted | declined | tentative | needs-action
);

CREATE TABLE cal_attachments (
  id        INTEGER PRIMARY KEY,
  event_id  INTEGER NOT NULL REFERENCES cal_events(id) ON DELETE CASCADE,
  name      TEXT NOT NULL,
  path      TEXT NOT NULL,
  mime      TEXT
);

CREATE TABLE cal_tags (
  id    INTEGER PRIMARY KEY,
  name  TEXT NOT NULL UNIQUE,
  color TEXT
);
CREATE TABLE cal_event_tags (
  event_id INTEGER NOT NULL REFERENCES cal_events(id) ON DELETE CASCADE,
  tag_id   INTEGER NOT NULL REFERENCES cal_tags(id) ON DELETE CASCADE,
  PRIMARY KEY (event_id, tag_id)
);

CREATE TABLE cal_links (                 -- liên kết sang phân hệ khác
  event_id INTEGER NOT NULL REFERENCES cal_events(id) ON DELETE CASCADE,
  module   TEXT NOT NULL,                -- 'checklist' | 'markdown'
  ref_id   TEXT NOT NULL,
  PRIMARY KEY (event_id, module, ref_id)
);

-- Ca làm việc
CREATE TABLE cal_shift_templates (
  id INTEGER PRIMARY KEY,
  calendar_id INTEGER NOT NULL REFERENCES cal_calendars(id) ON DELETE CASCADE,
  name TEXT NOT NULL, start_time TEXT, end_time TEXT,
  color TEXT, weight REAL DEFAULT 1.0, reminder_min INTEGER
);
CREATE TABLE cal_shift_patterns (
  id INTEGER PRIMARY KEY,
  calendar_id INTEGER NOT NULL REFERENCES cal_calendars(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  cycle_json TEXT NOT NULL,              -- mảng id mẫu ca theo thứ tự chu kỳ, null = nghỉ
  start_date TEXT NOT NULL, end_date TEXT
);

-- Lịch học
CREATE TABLE cal_terms (
  id INTEGER PRIMARY KEY,
  calendar_id INTEGER NOT NULL REFERENCES cal_calendars(id) ON DELETE CASCADE,
  name TEXT NOT NULL, start_date TEXT NOT NULL, end_date TEXT NOT NULL,
  breaks_json TEXT                       -- danh sách khoảng ngày nghỉ
);
CREATE TABLE cal_courses (
  id INTEGER PRIMARY KEY,
  term_id INTEGER NOT NULL REFERENCES cal_terms(id) ON DELETE CASCADE,
  code TEXT, name TEXT NOT NULL, teacher TEXT, room TEXT, color TEXT
);
CREATE TABLE cal_period_map (            -- quy đổi tiết → giờ
  period INTEGER PRIMARY KEY, start_time TEXT NOT NULL, end_time TEXT NOT NULL
);

CREATE TABLE cal_settings (key TEXT PRIMARY KEY, value TEXT);

-- Tìm kiếm
CREATE VIRTUAL TABLE cal_events_fts USING fts5(
  title, description, location, content='cal_events', content_rowid='id',
  tokenize='unicode61 remove_diacritics 2'
);

-- Đồng bộ (GĐ3)
CREATE TABLE cal_sync_accounts (
  id INTEGER PRIMARY KEY, provider TEXT NOT NULL, email TEXT,
  sync_token TEXT, last_sync INTEGER
);
```

---

## 19. API nội bộ (Tauri commands – dự kiến)

| Command | Mô tả |
|---|---|
| `cal_list_calendars` / `cal_upsert_calendar` / `cal_delete_calendar` | Quản lý lịch |
| `cal_query_range(from, to, calendar_ids)` | Trả danh sách lần xuất hiện (đã mở rộng RRULE) trong khoảng |
| `cal_get_event` / `cal_upsert_event` / `cal_delete_event` | Có tham số `scope`: `this` \| `following` \| `all` cho chuỗi lặp |
| `cal_move_event(id, new_start, new_end, scope)` | Kéo thả / đổi thời lượng |
| `cal_find_free_slots(range, duration, working_hours)` | Tìm giờ rảnh |
| `cal_search(query, filters)` | Tìm kiếm |
| `cal_import_preview(path, format)` / `cal_import_commit(session_id, options)` | Nhập 2 bước |
| `cal_export(scope, format, path)` | Xuất .ics / .csv / PDF |
| `cal_generate_shifts(pattern_id)` / `cal_generate_courses(term_id)` | Sinh chuỗi ca / buổi học |
| `cal_rebuild_fire_queue()` | Tính lại hàng đợi nhắc |
| `cal_trash_list` / `cal_trash_restore` / `cal_trash_purge` | Thùng rác |

---

## 20. Hiệu năng và kỹ thuật giao diện

- **Truy vấn theo khoảng**: chỉ nạp sự kiện trong khoảng đang xem + đệm; chế độ Năm nạp dạng tổng hợp theo ngày (số lượng/mật độ), không nạp từng sự kiện.
- Mở rộng RRULE ở Rust, cache theo (khoảng, phiên bản dữ liệu); vô hiệu cache khi dữ liệu đổi.
- Lưới Ngày/Tuần/Tháng dùng DOM thường (số phần tử nhỏ); danh sách Lịch biểu và kết quả tìm kiếm dùng ảo hoá (virtualized list).
- Kéo thả dùng Pointer Events, cập nhật tức thì (optimistic UI) rồi ghi SQLite sau khi thả.
- **Lưới lịch**: tự dựng bằng React 19 + Tailwind CSS v4 (không dùng thư viện lịch ngoài) để giao diện sát Google Calendar, nhẹ và dễ tuỳ biến cho lịch âm, ca làm việc và kéo thả từ Checklist.
- Mục tiêu: chuyển tuần < 100 ms với 5.000 sự kiện; khởi động phân hệ < 500 ms; sidecar nhắc hẹn dùng RAM thấp (không webview).
- Thao tác ghi có giao dịch (transaction); nhập hàng loạt dùng một giao dịch duy nhất.
- Xoá mềm với thùng rác 30 ngày.

---

## 21. Lộ trình

### Giai đoạn 1 – MVP
- Nhiều lịch có màu, bật/tắt hiển thị, lịch mini
- Chế độ xem Ngày, Tuần, Tháng, Lịch biểu
- Tạo nhanh, trang chi tiết, kéo thả, kéo giãn, hoàn tác
- Cả ngày, nhiều ngày, múi giờ
- Lặp lại đầy đủ với quy tắc "chỉ lần này / từ đây trở đi / tất cả"
- Nhắc nhở nhiều mốc qua sidecar, báo lại
- Nhập/xuất .ics (có xem trước, xử lý trùng)
- Phím tắt, cài đặt cơ bản, tìm kiếm cơ bản

### Giai đoạn 2
- Chế độ Năm, N ngày
- Mẫu ca và xếp ca theo chu kỳ, thống kê giờ làm
- Học kỳ, môn học, thời khoá biểu, deadline, lịch thi
- Phát hiện trùng lịch, tìm giờ rảnh, giờ làm việc
- Tích hợp Checklist (hai chiều) và liên kết Markdown
- Nhập/xuất CSV, xuất PDF, theo dõi lịch URL
- Ngày lễ Việt Nam, hiển thị lịch âm, giỗ lặp theo âm lịch
- Các loại mục Vắng mặt, Địa điểm làm việc, Thời gian tập trung
- Nhãn, tìm kiếm nâng cao, thùng rác

### Giai đoạn 3 (Đã huỷ — không triển khai)
- ~~Đồng bộ Google Calendar (OAuth, sync token, xung đột)~~
- ~~Người tham dự, đọc free/busy~~
- ~~Nhận dạng ngôn ngữ tự nhiên khi tạo nhanh~~
- ~~Appointment schedule~~

---

## 22. Các quyết định đã chốt

1. **Ca làm việc**: Phục vụ **cá nhân** (xếp ca riêng, thống kê giờ làm/tăng ca; không quản lý nhiều nhân viên).
2. **Lưới lịch**: **Tự dựng bằng React + Tailwind** (không dùng FullCalendar).
3. **Nhắc hẹn**: Dùng chung sidecar `checklist-reminderd` với Checklist, mở rộng đọc thêm `cal_fire_queue`.
4. **Đồng bộ Google Calendar**: Để **Giai đoạn 3** (hiện app chưa có hạ tầng Google OAuth).
5. **Âm lịch và ngày lễ VN**: Gói Ngày lễ VN cài sẵn ở nhóm *Lịch khác* (bật mặc định); hiển thị ngày âm nhỏ trên ô lịch là tuỳ chọn bật/tắt (GĐ2).
6. **Người tham dự**: Chỉ lưu danh sách cục bộ (không gửi lời mời / RSVP qua email thật ở GĐ1–2).
7. **Tên bảng và phân hệ**: Tiền tố `cal_*` (migration `005_calendar.sql`), tên phân hệ **"Lịch"** trong thanh điều hướng chính của Northpad.
