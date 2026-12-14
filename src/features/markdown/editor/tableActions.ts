// Thuật toán thao tác bảng GFM (tạo khung, căn thẳng cột, thêm/xoá/di chuyển hàng cột, dán TSV/HTML) — P1 (mục 3.7.2).

export type TableColumnAlign = "left" | "center" | "right";

export function buildEmptyGfmTable(rows: number, cols: number): string {
  const safeCols = Math.max(1, cols);
  const safeRows = Math.max(1, rows);
  const header = `| ${Array.from({ length: safeCols }, () => "        ").join(" | ")} |`;
  const sep = `| ${Array.from({ length: safeCols }, () => "--------").join(" | ")} |`;
  const body = Array.from({ length: safeRows }, () => header);
  return [header, sep, ...body].join("\n");
}

