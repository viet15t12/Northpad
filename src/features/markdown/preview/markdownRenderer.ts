// Pipeline render Markdown dùng chung giữa App Preview và Browser Live Preview:
// E0 (GFM + highlight code), E1 (KaTeX lazy-loaded), E2 (Frontmatter YAML gọn, footnote, heading anchor),
// gắn `data-source-line` cho sync scroll 2 chiều và luôn đi qua `rehype-sanitize` chặt chẽ.

import { unified } from "unified";
import remarkParse from "remark-parse";
import remarkFrontmatter from "remark-frontmatter";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import remarkRehype from "remark-rehype";
import rehypeRaw from "rehype-raw";
import rehypeKatex from "rehype-katex";
import rehypeHighlight from "rehype-highlight";
import rehypeSanitize, { defaultSchema } from "rehype-sanitize";
import rehypeStringify from "rehype-stringify";
import { visit } from "unist-util-visit";

export interface RenderMarkdownOptions {
  resolveAssetUrl?: (relPath: string) => string;
  isDark?: boolean;
  /** Kiểm tra target wikilink có tồn tại trong index không để phân biệt link hợp lệ / chưa có file. */
  isWikilinkResolved?: (target: string) => boolean;
  /** Khi render cho Browser Live Preview: wikilink hiển thị chỉ đọc, không bấm chuyển tab. */
  browserPreviewMode?: boolean;
}

export interface RenderedMarkdown {
  html: string;
  frontmatter: Record<string, string> | null;
  hasMath: boolean;
}

let katexCssLoaded = false;

export async function ensureKatexCss(): Promise<void> {
  if (katexCssLoaded) return;
  katexCssLoaded = true;
  await import("katex/dist/katex.min.css");
}

