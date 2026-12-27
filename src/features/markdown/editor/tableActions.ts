// Thuật toán thao tác bảng GFM: tạo khung, phân tích bảng, căn thẳng cột (Alt+Shift+F),
// thêm/xoá/di chuyển hàng cột, căn lề, sắp xếp và chuyển TSV/HTML clipboard sang bảng Markdown.

export type TableColumnAlign = "left" | "center" | "right";

export interface ParsedGfmTable {
  startLine: number; // 0-based
  endLine: number; // 0-based inclusive
  headers: string[];
  alignments: TableColumnAlign[];
  rows: string[][];
}

function splitTableRow(line: string): string[] {
  let trimmed = line.trim();
  if (trimmed.startsWith("|")) trimmed = trimmed.slice(1);
  if (trimmed.endsWith("|")) trimmed = trimmed.slice(0, -1);
  // Tách theo | không bị escape bởi \
  const cells: string[] = [];
  let cur = "";
  for (let i = 0; i < trimmed.length; i++) {
    if (trimmed[i] === "\\" && trimmed[i + 1] === "|") {
      cur += "\\|";
      i++;
    } else if (trimmed[i] === "|") {
      cells.push(cur.trim());
      cur = "";
    } else {
      cur += trimmed[i];
    }
  }
  cells.push(cur.trim());
  return cells;
}

function isSeparatorRow(line: string): boolean {
  const cells = splitTableRow(line);
  return (
    cells.length > 0 &&
    cells.every((c) => /^:?-{3,}:?$/.test(c.replace(/\s+/g, "")))
  );
}

function parseAlignments(line: string): TableColumnAlign[] {
  return splitTableRow(line).map((cell) => {
    const s = cell.replace(/\s+/g, "");
    if (s.startsWith(":") && s.endsWith(":")) return "center";
    if (s.endsWith(":")) return "right";
    return "left";
  });
}

export function findTableAtLine(lines: string[], cursorLine0: number): ParsedGfmTable | null {
  if (cursorLine0 < 0 || cursorLine0 >= lines.length) return null;
  if (!lines[cursorLine0].includes("|")) return null;

  let start = cursorLine0;
  while (start > 0 && lines[start - 1].includes("|")) start--;

  let end = cursorLine0;
  while (end < lines.length - 1 && lines[end + 1].includes("|")) end++;

  if (end - start < 1) return null;
  if (!isSeparatorRow(lines[start + 1])) return null;

  const headers = splitTableRow(lines[start]);
  const alignments = parseAlignments(lines[start + 1]);
  const colCount = Math.max(headers.length, alignments.length);

  while (headers.length < colCount) headers.push("");
  while (alignments.length < colCount) alignments.push("left");

  const rows: string[][] = [];
  for (let i = start + 2; i <= end; i++) {
    const cells = splitTableRow(lines[i]);
    while (cells.length < colCount) cells.push("");
    rows.push(cells.slice(0, colCount));
  }

  return { startLine: start, endLine: end, headers, alignments, rows };
}

export function serializeGfmTable(table: ParsedGfmTable): string {
  const colCount = table.headers.length;
  const widths = Array.from({ length: colCount }, (_, c) => {
    let w = Math.max(3, table.headers[c]?.length ?? 0);
    for (const row of table.rows) {
      w = Math.max(w, (row[c] ?? "").length);
    }
    return w;
  });

  const padCell = (text: string, width: number, align: TableColumnAlign) => {
    const clean = text.replace(/\r?\n/g, "<br>");
    const diff = Math.max(0, width - clean.length);
    if (align === "right") return " ".repeat(diff) + clean;
    if (align === "center") {
      const left = Math.floor(diff / 2);
      return " ".repeat(left) + clean + " ".repeat(diff - left);
    }
    return clean + " ".repeat(diff);
  };

  const sepCell = (width: number, align: TableColumnAlign) => {
    if (align === "center") return `:${"-".repeat(Math.max(1, width - 2))}:`;
    if (align === "right") return `${"-".repeat(Math.max(2, width - 1))}:`;
    return "-".repeat(Math.max(3, width));
  };

  const headerLine = `| ${table.headers
    .map((h, i) => padCell(h, widths[i], table.alignments[i]))
    .join(" | ")} |`;
  const sepLine = `| ${widths
    .map((w, i) => sepCell(w, table.alignments[i]))
    .join(" | ")} |`;
  const bodyLines = table.rows.map(
    (row) =>
      `| ${row
        .map((cell, i) => padCell(cell ?? "", widths[i], table.alignments[i]))
        .join(" | ")} |`,
  );

  return [headerLine, sepLine, ...bodyLines].join("\n");
}

