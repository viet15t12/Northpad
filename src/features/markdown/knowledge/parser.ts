// Parser tri thức Markdown dùng chung quy tắc 100% với Rust (`src-tauri/src/markdown/index.rs`):
// - Trích wikilinks `[[target#heading|alias]]` (kể cả `\|` trong bảng GFM, quét tay không dùng lookbehind)
// - Trích `#tag` (Unicode `\p{L}\p{N}_/-`, cắt `-`/`/` cuối, yêu cầu ít nhất 1 chữ/gạch dưới) + frontmatter `tag:`/`tags:`
// - Trích heading `# ...` (ngoài code fence)
// - Bỏ qua hoàn toàn fenced code block (``` / ~~~) và inline code (`...`).

export interface MdIndexedHeading {
  text: string;
  lineNumber: number;
}

export interface MdExtractedLink {
  target: string;
  heading: string | null;
  alias: string | null;
  lineNumber: number;
  context: string;
}

export interface MdParsedKnowledge {
  headings: MdIndexedHeading[];
  links: MdExtractedLink[];
  tags: string[];
}

const TAG_CHAR_RE = /^[\p{L}\p{N}_/-]$/u;
const TAG_LETTER_OR_UNDERSCORE_RE = /[\p{L}_]/u;
const WHITESPACE_RE = /^\s$/;

function isTagChar(ch: string): boolean {
  return TAG_CHAR_RE.test(ch);
}

function isTagBoundaryBefore(ch: string | null): boolean {
  if (ch === null) return true;
  if (WHITESPACE_RE.test(ch)) return true;
  return ch === "(" || ch === "[" || ch === "{" || ch === "," || ch === ";";
}

export function normalizeTag(raw: string): string | null {
  let s = raw.trim();
  if (
    (s.startsWith('"') && s.endsWith('"') && s.length >= 2) ||
    (s.startsWith("'") && s.endsWith("'") && s.length >= 2)
  ) {
    s = s.slice(1, -1).trim();
  }
  if (s.startsWith("#")) {
    s = s.slice(1);
  }
  // Cắt dấu / ở đầu và - hoặc / ở cuối
  while (s.startsWith("/")) s = s.slice(1);
  while (s.endsWith("-") || s.endsWith("/")) s = s.slice(0, -1);
  if (!s) return null;

  for (const ch of s) {
    if (!isTagChar(ch)) return null;
  }
  if (!TAG_LETTER_OR_UNDERSCORE_RE.test(s)) return null;
  return s;
}

function pushUniqueTag(tags: string[], seen: Set<string>, raw: string): void {
  const norm = normalizeTag(raw);
  if (!norm) return;
  const key = norm.toLowerCase();
  if (!seen.has(key)) {
    seen.add(key);
    tags.push(norm);
  }
}

/** Tách một dòng thành các đoạn văn bản nằm NGOÀI inline code (`...`). */
function extractNonCodeSegments(line: string): string[] {
  const segments: string[] = [];
  let segStart = 0;
  let i = 0;
  const len = line.length;

  while (i < len) {
    if (line[i] === "`") {
      let tickCount = 0;
      while (i + tickCount < len && line[i + tickCount] === "`") {
        tickCount++;
      }
      // Tìm chuỗi backtick đóng có đúng độ dài `tickCount`
      let search = i + tickCount;
      let closePos = -1;
      while (search < len) {
        if (line[search] === "`") {
          let run = 0;
          while (search + run < len && line[search + run] === "`") {
            run++;
          }
          if (run === tickCount) {
            closePos = search;
            break;
          }
          search += run;
        } else {
          search++;
        }
      }

      if (closePos !== -1) {
        if (i > segStart) {
          segments.push(line.slice(segStart, i));
        }
        i = closePos + tickCount;
        segStart = i;
        continue;
      } else {
        i += tickCount;
        continue;
      }
    }
    i++;
  }

  if (segStart < len) {
    segments.push(line.slice(segStart));
  }
  return segments;
}

/** Quét tay wikilinks `[[...]]` trong một đoạn văn bản ngoài inline code (không dùng lookbehind)
 *  và trả về chuỗi đã che các vùng `[[...]]` bằng khoảng trắng để không nhận nhầm `#heading` thành `#tag`. */