// Chỉ cho phép màu hợp lệ: HEX, rgb()/rgba(), hsl()/hsla(), hoặc tên màu CSS cơ bản (chặn url(), expression(), position...)
const SAFE_COLOR_VALUE_RE =
  /^(#[0-9a-f]{3,8}|rgba?\(\s*\d{1,3}%?\s*,\s*\d{1,3}%?\s*,\s*\d{1,3}%?(?:\s*,\s*(?:0|1|0?\.\d+))?\s*\)|hsla?\(\s*\d{1,3}(?:deg)?\s*,\s*\d{1,3}%\s*,\s*\d{1,3}%(?:\s*,\s*(?:0|1|0?\.\d+))?\s*\)|[a-z]{3,20})$/i;

export function sanitizeInlineColorStyle(rawStyle: string): string | null {
  const safeParts: string[] = [];
  for (const decl of rawStyle.split(";")) {
    const idx = decl.indexOf(":");
    if (idx === -1) continue;
    const prop = decl.slice(0, idx).trim().toLowerCase();
    const val = decl.slice(idx + 1).trim();
    if ((prop === "color" || prop === "background-color") && SAFE_COLOR_VALUE_RE.test(val)) {
      safeParts.push(`${prop}:${val}`);
    }
  }
  return safeParts.length > 0 ? safeParts.join(";") : null;
}

function parseSimpleYamlFrontmatter(source: string): {
  frontmatter: Record<string, string> | null;
  bodyStartLine: number;
} {
  if (!source.startsWith("---\n") && !source.startsWith("---\r\n")) {
    return { frontmatter: null, bodyStartLine: 1 };
  }
  const endMatch = /\r?\n---(?:\r?\n|$)/.exec(source.slice(4));
  if (!endMatch) return { frontmatter: null, bodyStartLine: 1 };
  const rawYaml = source.slice(4, 4 + endMatch.index);
  const record: Record<string, string> = {};
  for (const line of rawYaml.split(/\r?\n/)) {
    const m = /^([A-Za-z0-9_-]+)\s*:\s*(.*)$/.exec(line.trim());
    if (m) {
      record[m[1]] = m[2].replace(/^['"]|['"]$/g, "");
    }
  }
  const consumed = source.slice(0, 4 + endMatch.index + endMatch[0].length);
  const bodyStartLine = consumed.split(/\r?\n/).length;
  return {
    frontmatter: Object.keys(record).length > 0 ? record : null,
    bodyStartLine,
  };
}

function slugifyHeading(text: string): string {
  return text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9\s-]/g, "")
    .trim()
    .replace(/\s+/g, "-");
}

function extractText(node: unknown): string {
  if (!node || typeof node !== "object") return "";
  const n = node as { type?: string; value?: string; children?: unknown[] };
  if (n.type === "text" && typeof n.value === "string") return n.value;
  if (Array.isArray(n.children)) return n.children.map(extractText).join("");
  return "";
}

/** Plugin rehype: gắn `data-source-line` cho các block và tạo anchor id cho heading. */
function rehypeSourceLinesAndAnchors() {
  return (tree: unknown) => {
    const slugCounts = new Map<string, number>();
    visit(tree as Parameters<typeof visit>[0], "element", (node: unknown) => {
      const el = node as {
        tagName?: string;
        properties?: Record<string, unknown>;
        position?: { start?: { line?: number } };
      };
      if (!el.properties) el.properties = {};

      if (el.position?.start?.line) {
        el.properties["dataSourceLine"] = el.position.start.line;
      }

      if (el.tagName && /^h[1-6]$/.test(el.tagName) && !el.properties.id) {
        const base = slugifyHeading(extractText(el)) || "section";
        const count = slugCounts.get(base) ?? 0;
        slugCounts.set(base, count + 1);
        el.properties.id = count === 0 ? base : `${base}-${count}`;
      }

      // Cho phép checkbox tương tác trong preview bằng cách gắn data-task-line và gỡ disabled
      if (
        el.tagName === "input" &&
        el.properties.type === "checkbox" &&
        el.position?.start?.line
      ) {
        delete el.properties.disabled;
        el.properties["dataTaskLine"] = el.position.start.line;
      }
    });
  };
}

/** Plugin rehype: lọc thuộc tính `style` trên `span`/`mark` theo allow-list chặt (chỉ color & background-color). */
function rehypeStrictColorStyle() {
  return (tree: unknown) => {
    visit(tree as Parameters<typeof visit>[0], "element", (node: unknown) => {
      const el = node as {
        tagName?: string;
        properties?: Record<string, unknown>;
      };
      if (!el.properties || !("style" in el.properties)) return;

      // Giữ style của KaTeX (nằm trong phần tử có class katex*)
      const cls = el.properties.className;
      const classList = Array.isArray(cls) ? cls.map(String) : typeof cls === "string" ? [cls] : [];
      const isKatexNode = classList.some(
        (c) =>
          c.startsWith("katex") ||
          c.startsWith("mord") ||
          c.startsWith("strut") ||
          c.startsWith("vlist") ||
          c.startsWith("pstrut") ||
          c.startsWith("mfrac") ||
          c.startsWith("sqrt") ||
          c.startsWith("sizing") ||
          c.startsWith("mspace") ||
          c.startsWith("accent") ||
          c.startsWith("op-limits") ||
          c.startsWith("delimsizing") ||
          c.startsWith("nulldelimiter") ||
          c.startsWith("frac-line") ||
          c.startsWith("svg-align") ||
          c.startsWith("hide-tail") ||
          c.startsWith("overline") ||
          c.startsWith("underline") ||
          c.startsWith("arraycolsep") ||
          c.startsWith("col-align") ||
          c.startsWith("mtable"),
      );
      if (isKatexNode) return;

      if (el.tagName === "span" || el.tagName === "mark") {
        const cleaned = sanitizeInlineColorStyle(String(el.properties.style ?? ""));
        if (cleaned) {
          el.properties.style = cleaned;
        } else {
          delete el.properties.style;
        }
      } else {
        delete el.properties.style;
      }
    });
  };
}

// Schema sanitize mở rộng an toàn cho GFM + KaTeX + highlight.js + span/mark style (đã qua rehypeStrictColorStyle)
const SANITIZE_SCHEMA = {
  ...defaultSchema,
  tagNames: [
    ...(defaultSchema.tagNames ?? []),
    "mark",
    "math",
    "semantics",
    "mrow",
    "mi",
    "mo",
    "mn",
    "msup",
    "msub",
    "msubsup",
    "mfrac",
    "msqrt",
    "mroot",
    "mtable",
    "mtr",
    "mtd",
    "mtext",
    "mspace",
    "mover",
    "munder",
    "munderover",
    "annotation",
    "svg",
    "path",
    "line",
  ],
  attributes: {
    ...defaultSchema.attributes,
    "*": [
      ...(defaultSchema.attributes?.["*"] ?? []),
      "className",
      "dataSourceLine",
      "dataTaskLine",
      "ariaHidden",
    ],
    span: ["className", "style", "ariaHidden", "dataSourceLine"],
    mark: ["className", "style", "dataSourceLine"],
    code: ["className", "dataSourceLine"],
    input: ["type", "checked", "disabled", "dataTaskLine"],
    a: ["href", "title", "id", "className", "dataWikilinkTarget", "dataWikilinkHeading"],
    svg: ["xmlns", "width", "height", "viewBox", "preserveAspectRatio"],
    path: ["d"],
    line: ["x1", "y1", "x2", "y2", "stroke", "strokeWidth"],
    math: ["xmlns", "display"],
    annotation: ["encoding"],
  },
};

const EMOJI_MAP: Record<string, string> = {
  smile: "😄",
  grin: "😁",
  joy: "😂",
  wink: "😉",
  heart: "❤️",
  fire: "🔥",
  rocket: "🚀",
  sparkles: "✨",
  star: "⭐",
  tada: "🎉",
  bulb: "💡",
  memo: "📝",
  book: "📖",
  books: "📚",
  bookmark: "🔖",
  check: "✅",
  white_check_mark: "✅",
  heavy_check_mark: "✔️",
  x: "❌",
  warning: "⚠️",
  info: "ℹ️",
  question: "❓",
  exclamation: "❗",
  bug: "🐛",
  wrench: "🔧",
  hammer: "🔨",
  gear: "⚙️",
  lock: "🔒",
  key: "🔑",
  pin: "📌",
  pushpin: "📌",
  calendar: "📅",
  clock: "🕒",
  hourglass: "⏳",
  thumbsup: "👍",
  "+1": "👍",
  thumbsdown: "👎",
  "-1": "👎",
  clap: "👏",
  eyes: "👀",
  "100": "💯",
  zap: "⚡",
  package: "📦",
  folder: "📁",
  page_facing_up: "📄",
  link: "🔗",
};

const EMOJI_RE = /:([a-z0-9_+-]+):/gi;

const CALLOUT_META: Record<string, { label: string; icon: string }> = {
  note: { label: "Ghi chú", icon: "ℹ️" },
  tip: { label: "Mẹo", icon: "💡" },
  important: { label: "Quan trọng", icon: "📌" },
  warning: { label: "Cảnh báo", icon: "⚠️" },
  caution: { label: "Lưu ý rủi ro", icon: "🛑" },
};

/** Plugin rehype E3: chuyển blockquote `> [!NOTE]` / `[!WARNING]`... thành Callout chuẩn GitHub. */
function rehypeGithubCallouts() {
  return (tree: unknown) => {
    visit(tree as Parameters<typeof visit>[0], "element", (node: unknown) => {
      const el = node as {
        tagName?: string;
        properties?: Record<string, unknown>;
        children?: Array<{
          type?: string;
          tagName?: string;
          value?: string;
          properties?: Record<string, unknown>;
          children?: Array<{ type?: string; value?: string; tagName?: string }>;
        }>;
      };
      if (el.tagName !== "blockquote" || !Array.isArray(el.children)) return;
      const firstP = el.children.find((c) => c.type === "element" && c.tagName === "p");
      if (!firstP || !Array.isArray(firstP.children) || firstP.children.length === 0) return;
      const firstChild = firstP.children[0];
      if (firstChild.type !== "text" || typeof firstChild.value !== "string") return;

      const match = /^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\](?:\r?\n|\s+|$)/i.exec(
        firstChild.value,
      );
      if (!match) return;

      const kind = match[1].toLowerCase();
      const meta = CALLOUT_META[kind];
      if (!meta) return;

      firstChild.value = firstChild.value.slice(match[0].length);
      if (firstChild.value === "" && firstP.children.length === 1) {
        el.children = el.children.filter((c) => c !== firstP);
      }

      if (!el.properties) el.properties = {};
      el.properties.className = ["md-callout", `md-callout-${kind}`];
      el.children.unshift({
        type: "element",
        tagName: "div",
        properties: { className: ["md-callout-title"] },
        children: [{ type: "text", value: `${meta.icon} ${meta.label}` }],
      });
    });
  };
}

