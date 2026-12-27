import { describe, expect, it, vi } from "vitest";
import {
  copyTextToClipboard,
  enhanceCodeBlocksInContainer,
  extractCodeLanguage,
} from "./codeBlockEnhance";
import { renderMarkdown } from "./markdownRenderer";

class FakeDomNode {
  tagName: string;
  className = "";
  type = "";
  title = "";
  textContent = "";
  innerHTML = "";
  dataset: Record<string, string> = {};
  attributes: Record<string, string> = {};
  children: FakeDomNode[] = [];
  parentNode: FakeDomNode | null = null;
  listeners: Record<string, Array<(ev: unknown) => void>> = {};
  ownerDocument: { createElement: (tag: string) => FakeDomNode };

  constructor(
    tagName: string,
    ownerDocument?: { createElement: (tag: string) => FakeDomNode },
  ) {
    this.tagName = tagName.toLowerCase();
    this.ownerDocument = ownerDocument ?? {
      createElement: (t: string) => new FakeDomNode(t, this.ownerDocument),
    };
  }

  appendChild(child: FakeDomNode) {
    if (child.parentNode) {
      const idx = child.parentNode.children.indexOf(child);
      if (idx !== -1) child.parentNode.children.splice(idx, 1);
    }
    child.parentNode = this;
    this.children.push(child);
    return child;
  }

  insertBefore(newNode: FakeDomNode, refNode: FakeDomNode) {
    newNode.parentNode = this;
    const idx = this.children.indexOf(refNode);
    if (idx === -1) this.children.push(newNode);
    else this.children.splice(idx, 0, newNode);
    return newNode;
  }

  setAttribute(k: string, v: string) {
    this.attributes[k] = v;
  }

  addEventListener(event: string, fn: (ev: unknown) => void) {
    (this.listeners[event] ??= []).push(fn);
  }

  click() {
    for (const fn of this.listeners.click ?? []) {
      fn({ preventDefault() {}, stopPropagation() {} });
    }
  }

  querySelectorAll(selector: string): FakeDomNode[] {
    const out: FakeDomNode[] = [];
    const visit = (node: FakeDomNode) => {
      for (const ch of node.children) {
        if (
          selector.startsWith(".")
            ? ch.className.split(/\s+/).includes(selector.slice(1))
            : ch.tagName === selector.toLowerCase()
        ) {
          out.push(ch);
        }
        visit(ch);
      }
    };
    visit(this);
    return out;
  }

  querySelector(selector: string): FakeDomNode | null {
    return this.querySelectorAll(selector)[0] ?? null;
  }
}

describe("codeBlockEnhance", () => {
  it("extracts language label cleanly from code className", () => {
    expect(extractCodeLanguage("hljs language-typescript")).toBe("typescript");
    expect(extractCodeLanguage("language-shell")).toBe("shell");
    expect(extractCodeLanguage("language-c++")).toBe("c++");
    expect(extractCodeLanguage("language-plaintext")).toBe("");
    expect(extractCodeLanguage("")).toBe("");
  });

  it("keeps renderMarkdown HTML clean without interactive copy buttons", async () => {
    const res = await renderMarkdown("```ts\nconst x = 1;\n```");
    expect(res.html).not.toContain("<button");
    expect(res.html).toContain("language-ts");
  });

  it("enhances pre>code idempotently, preserves header after cleanup, and handles clipboard errors", async () => {
    const container = new FakeDomNode("div");
    const pre = container.ownerDocument.createElement("pre");
    const code = container.ownerDocument.createElement("code");
    code.className = "hljs language-bash";
    code.textContent = "echo hello";
    pre.appendChild(code);
    container.appendChild(pre);

    const copyOk = vi.fn(async () => true);
    const cleanup1 = enhanceCodeBlocksInContainer(
      container as unknown as HTMLElement,
      copyOk,
    );

    // Calling again (e.g. idempotent check) must not duplicate toolbar
    enhanceCodeBlocksInContainer(container as unknown as HTMLElement, copyOk);
    expect(container.querySelectorAll(".md-code-toolbar")).toHaveLength(1);
    expect(container.querySelectorAll(".md-code-dot")).toHaveLength(3);
    expect(container.querySelector(".md-code-lang")?.textContent).toBe("bash");

    // Clicking copy copies ONLY code.textContent
    const btn = container.querySelector(".md-code-copy-btn")!;
    expect(btn.innerHTML).toContain("<svg");
    btn.click();
    await Promise.resolve();
    expect(copyOk).toHaveBeenCalledWith("echo hello");
    expect(btn.dataset.copyState).toBe("ok");
    expect(btn.attributes["aria-label"]).toBe("Đã sao chép");

    // Cleanup only cancels timers, does NOT remove header
    cleanup1();
    expect(container.querySelectorAll(".md-code-toolbar")).toHaveLength(1);

    // Test clipboard error path on a fresh block
    const container2 = new FakeDomNode("div");
    const pre2 = container2.ownerDocument.createElement("pre");
    const code2 = container2.ownerDocument.createElement("code");
    code2.textContent = "fail code";
    pre2.appendChild(code2);
    container2.appendChild(pre2);

    const copyFail = vi.fn(async () => false);
    const cleanup2 = enhanceCodeBlocksInContainer(
      container2 as unknown as HTMLElement,
      copyFail,
    );
    const btn2 = container2.querySelector(".md-code-copy-btn")!;
    btn2.click();
    await Promise.resolve();
    expect(btn2.textContent).toBe("Lỗi sao chép");
    expect(btn2.dataset.copyState).toBe("error");
    cleanup2();
  });

  it("copyTextToClipboard catches rejected clipboard calls without throwing", async () => {
    const ok = await copyTextToClipboard("abc");
    expect(typeof ok).toBe("boolean");
  });
});
