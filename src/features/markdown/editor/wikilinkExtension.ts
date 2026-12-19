// CodeMirror 6 extension cho Wikilinks `[[...]]`:
// - Autocomplete khi gõ `[[` (gợi ý tất cả note trong Knowledge Index, kèm nguồn Vault/Repo)
// - Decoration tô màu nhẹ cho cú pháp `[[...]]` trong Editor (bỏ qua `![[...]]` và `\[[...]]`)
// - Hỗ trợ tách wikilink tại vị trí con trỏ/chuột để mở bằng Ctrl+Click / Cmd+Click.

import type { Completion, CompletionContext, CompletionResult } from "@codemirror/autocomplete";
import { EditorSelection, type EditorState, RangeSetBuilder } from "@codemirror/state";
import { Decoration, type DecorationSet, EditorView, ViewPlugin, type ViewUpdate } from "@codemirror/view";
import type { MdIndexedNote } from "@/lib/markdownApi";
import { fuzzyScore } from "../knowledge/wikilink";

export interface ExtractedWikilinkAtPos {
  target: string;
  heading: string | null;
  alias: string | null;
}

/** Tìm wikilink `[[...]]` nằm dưới vị trí `pos` (không dùng lookbehind). */
export function extractWikilinkAtPos(
  doc: EditorState["doc"],
  pos: number,
): ExtractedWikilinkAtPos | null {
  if (pos < 0 || pos > doc.length) return null;
  const line = doc.lineAt(pos);
  const col = pos - line.from;
  const text = line.text;

  let i = 0;
  while (i + 1 < text.length) {
    if (text[i] === "[" && text[i + 1] === "[") {
      const prev = i > 0 ? text[i - 1] : null;
      const closeIdx = text.indexOf("]]", i + 2);
      if (closeIdx === -1) break;

      if (prev !== "!" && prev !== "\\" && col >= i && col <= closeIdx + 2) {
        const inner = text.slice(i + 2, closeIdx);
        if (inner.length > 0 && !inner.includes("[")) {
          const pipeIdx = inner.indexOf("|");
          let leftPart = inner;
          let alias: string | null = null;
          if (pipeIdx !== -1) {
            const escaped = pipeIdx > 0 && inner[pipeIdx - 1] === "\\";
            leftPart = escaped ? inner.slice(0, pipeIdx - 1) : inner.slice(0, pipeIdx);
            const rawAlias = inner.slice(pipeIdx + 1).trim();
            alias = rawAlias.length > 0 ? rawAlias : null;
          }
          const hashIdx = leftPart.indexOf("#");
          const target = (hashIdx !== -1 ? leftPart.slice(0, hashIdx) : leftPart).trim();
          const heading =
            hashIdx !== -1 ? leftPart.slice(hashIdx + 1).trim() || null : null;
          if (target.length > 0) {
            return { target, heading, alias };
          }
        }
      }
      i = closeIdx + 2;
      continue;
    }
    i++;
  }
  return null;
}