/** Plugin rehype E3: thay thế emoji shortcode `:smile:` trong text node (bỏ qua code/pre/math). */
function rehypeEmojiShortcodes() {
  return (tree: unknown) => {
    const walk = (node: unknown, inCode: boolean) => {
      if (!node || typeof node !== "object") return;
      const n = node as {
        type?: string;
        tagName?: string;
        value?: string;
        children?: unknown[];
      };
      const nextInCode =
        inCode || n.tagName === "code" || n.tagName === "pre" || n.tagName === "math";
      if (n.type === "text" && !nextInCode && typeof n.value === "string" && n.value.includes(":")) {
        n.value = n.value.replace(EMOJI_RE, (full, code: string) => {
          return EMOJI_MAP[code.toLowerCase()] ?? full;
        });
      }
      if (Array.isArray(n.children)) {
        for (const child of n.children) walk(child, nextInCode);
      }
    };
    walk(tree, false);
  };
}

/** Plugin rehype: rewrite đường dẫn ảnh tương đối sang `esach-md://` hoặc URL của Browser Preview. */
function rehypeRewriteRelativeImages() {
  return (tree: unknown, file: { data?: Record<string, unknown> }) => {
    const resolveAssetUrl = file?.data?.resolveAssetUrl as
      | ((relPath: string) => string)
      | undefined;
    if (!resolveAssetUrl) return;
    visit(tree as Parameters<typeof visit>[0], "element", (node: unknown) => {
      const el = node as { tagName?: string; properties?: Record<string, unknown> };
      if (el.tagName !== "img" || !el.properties) return;
      const src = typeof el.properties.src === "string" ? el.properties.src.trim() : "";
      if (
        !src ||
        /^(https?:|data:|blob:|esach-md:|asset:)/i.test(src) ||
        src.startsWith("//")
      ) {
        return;
      }
      el.properties.src = resolveAssetUrl(src);
    });
  };
}

