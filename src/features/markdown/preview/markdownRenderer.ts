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
  assetBaseUrl?: string;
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

      // Cho phép checkbox tương tác trong preview bằng cách gắn data-task-line
      if (
        el.tagName === "input" &&
        el.properties.type === "checkbox" &&
        el.position?.start?.line
      ) {
        el.properties.disabled = false;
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
    a: ["href", "title", "id", "className"],
    svg: ["xmlns", "width", "height", "viewBox", "preserveAspectRatio"],
    path: ["d"],
    line: ["x1", "y1", "x2", "y2", "stroke", "strokeWidth"],
    math: ["xmlns", "display"],
    annotation: ["encoding"],
  },
};

const baseProcessor = unified()
  .use(remarkParse)
  .use(remarkFrontmatter, ["yaml"])
  .use(remarkGfm)
  .use(remarkMath)
  .use(remarkRehype, { allowDangerousHtml: true })
  .use(rehypeRaw)
  .use(rehypeSourceLinesAndAnchors)
  .use(rehypeKatex, { strict: false, throwOnError: false })
  .use(rehypeHighlight, { detect: false, ignoreMissing: true })
  .use(rehypeSanitize, SANITIZE_SCHEMA)
  .use(rehypeStrictColorStyle)
  .use(rehypeStringify);

export async function renderMarkdown(
  source: string,
  _options: RenderMarkdownOptions = {},
): Promise<RenderedMarkdown> {
  const hasMath = /\$[^$\n]+\$|\$\$[\s\S]+?\$\$/.test(source);
  if (hasMath) {
    await ensureKatexCss();
  }
  const { frontmatter } = parseSimpleYamlFrontmatter(source);
  const file = await baseProcessor.process(source);
  return {
    html: String(file),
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