export function buildEmptyGfmTable(
  rows: number,
  cols: number,
  alignments?: TableColumnAlign[],
): string {
  const safeCols = Math.max(1, Math.min(30, cols));
  const safeRows = Math.max(1, Math.min(100, rows));
  const aligns: TableColumnAlign[] = Array.from(
    { length: safeCols },
    (_, i) => alignments?.[i] ?? "left",
  );
  return serializeGfmTable({
    startLine: 0,
    endLine: safeRows + 1,
    headers: Array.from({ length: safeCols }, (_, i) => `Cột ${i + 1}`),
    alignments: aligns,
    rows: Array.from({ length: safeRows }, () => Array.from({ length: safeCols }, () => "")),
  });
}

export function getColumnIndexAtOffset(line: string, colOffset: number): number {
  let idx = -1;
  for (let i = 0; i < Math.min(colOffset, line.length); i++) {
    if (line[i] === "|" && line[i - 1] !== "\\") {
      idx++;
    }
  }
  return Math.max(0, idx);
}

export function mutateTable(
  table: ParsedGfmTable,
  rowIdx: number, // -2 = header, -1 = separator, >=0 = body row
  colIdx: number,
  action:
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
    | "format",
): ParsedGfmTable | null {
  const headers = [...table.headers];
  const alignments = [...table.alignments];
  const rows = table.rows.map((r) => [...r]);
  const cols = headers.length;
  const safeCol = Math.max(0, Math.min(cols - 1, colIdx));
  const emptyRow = () => Array.from({ length: headers.length }, () => "");

  switch (action) {
    case "format":
      break;
    case "addRowAbove": {
      const insertAt = Math.max(0, rowIdx);
      rows.splice(insertAt, 0, emptyRow());
      break;
    }
    case "addRowBelow": {
      const insertAt = rowIdx < 0 ? 0 : rowIdx + 1;
      rows.splice(insertAt, 0, emptyRow());
      break;
    }
    case "deleteRow": {
      if (rowIdx >= 0 && rowIdx < rows.length) {
        rows.splice(rowIdx, 1);
      }
      break;
    }
    case "addColLeft": {
      headers.splice(safeCol, 0, `Cột ${cols + 1}`);
      alignments.splice(safeCol, 0, "left");
      for (const r of rows) r.splice(safeCol, 0, "");
      break;
    }
    case "addColRight": {
      headers.splice(safeCol + 1, 0, `Cột ${cols + 1}`);
      alignments.splice(safeCol + 1, 0, "left");
      for (const r of rows) r.splice(safeCol + 1, 0, "");
      break;
    }
    case "deleteCol": {
      if (cols <= 1) return null;
      headers.splice(safeCol, 1);
      alignments.splice(safeCol, 1);
      for (const r of rows) r.splice(safeCol, 1);
      break;
    }
    case "alignLeft":
      alignments[safeCol] = "left";
      break;
    case "alignCenter":
      alignments[safeCol] = "center";
      break;
    case "alignRight":
      alignments[safeCol] = "right";
      break;
    case "moveRowUp": {
      if (rowIdx > 0 && rowIdx < rows.length) {
        [rows[rowIdx - 1], rows[rowIdx]] = [rows[rowIdx], rows[rowIdx - 1]];
      }
      break;
    }
    case "moveRowDown": {
      if (rowIdx >= 0 && rowIdx < rows.length - 1) {
        [rows[rowIdx + 1], rows[rowIdx]] = [rows[rowIdx], rows[rowIdx + 1]];
      }
      break;
    }
    case "moveColLeft": {
      if (safeCol > 0) {
        [headers[safeCol - 1], headers[safeCol]] = [headers[safeCol], headers[safeCol - 1]];
        [alignments[safeCol - 1], alignments[safeCol]] = [
          alignments[safeCol],
          alignments[safeCol - 1],
        ];
        for (const r of rows) {
          [r[safeCol - 1], r[safeCol]] = [r[safeCol], r[safeCol - 1]];
        }
      }
      break;
    }
    case "moveColRight": {
      if (safeCol < cols - 1) {
        [headers[safeCol + 1], headers[safeCol]] = [headers[safeCol], headers[safeCol + 1]];
        [alignments[safeCol + 1], alignments[safeCol]] = [
          alignments[safeCol],
          alignments[safeCol + 1],
        ];
        for (const r of rows) {
          [r[safeCol + 1], r[safeCol]] = [r[safeCol], r[safeCol + 1]];
        }
      }
      break;
    }
    case "sortAsc":
      rows.sort((a, b) => (a[safeCol] ?? "").localeCompare(b[safeCol] ?? "", "vi"));
      break;
    case "sortDesc":
      rows.sort((a, b) => (b[safeCol] ?? "").localeCompare(a[safeCol] ?? "", "vi"));
      break;
  }

  return {
    startLine: table.startLine,
    endLine: table.endLine,
    headers,
    alignments,
    rows,
  };
}

