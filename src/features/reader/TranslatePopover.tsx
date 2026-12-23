import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Check, Copy, Languages, Loader2, RefreshCw, StickyNote, X } from "lucide-react";
import { api, isTauriRuntime, type TranslateResult } from "@/lib/api";
import { computeHighlightToolbarPosition } from "@/features/reader/readerLayout";

const TARGET_LANG_STORAGE_KEY = "northpad.reader.translateTargetLang";

export const TRANSLATE_TARGET_LANGS: { code: string; label: string }[] = [
  { code: "vi", label: "Tiếng Việt" },
  { code: "en", label: "English" },
  { code: "ja", label: "日本語" },
  { code: "ko", label: "한국어" },
  { code: "zh-CN", label: "中文 (简体)" },
  { code: "fr", label: "Français" },
  { code: "de", label: "Deutsch" },
  { code: "es", label: "Español" },
];

function loadSavedTargetLang(): string {
  try {
    const saved = window.localStorage.getItem(TARGET_LANG_STORAGE_KEY);
    if (saved && TRANSLATE_TARGET_LANGS.some((l) => l.code === saved)) {
      return saved;
    }
  } catch {
    // ignore storage errors
  }
  return "vi";
}

interface TranslatePopoverProps {
  x: number;
  y: number;
  text: string;
  onSaveToNote?: (translatedText: string, targetLang: string) => Promise<void>;
  onClose: () => void;
  style?: React.CSSProperties;
  isDark?: boolean;
}

