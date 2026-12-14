// Extension CodeMirror 6 cho viết tắt (Text Expansion: /hi -> hello Viet, biến {date}/{cursor}...) — P1/P2 (mục 3.8).

import type { MdSnippet } from "@/lib/markdownApi";

export interface SnippetExpandContext {
  filename?: string;
  selection?: string;
  clipboard?: string;
  dateFormat?: string;
}

export interface SnippetExpandResult {
  text: string;
  cursorOffset: number;
}

export function expandSnippetBody(
  snippet: MdSnippet,
  ctx: SnippetExpandContext = {},
): SnippetExpandResult {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  const dateStr = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
  const timeStr = `${pad(now.getHours())}:${pad(now.getMinutes())}`;

  let text = snippet.body
    .replaceAll("{date}", dateStr)
    .replaceAll("{time}", timeStr)
    .replaceAll("{datetime}", `${dateStr} ${timeStr}`)
    .replaceAll("{filename}", ctx.filename ?? "")
    .replaceAll("{selection}", ctx.selection ?? "")
    .replaceAll("{clipboard}", ctx.clipboard ?? "");

  const cursorIdx = text.indexOf("{cursor}");
  if (cursorIdx !== -1) {
    text = text.replace("{cursor}", "");
    return { text, cursorOffset: cursorIdx };
  }
  return { text, cursorOffset: text.length };
}

