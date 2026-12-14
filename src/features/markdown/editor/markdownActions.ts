// Lệnh định dạng Markdown (bold, italic, link, code, smart paste/list, format bảng) — P1.

export type MarkdownInlineAction =
  | "bold"
  | "italic"
  | "strikethrough"
  | "inlineCode"
  | "link"
  | "codeBlock"
  | "quote"
  | "bulletList"
  | "numberedList"
  | "taskList"
  | "horizontalRule";

export interface TextWrapResult {
  text: string;
  selectionStart: number;
  selectionEnd: number;
}

export function wrapSelection(
  selected: string,
  prefix: string,
  suffix = prefix,
): TextWrapResult {
  const text = `${prefix}${selected}${suffix}`;
  return {
    text,
    selectionStart: prefix.length,
    selectionEnd: prefix.length + selected.length,
  };
}