export function TranslatePopover({
  x,
  y,
  text,
  onSaveToNote,
  onClose,
  style,
  isDark = false,
}: TranslatePopoverProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [popoverWidth, setPopoverWidth] = useState(360);
  const [targetLang, setTargetLang] = useState<string>(loadSavedTargetLang);
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<TranslateResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [savingNote, setSavingNote] = useState(false);
  const [savedNote, setSavedNote] = useState(false);

  const reqSeqRef = useRef(0);

  const runTranslate = useCallback(
    async (lang: string) => {
      const seq = ++reqSeqRef.current;
      setLoading(true);
      setError(null);
      setSavedNote(false);

      if (!isTauriRuntime()) {
        setLoading(false);
        setError("Tính năng dịch chỉ hoạt động trong ứng dụng desktop Tauri.");
        return;
      }

      try {
        const res = await api.translateText(text, lang);
        if (seq !== reqSeqRef.current) return;
        setResult(res);
      } catch (err) {
        if (seq !== reqSeqRef.current) return;
        const msg = err instanceof Error ? err.message : String(err);
        setError(msg.replace(/^Network error:\s*/i, "").replace(/^Invalid input:\s*/i, ""));
      } finally {
        if (seq === reqSeqRef.current) {
          setLoading(false);
        }
      }
    },
    [text],
  );

  useEffect(() => {
    void runTranslate(targetLang);
  }, [runTranslate, targetLang]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  useLayoutEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const measured = Math.ceil(el.getBoundingClientRect().width);
    if (measured > 0 && measured !== popoverWidth) {
      setPopoverWidth(measured);
    }
  }, [popoverWidth, result, error, loading]);

  const { left, top, placeBelow } = computeHighlightToolbarPosition({
    x,
    y,
    toolbarWidth: popoverWidth,
    viewportWidth: window.innerWidth,
    viewportHeight: window.innerHeight,
  });

  const handleChangeLang = (nextLang: string) => {
    setTargetLang(nextLang);
    try {
      window.localStorage.setItem(TARGET_LANG_STORAGE_KEY, nextLang);
    } catch {
      // ignore storage errors
    }
  };

  const handleCopy = () => {
    if (!result?.translatedText || !navigator.clipboard) return;
    void navigator.clipboard.writeText(result.translatedText);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1500);
  };

  const handleSaveToNote = async () => {
    if (!result?.translatedText || !onSaveToNote || savingNote) return;
    setSavingNote(true);
    try {
      await onSaveToNote(result.translatedText, targetLang);
      setSavedNote(true);
    } catch (err) {
      setError(`Lưu vào ghi chú lỗi: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setSavingNote(false);
    }
  };

  return (
    <div
      ref={containerRef}
      style={{
        ...style,
        left: `${left}px`,
        top: `${top}px`,
        transform: placeBelow ? "translateY(0)" : "translateY(-100%)",
      }}
      onMouseDown={(e) => e.stopPropagation()}
      className="fixed z-40 flex w-[360px] max-w-[calc(100vw-24px)] flex-col gap-2.5 rounded-xl border p-3 shadow-2xl"
    >
      {/* Header */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-xs font-medium">
          <Languages className="h-3.5 w-3.5 text-sky-500" />
          <span>Dịch nhanh</span>
          {result?.detectedSourceLang && (
            <span
              className={`rounded px-1.5 py-0.5 font-mono text-[10px] uppercase ${
                isDark ? "bg-white/10" : "bg-black/8"
              }`}
            >
              {result.detectedSourceLang} → {targetLang}
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          <select
            aria-label="Ngôn ngữ đích"
            value={targetLang}
            onChange={(e) => handleChangeLang(e.target.value)}
            className={`rounded-md border px-1.5 py-0.5 text-[11px] outline-none ${
              isDark
                ? "border-white/15 bg-neutral-800 text-neutral-100"
                : "border-black/15 bg-white text-neutral-900"
            }`}
          >
            {TRANSLATE_TARGET_LANGS.map((l) => (
              <option key={l.code} value={l.code}>
                {l.label}
              </option>
            ))}
          </select>
          <button
            type="button"
            title="Đóng"
            aria-label="Đóng khung dịch"
            onClick={onClose}
            className="rounded p-1 opacity-65 hover:opacity-100"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Original quote snippet */}
      <div
        className={`max-h-16 overflow-y-auto rounded-md px-2 py-1.5 text-[11px] leading-relaxed opacity-75 ${
          isDark ? "bg-white/5" : "bg-black/5"
        }`}
      >
        {text}
      </div>

      {/* Translation body */}
      <div className="min-h-[48px] max-h-48 overflow-y-auto text-xs leading-relaxed">
        {loading && (
          <div className="flex items-center gap-2 py-2 opacity-75">
            <Loader2 className="h-3.5 w-3.5 animate-spin text-sky-500" />
            <span>Đang dịch...</span>
          </div>
        )}

        {!loading && error && (
          <div className="space-y-2 rounded-md border border-red-500/30 bg-red-500/10 p-2.5 text-xs text-red-500">
            <p className="leading-relaxed">{error}</p>
            <button
              type="button"
              onClick={() => void runTranslate(targetLang)}
              className="inline-flex items-center gap-1 rounded-md border border-red-500/40 px-2 py-1 text-[11px] font-medium hover:bg-red-500/15"
            >
              <RefreshCw className="h-3 w-3" />
              <span>Thử lại</span>
            </button>
          </div>
        )}

        {!loading && !error && result && (
          <p className="whitespace-pre-wrap select-text">{result.translatedText}</p>
        )}
      </div>

      {/* Actions */}
      {!loading && !error && result && (
        <div
          className={`flex items-center justify-end gap-1.5 border-t pt-2 ${
            isDark ? "border-white/10" : "border-black/10"
          }`}
        >
          <button
            type="button"
            onClick={handleCopy}
            className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium transition-colors ${
              isDark ? "hover:bg-white/10" : "hover:bg-black/8"
            }`}
          >
            {copied ? (
              <>
                <Check className="h-3.5 w-3.5 text-emerald-500" />
                <span>Đã sao chép</span>
              </>
            ) : (
              <>
                <Copy className="h-3.5 w-3.5" />
                <span>Sao chép</span>
              </>
            )}
          </button>

          {onSaveToNote && (
            <button
              type="button"
              disabled={savingNote || savedNote}
              onClick={() => void handleSaveToNote()}
              className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium transition-colors ${
                savedNote
                  ? "text-emerald-500"
                  : isDark
                    ? "bg-sky-500/20 text-sky-300 hover:bg-sky-500/30"
                    : "bg-sky-500/15 text-sky-700 hover:bg-sky-500/25"
              }`}
            >
              {savedNote ? (
                <>
                  <Check className="h-3.5 w-3.5" />
                  <span>Đã lưu ghi chú</span>
                </>
              ) : (
                <>
                  <StickyNote className="h-3.5 w-3.5" />
                  <span>{savingNote ? "Đang lưu..." : "Lưu vào ghi chú"}</span>
                </>
              )}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
