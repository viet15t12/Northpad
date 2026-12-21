export type ReaderTheme = "light" | "dark" | "sepia";
export type ReaderFlow = "paginated" | "scrolled";
export type ReaderLayoutMode = "auto" | "single" | "double" | "scrolled";
export type ReaderFontFamily = "original" | "serif" | "sans" | "legible" | "mono" | "system";
export type ReaderTextAlign = "left" | "justify";

export interface ReaderSettings {
  theme: ReaderTheme;
  layoutMode: ReaderLayoutMode;
  flow: ReaderFlow;
  columns: 1 | 2;
  fontFamily: ReaderFontFamily;
  fontSize: number; // px
  lineHeight: number;
  letterSpacing: number; // 0..12 (x 0.01em)
  margin: number; // px
  maxWidth: number; // px (0 = full width)
  textAlign: ReaderTextAlign;
  showHighlights: boolean;
}

export const READER_LIMITS = {
  fontSize: [13, 28],
  lineHeight: [1.2, 2.2],
  letterSpacing: [0, 12],
} as const;

export const DEFAULT_READER_SETTINGS: ReaderSettings = {
  theme: "light",
  layoutMode: "auto",
  flow: "paginated",
  columns: 1,
  fontFamily: "original",
  fontSize: 18,
  lineHeight: 1.65,
  letterSpacing: 0,
  margin: 28,
  maxWidth: 0,
  textAlign: "left",
  showHighlights: true,
};

const VALID_THEMES = new Set<ReaderTheme>(["light", "dark", "sepia"]);
const VALID_LAYOUT_MODES = new Set<ReaderLayoutMode>(["auto", "single", "double", "scrolled"]);
const VALID_FONTS = new Set<ReaderFontFamily>([
  "original",
  "serif",
  "sans",
  "legible",
  "mono",
  "system",
]);
const VALID_ALIGNS = new Set<ReaderTextAlign>(["left", "justify"]);

function clampNumber(value: unknown, fallback: number, range: readonly [number, number]): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
  return Math.min(range[1], Math.max(range[0], value));
}

function resolveFontFamily(value: unknown): ReaderFontFamily {
  if (value === undefined) return DEFAULT_READER_SETTINGS.fontFamily;
  if (typeof value === "string" && VALID_FONTS.has(value as ReaderFontFamily)) {
    return value as ReaderFontFamily;
  }
  return "serif";
}

function resolveLayoutMode(parsed: Record<string, unknown>): ReaderLayoutMode {
  if (
    typeof parsed.layoutMode === "string" &&
    VALID_LAYOUT_MODES.has(parsed.layoutMode as ReaderLayoutMode)
  ) {
    return parsed.layoutMode as ReaderLayoutMode;
  }
  if (parsed.flow === "scrolled") return "scrolled";
  if (parsed.columns === 2) return "double";
  return "auto";
}

export function syncLegacyLayoutFields(settings: ReaderSettings): ReaderSettings {
  switch (settings.layoutMode) {
    case "scrolled":
      return { ...settings, flow: "scrolled", columns: 1 };
    case "double":
      return { ...settings, flow: "paginated", columns: 2 };
    case "single":
    case "auto":
      return { ...settings, flow: "paginated", columns: 1 };
  }
}

export function parseReaderSettings(raw: string | undefined): ReaderSettings {
  if (!raw) return { ...DEFAULT_READER_SETTINGS };
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return { ...DEFAULT_READER_SETTINGS };
    }
    const obj = parsed as Record<string, unknown>;

    const theme: ReaderTheme =
      typeof obj.theme === "string" && VALID_THEMES.has(obj.theme as ReaderTheme)
        ? (obj.theme as ReaderTheme)
        : DEFAULT_READER_SETTINGS.theme;

    const layoutMode = resolveLayoutMode(obj);
    const fontFamily = resolveFontFamily(obj.fontFamily);
    const fontSize = clampNumber(obj.fontSize, DEFAULT_READER_SETTINGS.fontSize, READER_LIMITS.fontSize);
    const lineHeight = clampNumber(
      obj.lineHeight,
      DEFAULT_READER_SETTINGS.lineHeight,
      READER_LIMITS.lineHeight,
    );
    const letterSpacing = clampNumber(
      obj.letterSpacing,
      DEFAULT_READER_SETTINGS.letterSpacing,
      READER_LIMITS.letterSpacing,
    );

    const margin =
      typeof obj.margin === "number" && Number.isFinite(obj.margin) && obj.margin >= 0
        ? obj.margin
        : DEFAULT_READER_SETTINGS.margin;

    // Upgrade legacy narrow 740px default to full-width (0)
    let maxWidth = DEFAULT_READER_SETTINGS.maxWidth;
    if (obj.maxWidth === 740) {
      maxWidth = 0;
    } else if (
      typeof obj.maxWidth === "number" &&
      Number.isFinite(obj.maxWidth) &&
      obj.maxWidth >= 0
    ) {
      maxWidth = obj.maxWidth;
    }

    const textAlign: ReaderTextAlign =
      typeof obj.textAlign === "string" && VALID_ALIGNS.has(obj.textAlign as ReaderTextAlign)
        ? (obj.textAlign as ReaderTextAlign)
        : DEFAULT_READER_SETTINGS.textAlign;

    const showHighlights =
      typeof obj.showHighlights === "boolean"
        ? obj.showHighlights
        : DEFAULT_READER_SETTINGS.showHighlights;

    return syncLegacyLayoutFields({
      theme,
      layoutMode,
      flow: DEFAULT_READER_SETTINGS.flow,
      columns: DEFAULT_READER_SETTINGS.columns,
      fontFamily,
      fontSize,
      lineHeight,
      letterSpacing,
      margin,
      maxWidth,
      textAlign,
      showHighlights,
    });
  } catch {
    return { ...DEFAULT_READER_SETTINGS };
  }
}