/** Completion source cho `[[...` — dùng chung trong `autocompletion({ override: [...] })`. */
export function createWikilinkCompletionSource(
  getNotes: () => MdIndexedNote[],
) {
  return (context: CompletionContext): CompletionResult | null => {
    const line = context.state.doc.lineAt(context.pos);
    const before = line.text.slice(0, context.pos - line.from);

    // Tìm `[[` mở gần nhất trên cùng dòng chưa được đóng bởi `]]`
    const openIdx = before.lastIndexOf("[[");
    if (openIdx === -1) return null;
    if (openIdx > 0 && (before[openIdx - 1] === "!" || before[openIdx - 1] === "\\")) {
      return null;
    }
    const afterOpen = before.slice(openIdx + 2);
    if (afterOpen.includes("]]") || afterOpen.includes("[") || afterOpen.includes("|")) {
      return null;
    }

    const from = line.from + openIdx + 2;
    const notes = getNotes();
    if (notes.length === 0) return null;

    // Nếu đang gõ `#heading` sau tên note thì gợi ý heading của note khớp
    const hashIdx = afterOpen.indexOf("#");
    if (hashIdx !== -1) {
      const targetPart = afterOpen.slice(0, hashIdx).trim().toLowerCase().replace(/\.(md|mdx)$/i, "");
      const headingQuery = afterOpen.slice(hashIdx + 1);
      const matchedNote = notes.find(
        (n) => n.stem === targetPart || n.title.toLowerCase() === targetPart,
      );
      if (!matchedNote || matchedNote.headings.length === 0) return null;

      const headingFrom = from + hashIdx + 1;
      const options: Completion[] = matchedNote.headings
        .map((h) => ({ h, score: fuzzyScore(headingQuery, h.text) }))
        .filter((x) => x.score > 0)
        .sort((a, b) => b.score - a.score)
        .slice(0, 25)
        .map(({ h }) => ({
          label: h.text,
          detail: `Dòng ${h.lineNumber}`,
          type: "keyword",
          apply: (view, _c, applyFrom, applyTo) => {
            const afterCursor = view.state.sliceDoc(applyTo, applyTo + 2);
            const insert = afterCursor === "]]" ? h.text : `${h.text}]]`;
            const cursorPos = applyFrom + insert.length;
            view.dispatch({
              changes: { from: applyFrom, to: applyTo, insert },
              selection: EditorSelection.cursor(cursorPos),
            });
          },
        }));

      if (options.length === 0) return null;
      return { from: headingFrom, options, filter: false };
    }

    // Gợi ý tên note
    const query = afterOpen;
    const scored = notes
      .map((note) => {
        const score = Math.max(
          fuzzyScore(query, note.title) * 1.4,
          note.relPath ? fuzzyScore(query, note.relPath) : -1,
        );
        return { note, score };
      })
      .filter((x) => x.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, 30);

    if (scored.length === 0) return null;

    const options: Completion[] = scored.map(({ note }) => ({
      label: note.title,
      detail: note.relPath ? `${note.sourceLabel} · ${note.relPath}` : note.sourceLabel,
      type: "text",
      apply: (view, _c, applyFrom, applyTo) => {
        const afterCursor = view.state.sliceDoc(applyTo, applyTo + 2);
        const insert = afterCursor === "]]" ? note.title : `${note.title}]]`;
        const cursorPos = applyFrom + insert.length;
        view.dispatch({
          changes: { from: applyFrom, to: applyTo, insert },
          selection: EditorSelection.cursor(cursorPos),
        });
      },
    }));

    return {
      from,
      options,
      filter: false,
    };
  };
}

const wikilinkMark = Decoration.mark({
  class: "cm-md-wikilink",
});

function buildWikilinkDecorations(view: EditorView): DecorationSet {
  const builder = new RangeSetBuilder<Decoration>();
  for (const { from, to } of view.visibleRanges) {
    let pos = from;
    while (pos <= to) {
      const line = view.state.doc.lineAt(pos);
      const text = line.text;
      let i = 0;
      while (i + 1 < text.length) {
        if (text[i] === "[" && text[i + 1] === "[") {
          const prev = i > 0 ? text[i - 1] : null;
          const closeIdx = text.indexOf("]]", i + 2);
          if (closeIdx === -1) break;
          if (prev !== "!" && prev !== "\\") {
            const inner = text.slice(i + 2, closeIdx);
            if (inner.length > 0 && !inner.includes("[")) {
              builder.add(line.from + i, line.from + closeIdx + 2, wikilinkMark);
            }
          }
          i = closeIdx + 2;
          continue;
        }
        i++;
      }
      if (line.to >= to) break;
      pos = line.to + 1;
    }
  }
  return builder.finish();
}

export const wikilinkDecorationPlugin = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;
    constructor(view: EditorView) {
      this.decorations = buildWikilinkDecorations(view);
    }
    update(update: ViewUpdate) {
      if (update.docChanged || update.viewportChanged) {
        this.decorations = buildWikilinkDecorations(update.view);
      }
    }
  },
  {
    decorations: (v) => v.decorations,
  },
);
