# SPEC: Phân hệ Checklist công việc (Tauri 2 + ReactJS + SQLite)

> Phân hệ độc lập trong app hiện có. Mục tiêu: lên danh sách việc **chỉ cho Hôm nay và Ngày mai**, không lên kế hoạch cả tuần. Việc dài hạn/chưa xếp lịch nằm trong **Kho chứa**. Việc có giờ cụ thể được **nhắc bằng thông báo hệ thống**, bộ hẹn giờ chạy ngầm với mức RAM thấp nhất có thể.
>
> Phiên bản spec: 3 (kiến trúc nhắc hẹn giờ: **sidecar `checklist-reminderd`**). Lịch sử: v2 thêm giao diện multitab + nhắc hẹn giờ chạy ngầm; v3 sửa lỗi logic snooze/ràng buộc giờ/nhắc rà soát/`fire_at` qua ngày, bổ sung kiến trúc sidecar, phụ thuộc, tương thích với app `e-sach` (đối chiếu codebase).

---

## 1. Triết lý thiết kế

1. **Tầm nhìn ngắn**: chỉ có 2 ngày "sống" là Hôm nay và Ngày mai. Không có lịch tuần/tháng.
2. **Ghi nhanh, không mất ý**: nghĩ ra việc gì thì ghi ngay vào Kho chứa, không ép phải xếp lịch.
3. **Không tự động dồn đống**: việc chưa xong không tự trôi sang ngày sau; người dùng quyết định.
4. **Chống ôm đồm**: giới hạn số việc mỗi ngày (tùy chọn, bật/tắt được).
5. **Mỗi lúc một việc cần nhìn**: giao diện multitab, mỗi tab một mục đích, không chia đôi màn hình.
6. **Nhắc đúng giờ, tốn tối thiểu tài nguyên**: không polling liên tục, không giữ giao diện (webview) khi chỉ cần chờ giờ nhắc.

## 2. Phạm vi

**Trong phạm vi (v1)**
- Thêm / sửa / xoá / đánh dấu xong việc.
- Giao diện 4 tab: Hôm nay, Ngày mai, Kho chứa, Lịch sử (+ Cài đặt).
- Chuyển việc giữa các vùng; sắp xếp thứ tự trong vùng.
- Rollover cuối ngày (hộp thoại hỏi).
- Giới hạn số việc mỗi ngày (cài đặt).
- Ghi chú ngắn cho mỗi việc; "ngày gợi ý" tuỳ chọn cho việc trong Kho chứa.
- **Hẹn giờ nhắc** cho việc thuộc Hôm nay/Ngày mai: nhắc đúng giờ hoặc nhắc trước N phút, hoãn (snooze), nhắc bù khi lỡ.
- **Chạy ngầm** (khay hệ thống, không cửa sổ) để giữ bộ hẹn giờ; tự khởi động cùng hệ điều hành (tuỳ chọn).
- Phím tắt cơ bản.

**Ngoài phạm vi (v1)**
- Lặp lại định kỳ, nhắc theo vị trí, đồng bộ đám mây/điện thoại, chia sẻ/đa người dùng, subtask nhiều cấp, nhãn/dự án phức tạp, nhiều giờ nhắc cho một việc.

## 3. Khái niệm và quy tắc nghiệp vụ

### 3.1 Vùng (bucket) – được **suy ra từ ngày**, không lưu cứng

Mỗi việc có trường `plan_date` (kiểu `YYYY-MM-DD`, theo giờ máy local):

| `plan_date`               | Vùng hiển thị                 |
|---------------------------|-------------------------------|
| `NULL`                    | Kho chứa                      |
| = ngày hôm nay            | Hôm nay                       |
| = ngày hôm nay + 1        | Ngày mai                      |
| < ngày hôm nay, chưa xong | **Quá hạn** → chờ rollover    |
| > hôm nay + 1             | **Không hợp lệ** (không cho tạo) |

Qua nửa đêm, "Ngày mai" tự động trở thành "Hôm nay" mà không cần job chuyển dữ liệu.

### 3.2 Trạng thái
- `todo`: chưa xong. `done`: đã xong (ghi `completed_at`). `dropped`: bỏ/xoá mềm.
- Việc `done`/`dropped` của ngày đã qua không hiện ở tab chính, chỉ xem trong Lịch sử.

