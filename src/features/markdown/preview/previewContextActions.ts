// Tiện ích thuần cho menu chuột phải vùng Xem trước Markdown:
// tìm dòng nguồn gần nhất (`data-source-line`) và xác định vị trí con trỏ chính xác trong tài liệu gốc.

export interface DocJumpTarget {
  line: number;
  from: number;
  to: number;
}

/**
 * Tìm số dòng nguồn (1-based) gần nhất từ phần tử được click chuột phải trong vùng Preview.
 * Nếu click vào khoảng trống giữa các block, tự chọn block có `data-source-line` gần nhất theo toạ độ Y.
 */
export function findNearestSourceLine(
  target: HTMLElement | null,
  root: HTMLElement | null,
  clientY?: number,
): number | null {
  if (!root) return null;

  let cur: HTMLElement | null = target;
  while (cur && cur !== root) {
    const raw = cur.dataset?.sourceLine;
    if (raw) {
      const parsed = Number(raw);
      if (Number.isFinite(parsed) && parsed > 0) {
        return Math.floor(parsed);
      }
    }
    cur = cur.parentElement;
  }

  // Fallback: tìm block có `data-source-line` gần toạ độ clientY nhất
  const nodes = root.querySelectorAll<HTMLElement>("[data-source-line]");
  if (nodes.length === 0) return null;
  if (typeof clientY !== "number") {
    const first = Number(nodes[0].dataset.sourceLine);
    return Number.isFinite(first) && first > 0 ? Math.floor(first) : null;
  }

  let bestLine: number | null = null;
  let bestDist = Infinity;
  nodes.forEach((node) => {
    const line = Number(node.dataset.sourceLine);
    if (!Number.isFinite(line) || line <= 0) return;
    const rect = node.getBoundingClientRect();
    let dist = 0;
    if (clientY < rect.top) dist = rect.top - clientY;
    else if (clientY > rect.bottom) dist = clientY - rect.bottom;
    if (dist < bestDist) {
      bestDist = dist;
      bestLine = Math.floor(line);
    }
  });
  return bestLine;
}

/**
 * Lấy chuỗi văn bản đang được bôi đen bên trong `root` (nếu có).
 */
export function resolvePreviewSelectionText(root: HTMLElement | null): string {
  if (!root || typeof window === "undefined") return "";
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0 || sel.isCollapsed) return "";
  const anchorNode = sel.anchorNode;
  if (!anchorNode || !root.contains(anchorNode)) return "";
  return sel.toString().trim();
}

/**
 * Tính vị trí con trỏ (offset `from`/`to` trong tài liệu gốc) khi nhảy từ Preview sang Editor.
 * - Nếu có `selectedText` (đoạn người dùng bôi đen ở Preview), ưu tiên tìm khớp trong vùng ±5 dòng quanh `lineNumber`
 *   (ưu tiên khớp chính xác chữ hoa/thường trước, sau đó không phân biệt hoa/thường).
 * - Nếu không tìm thấy hoặc không có `selectedText`, đặt con trỏ ở đầu dòng `lineNumber`.
 */
export function resolveJumpOffsetInDoc(
  docText: string,
  lineNumber: number,
  selectedText?: string,
): DocJumpTarget {
  const lines = docText.split("\n");
  const totalLines = Math.max(1, lines.length);
  const clampedLine = Math.max(1, Math.min(totalLines, Math.floor(lineNumber)));

  const lineStarts: number[] = new Array(lines.length);
  let offset = 0;
  for (let i = 0; i < lines.length; i++) {
    lineStarts[i] = offset;
    offset += lines[i].length + 1;
  }

  const needle = selectedText?.trim();
  if (needle && needle.length > 0 && !needle.includes("\n")) {
    const startIdx = Math.max(0, clampedLine - 1 - 5);
    const endIdx = Math.min(lines.length - 1, clampedLine - 1 + 5);

    // Duyệt theo khoảng cách tăng dần từ dòng mục tiêu để ưu tiên đúng dòng được click
    const order: number[] = [];
    for (let delta = 0; delta <= 5; delta++) {
      const targetIdx = clampedLine - 1;
      if (delta === 0) {
        order.push(targetIdx);
      } else {
        if (targetIdx + delta <= endIdx) order.push(targetIdx + delta);
        if (targetIdx - delta >= startIdx) order.push(targetIdx - delta);
      }
    }

    for (const idx of order) {
      const pos = lines[idx].indexOf(needle);
      if (pos !== -1) {
        const from = lineStarts[idx] + pos;
        return { line: idx + 1, from, to: from + needle.length };
      }
    }

    const lowerNeedle = needle.toLowerCase();
    for (const idx of order) {
      const pos = lines[idx].toLowerCase().indexOf(lowerNeedle);
      if (pos !== -1) {
        const from = lineStarts[idx] + pos;
        return { line: idx + 1, from, to: from + needle.length };
      }
    }
  }

  const from = lineStarts[clampedLine - 1] ?? 0;
  return { line: clampedLine, from, to: from };
}
