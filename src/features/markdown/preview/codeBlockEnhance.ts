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

    const langSpan = container.ownerDocument.createElement("span");
    langSpan.className = "md-code-lang";
    langSpan.textContent = lang || "code";

    const btn = container.ownerDocument.createElement("button");
    btn.type = "button";
    btn.className = "md-code-copy-btn";
    btn.textContent = "Sao chép";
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
        btn.textContent = ok ? "Đã sao chép" : "Lỗi sao chép";
        btn.dataset.copyState = ok ? "ok" : "error";
        resetTimer = setTimeout(() => {
          btn.textContent = "Sao chép";
          delete btn.dataset.copyState;
          if (resetTimer) timers.delete(resetTimer);
          resetTimer = null;
        }, 1800);
        timers.add(resetTimer);
      });
    });

    toolbar.appendChild(langSpan);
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