function extractWikilinksFromSegment(
  segment: string,
  lineNumber: number,
  context: string,
  out: MdExtractedLink[],
): string {
  let i = 0;
  const len = segment.length;
  let masked = "";
  let lastCopied = 0;

  while (i + 1 < len) {
    if (segment[i] === "[" && segment[i + 1] === "[") {
      const prev = i > 0 ? segment[i - 1] : null;
      const closeIdx = segment.indexOf("]]", i + 2);
      if (closeIdx === -1) break;

      const inner = segment.slice(i + 2, closeIdx);
      if (prev !== "!" && prev !== "\\" && inner.length > 0 && !inner.includes("[")) {
        // Hỗ trợ cả `|` và `\|` (trong bảng GFM)
        const pipeIdx = inner.indexOf("|");
        let leftPart = inner;
        let alias: string | null = null;
        if (pipeIdx !== -1) {
          const escapedPipe = pipeIdx > 0 && inner[pipeIdx - 1] === "\\";
          leftPart = escapedPipe ? inner.slice(0, pipeIdx - 1) : inner.slice(0, pipeIdx);
          const rawAlias = inner.slice(pipeIdx + 1).trim();
          alias = rawAlias.length > 0 ? rawAlias : null;
        }

        const hashIdx = leftPart.indexOf("#");
        let targetRaw = leftPart;
        let heading: string | null = null;
        if (hashIdx !== -1) {
          targetRaw = leftPart.slice(0, hashIdx);
          const rawHeading = leftPart.slice(hashIdx + 1).trim();
          heading = rawHeading.length > 0 ? rawHeading : null;
        }

        const target = targetRaw.trim();
        if (target.length > 0) {
          out.push({
            target,
            heading,
            alias,
            lineNumber,
            context,
          });
        }
      }

      if (prev !== "\\") {
        masked += segment.slice(lastCopied, i) + " ";
        lastCopied = closeIdx + 2;
      }
      i = closeIdx + 2;
      continue;
    }
    i++;
  }

  masked += segment.slice(lastCopied);
  return masked;
}

/** Quét `#tag` trong một đoạn văn bản ngoài inline code. */
function extractTagsFromSegment(segment: string, tags: string[], seen: Set<string>): void {
  const chars = Array.from(segment);
  let i = 0;

  while (i < chars.length) {
    if (chars[i] === "#") {
      const prev = i > 0 ? chars[i - 1] : null;
      if (isTagBoundaryBefore(prev)) {
        let j = i + 1;
        while (j < chars.length && isTagChar(chars[j])) {
          j++;
        }
        if (j > i + 1) {
          const candidate = chars.slice(i + 1, j).join("");
          pushUniqueTag(tags, seen, candidate);
          i = j;
          continue;
        }
      }
    }
    i++;
  }
}

function parseFrontmatterTags(lines: string[], tags: string[], seen: Set<string>): number {
  if (lines.length === 0 || lines[0].trim() !== "---") return 0;
  let endIdx = -1;
  for (let i = 1; i < lines.length; i++) {
    const trimmed = lines[i].trim();
    if (trimmed === "---" || trimmed === "...") {
      endIdx = i;
      break;
    }
  }
  if (endIdx === -1) return 0;

  let inTagList = false;
  for (let i = 1; i < endIdx; i++) {
    const line = lines[i];
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;

    if (inTagList) {
      if (trimmed.startsWith("- ")) {
        pushUniqueTag(tags, seen, trimmed.slice(2));
        continue;
      } else if (line.startsWith(" ") || line.startsWith("\t")) {
        continue;
      } else {
        inTagList = false;
      }
    }

    const colonIdx = line.indexOf(":");
    if (colonIdx === -1) continue;
    const key = line.slice(0, colonIdx).trim().toLowerCase();
    if (key !== "tags" && key !== "tag") continue;

    const rest = line.slice(colonIdx + 1).trim();
    if (!rest) {
      inTagList = true;
      continue;
    }

    const inner =
      rest.startsWith("[") && rest.endsWith("]") ? rest.slice(1, -1) : rest;
    for (const part of inner.split(",")) {
      pushUniqueTag(tags, seen, part);
    }
  }

  return endIdx + 1;
}

function parseFenceOpen(trimmed: string): { ch: string; len: number } | null {
  if (trimmed.startsWith("```") || trimmed.startsWith("~~~")) {
    const ch = trimmed[0];
    let len = 0;
    while (len < trimmed.length && trimmed[len] === ch) len++;
    if (len >= 3) return { ch, len };
  }
  return null;
}

function isFenceClose(trimmed: string, fence: { ch: string; len: number }): boolean {
  let len = 0;
  while (len < trimmed.length && trimmed[len] === fence.ch) len++;
  return len >= fence.len && trimmed.slice(len).trim().length === 0;
}

export function parseMarkdownKnowledge(source: string): MdParsedKnowledge {
  const lines = source.split(/\r?\n/);
  const headings: MdIndexedHeading[] = [];
  const links: MdExtractedLink[] = [];
  const tags: string[] = [];
  const seenTags = new Set<string>();

  const startIdx = parseFrontmatterTags(lines, tags, seenTags);
  let activeFence: { ch: string; len: number } | null = null;

  for (let i = startIdx; i < lines.length; i++) {
    const line = lines[i];
    const trimmed = line.trim();
    const lineNumber = i + 1;

    if (activeFence) {
      if (isFenceClose(trimmed, activeFence)) {
        activeFence = null;
      }
      continue;
    }

    const opened = parseFenceOpen(trimmed);
    if (opened) {
      activeFence = opened;
      continue;
    }

    // Heading ATX: `#{1,6} text`
    const headingMatch = /^(#{1,6})\s+(.+?)\s*#*$/.exec(trimmed);
    if (headingMatch) {
      const text = headingMatch[2].trim();
      if (text) {
        headings.push({ text, lineNumber });
      }
    }

    const context = trimmed.slice(0, 220);
    const segments = extractNonCodeSegments(line);
    for (const seg of segments) {
      const outsideLinks = extractWikilinksFromSegment(seg, lineNumber, context, links);
      extractTagsFromSegment(outsideLinks, tags, seenTags);
    }
  }

  return { headings, links, tags };
}
