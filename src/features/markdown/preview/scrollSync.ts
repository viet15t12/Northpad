// Thuật toán đồng bộ cuộn 2 chiều giữa CodeMirror 6 và Preview dựa trên `data-source-line` — P1.

export interface SourceLineAnchor {
  line: number;
  offsetTop: number;
}

export function interpolateScrollTop(
  anchors: SourceLineAnchor[],
  targetLine: number,
): number {
  if (anchors.length === 0) return 0;
  if (targetLine <= anchors[0].line) return anchors[0].offsetTop;
  const last = anchors[anchors.length - 1];
  if (targetLine >= last.line) return last.offsetTop;

  for (let i = 0; i < anchors.length - 1; i++) {
    const a = anchors[i];
    const b = anchors[i + 1];
    if (targetLine >= a.line && targetLine <= b.line) {
      const span = Math.max(1, b.line - a.line);
      const ratio = (targetLine - a.line) / span;
      return a.offsetTop + ratio * (b.offsetTop - a.offsetTop);
    }
  }
  return 0;
}

