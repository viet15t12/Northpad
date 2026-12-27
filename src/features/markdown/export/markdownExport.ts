// Tiện ích xuất tài liệu Markdown (.md, .html) và in/xuất PDF qua iframe ẩn sạch chrome.

import { save } from "@tauri-apps/plugin-dialog";
import { isTauriRuntime } from "@/lib/api";
import { markdownApi } from "@/lib/markdownApi";

export function escapeHtmlText(input: string): string {
  return input
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

export function sanitizeExportFilename(title: string, ext: "md" | "html"): string {
  const withoutExt = title
    .trim()
    .replace(/\.(md|markdown|mdx|html|htm)$/i, "");
  const cleaned = withoutExt
    .replace(/[<>:"/\\|?*\u0000-\u001f]+/g, "-")
    .replace(/\s+/g, " ")
    .replace(/^-+|-+$/g, "")
    .trim();
  const base = cleaned || "tai-lieu";
  return `${base}.${ext}`;
}

export function buildStandaloneHtmlDocument(args: {
  title: string;
  bodyHtml: string;
  isDark?: boolean;
}): string {
  const safeTitle = escapeHtmlText(args.title.trim() || "Tài liệu Markdown");
  const dark = Boolean(args.isDark);
  const bg = dark ? "#0f172a" : "#ffffff";
  const fg = dark ? "#e2e8f0" : "#111827";
  const muted = dark ? "#94a3b8" : "#4b5563";
  const surface = dark ? "#1e293b" : "#f3f4f6";
  const border = dark ? "#334155" : "#d1d5db";
  const accent = dark ? "#60a5fa" : "#2563eb";

  return `<!doctype html>
<html lang="vi">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${safeTitle}</title>
  <style>
    :root { color-scheme: ${dark ? "dark" : "light"}; }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 32px 24px;
      background: ${bg};
      color: ${fg};
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      font-size: 15px;
      line-height: 1.7;
    }
    main { max-width: 820px; margin: 0 auto; }
    h1, h2, h3, h4, h5, h6 { margin: 1.4em 0 0.6em; line-height: 1.3; font-weight: 700; }
    h1 { font-size: 1.9em; border-bottom: 1px solid ${border}; padding-bottom: 0.3em; }
    h2 { font-size: 1.5em; border-bottom: 1px solid ${border}; padding-bottom: 0.25em; }
    h3 { font-size: 1.25em; }
    p { margin: 0.75em 0; }
    a { color: ${accent}; text-decoration: underline; }
    ul, ol { margin: 0.6em 0; padding-left: 1.6em; }
    blockquote {
      margin: 0.9em 0;
      padding: 0.4em 1em;
      border-left: 3px solid ${accent};
      background: ${surface};
      color: ${muted};
      border-radius: 0 6px 6px 0;
    }
    code {
      font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
      font-size: 0.88em;
      padding: 0.15em 0.35em;
      border-radius: 4px;
      background: ${surface};
    }
    pre {
      margin: 1em 0;
      padding: 0.9em 1em;
      overflow-x: auto;
      border-radius: 8px;
      border: 1px solid ${border};
      background: ${surface};
    }
    pre code { padding: 0; background: transparent; }
    kbd {
      display: inline-block;
      padding: 0.1em 0.42em;
      font-size: 0.85em;
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      background: ${surface};
      border: 1px solid ${border};
      border-bottom-width: 2px;
      border-radius: 5px;
    }
    table { width: 100%; border-collapse: collapse; margin: 1em 0; font-size: 0.92em; }
    th, td { border: 1px solid ${border}; padding: 0.45em 0.75em; text-align: left; }
    th { background: ${surface}; font-weight: 600; }
    img { max-width: 100%; height: auto; border-radius: 6px; }
    hr { border: 0; border-top: 1px solid ${border}; margin: 1.5em 0; }
    .md-mermaid-diagram { margin: 1.2em 0; text-align: center; }
    .md-mermaid-diagram svg { max-width: 100%; height: auto; }
    @media print {
      body { background: #ffffff !important; color: #111827 !important; padding: 0; font-size: 11.5pt; }
      main { max-width: none; }
      h1, h2, h3 { break-after: avoid; page-break-after: avoid; }
      pre, table, blockquote, .md-mermaid-diagram { break-inside: avoid; page-break-inside: avoid; }
    }
  </style>
</head>
<body>
  <main>${args.bodyHtml}</main>
</body>
</html>`;
}

export async function exportTextDocument(args: {
  title: string;
  content: string;
  ext: "md" | "html";
}): Promise<{ saved: boolean; path?: string }> {
  const filename = sanitizeExportFilename(args.title, args.ext);

  if (isTauriRuntime()) {
    const picked = await save({
      defaultPath: filename,
      filters: [
        args.ext === "md"
          ? { name: "Markdown", extensions: ["md"] }
          : { name: "HTML", extensions: ["html"] },
      ],
    });
    if (!picked) return { saved: false };
    await markdownApi.writeExportFile(picked, args.content);
    return { saved: true, path: picked };
  }

  const mime = args.ext === "md" ? "text/markdown;charset=utf-8" : "text/html;charset=utf-8";
  const blob = new Blob([args.content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return { saved: true, path: filename };
}

export function printStandaloneHtml(htmlDoc: string): void {
  const iframe = document.createElement("iframe");
  iframe.style.position = "fixed";
  iframe.style.width = "0";
  iframe.style.height = "0";
  iframe.style.border = "0";
  iframe.style.visibility = "hidden";
  iframe.setAttribute("aria-hidden", "true");

  let cleaned = false;
  const cleanup = () => {
    if (cleaned) return;
    cleaned = true;
    iframe.remove();
  };

  iframe.onload = () => {
    const win = iframe.contentWindow;
    if (!win) {
      cleanup();
      return;
    }
    win.addEventListener("afterprint", cleanup, { once: true });
    requestAnimationFrame(() => {
      try {
        win.focus();
        win.print();
      } finally {
        setTimeout(cleanup, 60_000);
      }
    });
  };

  iframe.srcdoc = htmlDoc;
  document.body.appendChild(iframe);
}
