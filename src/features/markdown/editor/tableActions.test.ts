import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { convertClipboardToGfmTable } from "./tableActions";

/**
 * Lightweight DOMParser test double for Node Vitest environment.
 * Supports tag nesting, comments, void tags, querySelectorAll, cloneNode, remove, and textContent.
 */
class MiniElement {
  tagName: string;
  children: Array<MiniElement | string> = [];
  parent: MiniElement | null = null;

  constructor(tagName: string) {
    this.tagName = tagName.toLowerCase();
  }

  append(child: MiniElement | string) {
    if (child instanceof MiniElement) {
      child.parent = this;
    }
    this.children.push(child);
  }

  remove() {
    if (!this.parent) return;
    const idx = this.parent.children.indexOf(this);
    if (idx !== -1) this.parent.children.splice(idx, 1);
    this.parent = null;
  }

  cloneNode(deep = false): MiniElement {
    const copy = new MiniElement(this.tagName);
    if (deep) {
      for (const ch of this.children) {
        copy.append(ch instanceof MiniElement ? ch.cloneNode(true) : ch);
      }
    }
    return copy;
  }

  get textContent(): string {
    return this.children
      .map((ch) => (ch instanceof MiniElement ? ch.textContent : ch))
      .join("");
  }

  private matchesSimple(tag: string): boolean {
    return this.tagName === tag.toLowerCase();
  }

  querySelectorAll(selector: string): MiniElement[] {
    const selectors = selector
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    const out: MiniElement[] = [];

    const visit = (node: MiniElement, ancestors: MiniElement[]) => {
      for (const ch of node.children) {
        if (!(ch instanceof MiniElement)) continue;
        for (const sel of selectors) {
          const parts = sel.split(/\s+/);
          if (parts.length === 1) {
            if (ch.matchesSimple(parts[0])) {
              out.push(ch);
              break;
            }
          } else if (parts.length === 2) {
            if (
              ch.matchesSimple(parts[1]) &&
              ancestors.some((a) => a.matchesSimple(parts[0]))
            ) {
              out.push(ch);
              break;
            }
          }
        }
        visit(ch, [...ancestors, ch]);
      }
    };

    visit(this, [this]);
    return out;
  }
}

const VOID_TAGS = new Set(["br", "hr", "img", "meta", "link", "input", "col"]);

function parseMiniHtml(html: string): {
  body: MiniElement;
  querySelectorAll: (selector: string) => MiniElement[];
} {
  const root = new MiniElement("document");
  const body = new MiniElement("body");
  root.append(body);

  // Strip comments
  const cleaned = html.replace(/<!--[\s\S]*?-->/g, "");
  const tokenRe = /<\/?([a-zA-Z0-9-]+)(?:\s[^>]*)?\/?>|[^<]+/g;
  const stack: MiniElement[] = [body];

  let m: RegExpExecArray | null;
  while ((m = tokenRe.exec(cleaned)) !== null) {
    const token = m[0];
    if (!token.startsWith("<")) {
      stack[stack.length - 1].append(token);
      continue;
    }
    const isClose = token.startsWith("</");
    const isSelfClose = token.endsWith("/>");
    const tag = m[1].toLowerCase();

    if (tag === "html" || tag === "body") continue;
    if (tag === "head") {
      if (!isClose) {
        const el = new MiniElement("head");
        root.append(el);
        stack.push(el);
      } else if (stack.length > 1 && stack[stack.length - 1].tagName === "head") {
        stack.pop();
      }
      continue;
    }

    if (isClose) {
      for (let i = stack.length - 1; i >= 1; i--) {
        if (stack[i].tagName === tag) {
          stack.length = i;
          break;
        }
      }
      continue;
    }

    const el = new MiniElement(tag);
    stack[stack.length - 1].append(el);
    if (!isSelfClose && !VOID_TAGS.has(tag)) {
      stack.push(el);
    }
  }

  return {
    body,
    querySelectorAll: (selector: string) => root.querySelectorAll(selector),
  };
}

class MiniDOMParser {
  parseFromString(html: string) {
    return parseMiniHtml(html);
  }
}

