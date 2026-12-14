// Pipeline render dùng chung giữa App Preview và Browser Live Preview:
// unified + remark-parse + remark-gfm + remark-math + remark-rehype + rehype-katex + rehype-highlight + rehype-sanitize (P1–P5).

export interface RenderMarkdownOptions {
  assetBaseUrl?: string;
}

export async function renderMarkdownToHtml(
  source: string,
  _options: RenderMarkdownOptions = {},
): Promise<string> {
  // P1 sẽ thay bằng pipeline unified/remark/rehype đầy đủ có rehype-sanitize và data-source-line.
  const escaped = source
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
  return `<pre>${escaped}</pre>`;
}

