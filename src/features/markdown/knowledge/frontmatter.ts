// Parser & Serializer YAML Frontmatter kiểu surgical (chỉ thay đúng đoạn [from, to] của khoá sửa):
// - Bảo toàn 100% comment, thứ tự khoá, map lồng nhau, block scalar (`|`, `>`), và thân bài.
// - Khoá không hiểu kiểu được đánh dấu `kind: "raw"` (chỉ đọc, giữ nguyên từng byte).
// - Quoting an toàn cho chuỗi có `:`, `#`, dấu nháy, hoặc trông giống số/boolean (`"true"`, `"2026"`, `"1.0"`).
// - Là nguồn sự thật duy nhất phía TS cho cả `PropertiesBar` lẫn `knowledge/parser.ts`.

export type FrontmatterPropKind = "tags" | "list" | "boolean" | "date" | "text" | "raw";

export interface FrontmatterEntry {
  key: string;
  kind: FrontmatterPropKind;
  /** Giá trị đã parse theo kiểu: string (text/date/raw), boolean, hoặc string[] (tags/list). */
  value: string | boolean | string[];
  /** Vị trí bắt đầu của dòng khoá trong chuỗi `source` gốc (bao gồm nội dung dòng, chưa gồm newline kết thúc). */
  from: number;
  /** Vị trí kết thúc của đoạn thuộc tính (cuối dòng cuối cùng thuộc khoá này, trước `\n`/`\r\n`). */
  to: number;
  /** Gợi ý định dạng cũ cho list/tags (`inline` vs `block`) để giữ phong cách khi ghi lại. */
  listStyle?: "inline" | "block";
}

export interface ParsedFrontmatter {
  hasFrontmatter: boolean;
  /** Vị trí bắt đầu dòng đóng `---` (dùng để chèn thêm thuộc tính mới ngay phía trên nó). */
  closeLineStart: number;
  /** Số dòng (1-based) đầu tiên của thân bài sau frontmatter (0 nếu không có frontmatter). */
  bodyStartLineIndex: number;
  /** Chuỗi xuống dòng đang dùng trong file (`\n` hoặc `\r\n`). */
  eol: "\n" | "\r\n";
  entries: FrontmatterEntry[];
}

export interface TextRangePatch {
  from: number;
  to: number;
  insert: string;
}

interface LineSpan {
  text: string;
  from: number;
  to: number;
  eolLen: number;
}

function splitLineSpans(source: string): { lines: LineSpan[]; eol: "\n" | "\r\n" } {
  const lines: LineSpan[] = [];
  let eol: "\n" | "\r\n" = "\n";
  let seenEol = false;
  let pos = 0;
  const len = source.length;

  while (pos <= len) {
    const nl = source.indexOf("\n", pos);
    if (nl === -1) {
      lines.push({ text: source.slice(pos), from: pos, to: len, eolLen: 0 });
      break;
    }
    const isCrlf = nl > pos && source[nl - 1] === "\r";
    if (!seenEol) {
      eol = isCrlf ? "\r\n" : "\n";
      seenEol = true;
    }
    const lineEnd = isCrlf ? nl - 1 : nl;
    lines.push({
      text: source.slice(pos, lineEnd),
      from: pos,
      to: lineEnd,
      eolLen: isCrlf ? 2 : 1,
    });
    pos = nl + 1;
    if (pos === len) {
      lines.push({ text: "", from: len, to: len, eolLen: 0 });
      break;
    }
  }
  return { lines, eol };
}

