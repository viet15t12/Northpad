// Lệnh định dạng Markdown cho CodeMirror 6:
// H1-H3, Bold, Italic, Strike, Code, Link, Smart List Enter, Smart Paste (URL & Excel/HTML Table),
// Đổi màu chữ/nền (thay màu không lồng thẻ), Thao tác & Căn bảng GFM (Alt+Shift+F), Công thức toán.

import { EditorSelection, type StateCommand } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import {
  buildEmptyGfmTable,
  convertClipboardToGfmTable,
  findTableAtLine,
  getColumnIndexAtOffset,
  mutateTable,
  serializeGfmTable,
} from "./tableActions";
import type { TableToolbarAction } from "./TableToolbar";

export type MarkdownInlineAction =
  | "h1"
  | "h2"
  | "h3"
  | "h4"
  | "h5"
  | "h6"
  | "bold"
  | "italic"
  | "strikethrough"
  | "inlineCode"
  | "superscript"
  | "subscript"
  | "kbd"
  | "link"
  | "codeBlock"
  | "quote"
  | "bulletList"
  | "numberedList"
  | "taskList"
  | "horizontalRule";

export function wrapWithMarkers(
  view: EditorView,
  prefix: string,
  suffix = prefix,
  placeholder = "",
): boolean {
  const { state } = view;
  const changes = state.changeByRange((range) => {
    const selected = state.sliceDoc(range.from, range.to);
    // Nếu đã bọc đúng marker -> gỡ bỏ (toggle)
    const before = state.sliceDoc(Math.max(0, range.from - prefix.length), range.from);
    const after = state.sliceDoc(range.to, Math.min(state.doc.length, range.to + suffix.length));
    if (before === prefix && after === suffix) {
      return {
        changes: [
          { from: range.from - prefix.length, to: range.from, insert: "" },
          { from: range.to, to: range.to + suffix.length, insert: "" },
        ],
        range: EditorSelection.range(
          range.from - prefix.length,
          range.to - prefix.length,
        ),
      };
    }

    const inner = selected || placeholder;
    const insert = `${prefix}${inner}${suffix}`;
    return {
      changes: { from: range.from, to: range.to, insert },
      range: EditorSelection.range(
        range.from + prefix.length,
        range.from + prefix.length + inner.length,
      ),
    };
  });
  view.dispatch(changes);
  view.focus();
  return true;
}

export function prefixSelectedLines(view: EditorView, prefix: string): boolean {
  const { state } = view;
  const { from, to } = state.selection.main;
  const startLine = state.doc.lineAt(from);
  const endLine = state.doc.lineAt(to);

  const edits: { from: number; to: number; insert: string }[] = [];
  for (let ln = startLine.number; ln <= endLine.number; ln++) {
    const line = state.doc.line(ln);
    if (line.text.startsWith(prefix)) {
      edits.push({ from: line.from, to: line.from + prefix.length, insert: "" });
    } else {
      edits.push({ from: line.from, to: line.from, insert: prefix });
    }
  }
  view.dispatch({ changes: edits });
  view.focus();
  return true;
}

