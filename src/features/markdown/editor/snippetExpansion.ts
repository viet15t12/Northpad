// Extension CodeMirror 6 cho viết tắt (Text Expansion / Snippets — mục 3.8):
// - Gợi ý popup khi gõ tiền tố (mặc định `/`)
// - Kích hoạt bằng Space hoặc Tab trong 1 transaction duy nhất để Ctrl+Z trả lại từ khoá gốc
// - Chỉ kích hoạt khi tiền tố đứng đầu từ (không đụng URL `http://a/hi`)
// - Bỏ qua code block / inline code trừ khi bật `allowInCode`
// - Hỗ trợ biến `{date}`, `{time}`, `{datetime}`, `{filename}`, `{selection}`, `{cursor}` và lệnh (`open_math_editor`, `open_table_picker`).

import {
  autocompletion,
  type Completion,
  type CompletionContext,
  type CompletionResult,
  type CompletionSource,
} from "@codemirror/autocomplete";
import { EditorSelection, type Extension } from "@codemirror/state";
import { EditorView, keymap } from "@codemirror/view";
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

function isInsideCodeContext(view: EditorView, pos: number): boolean {
  const before = view.state.sliceDoc(0, pos);
  const fenceMatches = before.match(/^```/gm);
  if (fenceMatches && fenceMatches.length % 2 === 1) return true;
  const line = view.state.doc.lineAt(pos);
  const lineBefore = line.text.slice(0, pos - line.from);
  const backticks = (lineBefore.match(/`/g) ?? []).length;
  return backticks % 2 === 1;
}

export interface SnippetExtensionOptions {
  getSnippets: () => MdSnippet[];
  getPrefix: () => string;
  getFilename: () => string;
  onCommandSnippet: (commandName: string) => void;
  onSnippetUsed: (id: string) => void;
  extraCompletionSources?: CompletionSource[];
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function applySnippetAt(
  view: EditorView,
  from: number,
  to: number,
  snippet: MdSnippet,
  opts: SnippetExtensionOptions,
) {
  opts.onSnippetUsed(snippet.id);
  if (snippet.kind === "command") {
    view.dispatch({
      changes: { from, to, insert: "" },
      selection: EditorSelection.cursor(from),
    });
    opts.onCommandSnippet(snippet.body);
    return;
  }
  const { text, cursorOffset } = expandSnippetBody(snippet, {
    filename: opts.getFilename(),
  });
  view.dispatch({
    changes: { from, to, insert: text },
    selection: EditorSelection.cursor(from + cursorOffset),
  });
}

export function createSnippetExtension(opts: SnippetExtensionOptions): Extension {
  const completionSource = (context: CompletionContext): CompletionResult | null => {
    const prefix = opts.getPrefix() || "/";
    const re = new RegExp(`(?:^|[\\s(\\[{])${escapeRegExp(prefix)}([a-zA-Z0-9_-]*)$`);
    const line = context.state.doc.lineAt(context.pos);
    const before = line.text.slice(0, context.pos - line.from);
    const match = re.exec(before);
    if (!match) return null;

    const typed = match[1].toLowerCase();
    const from = context.pos - typed.length - prefix.length;
    const enabled = opts.getSnippets().filter((s) => s.isEnabled);
    if (enabled.length === 0) return null;

    const options: Completion[] = enabled
      .filter((s) => s.keyword.toLowerCase().startsWith(typed))
      .map((s) => ({
        label: `${prefix}${s.keyword}`,
        detail: s.kind === "command" ? "Lệnh" : s.body.replace(/\n/g, " ↵ ").slice(0, 40),
        type: s.kind === "command" ? "keyword" : "text",
        apply: (view, _completion, applyFrom, applyTo) => {
          applySnippetAt(view, applyFrom, applyTo, s, opts);
        },
      }));

    if (options.length === 0) return null;
    return { from, options, validFor: /^[a-zA-Z0-9_-]*$/ };
  };

  const tryExpandOnTrigger = (view: EditorView, appendSpace: boolean): boolean => {
    const sel = view.state.selection.main;
    if (!sel.empty) return false;
    const prefix = opts.getPrefix() || "/";
    const line = view.state.doc.lineAt(sel.head);
    const before = line.text.slice(0, sel.head - line.from);
    const re = new RegExp(`(?:^|[\\s(\\[{])${escapeRegExp(prefix)}([a-zA-Z0-9_-]+)$`);
    const match = re.exec(before);
    if (!match) return false;

    const kw = match[1].toLowerCase();
    const enabled = opts.getSnippets().filter((s) => s.isEnabled);
    const exact = enabled.find((s) => s.keyword.toLowerCase() === kw);
    if (!exact) return false;

    if (!exact.allowInCode && isInsideCodeContext(view, sel.head)) {
      return false;
    }

    const from = sel.head - kw.length - prefix.length;
    if (exact.kind === "command") {
      applySnippetAt(view, from, sel.head, exact, opts);
      return true;
    }

    opts.onSnippetUsed(exact.id);
    const { text, cursorOffset } = expandSnippetBody(exact, {
      filename: opts.getFilename(),
    });
    const finalInsert = appendSpace && !exact.body.includes("{cursor}") ? `${text} ` : text;
    const finalCursor =
      appendSpace && !exact.body.includes("{cursor}") ? from + finalInsert.length : from + cursorOffset;

    view.dispatch({
      changes: { from, to: sel.head, insert: finalInsert },
      selection: EditorSelection.cursor(finalCursor),
    });
    return true;
  };

  return [
    autocompletion({
      override: [completionSource, ...(opts.extraCompletionSources ?? [])],
      activateOnTyping: true,
    }),
    keymap.of([
      {
        key: "Space",
        run: (view) => tryExpandOnTrigger(view, true),
      },
      {
        key: "Tab",
        run: (view) => tryExpandOnTrigger(view, false),
      },
    ]),
  ];
}