function unquoteYamlScalar(raw: string): { text: string; quoted: boolean } {
  const s = raw.trim();
  if (s.length >= 2 && s.startsWith('"') && s.endsWith('"')) {
    return {
      text: s.slice(1, -1).replace(/\\"/g, '"').replace(/\\\\/g, "\\"),
      quoted: true,
    };
  }
  if (s.length >= 2 && s.startsWith("'") && s.endsWith("'")) {
    return {
      text: s.slice(1, -1).replace(/''/g, "'"),
      quoted: true,
    };
  }
  return { text: s, quoted: false };
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const YAML_SPECIAL_LITERAL_RE = /^(?:true|false|null|~|yes|no|on|off|-?\d+(?:\.\d+)?)$/i;

export function formatYamlScalar(value: string): string {
  if (value.length === 0) return '""';
  const needsQuote =
    value !== value.trim() ||
    YAML_SPECIAL_LITERAL_RE.test(value) ||
    /[:#\[\]{},&*!|>'"%@`\\\n\r]/.test(value) ||
    value.startsWith("-") ||
    value.startsWith("?");
  if (!needsQuote) return value;
  const escaped = value.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
  return `"${escaped}"`;
}

function parseInlineArray(raw: string): string[] | null {
  const trimmed = raw.trim();
  if (!trimmed.startsWith("[") || !trimmed.endsWith("]")) return null;
  const inner = trimmed.slice(1, -1).trim();
  if (!inner) return [];
  // Nếu chứa `{` hoặc `[` lồng nhau -> mảng phức tạp (raw)
  if (inner.includes("{") || inner.includes("[")) return null;

  const items: string[] = [];
  let cur = "";
  let quote: '"' | "'" | null = null;
  for (let i = 0; i < inner.length; i++) {
    const ch = inner[i];
    if (quote) {
      if (ch === "\\" && quote === '"' && i + 1 < inner.length) {
        cur += inner[i] + inner[i + 1];
        i++;
        continue;
      }
      if (ch === quote) quote = null;
      cur += ch;
    } else if (ch === '"' || ch === "'") {
      quote = ch;
      cur += ch;
    } else if (ch === ",") {
      const val = unquoteYamlScalar(cur).text.trim();
      if (val) items.push(val);
      cur = "";
    } else {
      cur += ch;
    }
  }
  const tail = unquoteYamlScalar(cur).text.trim();
  if (tail) items.push(tail);
  return items;
}

export function parseFrontmatterDocument(source: string): ParsedFrontmatter {
  const { lines, eol } = splitLineSpans(source);
  if (lines.length === 0 || lines[0].text.trim() !== "---") {
    return {
      hasFrontmatter: false,
      closeLineStart: 0,
      bodyStartLineIndex: 0,
      eol,
      entries: [],
    };
  }

  let endIdx = -1;
  for (let i = 1; i < lines.length; i++) {
    const t = lines[i].text.trim();
    if (t === "---" || t === "...") {
      endIdx = i;
      break;
    }
  }

  if (endIdx === -1) {
    return {
      hasFrontmatter: false,
      closeLineStart: 0,
      bodyStartLineIndex: 0,
      eol,
      entries: [],
    };
  }

  const entries: FrontmatterEntry[] = [];
  let i = 1;
  while (i < endIdx) {
    const line = lines[i];
    const trimmed = line.text.trim();
    if (!trimmed || trimmed.startsWith("#")) {
      i++;
      continue;
    }

    // Chỉ nhận top-level key (không thụt lề)
    if (line.text.startsWith(" ") || line.text.startsWith("\t")) {
      i++;
      continue;
    }

    const keyMatch = /^([A-Za-z0-9_-]+)\s*:(.*)$/.exec(line.text);
    if (!keyMatch) {
      i++;
      continue;
    }

    const key = keyMatch[1];
    const keyLower = key.toLowerCase();
    const restRaw = keyMatch[2].trim();
    const entryFrom = line.from;

    // Thu thập các dòng con thụt lề (hoặc dòng `- item` cùng cấp nếu restRaw rỗng) thuộc khoá này
    let lastLineIdx = i;
    let j = i + 1;
    while (j < endIdx) {
      const nextText = lines[j].text;
      const nextTrimmed = nextText.trim();
      if (!nextTrimmed) {
        // Dòng trống không thuộc block nếu dòng tiếp sau là top-level key
        break;
      }
      if (nextTrimmed.startsWith("#")) {
        // Comment đứng giữa các khoá: không gộp vào khoá hiện tại để không bị xoá khi sửa khoá
        break;
      }
      const isIndented = nextText.startsWith(" ") || nextText.startsWith("\t");
      const isSameLevelListItem = restRaw === "" && nextTrimmed.startsWith("- ");
      if (isIndented || isSameLevelListItem) {
        lastLineIdx = j;
        j++;
      } else {
        break;
      }
    }

    const entryTo = lines[lastLineIdx].to;
    const childLines = lines.slice(i + 1, lastLineIdx + 1).map((l) => l.text);

    // 1. Có dòng con -> phân biệt block list đơn giản vs map lồng nhau / block scalar
    if (childLines.length > 0) {
      const isBlockScalar = restRaw === "|" || restRaw === ">" || restRaw === "|-" || restRaw === ">-";
      const allSimpleListItems =
        !isBlockScalar &&
        restRaw === "" &&
        childLines.every((cl) => {
          const ct = cl.trim();
          if (!ct.startsWith("- ")) return false;
          const itemBody = ct.slice(2).trim();
          // Nếu item chứa `:` dạng object key (ví dụ `- name: foo`) -> phức tạp (raw)
          if (!itemBody.startsWith('"') && !itemBody.startsWith("'") && /^[A-Za-z0-9_-]+\s*:/.test(itemBody)) {
            return false;
          }
          return true;
        });

      if (allSimpleListItems) {
        const items = childLines
          .map((cl) => unquoteYamlScalar(cl.trim().slice(2)).text.trim())
          .filter(Boolean);
        entries.push({
          key,
          kind: keyLower === "tags" || keyLower === "tag" ? "tags" : "list",
          value:
            keyLower === "tags" || keyLower === "tag"
              ? items.map((t) => t.replace(/^#/, ""))
              : items,
          from: entryFrom,
          to: entryTo,
          listStyle: "block",
        });
      } else {
        entries.push({
          key,
          kind: "raw",
          value: source.slice(entryFrom, entryTo),
          from: entryFrom,
          to: entryTo,
        });
      }
      i = lastLineIdx + 1;
      continue;
    }

    // 2. Một dòng duy nhất
    if (keyLower === "tags" || keyLower === "tag") {
      const arr = parseInlineArray(restRaw);
      if (arr !== null) {
        entries.push({
          key,
          kind: "tags",
          value: arr.map((t) => t.replace(/^#/, "")),
          from: entryFrom,
          to: entryTo,
          listStyle: "inline",
        });
      } else if (!restRaw) {
        entries.push({
          key,
          kind: "tags",
          value: [],
          from: entryFrom,
          to: entryTo,
          listStyle: "inline",
        });
      } else {
        const items = restRaw
          .split(",")
          .map((p) => unquoteYamlScalar(p).text.trim().replace(/^#/, ""))
          .filter(Boolean);
        entries.push({
          key,
          kind: "tags",
          value: items,
          from: entryFrom,
          to: entryTo,
          listStyle: "inline",
        });
      }
      i = lastLineIdx + 1;
      continue;
    }

    if (restRaw.startsWith("[") && restRaw.endsWith("]")) {
      const arr = parseInlineArray(restRaw);
      if (arr !== null) {
        entries.push({
          key,
          kind: "list",
          value: arr,
          from: entryFrom,
          to: entryTo,
          listStyle: "inline",
        });
      } else {
        entries.push({
          key,
          kind: "raw",
          value: source.slice(entryFrom, entryTo),
          from: entryFrom,
          to: entryTo,
        });
      }
      i = lastLineIdx + 1;
      continue;
    }

    if (restRaw.startsWith("{") && restRaw.endsWith("}")) {
      entries.push({
        key,
        kind: "raw",
        value: source.slice(entryFrom, entryTo),
        from: entryFrom,
        to: entryTo,
      });
      i = lastLineIdx + 1;
      continue;
    }

    const { text, quoted } = unquoteYamlScalar(restRaw);
    if (!quoted && (text === "true" || text === "false")) {
      entries.push({
        key,
        kind: "boolean",
        value: text === "true",
        from: entryFrom,
        to: entryTo,
      });
    } else if (DATE_RE.test(text)) {
      entries.push({
        key,
        kind: "date",
        value: text,
        from: entryFrom,
        to: entryTo,
      });
    } else if (keyLower === "aliases" && !restRaw) {
      entries.push({
        key,
        kind: "list",
        value: [],
        from: entryFrom,
        to: entryTo,
        listStyle: "inline",
      });
    } else {
      entries.push({
        key,
        kind: "text",
        value: text,
        from: entryFrom,
        to: entryTo,
      });
    }

    i = lastLineIdx + 1;
  }

  return {
    hasFrontmatter: true,
    closeLineStart: lines[endIdx].from,
    bodyStartLineIndex: endIdx + 1,
    eol,
    entries,
  };
}

function serializePropertyLine(
  key: string,
  kind: Exclude<FrontmatterPropKind, "raw">,
  value: string | boolean | string[],
  eol: "\n" | "\r\n",
  listStyle: "inline" | "block" = "inline",
): string {
  if (kind === "boolean") {
    return `${key}: ${value ? "true" : "false"}`;
  }
  if (kind === "date") {
    const s = String(value).trim();
    return `${key}: ${s}`;
  }
  if (kind === "tags" || kind === "list") {
    const arr = Array.isArray(value) ? value.map((v) => v.trim()).filter(Boolean) : [];
    if (arr.length === 0) return `${key}: []`;
    if (listStyle === "block") {
      return `${key}:${eol}${arr.map((v) => `  - ${formatYamlScalar(v)}`).join(eol)}`;
    }
    return `${key}: [${arr.map(formatYamlScalar).join(", ")}]`;
  }
  return `${key}: ${formatYamlScalar(String(value))}`;
}

/** Tạo patch surgical cập nhật đúng đoạn [from, to] của một khoá có sẵn (không đụng comment hay khoá khác). */
export function buildUpdatePropertyPatch(
  source: string,
  key: string,
  nextValue: string | boolean | string[],
): TextRangePatch | null {
  const parsed = parseFrontmatterDocument(source);
  const entry = parsed.entries.find((e) => e.key === key);
  if (!entry || entry.kind === "raw") return null;

  const insert = serializePropertyLine(
    entry.key,
    entry.kind,
    nextValue,
    parsed.eol,
    entry.listStyle ?? "inline",
  );
  return { from: entry.from, to: entry.to, insert };
}

/** Tạo patch surgical xoá đúng đoạn của một khoá (kèm ký tự xuống dòng theo sau). */
export function buildDeletePropertyPatch(source: string, key: string): TextRangePatch | null {
  const parsed = parseFrontmatterDocument(source);
  const entry = parsed.entries.find((e) => e.key === key);
  if (!entry || entry.kind === "raw") return null;

  let to = entry.to;
  if (source.startsWith("\r\n", to)) to += 2;
  else if (source.startsWith("\n", to)) to += 1;

  return { from: entry.from, to, insert: "" };
}

/** Tạo patch surgical thêm thuộc tính mới vào cuối frontmatter (hoặc tạo khối frontmatter mới ở dòng 1). */
export function buildAddPropertyPatch(
  source: string,
  rawKey: string,
  kind: Exclude<FrontmatterPropKind, "raw">,
  value: string | boolean | string[],
): TextRangePatch | null {
  const key = rawKey.trim().replace(/[^A-Za-z0-9_-]/g, "");
  if (!key) return null;

  const parsed = parseFrontmatterDocument(source);
  const existing = parsed.entries.find((e) => e.key.toLowerCase() === key.toLowerCase());
  if (existing) {
    return buildUpdatePropertyPatch(source, existing.key, value);
  }

  const line = serializePropertyLine(key, kind, value, parsed.eol, "inline");
  if (parsed.hasFrontmatter) {
    return {
      from: parsed.closeLineStart,
      to: parsed.closeLineStart,
      insert: `${line}${parsed.eol}`,
    };
  }

  const eol = parsed.eol;
  return {
    from: 0,
    to: 0,
    insert: `---${eol}${line}${eol}---${eol}${eol}`,
  };
}

export function applyTextRangePatch(source: string, patch: TextRangePatch): string {
  return source.slice(0, patch.from) + patch.insert + source.slice(patch.to);
}