function containsGfmTable(text: string): boolean {
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  for (let i = 0; i < lines.length - 1; i++) {
    if (lines[i].includes("|") && isSeparatorRow(lines[i + 1])) {
      return true;
    }
  }
  return false;
}

/** Chuyển TSV (Excel/Sheets) hoặc HTML `<table>` sang bảng Markdown GFM. */
export function convertClipboardToGfmTable(
  plainText: string,
  htmlText?: string,
): string | null {
  // Nếu text/plain đã là Markdown chứa bảng GFM (vd: copy toàn bộ tài liệu hoặc bảng Markdown gốc)
  // thì giữ nguyên paste mặc định để không làm mất nội dung xung quanh và định dạng gốc.
  if (plainText && containsGfmTable(plainText)) {
    return null;
  }

  if (htmlText && /<table[\s>]/i.test(htmlText)) {
    try {
      const doc = new DOMParser().parseFromString(htmlText, "text/html");
      const tables = Array.from(doc.body.querySelectorAll("table"));
      if (tables.length === 1) {
        // Chỉ chuyển đổi khi clipboard HTML chỉ chứa duy nhất 1 bảng, không có văn bản khác xung quanh
        const bodyClone = doc.body.cloneNode(true) as HTMLElement;
        bodyClone
          .querySelectorAll("table, style, script, noscript, template, meta, link, title")
          .forEach((el) => el.remove());
        const hasOutsideContent = (bodyClone.textContent ?? "").trim().length > 0;
        if (!hasOutsideContent) {
          const trs = Array.from(tables[0].querySelectorAll("tr"));
          const grid = trs
            .map((tr) =>
              Array.from(tr.querySelectorAll("th, td")).map((cell) =>
                (cell.textContent ?? "").trim().replace(/\s+/g, " "),
              ),
            )
            .filter((r) => r.length > 0);
          if (grid.length >= 2 && grid[0].length >= 2) {
            const colCount = Math.max(...grid.map((r) => r.length));
            const norm = grid.map((r) => {
              const copy = [...r];
              while (copy.length < colCount) copy.push("");
              return copy;
            });
            return serializeGfmTable({
              startLine: 0,
              endLine: norm.length,
              headers: norm[0],
              alignments: Array.from({ length: colCount }, () => "left"),
              rows: norm.slice(1),
            });
          }
        }
      }
    } catch {
      // Fallback sang TSV
    }
  }

  if (plainText.includes("\t") && plainText.includes("\n")) {
    const lines = plainText
      .replace(/\r\n/g, "\n")
      .trim()
      .split("\n")
      .map((line) => line.split("\t").map((c) => c.trim()));
    if (lines.length >= 2 && lines.every((r) => r.length >= 2)) {
      const colCount = Math.max(...lines.map((r) => r.length));
      const norm = lines.map((r) => {
        const copy = [...r];
        while (copy.length < colCount) copy.push("");
        return copy;
      });
      return serializeGfmTable({
        startLine: 0,
        endLine: norm.length,
        headers: norm[0],
        alignments: Array.from({ length: colCount }, () => "left"),
        rows: norm.slice(1),
      });
    }
  }

  return null;
}
