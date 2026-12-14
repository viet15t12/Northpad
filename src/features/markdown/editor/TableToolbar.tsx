// Thanh công cụ bảng nổi khi con trỏ nằm trong bảng GFM — mục 3.7.2.

import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  ArrowDown,
  ArrowDownAZ,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  ArrowUpZA,
  Columns3,
  Rows3,
  Sparkles,
  Trash2,
} from "lucide-react";
import { Button } from "@/components/ui/button";

export type TableToolbarAction =
  | "addRowAbove"
  | "addRowBelow"
  | "deleteRow"
  | "addColLeft"
  | "addColRight"
  | "deleteCol"
  | "alignLeft"
  | "alignCenter"
  | "alignRight"
  | "moveRowUp"
  | "moveRowDown"
  | "moveColLeft"
  | "moveColRight"
  | "sortAsc"
  | "sortDesc"
  | "format";

export interface TableToolbarProps {
  visible: boolean;
  onAction: (action: TableToolbarAction) => void;
}

export function TableToolbar({ visible, onAction }: TableToolbarProps) {
  if (!visible) return null;

  return (
    <div
      className="flex flex-wrap items-center gap-0.5 border-b bg-muted/40 px-2 py-1 text-xs"
      onMouseDown={(e) => e.preventDefault()}
    >
      <span className="mr-1 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
        Bảng
      </span>
      <Button
        variant="ghost"
        size="sm"
        className="h-6 gap-1 px-1.5 text-[11px]"
        title="Thêm hàng phía dưới"
        onClick={() => onAction("addRowBelow")}
      >
        <Rows3 className="h-3 w-3" />+ Hàng
      </Button>
      <Button
        variant="ghost"
        size="sm"
        className="h-6 gap-1 px-1.5 text-[11px]"
        title="Thêm cột bên phải"
        onClick={() => onAction("addColRight")}
      >
        <Columns3 className="h-3 w-3" />+ Cột
      </Button>
      <Button
        variant="ghost"
        size="icon"
        className="h-6 w-6 text-destructive/80 hover:text-destructive"
        title="Xoá hàng hiện tại"
        onClick={() => onAction("deleteRow")}
      >
        <Trash2 className="h-3 w-3" />
      </Button>

      <div className="mx-1 h-4 w-px bg-border" />

      <Button
        variant="ghost"
        size="icon"
        className="h-6 w-6"
        title="Căn trái cột"
        onClick={() => onAction("alignLeft")}
      >
        <AlignLeft className="h-3 w-3" />
      </Button>
      <Button
        variant="ghost"
        size="icon"
        className="h-6 w-6"
        title="Căn giữa cột"
        onClick={() => onAction("alignCenter")}
      >
        <AlignCenter className="h-3 w-3" />
      </Button>
      <Button
        variant="ghost"
        size="icon"
        className="h-6 w-6"
        title="Căn phải cột"
        onClick={() => onAction("alignRight")}
      >
        <AlignRight className="h-3 w-3" />
      </Button>

      <div className="mx-1 h-4 w-px bg-border" />

      <Button
        variant="ghost"
        size="icon"
        className="h-6 w-6"
        title="Di chuyển hàng lên"
        onClick={() => onAction("moveRowUp")}
      >
        <ArrowUp className="h-3 w-3" />
      </Button>
      <Button
        variant="ghost"
        size="icon"
        className="h-6 w-6"
        title="Di chuyển hàng xuống"
        onClick={() => onAction("moveRowDown")}
      >
        <ArrowDown className="h-3 w-3" />
      </Button>
      <Button
        variant="ghost"
        size="icon"
        className="h-6 w-6"
        title="Di chuyển cột sang trái"
        onClick={() => onAction("moveColLeft")}
      >
        <ArrowLeft className="h-3 w-3" />
      </Button>
      <Button
        variant="ghost"
        size="icon"
        className="h-6 w-6"
        title="Di chuyển cột sang phải"
        onClick={() => onAction("moveColRight")}
      >
        <ArrowRight className="h-3 w-3" />
      </Button>

      <div className="mx-1 h-4 w-px bg-border" />

      <Button
        variant="ghost"
        size="icon"
        className="h-6 w-6"
        title="Sắp xếp A → Z"
        onClick={() => onAction("sortAsc")}
      >
        <ArrowDownAZ className="h-3 w-3" />
      </Button>
      <Button
        variant="ghost"
        size="icon"
        className="h-6 w-6"
        title="Sắp xếp Z → A"
        onClick={() => onAction("sortDesc")}
      >
        <ArrowUpZA className="h-3 w-3" />
      </Button>
      <Button
        variant="ghost"
        size="sm"
        className="h-6 gap-1 px-1.5 text-[11px]"
        title="Căn thẳng bảng (Alt+Shift+F)"
        onClick={() => onAction("format")}
      >
        <Sparkles className="h-3 w-3" />
        Căn bảng
      </Button>
    </div>
  );
}
