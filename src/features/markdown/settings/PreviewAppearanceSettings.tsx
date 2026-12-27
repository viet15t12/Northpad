// Tuỳ chỉnh giao diện khung Preview Markdown: nền Preview độc lập (Theo theme app / Sáng / Tối)
// và màu tiêu đề H1–H6 lưu riêng cho nền sáng và nền tối.

import { useEffect, useMemo, useRef, useState } from "react";
import { Monitor, Moon, RotateCcw, Sun, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useAppStore } from "@/store/useAppStore";
import { useMarkdownStore } from "@/store/useMarkdownStore";
import {
  HEADING_LEVELS,
  HEADING_SWATCHES_DARK,
  HEADING_SWATCHES_LIGHT,
  PREVIEW_DEFAULT_FG,
  PREVIEW_HEADING_COLORS_DARK_KEY,
  PREVIEW_HEADING_COLORS_LIGHT_KEY,
  PREVIEW_THEME_MODE_KEY,
  headingColorsSettingKey,
  normalizeHexColor,
  parseHeadingColors,
  parsePreviewThemeMode,
  resolvePreviewTheme,
  serializeHeadingColors,
  type EffectivePreviewTheme,
  type HeadingColorMap,
  type HeadingLevel,
  type PreviewThemeMode,
} from "../preview/previewAppearance";

const HEADING_META: Record<HeadingLevel, { label: string; hashes: string; sampleSize: string }> = {
  h1: { label: "H1", hashes: "#", sampleSize: "text-base font-bold" },
  h2: { label: "H2", hashes: "##", sampleSize: "text-sm font-bold" },
  h3: { label: "H3", hashes: "###", sampleSize: "text-sm font-semibold" },
  h4: { label: "H4", hashes: "####", sampleSize: "text-xs font-semibold" },
  h5: { label: "H5", hashes: "#####", sampleSize: "text-xs font-medium" },
  h6: { label: "H6", hashes: "######", sampleSize: "text-[11px] font-medium" },
};

const SAVE_DEBOUNCE_MS = 250;