/** Plugin rehype: chuyển wikilink `[[target#heading|alias]]` (và `\|` trong bảng GFM) thành thẻ link hoặc span chỉ đọc. */
function rehypeWikilinks() {
  return (tree: unknown, file: { data?: Record<string, unknown> }) => {
    const isWikilinkResolved = file?.data?.isWikilinkResolved as
      | ((target: string) => boolean)
      | undefined;
    const browserPreviewMode = Boolean(file?.data?.browserPreviewMode);

    const walk = (node: unknown, skip: boolean) => {
      if (!node || typeof node !== "object") return;
      const n = node as {
        type?: string;
        tagName?: string;
        value?: string;
        children?: unknown[];
      };
      const nextSkip =
        skip ||
        n.tagName === "code" ||
        n.tagName === "pre" ||
        n.tagName === "math" ||
        n.tagName === "a";

      if (!Array.isArray(n.children)) return;

      if (nextSkip) {
        for (const child of n.children) walk(child, true);
        return;
      }

      const nextChildren: unknown[] = [];
      let changed = false;

      for (const child of n.children) {
        const c = child as { type?: string; value?: string };
        if (c.type === "text" && typeof c.value === "string" && c.value.includes("[[")) {
          const text = c.value;
          const parts: unknown[] = [];
          let lastIdx = 0;
          let i = 0;

          while (i + 1 < text.length) {
            if (text[i] === "[" && text[i + 1] === "[") {
              const prev = i > 0 ? text[i - 1] : null;
              const closeIdx = text.indexOf("]]", i + 2);
              if (closeIdx === -1) break;

              const inner = text.slice(i + 2, closeIdx);
              if (prev !== "!" && prev !== "\\" && inner.length > 0 && !inner.includes("[")) {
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
                  if (i > lastIdx) {
                    parts.push({ type: "text", value: text.slice(lastIdx, i) });
                  }
                  const display = alias ?? (heading ? `${target} › ${heading}` : target);
                  const resolved = isWikilinkResolved ? isWikilinkResolved(target) : true;
                  const classNames = ["md-wikilink"];
                  if (!resolved) classNames.push("md-wikilink-unresolved");
                  if (browserPreviewMode) {
                    classNames.push("md-wikilink-readonly");
                    parts.push({
                      type: "element",
                      tagName: "span",
                      properties: { className: classNames },
                      children: [{ type: "text", value: display }],
                    });
                  } else {
                    parts.push({
                      type: "element",
                      tagName: "a",
                      properties: {
                        href: "#wikilink",
                        className: classNames,
                        title: resolved
                          ? `Mở ${target}${heading ? `#${heading}` : ""}`
                          : `Chưa tồn tại: ${target} (bấm để tạo mới)`,
                        dataWikilinkTarget: target,
                        ...(heading ? { dataWikilinkHeading: heading } : {}),
                      },
                      children: [{ type: "text", value: display }],
                    });
                  }
                  changed = true;
                  lastIdx = closeIdx + 2;
                  i = closeIdx + 2;
                  continue;
                }
              }
              i = closeIdx + 2;
              continue;
            }
            i++;
          }

          if (parts.length > 0) {
            if (lastIdx < text.length) {
              parts.push({ type: "text", value: text.slice(lastIdx) });
            }
            nextChildren.push(...parts);
            continue;
          }
        }

        walk(child, false);
        nextChildren.push(child);
      }

      if (changed) {
        n.children = nextChildren;
      }
    };

    walk(tree, false);
  };
}

