import { X } from "lucide-react";

interface ShortcutsModalProps {
  onClose: () => void;
}

const SHORTCUTS = [
  { key: "C", desc: "Tạo sự kiện mới" },
  { key: "T", desc: "Về hôm nay" },
  { key: "J / ← / P", desc: "Lùi một kỳ" },
  { key: "K / → / N", desc: "Tiến một kỳ" },
  { key: "D hoặc 1", desc: "Chế độ Ngày" },
  { key: "W hoặc 2", desc: "Chế độ Tuần" },
  { key: "M hoặc 3", desc: "Chế độ Tháng" },
  { key: "A hoặc 6", desc: "Chế độ Lịch biểu" },
  { key: "/", desc: "Tìm kiếm sự kiện" },
  { key: "Delete", desc: "Xoá sự kiện đang chọn" },
  { key: "Enter", desc: "Mở sự kiện đang chọn" },
  { key: "S", desc: "Mở cài đặt Lịch" },
  { key: "Ctrl+Z / Ctrl+Shift+Z", desc: "Hoàn tác / Làm lại" },
  { key: "Ctrl + kéo sự kiện", desc: "Sao chép sự kiện khi thả" },
  { key: "Ctrl + lăn chuột", desc: "Thu/phóng độ cao giờ" },
  { key: "Esc", desc: "Đóng hộp thoại / popover" },
  { key: "?", desc: "Hiện bảng phím tắt" },
];

export function ShortcutsModal({ onClose }: ShortcutsModalProps) {
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md rounded-xl border border-border bg-card p-5 shadow-2xl"
      >
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-base font-semibold text-foreground">
            Phím tắt Lịch
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="rounded-full p-1 text-muted-foreground hover:bg-accent"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="max-h-96 divide-y divide-border overflow-y-auto text-xs">
          {SHORTCUTS.map((s) => (
            <div
              key={s.key}
              className="flex items-center justify-between py-2"
            >
              <span className="text-foreground">{s.desc}</span>
              <kbd className="rounded border border-border bg-muted px-2 py-0.5 font-mono text-xs font-medium text-foreground">
                {s.key}
              </kbd>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