### 3.3 Giới hạn số việc mỗi ngày
- Cài đặt `daily_limit`: số nguyên ≥ 1, hoặc `0` = tắt giới hạn. Mặc định **7**, gợi ý chọn nhanh 5 / 7 / tắt.
- Áp dụng riêng cho từng ngày (Hôm nay, Ngày mai).
- Cách đếm: đếm **tất cả việc có `plan_date` = ngày đó** (kể cả đã xong). *(Xem câu hỏi mở #1.)*
- Khi đạt giới hạn: chặn thêm/chuyển vào ngày đó, hiện thông báo nhẹ kèm gợi ý "Đẩy sang Ngày mai" / "Để vào Kho chứa". Không bao giờ chặn việc thêm vào Kho chứa.
- Hạ giới hạn xuống thấp hơn số việc hiện có: không xoá gì, chỉ chặn thêm mới.
- Việc có hẹn giờ tính vào giới hạn như việc thường.

### 3.4 Kho chứa (Backlog)
- Là một **tab riêng**, không giới hạn số lượng. Số việc hiển thị ngay trên tiêu đề tab nhưng không chiếm không gian màn hình chính.
- Thêm nhanh: ghi nhanh vào Kho chứa từ bất kỳ tab nào (`Ctrl+Shift+N`).
- `hint_date` (tuỳ chọn): chỉ để ghi nhớ "việc này nên làm khoảng ngày X". **Không** tự đưa việc vào Hôm nay/Ngày mai. Khi `hint_date` ≤ ngày mai, việc được tô nổi bật trong Kho chứa và tab hiện chấm gợi ý "nên nhặt".
- Từ Kho chứa: nút "→ Hôm nay", "→ Ngày mai" (tôn trọng giới hạn mục 3.3).
- Việc trong Kho chứa **không có hẹn giờ nhắc** (chỉ có `hint_date`). Nếu việc có giờ bị chuyển về Kho chứa, giờ được giữ lại nhưng tạm vô hiệu (xem 3.7).

### 3.5 Rollover cuối ngày
**Điều kiện kích hoạt** (kiểm tra khi: mở cửa sổ app, cửa sổ trở lại foreground, và khi qua 00:00 nếu cửa sổ đang mở):
- Tồn tại việc `todo` có `plan_date` < hôm nay.

**Hành vi**: hiện hộp thoại "Còn X việc chưa xong từ hôm trước" liệt kê từng việc, mỗi việc có lựa chọn:
- **Hôm nay** (mặc định gợi ý nếu còn chỗ),
- **Ngày mai**,
- **Kho chứa**,
- **Bỏ** (chuyển sang lịch sử với trạng thái `dropped`).

Nút nhanh phía trên: "Tất cả → Kho chứa", "Tất cả → Hôm nay" (nếu vượt giới hạn, phần dư tự đề xuất sang Ngày mai/Kho chứa và hiện cảnh báo).

**Quy tắc**:
- Tuyệt đối không tự di chuyển khi người dùng chưa xác nhận. Trong lúc chưa xử lý, các việc quá hạn hiển thị ở khối "Quá hạn" ở đầu tab Hôm nay, **không tính vào giới hạn của Hôm nay** cho đến khi được xếp, và **không phát thông báo hẹn giờ**.
- Nút "Để sau" đóng hộp thoại; hộp thoại sẽ hỏi lại ở lần mở app kế tiếp (không hỏi lặp trong cùng phiên trừ khi người dùng mở lại thủ công).
- Mỗi lần một việc bị đẩy sang ngày mới, tăng `rollover_count`. Khi `rollover_count` ≥ 3, hiện gợi ý nhẹ: "Việc này đã lùi 3 lần – chia nhỏ hoặc để vào Kho chứa?".
- **Nhắc rà soát cuối ngày** (tuỳ chọn, mặc định tắt): đến giờ cài đặt (ví dụ 21:00) phát một thông báo "Còn X việc chưa xong hôm nay – rà soát?"; nhấp vào sẽ mở app ở tab Hôm nay.

### 3.6 Đổi ngày
- Khi cửa sổ đang mở: dùng `setTimeout` tới 00:00 kèm kiểm tra lại khi cửa sổ lấy focus (chống trôi do máy ngủ); khi đổi ngày thì tải lại danh sách và chạy kiểm tra rollover.
- Khi chạy ngầm (không có cửa sổ): bộ hẹn giờ phía Rust tự biết ngày đã đổi; rollover chỉ hiện khi người dùng mở cửa sổ.

### 3.7 Hẹn giờ nhắc (reminder)

**Mô hình**: mỗi việc có tối đa **một** giờ nhắc.
- `remind_time` (`HH:MM`, giờ local) – giờ diễn ra/hạn của việc.
- `remind_lead_min` – nhắc trước bao nhiêu phút: 0 / 5 / 10 / 15 / 30 / 60 (mặc định lấy từ cài đặt, ban đầu 0).
- Thời điểm nhắc thực tế: `fire_at = plan_date + remind_time − remind_lead_min`. Giá trị này là **dữ liệu dẫn xuất**, luôn tính lại được từ `plan_date` + `remind_time`; lưu sẵn trong cột `fire_at` để truy vấn nhanh.

**Điều kiện để một nhắc hoạt động**: việc `todo`, `plan_date` là hôm nay/ngày mai, có `remind_time`, chưa `reminder_fired_at`.

**Vòng đời**
1. Đặt giờ: ở ô thêm việc gõ cú pháp `@14:30` hoặc `@14h30` ở cuối (ví dụ `Họp nhóm @14:30`), hoặc chọn trong chi tiết việc. Quy tắc chung cho cả Hôm nay và Ngày mai: `fire_at` phải lớn hơn thời điểm hiện tại, nếu không trả `ReminderInPast` ("giờ đã qua") và không lưu. `fire_at` **được phép lùi sang ngày trước** `plan_date` (ví dụ việc của Ngày mai hẹn 00:10, nhắc trước 30 phút → nhắc lúc 23:40 Hôm nay), miễn là còn ở tương lai.
2. Đến `fire_at`: phát thông báo hệ thống. Tiêu đề = tên việc; nội dung = "Hôm nay · 14:30" (nếu nhắc trước: "Còn 10 phút · 14:30") kèm dòng đầu của ghi chú. Ghi `reminder_fired_at`.
3. Hành động trên thông báo (nếu hệ điều hành hỗ trợ nút hành động): **Xong**, **Hoãn 10 phút**, **Mở**. Nếu không hỗ trợ nút, nhấp vào thông báo sẽ mở app và đưa tới việc đó. *(Cần kiểm chứng ở bước spike M0.)*
4. Hoãn (snooze): lựa chọn 10 phút / 1 giờ / "Tối nay" (giờ cài đặt, mặc định 19:00). Ghi `snoozed_until` **và đặt lại `reminder_fired_at = NULL`** (bắt buộc: truy vấn của scheduler lọc `reminder_fired_at IS NULL`, nếu không đặt lại thì nhắc đã hoãn sẽ không bao giờ bắn lại). Khi nhắc hoãn được phát: ghi `reminder_fired_at` và xoá `snoozed_until`. Mỗi việc hoãn tối đa 5 lần rồi dừng hoãn thêm (tránh nhắc vô tận).
5. Đánh dấu xong / xoá / chuyển vào Kho chứa: huỷ nhắc đang chờ.
6. Chuyển Hôm nay ↔ Ngày mai: `fire_at` tính lại theo ngày mới, giữ nguyên giờ. Nếu kết quả đã ở quá khứ (ví dụ rollover vào Hôm nay lúc 16:00 cho việc hẹn 14:00): không phát, hiển thị nhãn "giờ nhắc đã qua" để người dùng sửa.
7. Chuyển về Kho chứa: giữ `remind_time` nhưng `fire_at = NULL`; nhãn giờ hiển thị mờ. Khi chuyển lại sang Hôm nay/Ngày mai thì kích hoạt lại.

**Nhắc bù (lỡ giờ)**: khi bộ hẹn giờ khởi động hoặc máy thức dậy sau khi ngủ, nếu có nhắc `fire_at ≤ bây giờ` mà chưa phát:
- Trong cửa sổ `missed_window_hours` (mặc định 6 giờ) → gộp thành **một** thông báo "Bạn lỡ N nhắc nhở" (liệt kê tối đa 3 tên đầu), nhấp để mở app.
- Cũ hơn → đánh dấu đã phát, không thông báo (việc vẫn nằm trong danh sách; sẽ vào "Quá hạn" ở ngày sau nếu chưa xong).

**Sắp xếp trong tab**: việc có giờ lên đầu, xếp theo giờ tăng dần; việc không giờ bên dưới theo `position`. Kéo-thả thứ tự chỉ áp dụng nhóm không giờ.

## 4. Giao diện (React) – multitab

### 4.1 Bố cục

```
┌──────────────────────────────────────────────────────────────┐
│ [ Hôm nay 3/5 ] [ Ngày mai 1/5 ] [ Kho chứa 12 ● ] [ Lịch sử ]  ⚙ │
├──────────────────────────────────────────────────────────────┤
│  Thứ Hai 14/12                                    ⏰ 2 nhắc   │
│  ┌─ Quá hạn (2) ──────────────────────  [Xử lý…] ─┐          │
│  └─────────────────────────────────────────────────┘          │
│  ⏰ 14:30  ☐ Họp nhóm                                         │
│  ⏰ 17:00  ☐ Gọi điện cho A                      · hoãn 1 lần │
│            ☐ Việc không giờ B                                 │
│            ☑ Việc C (gạch ngang, mờ)                          │
│                                                               │
│  + Thêm việc… (gõ @14:30 để hẹn giờ)                          │
└──────────────────────────────────────────────────────────────┘
```

- Tab **Hôm nay** (mở mặc định), **Ngày mai**, **Kho chứa**, **Lịch sử**; biểu tượng ⚙ mở Cài đặt (có thể là tab thứ 5 dạng icon).
- Nhãn tab hiển thị `số việc / giới hạn` (đổi màu khi đầy); tab Kho chứa hiển thị tổng số và chấm ● khi có việc "nên nhặt"; có nhãn tuỳ chọn số nhắc còn chờ trong ngày.
- Thanh thêm việc ở cuối mỗi tab đích theo tab hiện tại (Hôm nay/Ngày mai/Kho chứa). Ở tab Lịch sử, thanh này ẩn.
- Trong tab Ngày mai, vẫn có hộp "Nhặt từ Kho chứa" thu gọn mặc định (nút `+ Nhặt việc`) mở một danh sách chọn nhanh, không cần rời tab.
- Việc đã xong hạ xuống cuối danh sách, gạch ngang, làm mờ. Trạng thái trống: một câu gợi ý ngắn.
- Chuyển việc giữa các tab: nút/menu "Chuyển sang…" hoặc **kéo thả vào tiêu đề tab** (thả lên tab = chuyển vùng; tôn trọng giới hạn).

### 4.2 Tối ưu RAM phía giao diện
- Chỉ **mount tab đang hiển thị**; tab khác giải phóng (state chính nằm ở SQLite/Rust, tải lại nhanh).
- Danh sách dài (Kho chứa, Lịch sử) dùng phân trang/ảo hoá, tải theo trang 50 mục.
- Không dùng thư viện UI/animation nặng; bundle gọn, ưu tiên CSS. Dùng đúng thư viện đã có sẵn trong app.
- Khi cửa sổ đóng, webview bị **huỷ hẳn** (mục 6.4), toàn bộ bộ nhớ JS được trả lại hệ điều hành.

### 4.3 Tương tác
- Enter thêm việc; nhập `@14:30` / `@14h30` ở cuối để đặt giờ nhắc (hiện chip giờ ngay khi gõ).
- Nhấp đôi để sửa tiêu đề; nút mở rộng để sửa ghi chú, giờ nhắc, nhắc trước, `hint_date`.
- Menu ngữ cảnh: Chuyển sang Hôm nay/Ngày mai/Kho chứa, Đặt/đổi giờ nhắc, Sửa, Xoá. **Tự vẽ bằng React** (app `e-sach` đang chặn `contextmenu` mặc định ở `App.tsx`, nên không dùng menu gốc).
- Hoàn tác (Undo) toast 5 giây cho xoá và chuyển vùng.

### 4.4 Phím tắt (khi cửa sổ được focus)
| Phím | Hành động |
|------|-----------|
| `Ctrl+1` … `Ctrl+4` | Chuyển sang tab Hôm nay / Ngày mai / Kho chứa / Lịch sử |
| `Ctrl+Tab` / `Ctrl+Shift+Tab` | Tab kế / tab trước |
| `N` | Focus ô thêm việc của tab hiện tại |
| `Ctrl+Shift+N` | Ghi nhanh vào Kho chứa (từ mọi tab) |
| `Space` | Đánh dấu xong/chưa xong việc đang chọn |
| `T` | Đặt/sửa giờ nhắc của việc đang chọn |
| `↑ ↓` | Chọn việc |
| `Alt+→` / `Alt+←` | Chuyển việc đang chọn sang vùng kế / vùng trước (Hôm nay ↔ Ngày mai ↔ Kho chứa) |
| `Delete` | Xoá (có Undo) |

**Điều kiện kích hoạt phím tắt**: các phím đơn ký tự (`N`, `T`, `Space`, `Delete`…) chỉ hoạt động khi (a) phân hệ Checklist là mục đang hiển thị trong app chủ và (b) focus **không** ở `input`/`textarea`/`contenteditable` hay hộp thoại đang mở. Phím có tổ hợp `Ctrl` vẫn tuân theo (a).

### 4.5 Cấu trúc thư mục frontend (gợi ý)

```
src/features/checklist/
  ChecklistPage.tsx          # thanh tab + tab đang mở (mount một tab)
  tabs/
    TodayTab.tsx
    TomorrowTab.tsx
    BacklogTab.tsx
    HistoryTab.tsx
    SettingsTab.tsx
  components/
    TaskItem.tsx
    TaskInput.tsx            # có parser @HH:MM
    ReminderPicker.tsx
    RolloverDialog.tsx
    OverdueBlock.tsx
    PickFromBacklog.tsx
  hooks/
    useChecklist.ts          # tải theo tab, mutate qua invoke()
    useToday.ts              # theo dõi đổi ngày (timeout + focus)
    useShortcuts.ts
  api.ts                     # bọc invoke() của Tauri
  types.ts
```

- Quản lý state: dùng cơ chế sẵn có của app. Nguồn sự thật là SQLite; UI cập nhật lạc quan rồi đối chiếu kết quả lệnh.
- Kéo-thả: `@dnd-kit/core` (+ `sortable`), nạp lười (lazy import) để không tăng bundle khi chưa cần.

## 5. Dữ liệu SQLite

Dùng kết nối/migration sẵn có của app; thêm migration mới. Bật `PRAGMA journal_mode = WAL;` (an toàn khi có nhiều tiến trình/luồng đọc).

```sql
CREATE TABLE IF NOT EXISTS checklist_tasks (
  id                 INTEGER PRIMARY KEY AUTOINCREMENT,
  title              TEXT    NOT NULL CHECK (length(title) BETWEEN 1 AND 300),
  note               TEXT    NOT NULL DEFAULT '',
  plan_date          TEXT,                       -- 'YYYY-MM-DD' (local); NULL = Kho chứa
  hint_date          TEXT,                       -- gợi ý ngày cho việc trong Kho chứa
  status             TEXT    NOT NULL DEFAULT 'todo'
                     CHECK (status IN ('todo','done','dropped')),
  position           REAL    NOT NULL DEFAULT 0, -- thứ tự trong vùng (số thực để chèn giữa)
  rollover_count     INTEGER NOT NULL DEFAULT 0,

  -- hẹn giờ nhắc
  remind_time        TEXT CHECK (remind_time IS NULL
                          OR remind_time GLOB '[0-1][0-9]:[0-5][0-9]'
                          OR remind_time GLOB '2[0-3]:[0-5][0-9]'),   -- 00:00–23:59; Rust validate chặt thêm
  remind_lead_min    INTEGER NOT NULL DEFAULT 0 CHECK (remind_lead_min BETWEEN 0 AND 1440),
  fire_at            TEXT,                       -- 'YYYY-MM-DD HH:MM' local; dẫn xuất, NULL = không nhắc
  snoozed_until      TEXT,                       -- 'YYYY-MM-DD HH:MM' local
  snooze_count       INTEGER NOT NULL DEFAULT 0,
  reminder_fired_at  TEXT,                       -- thời điểm đã phát nhắc (NULL = chưa)

  created_at         TEXT NOT NULL DEFAULT (datetime('now','localtime')),
  updated_at         TEXT NOT NULL DEFAULT (datetime('now','localtime')),
  completed_at       TEXT
);

CREATE INDEX IF NOT EXISTS idx_cl_plan   ON checklist_tasks (plan_date, status, position);
CREATE INDEX IF NOT EXISTS idx_cl_status ON checklist_tasks (status, completed_at);
-- Truy vấn "nhắc kế tiếp" chỉ quét các hàng đang hoạt động:
CREATE INDEX IF NOT EXISTS idx_cl_fire
  ON checklist_tasks (COALESCE(snoozed_until, fire_at))
  WHERE status = 'todo' AND fire_at IS NOT NULL AND reminder_fired_at IS NULL;

CREATE TABLE IF NOT EXISTS checklist_settings (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
-- Khoá: daily_limit ('7'), default_lead_min ('0'), missed_window_hours ('6'),
--       evening_snooze_time ('19:00'), review_remind_time (rỗng = tắt),
--       on_close ('tray'|'quit'), autostart ('0'|'1'), rollover_last_prompt_date
```

Ghi chú:
- Giới hạn "chỉ Hôm nay/Ngày mai" **không** đặt bằng `CHECK` trong DB (vì "hôm nay" thay đổi theo thời gian); kiểm tra ở tầng Rust.
- `fire_at` luôn được tính lại trong cùng transaction mỗi khi `plan_date`, `remind_time`, `remind_lead_min`, `status` thay đổi. Khi khởi động bộ hẹn giờ, chạy một lần lệnh tính lại toàn bộ `fire_at` (phòng khi đổi múi giờ/đổi giờ máy).
- Thời gian lưu dạng chuỗi local (không có múi giờ): phù hợp một người dùng, một máy. Không lưu timestamp UTC để tránh lệch giờ nhắc khi đổi múi giờ (giờ hẹn là "14:30 theo đồng hồ trên tường").
- `position`: khi chèn giữa hai phần tử dùng trung bình cộng; chuẩn hoá lại khi khoảng cách < 1e-6.

## 6. Backend Tauri (Rust)

### 6.1 Commands

Tất cả trả `Result<T, ChecklistError>`.

| Command | Tham số | Mô tả |
|---------|---------|-------|
| `cl_get_tab` | `tab: "today"\|"tomorrow"\|"backlog"`, `offset?, limit?` | Dữ liệu của một tab (tải theo tab để tiết kiệm bộ nhớ) |
| `cl_get_summary` | – | Số đếm cho nhãn tab: `{today:{n,limit}, tomorrow:{n,limit}, backlog_count, hint_count, overdue_count, pending_reminders}` |
| `cl_add_task` | `title, target: "today"\|"tomorrow"\|"backlog", note?, hint_date?, remind_time?, remind_lead_min?` | Thêm việc; kiểm tra giới hạn và giờ hợp lệ |
| `cl_update_task` | `id, title?, note?, hint_date?` | Sửa nội dung |
| `cl_set_reminder` | `id, remind_time?, remind_lead_min?` | Đặt/đổi/xoá (`null`) giờ nhắc; tính lại `fire_at` |
| `cl_snooze` | `id, minutes? \| until?` | Hoãn nhắc: ghi `snoozed_until`, **đặt `reminder_fired_at = NULL`**, tăng `snooze_count` |
| `cl_set_done` | `id, done: bool` | Đánh dấu xong/chưa; huỷ nhắc khi xong |
| `cl_move_task` | `id, target, before_id?` | Chuyển vùng/đổi thứ tự; kiểm tra giới hạn; tính lại `fire_at` |
| `cl_delete_task` | `id` | Xoá mềm (`dropped`) để Undo |
| `cl_restore_task` | `id, target` | Khôi phục từ lịch sử/Undo |
| `cl_get_pending_rollover` | – | Việc `todo` có `plan_date` < hôm nay |
| `cl_resolve_rollover` | `decisions: [{id, action: "today"\|"tomorrow"\|"backlog"\|"drop"}]` | Áp dụng trong **một transaction**; tăng `rollover_count` |
| `cl_get_history` | `from?, to?, limit, offset` | Việc đã xong/bỏ |
| `cl_get_settings` / `cl_set_settings` | object | Đọc/ghi cài đặt (gồm bật/tắt tự khởi động) |

Lỗi (`ChecklistError`):
- `LimitReached { day, limit }`, `ReminderInPast`, `NotFound`, `InvalidTarget`, `InvalidInput(String)`, `SnoozeLimit`, `Db(String)`.

Sự kiện phát từ Rust sang giao diện: `checklist://changed` (dữ liệu đổi, ví dụ do thông báo "Xong"), `checklist://reminder-fired { id }`, `checklist://day-changed`.

Mọi lệnh ghi dùng transaction; kiểm tra giới hạn và ghi trong cùng transaction. Sau khi ghi có ảnh hưởng tới nhắc (`plan_date`, `remind_*`, `status`, snooze), gọi `scheduler.wake()` (mục 6.2).

### 6.2 Bộ hẹn giờ (Scheduler) – thiết kế ít tốn tài nguyên

Tách thành module/crate riêng `checklist_scheduler`, không phụ thuộc vào webview.

**Nguyên tắc**
1. **Không polling theo chu kỳ ngắn.** Bộ hẹn giờ chỉ ngủ tới thời điểm nhắc kế tiếp.
2. **Một truy vấn rất nhẹ** để biết nhắc kế tiếp (dùng chỉ mục từng phần `idx_cl_fire`):
   ```sql
   SELECT id, COALESCE(snoozed_until, fire_at) AS due
   FROM checklist_tasks
   WHERE status='todo' AND fire_at IS NOT NULL AND reminder_fired_at IS NULL
   ORDER BY due LIMIT 1;
   ```
   **Nhắc rà soát cuối ngày**: mốc ngủ thực tế = `min(due của việc, giờ review_remind_time kế tiếp)`. Giờ này đọc từ `checklist_settings` (không nằm trong bảng việc). Dùng khoá `review_last_fired_date` để chỉ bắn một lần mỗi ngày; chỉ phát khi hôm nay còn ít nhất một việc `todo`, nếu không thì bỏ qua im lặng. Khi cài đặt giờ rà soát đổi, gọi `wake()`.
3. **Ngủ theo đoạn có trần**: `sleep(min(due − now, 5 phút))`, sau mỗi lần thức dậy tính lại bằng **đồng hồ treo tường** (wall clock). Lý do: đồng hồ monotonic của hệ điều hành (và `tokio::time`) thường không chạy khi máy ngủ, nên nếu chỉ ngủ một lèo tới `due` thì sau khi máy thức dậy có thể nhắc trễ. Với trần 5 phút, độ trễ tối đa sau khi thức dậy là 5 phút; có thể kết hợp tín hiệu "máy vừa thức dậy" của hệ điều hành ở v2 để nhắc ngay. Không có nhắc nào chờ thì ngủ trần 30 phút (chỉ để bắt đổi ngày/giờ máy).
4. **Đánh thức theo sự kiện**: dùng `tokio::sync::Notify`; mọi lệnh ghi liên quan nhắc gọi `wake()` để tính lại ngay, không cần chờ hết giấc ngủ.
5. **Chạy một task duy nhất** trên runtime tối thiểu (current-thread nếu app chủ cho phép; nếu dùng runtime chung của Tauri thì không tạo thêm luồng).
6. **Kết nối SQLite nhỏ gọn**: `PRAGMA cache_size = -512` (≈512 KB), `mmap_size = 0`, `temp_store = FILE`; không giữ kết quả truy vấn lớn trong bộ nhớ; chỉ đọc đúng các cột cần thiết.
7. **Phát nhắc**: gọi API thông báo gốc của hệ điều hành (ưu tiên crate `notify-rust` để có nút hành động trên Linux; `tauri-plugin-notification` là phương án dự phòng). Sau khi phát: ghi `reminder_fired_at` rồi quay lại vòng lặp.
8. **Nhắc bù** (mục 3.7) chạy một lần ngay khi scheduler khởi động và sau mỗi lần phát hiện đồng hồ nhảy (chênh lệch giữa hai lần thức > 2× thời gian ngủ dự kiến).
9. **Không giữ webview, không giữ cache hình/tệp** trong chế độ chạy ngầm.

### 6.3 Thông báo
- Nội dung ngắn, không nhúng hình; âm thanh dùng âm mặc định của hệ điều hành (có công tắc bật/tắt trong cài đặt), không đóng gói thêm bộ giải mã âm thanh.
- Nút hành động (nếu có): **Xong**, **Hoãn 10 phút**. Khi người dùng bấm, Rust xử lý trực tiếp trên DB (không cần mở cửa sổ) rồi phát `checklist://changed` nếu cửa sổ đang mở.
- Nhấp vào thông báo: mở/đưa cửa sổ lên trước, chuyển tới tab Hôm nay/Ngày mai, tô sáng việc tương ứng.
- Gộp thông báo khi nhiều nhắc cùng đến hạn trong vòng 60 giây thành một thông báo tóm tắt.

### 6.4 Vòng đời tiến trình và chế độ chạy ngầm
- **Khởi động cùng hệ điều hành** (tuỳ chọn, `tauri-plugin-autostart`): chạy với đối số `--hidden` → chỉ khởi tạo lõi Rust (DB, scheduler, biểu tượng khay), **không tạo cửa sổ/webview**.
- **Đóng cửa sổ (nút X)**: theo cài đặt `on_close`:
  - `tray`: **huỷ hẳn cửa sổ** (không chỉ ẩn) để hệ điều hành thu lại bộ nhớ webview; phần chạy ngầm tiếp tục. **Chỉ giữ chạy ngầm khi thật sự cần**: còn ít nhất một nhắc đang chờ, hoặc nhắc rà soát cuối ngày đang bật. Nếu không có gì cần nhắc thì thoát hẳn thay vì giữ tiến trình vô ích.
  - `quit`: thoát hẳn (kể cả sidecar); nếu còn nhắc chờ thì cảnh báo "sau khi thoát sẽ không còn nhắc".
  - Khi đang thoát hẳn mà sau đó người dùng đặt nhắc mới, app phải bật lại chế độ chạy ngầm vào lần đóng cửa sổ kế tiếp (không âm thầm mất nhắc).
- **Mở lại cửa sổ**: từ biểu tượng khay, từ nhấp thông báo, hoặc khởi chạy lại app (dùng `tauri-plugin-single-instance` để tiến trình chạy ngầm tạo lại cửa sổ thay vì mở bản thứ hai).
- **Khay hệ thống**: menu gồm Mở, "Việc kế tiếp: 14:30 – Họp nhóm", Tạm tắt nhắc (30 phút/1 giờ/đến mai), Thoát.
- **Lưu ý GNOME (Fedora)**: GNOME mặc định không hiển thị biểu tượng khay (cần tiện ích AppIndicator). Nếu không phát hiện khay, app vẫn chạy ngầm không biểu tượng và người dùng mở lại bằng cách khởi chạy app (single-instance) hoặc nhấp thông báo; lần đầu đóng cửa sổ hiện hộp thoại giải thích.
- **Hai kiểu triển khai** (phân hệ nằm trong app `e-sach`, dùng chung Tauri 2 + SQLite WAL có sẵn):
  - **A. Cùng tiến trình** (đơn giản): scheduler chạy trong tiến trình Tauri; không tạo cửa sổ khi `--hidden`. Cần bỏ khai báo cửa sổ `main` tĩnh trong `tauri.conf.json` và tạo cửa sổ chủ động bằng Rust (`WebviewWindowBuilder`) trong `setup()`/khi mở từ khay. **Hạn chế thực tế**: sau khi đã mở rồi huỷ webview, WebKitGTK/GTK3 và bộ cấp phát glibc thường không trả hết RAM; RSS hay dừng ở khoảng 40–80 MB (cần đo ở M0). Giảm bằng `MALLOC_ARENA_MAX=1` và gọi `malloc_trim(0)` sau khi huỷ cửa sổ, nhưng không đảm bảo.
  - **B. Sidecar `checklist-reminderd`** (khuyến nghị nếu cần RAM thấp ổn định): tiến trình Rust thuần, **không GTK/WebKit**, chỉ chứa scheduler + thông báo + khay tối giản (hoặc không khay); mục tiêu ~5–12 MB RSS. Chi tiết ở mục 6.6.
  - **Đã chốt: kiểu B (sidecar).** Kiểu A chỉ giữ làm phương án dự phòng nếu M0 cho thấy B không khả thi (ví dụ không đạt ngân sách RAM, hoặc IPC/khay gặp trở ngại trên Fedora/GNOME). Scheduler nằm trong crate dùng chung nên chuyển qua lại không phải viết lại logic.
- **Ràng buộc với app chủ**: khi không có cửa sổ, các phân hệ khác của `e-sach` (đọc sách, PDF, đồng bộ Google Drive…) **không được** giữ bộ nhớ đệm, tiến trình nền hay kết nối mạng (áp dụng cho kiểu A).

### 6.5 Ngân sách tài nguyên (mục tiêu, đo ở bản release)
| Chỉ số | Mục tiêu |
|--------|----------|
| RAM, kiểu B (sidecar), Linux | ≤ 15 MB RSS |
| RAM, kiểu A, khởi động `--hidden` chưa từng mở cửa sổ, Linux | ≤ 30 MB RSS |
| RAM, kiểu A, sau khi đã mở rồi đóng cửa sổ, Linux | dự kiến 40–80 MB (chỉ ghi nhận số đo; không cam kết ≤ 30 MB) |
| CPU khi chờ nhắc | ~0%; tối đa 1 lần thức dậy mỗi 5 phút |
| Mạng khi chạy ngầm | Không dùng |
| Mở cửa sổ từ chế độ ngầm | < 1 giây tới khi thấy danh sách |
| Ghi DB | < 50 ms |

Tuỳ chọn build giảm kích thước/RAM: `opt-level = "s"`, `lto = true`, `codegen-units = 1`, `panic = "abort"`, `strip = true`. Các con số trên là **mục tiêu cần xác nhận ở M0**; đo bằng `VmRSS` trong `/proc/<pid>/status` (Linux), Task Manager (Windows), Activity Monitor (macOS).

### 6.6 Kiến trúc sidecar `checklist-reminderd` (kiểu B)

**Cấu trúc mã**: Cargo workspace gồm `src-tauri` (app chủ), `crates/checklist-core` (truy cập DB, tính `fire_at`, scheduler, phát thông báo) và `crates/checklist-reminderd` (binary nhỏ gọi `checklist-core`). App chủ cũng dùng `checklist-core` cho các command `cl_*`, nên logic nghiệp vụ chỉ viết một lần.

**Đóng gói và khởi chạy**: khai báo trong `tauri.conf.json` bằng `bundle.externalBin`; app chủ khởi chạy sidecar (nếu chưa chạy) khi cần: lúc bật nhắc đầu tiên, khi app khởi động, hoặc khi tự khởi động cùng hệ điều hành. Autostart có thể trỏ thẳng tới sidecar (không cần khởi động app chủ).

**Chỉ một bản chạy**: sidecar dùng tệp khoá/socket cục bộ để chặn bản thứ hai.

**Giao tiếp với app chủ** (một socket cục bộ hai chiều, ví dụ crate `interprocess`: Unix domain socket trên Linux/macOS, named pipe trên Windows; chỉ nhận kết nối từ chính người dùng):
- App chủ → sidecar: `wake` (dữ liệu nhắc vừa đổi → tính lại mốc ngủ), `quit`, `pause(duration)`.
- Sidecar → app chủ (khi đang kết nối): `changed` (đã xử lý Xong/Hoãn từ thông báo), `fired{id}`, `day-changed`.
- Nếu sidecar không chạy khi app chủ ghi dữ liệu nhắc: app chủ khởi chạy lại sidecar. Nếu app chủ không chạy khi sidecar cần mở giao diện: sidecar chạy `e-sach --open-checklist --task <id>`; app chủ dùng `tauri-plugin-single-instance` để chuyển đối số cho bản đang chạy (nếu có).
- Dữ liệu vẫn nằm ở **một** tệp SQLite dùng chung (WAL). **Cả hai tiến trình đặt `PRAGMA busy_timeout = 5000`** và dùng transaction ngắn để tránh `SQLITE_BUSY`; kết nối của sidecar dùng `cache_size = -512`, `mmap_size = 0`.

**Khay hệ thống**: ưu tiên khay do sidecar đảm nhiệm cho gọn (cần thư viện hệ thống `libayatana-appindicator3` hoặc `libappindicator-gtk3` trên Linux, nhưng không cần WebKit). Nếu muốn sidecar không phụ thuộc GTK, bỏ khay và để thông báo + khởi chạy lại app là cách mở lại.

### 6.7 Phụ thuộc cần bổ sung (so với `e-sach` hiện tại)
- **Rust (`src-tauri/Cargo.toml`)**: `tokio` (feature tối thiểu: `rt`, `time`, `sync`, `macros`), `chrono` (hoặc `time`), `notify-rust`, `tauri-plugin-autostart`, `tauri-plugin-single-instance`, bật feature `tray-icon` của `tauri` (nếu khay nằm ở app chủ), `interprocess` (kiểu B).
- **Thông báo có nút (Linux)**: `notify-rust` hỗ trợ nút hành động qua D-Bus nhưng `wait_for_action` là **blocking** → chạy trên luồng riêng, hoặc dùng D-Bus async (`zbus`) để không chặn scheduler.
- **Windows** (bản build `nsis` đã có trong `tauri.conf.json`): nút hành động trên Windows Toast cần bộ kích hoạt WinRT và phức tạp hơn nhiều. **v1 trên Windows chỉ hỗ trợ "nhấp vào thông báo để mở app"**; nút Xong/Hoãn là Linux-only trong v1.
- **Frontend**: `@dnd-kit/core` và `@dnd-kit/sortable` (nạp lười). Đã có sẵn React 19, Tailwind v4, Lucide, Zustand.
- **Hệ thống (Linux)**: `libayatana-appindicator3` hoặc `libappindicator-gtk3` nếu dùng khay.
- Migration mới đánh số tiếp theo `003` hiện có (ví dụ `004_checklist.sql`).

## 7. Luồng chính

**Thêm việc có giờ**: nhập `Họp nhóm @14:30` ở tab Hôm nay → `cl_add_task(target=today, remind_time=14:30)` → kiểm tra giới hạn và giờ chưa qua → ghi + tính `fire_at` → `scheduler.wake()` → chip ⏰ 14:30 xuất hiện.

**Đến giờ nhắc (chạy ngầm, không cửa sổ)**: scheduler thức dậy → phát thông báo → người dùng bấm "Hoãn 10 phút" → `cl_snooze` (trong Rust) → scheduler ngủ tiếp tới `snoozed_until`.

**Mở app đầu ngày**: `cl_get_summary` → nếu `overdue_count > 0` mở `RolloverDialog` → người dùng chọn → `cl_resolve_rollover` → tải lại tab hiện tại.

**Hạn mức đầy khi thêm vào Hôm nay**: `LimitReached` → toast + hai nút "Đẩy sang Ngày mai" / "Để vào Kho chứa", giữ nguyên nội dung đã nhập (kể cả giờ nhắc).

## 8. Cài đặt

- Giới hạn việc mỗi ngày: 5 / 7 / Tuỳ chỉnh (1–30) / Tắt.
- Nhắc trước mặc định (phút); giờ "Tối nay" cho nút hoãn; thời gian lỡ nhắc tối đa vẫn được nhắc bù.
- Âm thanh thông báo: bật/tắt.
- Khi đóng cửa sổ: Thu xuống khay (chạy ngầm) / Thoát hẳn.
- Tự khởi động cùng hệ điều hành.
- Giờ nhắc rà soát cuối ngày (để trống = tắt).
- Dọn lịch sử cũ hơn N ngày.
- Hiển thị trạng thái bộ hẹn giờ ("Đang chạy ngầm · RAM ~xx MB · nhắc kế tiếp 14:30") để người dùng thấy mức tiêu thụ.

## 9. Trường hợp biên

1. Đổi múi giờ/chỉnh đồng hồ máy: `fire_at` được tính lại khi khởi động và khi phát hiện đồng hồ nhảy; việc có `plan_date` > hôm nay+1 sau khi lùi giờ hiển thị ở khối "Ngoài tầm" và đề nghị chuyển về Kho chứa.
2. Máy tắt/ngủ nhiều ngày: rollover gom tất cả việc quá hạn vào một hộp thoại; nhắc bù tuân theo cửa sổ `missed_window_hours`.
3. Tiêu đề rỗng/chỉ khoảng trắng: từ chối. Giờ sai định dạng (`@25:99`): bỏ qua cú pháp và giữ nguyên chữ trong tiêu đề, kèm cảnh báo nhẹ.
4. Hai tiến trình/cửa sổ cùng truy cập: single-instance chặn bản thứ hai; nếu dùng sidecar thì WAL + transaction và sự kiện `checklist://changed`.
5. Nhiều nhắc cùng một phút: gộp thành một thông báo (mục 6.3).
6. Việc đã phát nhắc nhưng người dùng không phản hồi: không nhắc lặp (chỉ nhắc lại khi người dùng chủ động hoãn); việc vẫn hiện nhãn "đã nhắc 14:30".
7. Xoá rồi Undo sau khi đã qua giờ: khôi phục việc nhưng không phát lại nhắc đã qua.
8. Số lượng lớn trong Kho chứa (>500): phân trang + ô tìm kiếm.
9. Khay hệ thống không khả dụng (GNOME): xem mục 6.4.
10. Hệ điều hành chặn thông báo (chế độ Không làm phiền): thông báo vẫn được ghi nhận là đã phát; tab Hôm nay hiện nhãn "đã nhắc" để người dùng thấy khi mở app.

## 10. Phi chức năng

- Mở phân hệ và hiển thị tab < 150 ms với ≤ 1.000 việc.
- Thao tác ghi < 50 ms; UI phản hồi lạc quan tức thì.
- Độ chính xác nhắc: sai lệch ≤ 5 giây khi máy hoạt động liên tục; ≤ 5 phút sau khi máy thức dậy từ chế độ ngủ (v1).
- Truy cập bàn phím đầy đủ; tương phản màu đạt WCAG AA; hỗ trợ giao diện tối nếu app đã có.
- Dữ liệu chỉ lưu local; chế độ chạy ngầm không dùng mạng.

## 11. Tiêu chí nghiệm thu (v1)

**Danh sách & giao diện**
- [ ] Không thể tạo việc có `plan_date` ngoài {hôm nay, ngày mai, NULL}.
- [ ] Đạt giới hạn → chặn thêm/chuyển vào ngày đó, không chặn Kho chứa.
- [ ] 4 tab hoạt động, nhãn tab hiện số đếm/giới hạn; chỉ tab đang mở được mount.
- [ ] Thả việc lên tiêu đề tab chuyển đúng vùng và tôn trọng giới hạn.
- [ ] Qua nửa đêm: "Ngày mai" thành "Hôm nay" không mất/nhân đôi dữ liệu.
- [ ] Rollover chỉ áp dụng sau khi xác nhận; "Để sau" không đổi dữ liệu; `cl_resolve_rollover` atomic.
- [ ] Undo xoá/chuyển vùng trong 5 giây; phím tắt mục 4.4 hoạt động.

**Nhắc hẹn giờ**
- [ ] Gõ `@14:30` ở cuối tiêu đề đặt đúng giờ nhắc; giờ đã qua của Hôm nay bị từ chối.
- [ ] Thông báo hệ thống xuất hiện đúng giờ (sai lệch ≤ 5 s) khi **không có cửa sổ** nào mở.
- [ ] Hoãn 10 phút / 1 giờ / tối nay hoạt động và nhắc **thực sự bắn lại** (kiểm thử: `reminder_fired_at` được đặt lại NULL khi hoãn); tối đa 5 lần hoãn mỗi việc.
- [ ] `remind_time` chỉ chấp nhận 00:00–23:59 (cả ở `CHECK` lẫn Rust); `24:00` bị từ chối.
- [ ] Việc Ngày mai hẹn 00:10, nhắc trước 30 phút → nhắc lúc 23:40 Hôm nay; `fire_at` quá khứ → `ReminderInPast`.
- [ ] Nhắc rà soát cuối ngày chỉ bắn một lần/ngày và chỉ khi còn việc `todo`.
- [ ] `on_close = tray` mà không còn nhắc nào chờ (và rà soát tắt) → thoát hẳn.
- [ ] Phím đơn ký tự không kích hoạt khi đang gõ trong ô nhập hoặc khi đang ở mục khác của `e-sach`.
- [ ] Đánh dấu xong, xoá, chuyển Kho chứa → huỷ nhắc; chuyển Hôm nay ↔ Ngày mai → tính lại giờ.
- [ ] Sau khi máy ngủ/thức, nhắc lỡ trong cửa sổ cho phép được gộp thành một thông báo; nhắc quá cũ không làm phiền.
- [ ] Bộ hẹn giờ không có truy vấn/hoạt động định kỳ nào ngắn hơn 5 phút khi không có nhắc đến hạn.
- [ ] Đóng cửa sổ (chế độ `tray`) → webview bị huỷ; RSS ở chế độ ngầm đạt ngân sách mục 6.5 (hoặc đã ghi nhận số đo thực tế và lý do nếu vượt).
- [ ] Tự khởi động với `--hidden` không tạo cửa sổ.
- [ ] Mở lại cửa sổ từ khay/thông báo/khởi chạy lần hai, không tạo tiến trình thứ hai.

**Kiểm thử**
- [ ] Unit test Rust: tính vùng từ `plan_date`, kiểm tra giới hạn, rollover, tính `fire_at`, snooze, nhắc bù, đổi ngày (mock đồng hồ).
- [ ] Test giao diện cho `RolloverDialog`, luồng `LimitReached`, parser `@HH:MM`.

## 12. Lộ trình triển khai

0. **M0 – Spike kỹ thuật (làm trước, xác nhận kiểu B khả thi)**: dựng thử sidecar Rust thuần + IPC với app chủ (có thể đo thêm kiểu A để so sánh/dự phòng). Kiểm chứng và đo: (a) nút hành động trên thông báo ở Fedora/GNOME (blocking `wait_for_action` trên luồng riêng), (b) RSS thực tế: A sau chu kỳ mở→đóng, và B, so với ngân sách 6.5, (c) khay trên GNOME, (d) hẹn giờ sau khi máy ngủ/thức, (e) `busy_timeout` khi hai tiến trình cùng ghi. Kết quả M0 quyết định hướng đi cho M5/M6.
1. **M1 – Nền tảng**: migration, model Rust, `cl_get_tab`/`cl_get_summary`, `cl_add_task`, `cl_set_done`, `cl_delete_task`; khung multitab với tab Hôm nay/Ngày mai.
2. **M2 – Kho chứa**: tab Kho chứa, `cl_move_task`, ghi nhanh, `hint_date`, nhặt việc.
3. **M3 – Giới hạn & kéo-thả**: `daily_limit`, UX `LimitReached`, thả lên tiêu đề tab, sắp xếp.
4. **M4 – Rollover**: `useToday`, `RolloverDialog`, `cl_resolve_rollover`, gợi ý `rollover_count`.
5. **M5 – Nhắc hẹn giờ**: cột nhắc, `cl_set_reminder`/`cl_snooze`, scheduler, thông báo + hành động, nhắc bù, parser `@HH:MM`.
6. **M6 – Chạy ngầm (kiểu B)**: tách crate `checklist-core`, binary `checklist-reminderd`, IPC cục bộ, `externalBin`, khởi chạy/khoá một bản, autostart trỏ vào sidecar, `on_close`, hiển thị trạng thái/RAM. (Kiểu A chỉ làm nếu M0 loại B.)
7. **M7 – Hoàn thiện**: lịch sử, Undo, phím tắt, cài đặt, nhắc rà soát cuối ngày, test, tối ưu.

## 13. Câu hỏi mở

1. Giới hạn đếm cả việc đã xong (đề xuất hiện tại) hay chỉ đếm việc còn lại?
2. Việc "Quá hạn" chưa xử lý có nên tính vào giới hạn Hôm nay không? (Đề xuất hiện tại: không.)
3. ~~Kiến trúc A hay B~~ → **Đã chốt B (sidecar `checklist-reminderd`)**; M0 chỉ để xác nhận khả thi và đo RSS thực tế.
4. Hệ điều hành mục tiêu: chỉ Linux/Fedora hay cả Windows (bản build `nsis` đã có)? **Đề xuất**: v1 đầy đủ nút hành động trên Linux; Windows chỉ nhấp-để-mở.
5. Có cần nhiều giờ nhắc cho một việc, hoặc subtask một cấp, hay giữ mỗi việc một giờ nhắc và danh sách phẳng cho đúng tinh thần đơn giản?
6. Có cần "giờ chuyển ngày" tuỳ chỉnh (ví dụ 04:00 cho người thức khuya) ngay v1 không?