// Cấu hình giao diện khung Preview Markdown (nền Preview độc lập + màu tiêu đề H1–H6 riêng cho nền sáng/tối).

export type PreviewThemeMode = "app" | "light" | "dark";
export type EffectivePreviewTheme = "light" | "dark";
export type HeadingLevel = "h1" | "h2" | "h3" | "h4" | "h5" | "h6";
export type HeadingColorMap = Partial<Record<HeadingLevel, string>>;

export const PREVIEW_THEME_MODE_KEY = "preview.themeMode";
export const PREVIEW_HEADING_COLORS_LIGHT_KEY = "preview.headingColors.light";
export const PREVIEW_HEADING_COLORS_DARK_KEY = "preview.headingColors.dark";

export const HEADING_LEVELS: readonly HeadingLevel[] = [
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
] as const;

export const HEADING_SWATCHES_LIGHT: readonly string[] = [
  "#1c1917",
  "#1d4ed8",
  "#0f766e",
  "#15803d",
  "#7c3aed",
  "#b45309",
  "#be123c",
  "#475569",
] as const;

export const HEADING_SWATCHES_DARK: readonly string[] = [
  "#f5f5f4",
  "#60a5fa",
  "#2dd4bf",
  "#4ade80",
  "#c084fc",
  "#fbbf24",
  "#fb7185",
  "#cbd5e1",
] as const;

export const PREVIEW_DEFAULT_FG: Record<EffectivePreviewTheme, string> = {
  light: "#1c1917",
  dark: "#f5f5f4",
};

const HEX_SHORT_RE = /^#([0-9a-f]{3})$/i;
const HEX_FULL_RE = /^#([0-9a-f]{6})$/i;

export function parsePreviewThemeMode(raw?: string): PreviewThemeMode {
  if (raw === "light" || raw === "dark" || raw === "app") return raw;
  return "app";
}

export function resolvePreviewTheme(
  mode: PreviewThemeMode,
  appResolvedTheme: EffectivePreviewTheme,
): EffectivePreviewTheme {
  return mode === "app" ? appResolvedTheme : mode;
}

export function headingColorsSettingKey(theme: EffectivePreviewTheme): string {
  return theme === "dark"
    ? PREVIEW_HEADING_COLORS_DARK_KEY
    : PREVIEW_HEADING_COLORS_LIGHT_KEY;
}

export function normalizeHexColor(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const withHash = trimmed.startsWith("#") ? trimmed : `#${trimmed}`;
  const full = HEX_FULL_RE.exec(withHash);
  if (full) return `#${full[1].toLowerCase()}`;
  const short = HEX_SHORT_RE.exec(withHash);
  if (short) {
    const [r, g, b] = short[1].toLowerCase().split("");
    return `#${r}${r}${g}${g}${b}${b}`;
  }
  return null;
}

export function parseHeadingColors(raw?: string): HeadingColorMap {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    const record = parsed as Record<string, unknown>;
    const out: HeadingColorMap = {};
    for (const level of HEADING_LEVELS) {
      const val = record[level];
      if (typeof val === "string") {
        const norm = normalizeHexColor(val);
        if (norm) out[level] = norm;
      }
    }
    return out;
  } catch {
    return {};
  }
}

export function serializeHeadingColors(colors: HeadingColorMap): string {
  const clean: HeadingColorMap = {};
  for (const level of HEADING_LEVELS) {
    const val = colors[level];
    if (typeof val === "string") {
      const norm = normalizeHexColor(val);
      if (norm) clean[level] = norm;
    }
  }
  return JSON.stringify(clean);
}

export function buildPreviewHeadingCssVars(
  colors: HeadingColorMap,
): Record<string, string> {
  const vars: Record<string, string> = {};
  for (const level of HEADING_LEVELS) {
    const val = colors[level];
    if (typeof val === "string") {
      const norm = normalizeHexColor(val);
      if (norm) {
        vars[`--md-${level}-color`] = norm;
      }
    }
  }
  return vars;
}
