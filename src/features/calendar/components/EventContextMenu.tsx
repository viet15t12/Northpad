import { Copy, Download, Pencil, Trash2 } from "lucide-react";
import { CALENDAR_COLORS, type CalOccurrence } from "../types";

interface EventContextMenuProps {
  occ: CalOccurrence;
  x: number;
  y: number;
  onClose: () => void;
  onEdit: (occ: CalOccurrence) => void;
  onDuplicate: (occ: CalOccurrence) => void;
  onDelete: (occ: CalOccurrence) => void;
  onExportIcs: (occ: CalOccurrence) => void;
  onChangeColor: (occ: CalOccurrence, hex: string) => void;
}

export function EventContextMenu({
  occ,
  x,
  y,
  onClose,
  onEdit,
  onDuplicate,
  onDelete,
  onExportIcs,
  onChangeColor,
}: EventContextMenuProps) {
  const left = Math.min(window.innerWidth - 210, Math.max(8, x));
  const top = Math.min(window.innerHeight - 220, Math.max(8, y));

  return (
    <div
      className="fixed inset-0 z-50"
      onClick={onClose}
      onContextMenu={(e) => {
        e.preventDefault();
        onClose();
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{ left, top }}
        className="fixed w-48 rounded-lg border border-border bg-popover py-1 text-xs text-popover-foreground shadow-xl"
      >
        <button
          type="button"
          onClick={() => {
            onClose();
            onEdit(occ);
          }}
          className="flex w-full items-center gap-2 px-3 py-1.5 hover:bg-accent"
        >
          <Pencil className="h-3.5 w-3.5" />
          Chỉnh sửa
        </button>
        <button
          type="button"
          onClick={() => {
            onClose();
            onDuplicate(occ);
          }}
          className="flex w-full items-center gap-2 px-3 py-1.5 hover:bg-accent"
        >
          <Copy className="h-3.5 w-3.5" />
          Nhân bản
        </button>
        <button
          type="button"
          onClick={() => {
            onClose();
            onExportIcs(occ);
          }}
          className="flex w-full items-center gap-2 px-3 py-1.5 hover:bg-accent"
        >
          <Download className="h-3.5 w-3.5" />
          Xuất sự kiện .ics
        </button>
        <button
          type="button"
          onClick={() => {
            onClose();
            onDelete(occ);
          }}
          className="flex w-full items-center gap-2 px-3 py-1.5 text-destructive hover:bg-destructive/10"
        >
          <Trash2 className="h-3.5 w-3.5" />
          Xoá
        </button>

        <div className="my-1 border-t border-border" />
        <div className="flex flex-wrap gap-1.5 px-3 py-1.5">
          {CALENDAR_COLORS.slice(0, 8).map((c) => (
            <button
              key={c.hex}
              type="button"
              title={c.name}
              onClick={() => {
                onClose();
                onChangeColor(occ, c.hex);
              }}
              className="h-4 w-4 rounded-full hover:scale-110 transition"
              style={{ backgroundColor: c.hex }}
            />
          ))}
        </div>
      </div>
    </div>
  );
}