export function setHeadingLevel(view: EditorView, level: 1 | 2 | 3 | 4 | 5 | 6): boolean {
  const { state } = view;
  const line = state.doc.lineAt(state.selection.main.head);
  const existing = /^(#{1,6})\s+/.exec(line.text);
  const targetPrefix = `${"#".repeat(level)} `;
  if (existing) {
    const isSame = existing[1].length === level;
    view.dispatch({
      changes: {
        from: line.from,
        to: line.from + existing[0].length,
        insert: isSame ? "" : targetPrefix,
      },
    });
  } else {
    view.dispatch({
      changes: { from: line.from, to: line.from, insert: targetPrefix },
    });
  }
  view.focus();
  return true;
}

export function runMarkdownAction(view: EditorView, action: MarkdownInlineAction): boolean {
  switch (action) {
    case "h1":
      return setHeadingLevel(view, 1);
    case "h2":
      return setHeadingLevel(view, 2);
    case "h3":
      return setHeadingLevel(view, 3);
    case "h4":
      return setHeadingLevel(view, 4);
    case "h5":
      return setHeadingLevel(view, 5);
    case "h6":
      return setHeadingLevel(view, 6);
    case "bold":
      return wrapWithMarkers(view, "**", "**", "chữ đậm");
    case "italic":
      return wrapWithMarkers(view, "*", "*", "chữ nghiêng");
    case "strikethrough":
      return wrapWithMarkers(view, "~~", "~~", "gạch ngang");
    case "inlineCode":
      return wrapWithMarkers(view, "`", "`", "code");
    case "superscript":
      return wrapWithMarkers(view, "<sup>", "</sup>", "chỉ số trên");
    case "subscript":
      return wrapWithMarkers(view, "<sub>", "</sub>", "chỉ số dưới");
    case "kbd":
      return wrapWithMarkers(view, "<kbd>", "</kbd>", "Ctrl");
    case "link": {
      const { from, to } = view.state.selection.main;
      const sel = view.state.sliceDoc(from, to) || "tiêu đề liên kết";
      const insert = `[${sel}](https://)`;
      view.dispatch({
        changes: { from, to, insert },
        selection: EditorSelection.range(from + sel.length + 3, from + insert.length - 1),
      });
      view.focus();
      return true;
    }
    case "codeBlock": {
      const { from, to } = view.state.selection.main;
      const sel = view.state.sliceDoc(from, to);
      const insert = `\n\`\`\`\n${sel}\n\`\`\`\n`;
      view.dispatch({
        changes: { from, to, insert },
        selection: EditorSelection.cursor(from + 4),
      });
      view.focus();
      return true;
    }
    case "quote":
      return prefixSelectedLines(view, "> ");
    case "bulletList":
      return prefixSelectedLines(view, "- ");
    case "numberedList":
      return prefixSelectedLines(view, "1. ");
    case "taskList":
      return prefixSelectedLines(view, "- [ ] ");
    case "horizontalRule": {
      const { from, to } = view.state.selection.main;
      const insert = "\n\n---\n\n";
      view.dispatch({
        changes: { from, to, insert },
        selection: EditorSelection.cursor(from + insert.length),
      });
      view.focus();
      return true;
    }
  }
}

/** Áp dụng / thay thế / xoá màu chữ hoặc màu nền (mục 3.7.1 — không lồng thẻ). */
export function applyColorToSelection(
  view: EditorView,
  mode: "text" | "highlight",
  color: string | null,
): boolean {
  const { state } = view;
  const { from, to } = state.selection.main;
  const selected = state.sliceDoc(from, to) || (mode === "text" ? "văn bản" : "nổi bật");

  const tag = mode === "text" ? "span" : "mark";
  const prop = mode === "text" ? "color" : "background-color";
  const stripRe =
    mode === "text"
      ? /^<span\s+style="color:[^"]*">([\s\S]*)<\/span>$/i
      : /^<mark\s+style="background-color:[^"]*">([\s\S]*)<\/mark>$/i;

  const unwrapParagraph = (p: string) => {
    const m = stripRe.exec(p.trim());
    return m ? m[1] : p;
  };

  // Bôi nhiều đoạn văn -> bọc từng đoạn riêng để không vỡ cú pháp Markdown
  const parts = selected.split(/(\n\n+)/);
  const transformed = parts
    .map((part) => {
      if (/^\n\n+$/.test(part) || part.length === 0) return part;
      const clean = unwrapParagraph(part);
      if (!color) return clean;
      return `<${tag} style="${prop}:${color}">${clean}</${tag}>`;
    })
    .join("");

  view.dispatch({
    changes: { from, to, insert: transformed },
    selection: EditorSelection.range(from, from + transformed.length),
  });
  view.focus();
  return true;
}

/** Chèn một khối Markdown (vd: sơ đồ Mermaid) mà KHÔNG ghi đè vùng đang chọn. */
export function insertBlockAtCursor(view: EditorView, block: string): boolean {
  const { state } = view;
  const anchorPos = state.selection.main.to;
  const line = state.doc.lineAt(anchorPos);
  const trimmedBlock = block.trim();
  if (!trimmedBlock) return false;

  const isLineEmpty = line.text.trim().length === 0;
  const insertPos = isLineEmpty ? line.from : line.to;
  const prefix = isLineEmpty ? "" : "\n\n";
  const suffix = insertPos < state.doc.length ? "\n\n" : "\n";
  const insert = `${prefix}${trimmedBlock}${suffix}`;

  view.dispatch({
    changes: { from: insertPos, to: insertPos, insert },
    selection: EditorSelection.cursor(insertPos + prefix.length + trimmedBlock.length),
  });
  view.focus();
  return true;
}