describe("convertClipboardToGfmTable", () => {
  const originalDomParser = globalThis.DOMParser;

  beforeEach(() => {
    (globalThis as unknown as { DOMParser: typeof MiniDOMParser }).DOMParser =
      MiniDOMParser;
  });

  afterEach(() => {
    if (originalDomParser) {
      globalThis.DOMParser = originalDomParser;
    } else {
      delete (globalThis as unknown as { DOMParser?: unknown }).DOMParser;
    }
  });

  it("returns null when HTML contains a table alongside headings/paragraphs (full Markdown document)", () => {
    const plain = [
      "# Topic 101: System Architecture",
      "",
      "## 101.1 Xác định và cấu hình thiết lập phần cứng",
      "",
      "### 2. Bảng lệnh",
      "",
      "| Lệnh | Công dụng |",
      "| :--- | :--- |",
      "| `lspci` | Liệt kê thiết bị PCI |",
      "| `lsusb` | Liệt kê thiết bị USB |",
      "",
      "### 3. File và thư mục quan trọng",
      "* `/proc/` — Hệ thống file ảo",
    ].join("\n");

    const html = `
      <h1>Topic 101: System Architecture</h1>
      <h2>101.1 Xác định và cấu hình thiết lập phần cứng</h2>
      <h3>2. Bảng lệnh</h3>
      <table>
        <thead><tr><th>Lệnh</th><th>Công dụng</th></tr></thead>
        <tbody>
          <tr><td><code>lspci</code></td><td>Liệt kê thiết bị PCI</td></tr>
          <tr><td><code>lsusb</code></td><td>Liệt kê thiết bị USB</td></tr>
        </tbody>
      </table>
      <h3>3. File và thư mục quan trọng</h3>
      <ul><li><code>/proc/</code> — Hệ thống file ảo</li></ul>
    `;

    expect(convertClipboardToGfmTable(plain, html)).toBeNull();
  });

  it("returns null when plainText is already a Markdown GFM table even if HTML is a table", () => {
    const plain = [
      "| Lệnh | Ví dụ |",
      "| :--- | :--- |",
      "| `lsusb` | `lsusb -v`<br>`lsusb -t` |",
    ].join("\n");

    const html = `
      <table>
        <tr><th>Lệnh</th><th>Ví dụ</th></tr>
        <tr><td><code>lsusb</code></td><td><code>lsusb -v</code><br><code>lsusb -t</code></td></tr>
      </table>
    `;

    expect(convertClipboardToGfmTable(plain, html)).toBeNull();
  });

  it("converts a pure HTML table (e.g. from Excel / Google Sheets) into a GFM table", () => {
    const plain = "Name\tScore\nAlice\t95\nBob\t88";
    const html = `
      <html>
        <head><meta charset="utf-8"><style>td { border: 1px solid #ccc; }</style></head>
        <body>
          <!--StartFragment-->
          <google-sheets-html-origin>
            <table>
              <tbody>
                <tr><th>Name</th><th>Score</th></tr>
                <tr><td>Alice</td><td>95</td></tr>
                <tr><td>Bob</td><td>88</td></tr>
              </tbody>
            </table>
          </google-sheets-html-origin>
          <!--EndFragment-->
        </body>
      </html>
    `;

    expect(convertClipboardToGfmTable(plain, html)).toBe(
      [
        "| Name  | Score |",
        "| ----- | ----- |",
        "| Alice | 95    |",
        "| Bob   | 88    |",
      ].join("\n"),
    );
  });

  it("converts pure TSV clipboard text into a GFM table", () => {
    const plain = "Col1\tCol2\nA\tB\nC\tD";
    expect(convertClipboardToGfmTable(plain)).toBe(
      [
        "| Col1 | Col2 |",
        "| ---- | ---- |",
        "| A    | B    |",
        "| C    | D    |",
      ].join("\n"),
    );
  });

  it("returns null for multi-line plain text where only some lines contain tabs", () => {
    const plain = "key\tvalue\nThis is a regular paragraph\nAnother line without tabs";
    expect(convertClipboardToGfmTable(plain)).toBeNull();
  });
});
