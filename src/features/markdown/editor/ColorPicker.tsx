// Bảng màu chữ (`<span style="color:...">`) và màu nền (`<mark style="background-color:...">`) — mục 3.7.1.

import { useState } from "react";
import { Eraser } from "lucide-react";
import { Button } from "@/components/ui/button";

export const TEXT_COLOR_PRESETS = [
  "#e11d48",
  "#dc2626",
  "#ea580c",
  "#d97706",
  "#16a34a",
  "#0d9488",
  "#0284c7",
  "#2563eb",
  "#4f46e5",
  "#7c3aed",
  "#c026d3",
  "#475569",
];

export const HIGHLIGHT_COLOR_PRESETS = [
  "#fef08a",
  "#fde68a",
  "#fed7aa",
  "#fecaca",
  "#fbcfe8",
  "#e9d5ff",
  "#c7d2fe",
  "#bae6fd",
  "#a7f3d0",
  "#bbf7d0",
  "#d9f99d",
  "#e2e8f0",
];

export interface ColorPickerProps {
  mode: "text" | "highlight";
  recentColors?: string[];
  onSelect: (color: string | null) => void;
  onClose?: () => void;
}

export function ColorPicker({
  mode,
  recentColors = [],
  onSelect,
  onClose,
}: ColorPickerProps) {
  const [hex, setHex] = useState(mode === "text" ? "#e11d48" : "#fef08a");
  const presets = mode === "text" ? TEXT_COLOR_PRESETS : HIGHLIGHT_COLOR_PRESETS;

  const pick = (color: string | null) => {
    onSelect(color);
    onClose?.();
  };

  return (
    <div
      className="z-50 w-56 rounded-md border bg-popover p-2.5 text-popover-foreground shadow-lg"
      onMouseDown={(e) => e.preventDefault()}
    >
      <div className="mb-2 flex items-center justify-between">
        <span className="text-[11px] font-medium text-muted-foreground">
          {mode === "text" ? "Màu chữ" : "Tô màu nền"}
        </span>
        <Button
          variant="ghost"
          size="sm"
          className="h-6 gap-1 px-1.5 text-[11px]"
          onClick={() => pick(null)}
        >
          <Eraser className="h-3 w-3" />
          Xoá màu
        </Button>
      </div>

      <div className="grid grid-cols-6 gap-1.5">
        {presets.map((c) => (
          <button
            key={c}
            type="button"
            title={c}
            onClick={() => pick(c)}
            className="h-6 w-6 rounded border border-border/70 transition-transform hover:scale-110"
            style={{ backgroundColor: c }}
          />
        ))}
      </div>

      {recentColors.length > 0 && (
        <div className="mt-2 border-t pt-2">
          <div className="mb-1 text-[10px] text-muted-foreground">Gần đây</div>
          <div className="flex flex-wrap gap-1.5">
            {recentColors.slice(0, 6).map((c) => (
              <button
                key={c}
                type="button"
                title={c}
                onClick={() => pick(c)}
                className="h-5 w-5 rounded border border-border/70"
                style={{ backgroundColor: c }}
              />
            ))}
          </div>
        </div>
      )}

      <form
        className="mt-2 flex items-center gap-1.5 border-t pt-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (/^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(hex.trim())) {
            pick(hex.trim());
          }
        }}
      >
        <input
          type="text"
          value={hex}
          onChange={(e) => setHex(e.target.value)}
          placeholder="#e11d48"
          className="h-6 flex-1 rounded border bg-background px-1.5 font-mono text-[11px]"
        />
        <Button type="submit" size="sm" className="h-6 px-2 text-[11px]">
          Áp dụng
        </Button>
      </form>
    </div>
  );
}
