// Lưới chọn kích thước bảng kiểu MS Word (10×8) + hộp thoại Chèn bảng — mục 3.7.2.

import { useState } from "react";
import { Button } from "@/components/ui/button";

export interface TableInsertConfig {
  rows: number;
  cols: number;
  hasHeader: boolean;
}

export interface TableGridPickerProps {
  onInsert: (config: TableInsertConfig) => void;
  onClose?: () => void;
}

const MAX_COLS = 10;
const MAX_ROWS = 8;

export function TableGridPicker({ onInsert, onClose }: TableGridPickerProps) {
  const [hover, setHover] = useState<{ rows: number; cols: number }>({ rows: 3, cols: 3 });
  const [customMode, setCustomMode] = useState(false);
  const [customRows, setCustomRows] = useState(4);
  const [customCols, setCustomCols] = useState(4);

  const commit = (rows: number, cols: number) => {
    onInsert({ rows: Math.max(1, rows), cols: Math.max(1, cols), hasHeader: true });
    onClose?.();
  };

  return (
    <div
      className="z-50 w-60 rounded-md border bg-popover p-2.5 text-popover-foreground shadow-lg"
      onMouseDown={(e) => {
        if (!customMode) e.preventDefault();
      }}
    >
      {!customMode ? (
        <>
          <div className="mb-1.5 flex items-center justify-between text-[11px]">
            <span className="font-medium">Chèn bảng</span>
            <span className="font-mono text-muted-foreground">
              {hover.rows} × {hover.cols}
            </span>
          </div>
          <div className="grid grid-cols-10 gap-1">
            {Array.from({ length: MAX_ROWS }, (_, r) =>
              Array.from({ length: MAX_COLS }, (_, c) => {
                const active = r < hover.rows && c < hover.cols;
                return (
                  <button
                    key={`${r}-${c}`}
                    type="button"
                    onMouseEnter={() => setHover({ rows: r + 1, cols: c + 1 })}
                    onClick={() => commit(r + 1, c + 1)}
                    className={`h-4 w-4 rounded-[2px] border transition-colors ${
                      active
                        ? "border-primary bg-primary/30"
                        : "border-border bg-muted/40 hover:border-primary/60"
                    }`}
                  />
                );
              }),
            )}
          </div>
          <div className="mt-2 flex items-center justify-between border-t pt-2">
            <button
              type="button"
              className="text-[11px] text-primary hover:underline"
              onClick={() => setCustomMode(true)}
            >
              Chèn bảng tuỳ chỉnh…
            </button>
          </div>
        </>
      ) : (
        <form
          className="space-y-2 text-xs"
          onSubmit={(e) => {
            e.preventDefault();
            commit(customRows, customCols);
          }}
        >
          <div className="font-medium">Chèn bảng GFM</div>
          <div className="grid grid-cols-2 gap-2">
            <label className="space-y-1">
              <span className="text-[11px] text-muted-foreground">Số hàng dữ liệu</span>
              <input
                type="number"
                min={1}
                max={100}
                value={customRows}
                onChange={(e) => setCustomRows(Number(e.target.value) || 1)}
                className="h-7 w-full rounded border bg-background px-2 text-xs"
              />
            </label>
            <label className="space-y-1">
              <span className="text-[11px] text-muted-foreground">Số cột</span>
              <input
                type="number"
                min={1}
                max={30}
                value={customCols}
                onChange={(e) => setCustomCols(Number(e.target.value) || 1)}
                className="h-7 w-full rounded border bg-background px-2 text-xs"
              />
            </label>
          </div>
          <p className="text-[10px] leading-snug text-muted-foreground">
            Lưu ý: Markdown GFM không hỗ trợ gộp ô; xuống dòng trong ô dùng <code>&lt;br&gt;</code>.
          </p>
          <div className="flex justify-end gap-1.5 pt-1">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-7 text-xs"
              onClick={() => setCustomMode(false)}
            >
              Quay lại
            </Button>
            <Button type="submit" size="sm" className="h-7 text-xs">
              Chèn
            </Button>
          </div>
        </form>
      )}
    </div>
  );
}
