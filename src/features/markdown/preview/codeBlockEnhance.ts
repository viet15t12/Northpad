// Tăng cường khối mã nguồn (<pre><code>) trên DOM của MarkdownPreviewPane:
// - Hiển thị nhãn ngôn ngữ + nút Sao chép / Đã sao chép / Lỗi sao chép
// - Idempotent: giữ nguyên header khi React re-render mà `html` không đổi
// - Không chèn <button> vào HTML của markdownRenderer (giữ HTML sạch cho Browser Preview & xuất file).

export function extractCodeLanguage(className: string): string {
  for (const token of className.split(/\s+/)) {
    const lower = token.toLowerCase();
    if (lower.startsWith("language-") && lower.length > "language-".length) {
      const lang = lower.slice("language-".length);
      if (lang === "plaintext" || lang === "text" || lang === "none") return "";
      return lang;
    }
  }
  return "";
}

export async function copyTextToClipboard(text: string): Promise<boolean> {
  try {
    if (
      typeof navigator !== "undefined" &&
      navigator.clipboard &&
      typeof navigator.clipboard.writeText === "function"
    ) {
      await navigator.clipboard.writeText(text);
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

const COPY_ICON_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect width="14" height="14" x="8" y="8" rx="2" ry="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/></svg>';

const CHECK_ICON_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>';

export function enhanceCodeBlocksInContainer(
  container: HTMLElement,
  copyFn: (text: string) => Promise<boolean> = copyTextToClipboard,
): () => void {
  const timers = new Set<ReturnType<typeof setTimeout>>();
  const preNodes = Array.from(container.querySelectorAll("pre"));

  for (const pre of preNodes) {
    if (pre.dataset.codeEnhanced === "1") continue;
    const codeEl = pre.querySelector("code");
    if (!codeEl) continue;

    pre.dataset.codeEnhanced = "1";
    const lang = extractCodeLanguage(codeEl.className || "");

    const wrapper = container.ownerDocument.createElement("div");
    wrapper.className = "md-code-block";

    const toolbar = container.ownerDocument.createElement("div");
    toolbar.className = "md-code-toolbar";

    const headerLeft = container.ownerDocument.createElement("div");
    headerLeft.className = "md-code-header-left";

    const dots = container.ownerDocument.createElement("span");
    dots.className = "md-code-dots";
    dots.setAttribute("aria-hidden", "true");
    for (const color of ["red", "yellow", "green"] as const) {
      const dot = container.ownerDocument.createElement("span");
      dot.className = `md-code-dot is-${color}`;
      dots.appendChild(dot);
    }

    const langSpan = container.ownerDocument.createElement("span");
    langSpan.className = "md-code-lang";
    langSpan.textContent = lang || "code";

    headerLeft.appendChild(dots);
    headerLeft.appendChild(langSpan);

    const btn = container.ownerDocument.createElement("button");
    btn.type = "button";
    btn.className = "md-code-copy-btn";
    btn.innerHTML = COPY_ICON_SVG;
    btn.title = "Sao chép mã nguồn";
    btn.setAttribute("aria-label", "Sao chép mã nguồn");

    let resetTimer: ReturnType<typeof setTimeout> | null = null;
    btn.addEventListener("click", (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      const rawCode = codeEl.textContent ?? "";
      void copyFn(rawCode).then((ok) => {
        if (resetTimer) {
          clearTimeout(resetTimer);
          timers.delete(resetTimer);
        }
        if (ok) {
          btn.innerHTML = CHECK_ICON_SVG;
          btn.title = "Đã sao chép";
          btn.setAttribute("aria-label", "Đã sao chép");
          btn.dataset.copyState = "ok";
        } else {
          btn.textContent = "Lỗi sao chép";
          btn.title = "Lỗi sao chép";
          btn.setAttribute("aria-label", "Lỗi sao chép");
          btn.dataset.copyState = "error";
        }
        resetTimer = setTimeout(() => {
          btn.innerHTML = COPY_ICON_SVG;
          btn.title = "Sao chép mã nguồn";
          btn.setAttribute("aria-label", "Sao chép mã nguồn");
          delete btn.dataset.copyState;
          if (resetTimer) timers.delete(resetTimer);
          resetTimer = null;
        }, 1800);
        timers.add(resetTimer);
      });
    });

    toolbar.appendChild(headerLeft);
    toolbar.appendChild(btn);

    const parent = pre.parentNode;
    if (parent) {
      parent.insertBefore(wrapper, pre);
      wrapper.appendChild(toolbar);
      wrapper.appendChild(pre);
    }
  }

  // Cleanup chỉ hủy timer reset nhãn, KHÔNG gỡ header để tránh mất header khi re-render cùng HTML
  return () => {
    for (const t of timers) {
      clearTimeout(t);
    }
    timers.clear();
  };
}