const baseProcessor = unified()
  .use(remarkParse)
  .use(remarkFrontmatter, ["yaml"])
  .use(remarkGfm)
  .use(remarkMath)
  .use(remarkRehype, { allowDangerousHtml: true })
  .use(rehypeRaw)
  .use(rehypeSourceLinesAndAnchors)
  .use(rehypeGithubCallouts)
  .use(rehypeEmojiShortcodes)
  .use(rehypeWikilinks)
  .use(rehypeKatex, { strict: false, throwOnError: false })
  .use(rehypeHighlight, { detect: false, ignoreMissing: true })
  .use(rehypeSanitize, SANITIZE_SCHEMA)
  .use(rehypeStrictColorStyle)
  .use(rehypeRewriteRelativeImages)
  .use(rehypeStringify);

let mermaidCounter = 0;

function decodeHtmlEntities(input: string): string {
  return input
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&amp;", "&")
    .replaceAll("&quot;", '"')
    .replaceAll("&#39;", "'");
}

/** E4: Lazy-load Mermaid chỉ khi HTML thực sự chứa block ```mermaid, render SVG an toàn (securityLevel: strict). */
async function renderMermaidBlocksInHtml(html: string, isDark: boolean): Promise<string> {
  if (!html.includes("language-mermaid")) return html;
  const mermaidMod = await import("mermaid");
  const mermaid = mermaidMod.default;
  mermaid.initialize({
    startOnLoad: false,
    securityLevel: "strict",
    theme: isDark ? "dark" : "default",
  });

  const blockRe =
    /<pre(?:\s+[^>]*)?>\s*<code[^>]*class="[^"]*language-mermaid[^"]*"[^>]*>([\s\S]*?)<\/code>\s*<\/pre>/gi;

  const matches = Array.from(html.matchAll(blockRe));
  if (matches.length === 0) return html;

  let result = "";
  let lastIndex = 0;
  for (const m of matches) {
    const start = m.index ?? 0;
    result += html.slice(lastIndex, start);
    lastIndex = start + m[0].length;
    const code = decodeHtmlEntities(m[1]).trim();
    const id = `np-mermaid-${++mermaidCounter}`;
    try {
      const { svg } = await mermaid.render(id, code);
      result += `<div class="md-mermaid-diagram">${svg}</div>`;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      const safeMsg = msg
        .replaceAll("&", "&amp;")
        .replaceAll("<", "&lt;")
        .replaceAll(">", "&gt;");
      result += `<div class="md-mermaid-error"><strong>Lỗi cú pháp Mermaid:</strong> ${safeMsg}</div>`;
    }
  }
  result += html.slice(lastIndex);
  return result;
}

export async function renderMarkdown(
  source: string,
  options: RenderMarkdownOptions = {},
): Promise<RenderedMarkdown> {
  const hasMath = /\$[^$\n]+\$|\$\$[\s\S]+?\$\$/.test(source);
  if (hasMath) {
    await ensureKatexCss();
  }
  const { frontmatter } = parseSimpleYamlFrontmatter(source);
  let html = String(
    await baseProcessor.process({
      value: source,
      data: {
        ...(options.resolveAssetUrl ? { resolveAssetUrl: options.resolveAssetUrl } : {}),
        ...(options.isWikilinkResolved ? { isWikilinkResolved: options.isWikilinkResolved } : {}),
        browserPreviewMode: Boolean(options.browserPreviewMode),
      },
    }),
  );

  html = await renderMermaidBlocksInHtml(html, Boolean(options.isDark));

  return {
    html,
    frontmatter,
    hasMath,
  };
}

export async function renderMarkdownToHtml(
  source: string,
  options: RenderMarkdownOptions = {},
): Promise<string> {
  const res = await renderMarkdown(source, options);
  return res.html;
}
