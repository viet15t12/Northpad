// Menu chuột phải dùng chung cho toàn phân hệ Markdown (tự căn vị trí trong khung nhìn, đóng bằng Esc / click ngoài).

import { useEffect, useRef } from "react";

export type MdContextMenuItem =
  | { type: "separator" }
  | {
      type?: "item";
      label: string;
      shortcut?: string;
      danger?: boolean;
      disabled?: boolean;
      onClick: () => void;
    };

export interface MdContextMenuProps {
  x: number;
  y: number;
  items: MdContextMenuItem[];
  onClose: () => void;
}

export function MdContextMenu({ x, y, items, onClose }: MdContextMenuProps) {
  const menuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const onMouseDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        onClose();
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    const onScroll = () => onClose();
    window.addEventListener("mousedown", onMouseDown, true);
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("scroll", onScroll, true);
    return () => {
      window.removeEventListener("mousedown", onMouseDown, true);
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("scroll", onScroll, true);
    };
  }, [onClose]);

  const maxW = typeof window !== "undefined" ? window.innerWidth : 1200;
  const maxH = typeof window !== "undefined" ? window.innerHeight : 800;
  const left = Math.min(x, Math.max(8, maxW - 220));
  const top = Math.min(y, Math.max(8, maxH - items.length * 30 - 20));

  return (
    <div
      ref={menuRef}
      style={{ left, top }}
      onContextMenu={(e) => e.preventDefault()}
      className="fixed z-[100] min-w-[196px] rounded-md border bg-popover p-1 text-xs text-popover-foreground shadow-xl"
    >
      {items.map((item, idx) => {
        if (item.type === "separator") {
          return <div key={`sep-${idx}`} className="my-1 border-t" />;
        }
        return (
          <button
            key={`${item.label}-${idx}`}
            type="button"
            disabled={item.disabled}
            onClick={() => {
              onClose();
              item.onClick();
            }}
            className={`flex w-full items-center justify-between gap-4 rounded px-2 py-1.5 text-left transition-colors disabled:opacity-40 ${
              item.danger
                ? "text-destructive hover:bg-destructive/10"
                : "hover:bg-muted"
            }`}
          >
            <span>{item.label}</span>
            {item.shortcut && (
              <span className="font-mono text-[10px] text-muted-foreground">
                {item.shortcut}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

