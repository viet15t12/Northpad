// Giao diện nổi nhập công thức kiểu MathType (mục 3.7.3):
// 10 nhóm ký hiệu, mẫu có ô trống `▢` (Tab/Shift+Tab nhảy giữa các ô trống),
// xem trước KaTeX thời gian thực (debounce 100 ms), ghim cửa sổ, kéo di chuyển, Inline $...$ / Khối $$...$$.

import { useEffect, useMemo, useRef, useState } from "react";
import { Pin, PinOff, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ensureKatexCss } from "../preview/markdownRenderer";
import { MATH_CATEGORIES, MATH_SYMBOLS, type MathSymbolCategory } from "./mathSymbols";

export interface MathEditorPopupProps {
  open: boolean;
  initialLatex?: string;
  initialDisplayMode?: boolean;
  isEditing?: boolean;
  onInsert: (latex: string, displayMode: boolean) => void;
  onClose: () => void;
}

export function MathEditorPopup({
  open,
  initialLatex = "",
  initialDisplayMode = true,
  isEditing = false,
  onInsert,
  onClose,
}: MathEditorPopupProps) {
  const [category, setCategory] = useState<MathSymbolCategory>("basic");
  const [latex, setLatex] = useState(initialLatex);
  const [displayMode, setDisplayMode] = useState(initialDisplayMode);
  const [pinned, setPinned] = useState(false);
  const [previewHtml, setPreviewHtml] = useState("");
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [pos, setPos] = useState({ x: 0, y: 0 });
  const dragRef = useRef<{ startX: number; startY: number; origX: number; origY: number } | null>(
    null,
  );
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    if (open) {
      setLatex(initialLatex);
      setDisplayMode(initialDisplayMode);
      setTimeout(() => textareaRef.current?.focus(), 20);
    }
  }, [open, initialLatex, initialDisplayMode]);

  // Xem trước KaTeX thời gian thực (debounce 100 ms, lazy-load katex)
  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    const timer = setTimeout(() => {
      const cleaned = latex.replaceAll("▢", "\\square").trim();
      if (!cleaned) {
        setPreviewHtml("");
        setPreviewError(null);
        return;
      }
      void Promise.all([import("katex"), ensureKatexCss()]).then(([katexMod]) => {
        if (cancelled) return;
        const katex = katexMod.default;
        try {
          const html = katex.renderToString(cleaned, {
            displayMode,
            throwOnError: true,
            strict: false,
          });
          setPreviewHtml(html);
          setPreviewError(null);
        } catch (err) {
          setPreviewError(err instanceof Error ? err.message : String(err));
          const fallback = katex.renderToString(cleaned, {
            displayMode,
            throwOnError: false,
            strict: false,
          });
          setPreviewHtml(fallback);
        }
      });
    }, 100);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [latex, displayMode, open]);

  const categorySymbols = useMemo(
    () => MATH_SYMBOLS.filter((s) => s.category === category),
    [category],
  );

  if (!open) return null;

  const insertSymbolTemplate = (template: string) => {
    const el = textareaRef.current;
    if (!el) {
      setLatex((prev) => prev + template);
      return;
    }
    const start = el.selectionStart;
    const end = el.selectionEnd;
    const selected = latex.slice(start, end);

    // Nếu đang bôi đen biểu thức -> đưa vào ô trống đầu tiên `▢`
    let inserted = template;
    if (selected && inserted.includes("▢")) {
      inserted = inserted.replace("▢", selected);
    }

    const next = latex.slice(0, start) + inserted + latex.slice(end);
    setLatex(next);

    requestAnimationFrame(() => {
      el.focus();
      const firstBox = next.indexOf("▢", start);
      if (firstBox !== -1 && firstBox < start + inserted.length) {
        el.setSelectionRange(firstBox, firstBox + 1);
      } else {
        const cursor = start + inserted.length;
        el.setSelectionRange(cursor, cursor);
      }
    });
  };

  const handleTextareaKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Escape") {
      e.preventDefault();
      onClose();
      return;
    }
    if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
      e.preventDefault();
      handleSubmit();
      return;
    }
    if (e.key === "Tab") {
      const el = textareaRef.current;
      if (!el) return;
      const idx = e.shiftKey
        ? latex.lastIndexOf("▢", Math.max(0, el.selectionStart - 1))
        : latex.indexOf("▢", el.selectionEnd);
      if (idx !== -1) {
        e.preventDefault();
        el.setSelectionRange(idx, idx + 1);
      }
    }
  };

  const handleSubmit = () => {
    const clean = latex.replaceAll("▢", "").trim();
    if (!clean) return;
    onInsert(clean, displayMode);
    if (!pinned) {
      onClose();
    } else {
      setLatex("");
      textareaRef.current?.focus();
    }
  };

  const startDrag = (e: React.MouseEvent<HTMLDivElement>) => {
    dragRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      origX: pos.x,
      origY: pos.y,
    };
    const onMove = (ev: MouseEvent) => {
      if (!dragRef.current) return;
      setPos({
        x: dragRef.current.origX + (ev.clientX - dragRef.current.startX),
        y: dragRef.current.origY + (ev.clientY - dragRef.current.startY),
      });
    };
    const onUp = () => {
      dragRef.current = null;
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  };

  return (
    <div
      style={{ transform: `translate(${pos.x}px, ${pos.y}px)` }}
      className="fixed bottom-12 right-8 z-50 flex w-[540px] max-w-[92vw] flex-col rounded-lg border bg-popover text-popover-foreground shadow-2xl"
    >
      {/* Thanh tiêu đề kéo được */}
      <div
        onMouseDown={startDrag}
        className="flex cursor-move items-center justify-between border-b px-3 py-2 select-none"
      >
        <span className="text-xs font-semibold">
          {isEditing ? "Sửa công thức toán (KaTeX)" : "Soạn công thức toán (KaTeX)"}
        </span>
        <div className="flex items-center gap-1">
          <Button
            variant={pinned ? "secondary" : "ghost"}
            size="icon"
            className="h-6 w-6"
            title={pinned ? "Bỏ ghim" : "Ghim cửa sổ sau khi chèn"}
            onClick={() => setPinned((v) => !v)}
          >
            {pinned ? <Pin className="h-3.5 w-3.5" /> : <PinOff className="h-3.5 w-3.5" />}
          </Button>
          <Button variant="ghost" size="icon" className="h-6 w-6" onClick={onClose} title="Đóng (Esc)">
            <X className="h-3.5 w-3.5" />
          </Button>
        </div>
      </div>

      {/* Các tab nhóm ký hiệu */}
      <div className="flex flex-wrap gap-1 border-b bg-muted/30 px-2.5 py-1.5">
        {MATH_CATEGORIES.map((cat) => (
          <button
            key={cat.id}
            type="button"
            onClick={() => setCategory(cat.id)}
            className={`rounded px-2 py-0.5 text-[11px] transition-colors ${
              category === cat.id
                ? "bg-primary text-primary-foreground"
                : "text-muted-foreground hover:bg-muted hover:text-foreground"
            }`}
          >
            {cat.label}
          </button>
        ))}
      </div>

      {/* Bảng ký hiệu */}
      <div className="grid max-h-28 grid-cols-7 gap-1 overflow-y-auto border-b p-2">
        {categorySymbols.map((sym) => (
          <button
            key={sym.id}
            type="button"
            title={`${sym.title} (${sym.latex})`}
            onClick={() => insertSymbolTemplate(sym.latex)}
            className="flex h-8 items-center justify-center rounded border bg-background px-1 text-xs hover:border-primary hover:bg-muted"
          >
            {sym.label}
          </button>
        ))}
      </div>

      {/* Ô nhập LaTeX */}
      <div className="space-y-1.5 p-3">
        <div className="flex items-center justify-between text-[11px] text-muted-foreground">
          <span>Nhập LaTeX (Tab / Shift+Tab nhảy ô ▢)</span>
          <span>Ctrl+Enter để chèn</span>
        </div>
        <textarea
          ref={textareaRef}
          rows={3}
          value={latex}
          onChange={(e) => setLatex(e.target.value)}
          onKeyDown={handleTextareaKeyDown}
          placeholder="Ví dụ: \frac{-b \pm \sqrt{b^2 - 4ac}}{2a}"
          className="w-full resize-y rounded border bg-background p-2 font-mono text-xs focus:outline-none focus:ring-1 focus:ring-primary"
        />

        {/* Xem trước KaTeX */}
        <div className="min-h-14 rounded border bg-muted/25 px-3 py-2">
          {previewHtml ? (
            <div
              className="overflow-x-auto text-center"
              dangerouslySetInnerHTML={{ __html: previewHtml }}
            />
          ) : (
            <p className="text-center text-[11px] italic text-muted-foreground">
              Xem trước KaTeX sẽ hiển thị tại đây
            </p>
          )}
          {previewError && (
            <p className="mt-1 truncate text-[10px] text-amber-600 dark:text-amber-400">
              Cảnh báo cú pháp: {previewError}
            </p>
          )}
        </div>
      </div>

      {/* Footer: Inline vs Block + Huỷ/Chèn */}
      <div className="flex items-center justify-between border-t px-3 py-2 text-xs">
        <div className="flex items-center gap-3">
          <label className="flex cursor-pointer items-center gap-1.5">
            <input
              type="radio"
              name="math-mode"
              checked={!displayMode}
              onChange={() => setDisplayMode(false)}
            />
            Inline <code>$…$</code>
          </label>
          <label className="flex cursor-pointer items-center gap-1.5">
            <input
              type="radio"
              name="math-mode"
              checked={displayMode}
              onChange={() => setDisplayMode(true)}
            />
            Khối <code>$$…$$</code>
          </label>
        </div>

        <div className="flex items-center gap-1.5">
          <Button variant="ghost" size="sm" className="h-7 text-xs" onClick={onClose}>
            Huỷ
          </Button>
          <Button size="sm" className="h-7 text-xs" onClick={handleSubmit} disabled={!latex.trim()}>
            {isEditing ? "Cập nhật" : "Chèn"}
          </Button>
        </div>
      </div>
    </div>
  );
}
