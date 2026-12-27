import { describe, expect, it } from "vitest";
import {
  buildStandaloneHtmlDocument,
  sanitizeExportFilename,
} from "./markdownExport";
import {
  deriveTitleFromUrl,
  sanitizeImportedMarkdown,
  validateImportUrl,
} from "./urlImport";

describe("markdownExport helpers", () => {
  it("sanitizes filenames without duplicating extensions", () => {
    expect(sanitizeExportFilename("Topic 101.md", "md")).toBe("Topic 101.md");
    expect(sanitizeExportFilename("Topic 101.md", "html")).toBe("Topic 101.html");
    expect(sanitizeExportFilename("Note: a/b*c?", "md")).toBe("Note- a-b-c.md");
    expect(sanitizeExportFilename("   ", "html")).toBe("tai-lieu.html");
  });

  it("builds a self-contained HTML5 document with escaped title and no scripts", () => {
    const html = buildStandaloneHtmlDocument({
      title: `My <script>Doc</script>`,
      bodyHtml: `<p>Hello</p>`,
      isDark: false,
    });
    expect(html).toContain("<!doctype html>");
    expect(html).toContain("<title>My &lt;script&gt;Doc&lt;/script&gt;</title>");
    expect(html).toContain("<main><p>Hello</p></main>");
    expect(html).toContain("@media print");
    expect(html).not.toContain("<script>");
  });
});

describe("urlImport helpers", () => {
  it("allows public http/https URLs and blocks non-http schemes and private/local hosts", () => {
    expect(validateImportUrl("https://raw.githubusercontent.com/user/repo/main/README.md").ok).toBe(
      true,
    );
    expect(validateImportUrl("file:///etc/passwd").ok).toBe(false);
    expect(validateImportUrl("javascript:alert(1)").ok).toBe(false);
    expect(validateImportUrl("http://localhost:3000/test.md").ok).toBe(false);
    expect(validateImportUrl("http://127.0.0.1/secret.md").ok).toBe(false);
    expect(validateImportUrl("http://192.168.1.10/doc.md").ok).toBe(false);
    expect(validateImportUrl("http://169.254.169.254/latest/meta-data").ok).toBe(false);
    expect(validateImportUrl("http://[::1]/doc.md").ok).toBe(false);
  });

  it("sanitizes dangerous HTML tags, event handlers, and javascript: links in imported Markdown", () => {
    const dirty = [
      "# Safe Title",
      "<script>alert('xss')</script>",
      "<iframe src=\"https://evil.com\"></iframe>",
      `<img src="https://example.com/a.png" onerror="alert(1)" />`,
      "[Click](javascript:alert(1))",
      `<a href="javascript:steal()">Bad</a>`,
      "Normal **Markdown** stays intact.",
    ].join("\n");

    const clean = sanitizeImportedMarkdown(dirty);
    expect(clean).toContain("# Safe Title");
    expect(clean).toContain("Normal **Markdown** stays intact.");
    expect(clean).not.toContain("<script");
    expect(clean).not.toContain("<iframe");
    expect(clean).not.toContain("onerror=");
    expect(clean).not.toContain("javascript:");
  });

  it("derives title from H1 heading or URL path fallback", () => {
    expect(deriveTitleFromUrl("https://example.com/raw/doc.md", "# My Guide\nBody")).toBe(
      "My Guide",
    );
    expect(deriveTitleFromUrl("https://example.com/raw/linux-notes.md", "No heading")).toBe(
      "linux-notes",
    );
  });
});
