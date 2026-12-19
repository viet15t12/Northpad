// Gập/mở (Fold/Collapse) cho CodeMirror 6 Markdown:
// - Tận dụng sẵn syntax-tree folding của `@codemirror/lang-markdown` (ATX/Setext headings, ListItem, FencedCode, Blockquote, Table)
// - Bổ sung `frontmatterFoldService` (O(1), chỉ kiểm tra dòng 1) để gập nguyên khối YAML frontmatter `--- ... ---`
// - Lưu & khôi phục danh sách dòng đang gập theo từng `tabId` khi chuyển tab.

import {
  codeFolding,
  foldAll,
  foldEffect,
  foldGutter,
  foldKeymap,
  foldService,
  foldable,
  foldedRanges,
  unfoldAll,
} from "@codemirror/language";
import type { Extension } from "@codemirror/state";
import { type EditorView, keymap } from "@codemirror/view";

const foldedLinesByTab = new Map<string, number[]>();

/** Cho phép gập nguyên khối YAML frontmatter `--- ... ---` ở đầu tài liệu (chỉ chạy ở dòng 1). */
const frontmatterFoldService = foldService.of((state, lineStart, lineEnd) => {
  if (lineStart !== 0) return null;
  const firstLine = state.doc.line(1);
  if (firstLine.text.trim() !== "---") return null;

  const maxLine = Math.min(state.doc.lines, 200);
  for (let ln = 2; ln <= maxLine; ln++) {
    const line = state.doc.line(ln);
    const t = line.text.trim();
    if (t === "---" || t === "...") {
      if (line.to > lineEnd) {
        return { from: lineEnd, to: line.to };
      }
      return null;
    }
  }
  return null;
});

export function createMarkdownFoldExtension(): Extension {
  return [
    codeFolding(),
    frontmatterFoldService,
    foldGutter({
      openText: "▾",
      closedText: "▸",
    }),
    keymap.of(foldKeymap),
  ];
}

export function saveTabFoldedLines(tabId: string, view: EditorView): void {
  const ranges = foldedRanges(view.state);
  const lines: number[] = [];
  const iter = ranges.iter();
  while (iter.value) {
    const ln = view.state.doc.lineAt(iter.from).number;
    lines.push(ln);
    iter.next();
  }
  if (lines.length > 0) {
    foldedLinesByTab.set(tabId, lines);
  } else {
    foldedLinesByTab.delete(tabId);
  }
}

export function restoreTabFoldedLines(tabId: string, view: EditorView): void {
  const saved = foldedLinesByTab.get(tabId);
  if (!saved || saved.length === 0) return;

  const effects = [];
  for (const ln of saved) {
    if (ln < 1 || ln > view.state.doc.lines) continue;
    const line = view.state.doc.line(ln);
    const range = foldable(view.state, line.from, line.to);
    if (range) {
      effects.push(foldEffect.of({ from: range.from, to: range.to }));
    }
  }
  if (effects.length > 0) {
    view.dispatch({ effects });
  }
}

export function clearTabFoldedLines(tabId: string): void {
  foldedLinesByTab.delete(tabId);
}

export function runFoldAll(view: EditorView): void {
  foldAll(view);
}

export function runUnfoldAll(view: EditorView): void {
  unfoldAll(view);
}
