import { Copy, Highlighter, Search, StickyNote, Trash2, Underline, Waves, X } from "lucide-react";
import type { ColorLabel, Highlight, HighlightStyle } from "@/lib/api";

interface HighlightToolbarProps {
  x: number;
  y: number;
  colorLabels: ColorLabel[];
  selectedStyle: HighlightStyle;
  existingHighlight: Highlight | null;
  quote?: string;
  onSelectStyle: (style: HighlightStyle) => void;
  onPickColor: (color: string) => void;
  onOpenNote?: () => void;
  onSearchInBook?: (quote: string) => void;
  onDelete?: () => void;
  onClose: () => void;
  style?: React.CSSProperties;
  isDark?: boolean;
}

const STYLE_OPTIONS: { id: HighlightStyle; label: string; icon: typeof Highlighter }[] = [
  { id: "highlight", label: "Nền tô màu", icon: Highlighter },
  { id: "underline", label: "Gạch chân", icon: Underline },
  { id: "squiggly", label: "Lượn sóng", icon: Waves },
];

export function HighlightToolbar({
  x,
  y,
  colorLabels,
  selectedStyle,
  existingHighlight,
  quote,
  onSelectStyle,
  onPickColor,
  onOpenNote,
  onSearchInBook,
  onDelete,
  onClose,
  style,
  isDark = false,
}: HighlightToolbarProps) {
  // Clamp toolbar within viewport so it never overflows
  const clampedX = Math.max(160, Math.min(window.innerWidth - 160, x));
  const placeBelow = y < 96;
  const clampedY = placeBelow ? Math.min(window.innerHeight - 80, y + 36) : Math.max(56, y - 12);

  const activeStyle = existingHighlight?.style ?? selectedStyle;
  const activeColor = existingHighlight?.color ?? null;
  const searchQuote = (existingHighlight?.quote ?? quote ?? "").trim();

  const handleCopy = () => {
    const text = existingHighlight?.quote ?? quote ?? "";
    if (text && navigator.clipboard) {
      void navigator.clipboard.writeText(text);
    }
    onClose();
  };

  return (
    <div
      style={{
        ...style,
        left: `${clampedX}px`,
        top: `${clampedY}px`,
        transform: placeBelow ? "translate(-50%, 0)" : "translate(-50%, -100%)",
      }}
      onMouseDown={(e) => e.stopPropagation()}
      className="fixed z-40 flex flex-col gap-2 rounded-xl border p-2.5 shadow-2xl"
    >
      {/* Color buttons */}
      <div className="flex items-center gap-1.5">
        {colorLabels.map((item) => {
          const isActive = activeColor === item.color;
          return (
            <button
              key={item.color}
              type="button"
              title={`${item.label} (${item.color})`}
              aria-label={`Highlight màu ${item.label}`}
              onClick={() => onPickColor(item.color)}
              style={{ backgroundColor: item.hex }}
              className={`h-6 w-6 rounded-full border border-black/15 transition-transform hover:scale-110 ${
                isActive ? "ring-2 ring-orange-500 ring-offset-1" : ""
              }`}
            />
          );
        })}

        <div className="mx-1 h-4 w-px bg-current opacity-15" />

        {/* Style selector */}
        {STYLE_OPTIONS.map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            type="button"
            title={label}
            aria-label={label}
            onClick={() => onSelectStyle(id)}
            className={`rounded p-1 transition-colors ${
              activeStyle === id
                ? isDark
                  ? "bg-white/20"
                  : "bg-black/15"
                : "opacity-65 hover:opacity-100"
            }`}
          >
            <Icon className="h-3.5 w-3.5" />
          </button>
        ))}

        <div className="mx-1 h-4 w-px bg-current opacity-15" />

        {onOpenNote && (
          <button
            type="button"
            title="Thêm / sửa ghi chú"
            aria-label="Thêm ghi chú cho đoạn này"
            onClick={onOpenNote}
            className="rounded p-1 opacity-80 hover:opacity-100"
          >
            <StickyNote className="h-3.5 w-3.5" />
          </button>
        )}

        {onSearchInBook && searchQuote && (
          <button
            type="button"
            title="Tìm trong sách"
            aria-label="Tìm trong sách"
            onClick={() => onSearchInBook(searchQuote)}
            className="rounded p-1 opacity-80 hover:opacity-100"
          >
            <Search className="h-3.5 w-3.5" />
          </button>
        )}

        <button
          type="button"
          title="Sao chép trích dẫn"
          aria-label="Sao chép trích dẫn"
          onClick={handleCopy}
          className="rounded p-1 opacity-70 hover:opacity-100"
        >
          <Copy className="h-3.5 w-3.5" />
        </button>

        {existingHighlight && onDelete && (
          <button
            type="button"
            title="Xoá highlight"
            aria-label="Xoá highlight"
            onClick={onDelete}
            className="rounded p-1 text-red-500 opacity-85 hover:opacity-100"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        )}

        <button
          type="button"
          title="Đóng"
          aria-label="Đóng thanh highlight"
          onClick={onClose}
          className="rounded p-1 opacity-60 hover:opacity-100"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
}