export function PreviewAppearanceSettings() {
  const appTheme = useAppStore((s) => s.theme);
  const initialized = useMarkdownStore((s) => s.initialized);
  const bootstrap = useMarkdownStore((s) => s.bootstrap);
  const settings = useMarkdownStore((s) => s.settings);
  const setSetting = useMarkdownStore((s) => s.setSetting);

  useEffect(() => {
    if (!initialized) {
      void bootstrap();
    }
  }, [initialized, bootstrap]);

  const appResolvedTheme: EffectivePreviewTheme =
    appTheme === "dark" ||
    (appTheme === "system" &&
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-color-scheme: dark)").matches)
      ? "dark"
      : "light";

  const themeMode = parsePreviewThemeMode(settings[PREVIEW_THEME_MODE_KEY]);
  const effectiveTheme = resolvePreviewTheme(themeMode, appResolvedTheme);

  const [editingPalette, setEditingPalette] = useState<EffectivePreviewTheme>(effectiveTheme);
  const [hexDrafts, setHexDrafts] = useState<Partial<Record<HeadingLevel, string>>>({});

  // Debounce khi lưu màu từ color picker / ô hex nhưng vẫn cập nhật Preview tức thì
  const pendingSavesRef = useRef<
    Map<string, { timer: ReturnType<typeof setTimeout>; value: string }>
  >(new Map());

  useEffect(() => {
    const pending = pendingSavesRef.current;
    return () => {
      for (const [key, entry] of pending.entries()) {
        clearTimeout(entry.timer);
        void useMarkdownStore.getState().setSetting(key, entry.value);
      }
      pending.clear();
    };
  }, []);

  const lightColors = useMemo(
    () => parseHeadingColors(settings[PREVIEW_HEADING_COLORS_LIGHT_KEY]),
    [settings[PREVIEW_HEADING_COLORS_LIGHT_KEY]],
  );
  const darkColors = useMemo(
    () => parseHeadingColors(settings[PREVIEW_HEADING_COLORS_DARK_KEY]),
    [settings[PREVIEW_HEADING_COLORS_DARK_KEY]],
  );

  const activeColors = editingPalette === "dark" ? darkColors : lightColors;
  const activeSwatches =
    editingPalette === "dark" ? HEADING_SWATCHES_DARK : HEADING_SWATCHES_LIGHT;
  const defaultFg = PREVIEW_DEFAULT_FG[editingPalette];
  const sampleBg = editingPalette === "dark" ? "#111111" : "#ffffff";

  const hasCustomizations =
    themeMode !== "app" ||
    Object.keys(lightColors).length > 0 ||
    Object.keys(darkColors).length > 0;

  const commitHeadingColors = (
    targetTheme: EffectivePreviewTheme,
    next: HeadingColorMap,
    debounce: boolean,
  ) => {
    const key = headingColorsSettingKey(targetTheme);
    const serialized = serializeHeadingColors(next);

    // Cập nhật store ngay lập tức để khung Preview đổi theo thời gian thực
    useMarkdownStore.setState((s) => ({
      settings: { ...s.settings, [key]: serialized },
    }));

    const existing = pendingSavesRef.current.get(key);
    if (existing) {
      clearTimeout(existing.timer);
      pendingSavesRef.current.delete(key);
    }

    if (debounce) {
      const timer = setTimeout(() => {
        pendingSavesRef.current.delete(key);
        void setSetting(key, serialized);
      }, SAVE_DEBOUNCE_MS);
      pendingSavesRef.current.set(key, { timer, value: serialized });
    } else {
      void setSetting(key, serialized);
    }
  };

  const handleThemeModeChange = (mode: PreviewThemeMode) => {
    void setSetting(PREVIEW_THEME_MODE_KEY, mode);
    const nextEffective = resolvePreviewTheme(mode, appResolvedTheme);
    setEditingPalette(nextEffective);
    setHexDrafts({});
  };

  const handleSetHeadingColor = (
    level: HeadingLevel,
    hex: string | null,
    debounce: boolean,
  ) => {
    const next: HeadingColorMap = { ...activeColors };
    if (hex) {
      next[level] = hex;
    } else {
      delete next[level];
    }
    commitHeadingColors(editingPalette, next, debounce);
  };

  const handleHexInputChange = (level: HeadingLevel, raw: string) => {
    setHexDrafts((prev) => ({ ...prev, [level]: raw }));
    const trimmed = raw.trim();
    if (!trimmed) {
      handleSetHeadingColor(level, null, true);
      return;
    }
    const norm = normalizeHexColor(trimmed);
    if (norm) {
      handleSetHeadingColor(level, norm, true);
    }
  };

  const handleHexInputBlur = (level: HeadingLevel) => {
    setHexDrafts((prev) => {
      if (!(level in prev)) return prev;
      const copy = { ...prev };
      delete copy[level];
      return copy;
    });
  };

  const handleResetAll = () => {
    for (const entry of pendingSavesRef.current.values()) {
      clearTimeout(entry.timer);
    }
    pendingSavesRef.current.clear();
    setHexDrafts({});
    void setSetting(PREVIEW_THEME_MODE_KEY, "app");
    void setSetting(PREVIEW_HEADING_COLORS_LIGHT_KEY, "{}");
    void setSetting(PREVIEW_HEADING_COLORS_DARK_KEY, "{}");
  };

  return (
    <section className="space-y-5 rounded-xl border bg-card p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-sm font-medium">Giao diện khung Preview</h3>
          <p className="text-xs text-muted-foreground">
            Chỉ áp dụng cho khung xem trước Markdown, không đổi giao diện ứng dụng hay trình soạn thảo.
          </p>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={!hasCustomizations}
          onClick={handleResetAll}
          className="h-8 gap-1.5 text-xs"
        >
          <RotateCcw className="h-3.5 w-3.5" />
          <span>Khôi phục mặc định</span>
        </Button>
      </div>

      {/* 1. Nền Preview */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-4">
        <div>
          <h4 className="text-xs font-medium text-foreground">Nền Preview</h4>
          <p className="text-[11px] text-muted-foreground">
            Chữ, liên kết, bảng, khối mã, KaTeX và Mermaid tự động thích ứng theo nền đã chọn.
          </p>
        </div>
        <div className="flex items-center gap-1.5">
          {(
            [
              { id: "app", label: "Theo theme app", icon: Monitor },
              { id: "light", label: "Sáng", icon: Sun },
              { id: "dark", label: "Tối", icon: Moon },
            ] as { id: PreviewThemeMode; label: string; icon: typeof Monitor }[]
          ).map(({ id, label, icon: Icon }) => (
            <Button
              key={id}
              type="button"
              size="sm"
              variant={themeMode === id ? "default" : "outline"}
              onClick={() => handleThemeModeChange(id)}
              className="h-8 text-xs"
            >
              <Icon className="h-3.5 w-3.5" />
              <span>{label}</span>
            </Button>
          ))}
        </div>
      </div>

      {/* 2. Màu tiêu đề H1–H6 */}
      <div className="space-y-3 border-t pt-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h4 className="text-xs font-medium text-foreground">Màu tiêu đề (H1–H6)</h4>
            <p className="text-[11px] text-muted-foreground">
              Lưu riêng cho nền sáng và nền tối để tránh chữ bị chìm vào nền.
            </p>
          </div>
          <div className="inline-flex items-center rounded-md border bg-muted/40 p-0.5 text-xs">
            <button
              type="button"
              onClick={() => {
                setEditingPalette("light");
                setHexDrafts({});
              }}
              className={`inline-flex items-center gap-1 rounded px-2.5 py-1 text-[11px] transition-colors ${
                editingPalette === "light"
                  ? "bg-background font-medium text-foreground shadow-xs"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              <Sun className="h-3 w-3" />
              <span>Nền sáng</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setEditingPalette("dark");
                setHexDrafts({});
              }}
              className={`inline-flex items-center gap-1 rounded px-2.5 py-1 text-[11px] transition-colors ${
                editingPalette === "dark"
                  ? "bg-background font-medium text-foreground shadow-xs"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              <Moon className="h-3 w-3" />
              <span>Nền tối</span>
            </button>
          </div>
        </div>

        <div className="space-y-2">
          {HEADING_LEVELS.map((level) => {
            const meta = HEADING_META[level];
            const customHex = activeColors[level];
            const displayHex = customHex ?? defaultFg;
            const draftValue = hexDrafts[level];
            const inputValue = draftValue !== undefined ? draftValue : (customHex ?? "");
            const isDraftInvalid =
              draftValue !== undefined &&
              draftValue.trim().length > 0 &&
              normalizeHexColor(draftValue) === null;

            return (
              <div
                key={level}
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-background/60 px-3 py-2"
              >
                {/* Nhãn + xem trước màu trên đúng nền sáng/tối */}
                <div className="flex min-w-[150px] items-center gap-2.5">
                  <span className="w-7 font-mono text-[11px] font-semibold text-muted-foreground">
                    {meta.label}
                  </span>
                  <span
                    style={{ backgroundColor: sampleBg, color: displayHex }}
                    className={`rounded border px-2 py-0.5 leading-tight ${meta.sampleSize}`}
                  >
                    {meta.hashes} Tiêu đề
                  </span>
                </div>

                {/* Bảng màu gợi ý */}
                <div className="flex items-center gap-1.5">
                  {activeSwatches.map((swatch) => {
                    const selected = customHex === swatch;
                    return (
                      <button
                        key={swatch}
                        type="button"
                        title={swatch}
                        aria-label={`Chọn màu ${swatch} cho ${meta.label}`}
                        onClick={() => {
                          setHexDrafts((prev) => {
                            if (!(level in prev)) return prev;
                            const copy = { ...prev };
                            delete copy[level];
                            return copy;
                          });
                          handleSetHeadingColor(level, swatch, false);
                        }}
                        style={{ backgroundColor: swatch }}
                        className={`h-5 w-5 rounded-full border transition-transform hover:scale-110 ${
                          selected
                            ? "ring-2 ring-primary ring-offset-2 ring-offset-background"
                            : "border-border"
                        }`}
                      />
                    );
                  })}
                </div>

                {/* Color picker + ô nhập mã hex + nút đặt lại cấp */}
                <div className="flex items-center gap-1.5">
                  <input
                    type="color"
                    value={displayHex}
                    aria-label={`Bảng chọn màu cho ${meta.label}`}
                    onChange={(e) => {
                      const val = e.target.value.toLowerCase();
                      setHexDrafts((prev) => {
                        if (!(level in prev)) return prev;
                        const copy = { ...prev };
                        delete copy[level];
                        return copy;
                      });
                      handleSetHeadingColor(level, val, true);
                    }}
                    className="h-7 w-7 cursor-pointer rounded border border-border bg-transparent p-0.5"
                  />
                  <input
                    type="text"
                    value={inputValue}
                    placeholder="Mặc định"
                    aria-label={`Mã màu hex cho ${meta.label}`}
                    onChange={(e) => handleHexInputChange(level, e.target.value)}
                    onBlur={() => handleHexInputBlur(level)}
                    className={`h-7 w-24 rounded-md border bg-background px-2 font-mono text-xs outline-none focus:border-primary ${
                      isDraftInvalid ? "border-destructive" : "border-input"
                    }`}
                  />
                  <button
                    type="button"
                    disabled={!customHex}
                    title={`Đặt lại ${meta.label} về mặc định`}
                    aria-label={`Đặt lại ${meta.label} về mặc định`}
                    onClick={() => {
                      handleHexInputBlur(level);
                      handleSetHeadingColor(level, null, false);
                    }}
                    className="inline-flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground disabled:pointer-events-none disabled:opacity-30"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