/** Chèn bảng GFM mới tại con trỏ và đặt con trỏ vào ô đầu tiên. */
export function insertGfmTable(view: EditorView, rows: number, cols: number): boolean {
  const tableText = buildEmptyGfmTable(rows, cols);
  const { from, to } = view.state.selection.main;
  const line = view.state.doc.lineAt(from);
  const prefix = line.text.trim().length > 0 ? "\n\n" : "";
  const insert = `${prefix}${tableText}\n\n`;
  view.dispatch({
    changes: { from, to, insert },
    selection: EditorSelection.cursor(from + prefix.length + 2),
  });
  view.focus();
  return true;
}

/** Thực thi hành động trên bảng GFM tại vị trí con trỏ (hoặc Alt+Shift+F để căn thẳng bảng). */
export function runTableAction(view: EditorView, action: TableToolbarAction): boolean {
  const { state } = view;
  const head = state.selection.main.head;
  const lines = state.doc.toString().split("\n");
  const curLineObj = state.doc.lineAt(head);
  const curLine0 = curLineObj.number - 1;
  const table = findTableAtLine(lines, curLine0);
  if (!table) return false;

  const colIdx = getColumnIndexAtOffset(curLineObj.text, head - curLineObj.from);
  const rowIdx = curLine0 - table.startLine - 2; // -2=header, -1=sep, >=0=body
  const nextTable = mutateTable(table, rowIdx, colIdx, action);
  if (!nextTable) return false;

  const formatted = serializeGfmTable(nextTable);
  const replaceFrom = state.doc.line(table.startLine + 1).from;
  const replaceTo = state.doc.line(table.endLine + 1).to;
  view.dispatch({
    changes: { from: replaceFrom, to: replaceTo, insert: formatted },
  });
  view.focus();
  return true;
}

/** Kiểm tra con trỏ hiện tại có nằm trong bảng GFM hay không. */
export function isCursorInGfmTable(view: EditorView): boolean {
  const head = view.state.selection.main.head;
  const lineNum = view.state.doc.lineAt(head).number - 1;
  const lines = view.state.doc.toString().split("\n");
  return findTableAtLine(lines, lineNum) !== null;
}

/** Phát hiện công thức toán `$...$` hoặc `$$...$$` quanh con trỏ để sửa bằng MathEditorPopup. */
export function findMathAtCursor(view: EditorView): {
  from: number;
  to: number;
  latex: string;
  displayMode: boolean;
} | null {
  const doc = view.state.doc.toString();
  const pos = view.state.selection.main.head;

  // Tìm block $$...$$ trước
  const blockRe = /\$\$([\s\S]*?)\$\$/g;
  let m: RegExpExecArray | null;
  while ((m = blockRe.exec(doc)) !== null) {
    if (pos >= m.index && pos <= m.index + m[0].length) {
      return {
        from: m.index,
        to: m.index + m[0].length,
        latex: m[1].trim(),
        displayMode: true,
      };
    }
  }

  // Tìm inline $...$
  const inlineRe = /(?<!\$)\$(?!\$)([^$\n]+?)(?<!\$)\$(?!\$)/g;
  while ((m = inlineRe.exec(doc)) !== null) {
    if (pos >= m.index && pos <= m.index + m[0].length) {
      return {
        from: m.index,
        to: m.index + m[0].length,
        latex: m[1].trim(),
        displayMode: false,
      };
    }
  }

  return null;
}

/** Chèn hoặc cập nhật công thức LaTeX vào vị trí con trỏ. */
export function insertOrUpdateMath(
  view: EditorView,
  latex: string,
  displayMode: boolean,
  replaceRange?: { from: number; to: number } | null,
): boolean {
  const trimmed = latex.trim();
  if (!trimmed) return false;
  const formatted = displayMode ? `$$\n${trimmed}\n$$` : `$${trimmed}$`;
  const range = replaceRange ?? view.state.selection.main;
  view.dispatch({
    changes: { from: range.from, to: range.to, insert: formatted },
    selection: EditorSelection.cursor(range.from + formatted.length),
  });
  view.focus();
  return true;
}

