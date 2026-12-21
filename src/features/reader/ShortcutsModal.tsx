import { Keyboard, X } from "lucide-react";

interface ShortcutsModalProps {
  onClose: () => void;
  style?: React.CSSProperties;
  isDark?: boolean;
}

const SHORTCUT_GROUPS: { title: string; items: { keys: string; desc: string }[] }[] = [
  {
    title: "Điều hướng",
    items: [
      { keys: "← / → hoặc Lăn chuột", desc: "Lật trang trước / sau" },
      { keys: "Nút hông chuột (Back / Forward)", desc: "Lật trang trước / sau" },
      { keys: "PageUp / PageDown", desc: "Lật trang trước / sau" },
      { keys: "Space / Shift+Space", desc: "Trang sau / trang trước" },
      { keys: "Alt + ← / Alt + →", desc: "Quay lại / tiến tới lịch sử nhảy trang" },
    ],
  },
  {
    title: "Tìm kiếm & Đánh dấu",
    items: [
      { keys: "Ctrl+F hoặc /", desc: "Tìm kiếm toàn văn trong sách" },
      { keys: "H", desc: "Tạo highlight nhanh cho đoạn đang bôi đen" },
      { keys: "B", desc: "Đánh dấu / bỏ Bookmark vị trí hiện tại" },
      { keys: "N", desc: "Bật / tắt panel Highlight & Ghi chú" },
    ],
  },
  {
    title: "Giao diện",
    items: [
      { keys: "T", desc: "Mở / đóng Mục lục & Dấu trang" },
      { keys: "F", desc: "Bật / tắt chế độ tập trung" },
      { keys: "+ / - hoặc Ctrl+Cuộn", desc: "Tăng / giảm cỡ chữ" },
      { keys: "?", desc: "Mở / đóng bảng phím tắt này" },
      { keys: "Esc", desc: "Đóng bảng nổi / thoát chế độ tập trung" },
    ],
  },
];

export function ShortcutsModal({ onClose, style, isDark = false }: ShortcutsModalProps) {
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
      onMouseDown={onClose}
    >
      <div
        style={style}
        onMouseDown={(e) => e.stopPropagation()}
        className="w-full max-w-md rounded-xl border p-5 shadow-2xl space-y-4"
      >
        <div className="flex items-center justify-between border-b border-current/15 pb-3">
          <div className="flex items-center gap-2">
            <Keyboard className="h-4 w-4 opacity-75" />
            <h2 className="text-sm font-semibold">Phím tắt trình đọc</h2>
          </div>
          <button
            type="button"
            aria-label="Đóng bảng phím tắt"
            onClick={onClose}
            className="rounded p-1 opacity-70 hover:opacity-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-4">
          {SHORTCUT_GROUPS.map((group) => (
            <div key={group.title} className="space-y-1.5">
              <p className="text-[11px] font-semibold uppercase tracking-wide opacity-60">
                {group.title}
              </p>
              <div className="space-y-1">
                {group.items.map((item) => (
                  <div
                    key={item.keys}
                    className="flex items-center justify-between gap-3 text-xs"
                  >
                    <span className="opacity-85">{item.desc}</span>
                    <kbd
                      className={`shrink-0 rounded border border-current/20 px-1.5 py-0.5 font-mono text-[11px] ${
                        isDark ? "bg-white/10" : "bg-black/5"
                      }`}
                    >
                      {item.keys}
                    </kbd>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