/** Smart List Enter: tự sinh bullet / số thứ tự / `- [ ] ` hoặc thoát list nếu dòng trống. */
export const smartMarkdownEnter: StateCommand = ({ state, dispatch }) => {
  const sel = state.selection.main;
  if (!sel.empty) return false;

  const line = state.doc.lineAt(sel.head);
  const textBeforeCursor = line.text.slice(0, sel.head - line.from);

  // Task list: `- [ ] ` hoặc `- [x] `
  const taskMatch = /^(\s*[-*+]\s+\[[ xX]\]\s+)(.*)$/.exec(textBeforeCursor);
  if (taskMatch) {
    if (taskMatch[2].trim() === "" && sel.head === line.to) {
      dispatch(state.update({ changes: { from: line.from, to: line.to, insert: "" } }));
      return true;
    }
    const indent = /^(\s*[-*+])/.exec(taskMatch[1])?.[1] ?? "-";
    const insert = `\n${indent} [ ] `;
    dispatch(
      state.update({
        changes: { from: sel.head, to: sel.head, insert },
        selection: EditorSelection.cursor(sel.head + insert.length),
      }),
    );
    return true;
  }

  // Bullet list: `- `, `* `, `+ `
  const bulletMatch = /^(\s*[-*+]\s+)(.*)$/.exec(textBeforeCursor);
  if (bulletMatch) {
    if (bulletMatch[2].trim() === "" && sel.head === line.to) {
      dispatch(state.update({ changes: { from: line.from, to: line.to, insert: "" } }));
      return true;
    }
    const insert = `\n${bulletMatch[1]}`;
    dispatch(
      state.update({
        changes: { from: sel.head, to: sel.head, insert },
        selection: EditorSelection.cursor(sel.head + insert.length),
      }),
    );
    return true;
  }

  // Numbered list: `1. `
  const numMatch = /^(\s*)(\d+)(\.\s+)(.*)$/.exec(textBeforeCursor);
  if (numMatch) {
    if (numMatch[4].trim() === "" && sel.head === line.to) {
      dispatch(state.update({ changes: { from: line.from, to: line.to, insert: "" } }));
      return true;
    }
    const nextNum = Number(numMatch[2]) + 1;
    const insert = `\n${numMatch[1]}${nextNum}${numMatch[3]}`;
    dispatch(
      state.update({
        changes: { from: sel.head, to: sel.head, insert },
        selection: EditorSelection.cursor(sel.head + insert.length),
      }),
    );
    return true;
  }

  return false;
};

/** Xử lý Smart Paste: ảnh clipboard -> lưu vào assets/ và chèn `![](...)`; bôi đen + dán URL -> `[text](url)`; bảng Excel/HTML -> bảng GFM. */
export function handleSmartPaste(
  view: EditorView,
  event: ClipboardEvent,
  onPasteImage?: (bytes: Uint8Array, ext: string) => Promise<string | null>,
): boolean {
  const dt = event.clipboardData;
  if (!dt) return false;

  // 0. Dán ảnh chụp màn hình / ảnh từ clipboard
  if (onPasteImage && dt.items) {
    const imgItem = Array.from(dt.items).find((item) => item.type.startsWith("image/"));
    if (imgItem) {
      const file = imgItem.getAsFile();
      if (file) {
        event.preventDefault();
        const ext = file.type.split("/")[1]?.replace("jpeg", "jpg") || "png";
        const pos = view.state.selection.main.from;
        const to = view.state.selection.main.to;
        void file.arrayBuffer().then(async (buf) => {
          const relPath = await onPasteImage(new Uint8Array(buf), ext);
          if (!relPath) return;
          const insert = `![](${relPath})`;
          view.dispatch({
            changes: { from: pos, to, insert },
            selection: EditorSelection.cursor(pos + insert.length),
          });
          view.focus();
        });
        return true;
      }
    }
  }

  const plain = dt.getData("text/plain") ?? "";
  const html = dt.getData("text/html") ?? "";

  // 1. Bôi đen chữ + dán URL -> [selection](url)
  const { from, to } = view.state.selection.main;
  if (from !== to && /^https?:\/\/\S+$/i.test(plain.trim())) {
    event.preventDefault();
    const sel = view.state.sliceDoc(from, to);
    const insert = `[${sel}](${plain.trim()})`;
    view.dispatch({
      changes: { from, to, insert },
      selection: EditorSelection.cursor(from + insert.length),
    });
    return true;
  }

  // 2. Dán bảng TSV/HTML từ Excel, Sheets, Word, web -> bảng GFM
  const gfmTable = convertClipboardToGfmTable(plain, html);
  if (gfmTable) {
    event.preventDefault();
    view.dispatch({
      changes: { from, to, insert: gfmTable },
      selection: EditorSelection.cursor(from + gfmTable.length),
    });
    return true;
  }

  return false;
}
