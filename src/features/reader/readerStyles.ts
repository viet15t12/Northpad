import type {
  ReaderFontFamily,
  ReaderSettings,
  ReaderTheme,
} from "@/features/reader/readerSettings";

export interface ReaderThemePalette {
  label: string;
  bg: string;
  popoverBg: string;
  fg: string;
  muted: string;
  border: string;
  accent: string;
  accentSoft: string;
  link: string;
  colorScheme: "light" | "dark";
}

export const READER_THEMES: Record<ReaderTheme, ReaderThemePalette> = {
  light: {
    label: "Sáng",
    bg: "#FFFFFF",
    popoverBg: "#FFFFFF",
    fg: "#202124",
    muted: "#5F6368",
    border: "#DADCE0",
    accent: "#1A73E8",
    accentSoft: "#E8F0FE",
    link: "#1A73E8",
    colorScheme: "light",
  },
  sepia: {
    label: "Sepia",
    bg: "#F4ECD8",
    popoverBg: "#FAF4E6",
    fg: "#3B2F20",
    muted: "#78664D",
    border: "#DFD0B0",
    accent: "#9A4D17",
    accentSoft: "#E6D3AE",
    link: "#9A4D17",
    colorScheme: "light",
  },
  dark: {
    label: "Tối",
    bg: "#202124",
    popoverBg: "#292A2D",
    fg: "#E8EAED",
    muted: "#9AA0A6",
    border: "#3C4043",
    accent: "#8AB4F8",
    accentSoft: "rgba(138, 180, 248, 0.16)",
    link: "#8AB4F8",
    colorScheme: "dark",
  },
};

export const READER_FONTS: Record<
  ReaderFontFamily,
  { label: string; stack: string; bundled: boolean }
> = {
  original: {
    label: "Nguyên gốc",
    stack: "",
    bundled: false,
  },
  serif: {
    label: "Serif (Garamond)",
    stack: '"EB Garamond", "Noto Serif", Georgia, Cambria, serif',
    bundled: true,
  },
  sans: {
    label: "Sans",
    stack: 'Inter, "Noto Sans", system-ui, sans-serif',
    bundled: false,
  },
  legible: {
    label: "Dễ đọc (Lexend)",
    stack: '"Lexend", Verdana, "Noto Sans", sans-serif',
    bundled: true,
  },
  mono: {
    label: "Mono",
    stack: '"JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, monospace',
    bundled: false,
  },
  system: {
    label: "Hệ thống",
    stack: 'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
    bundled: false,
  },
};

export function buildReaderCss(settings: ReaderSettings, fontFaceCss?: string): string {
  const palette = READER_THEMES[settings.theme];
  const fontStack = READER_FONTS[settings.fontFamily].stack;
  const fontRule = fontStack ? `font-family: ${fontStack} !important;` : "";
  const letterSpacingRule =
    settings.letterSpacing > 0
      ? `\nbody, p, li, blockquote, div, span, dd, dt, td, th {\n  letter-spacing: ${(settings.letterSpacing * 0.01).toFixed(2)}em !important;\n}`
      : "";
  const prefix = fontFaceCss ? `${fontFaceCss}\n` : "";

  return `${prefix}@namespace epub "http://www.idpf.org/2007/ops";
html {
  color-scheme: ${palette.colorScheme};
  background: ${palette.bg} !important;
  color: ${palette.fg} !important;
  font-size: ${settings.fontSize}px !important;
}
body {
  background: ${palette.bg} !important;
  color: ${palette.fg} !important;
  ${fontRule}
  font-size: ${settings.fontSize}px !important;
  line-height: ${settings.lineHeight} !important;
  text-align: ${settings.textAlign} !important;
  max-width: none !important;
}
p, li, blockquote, dd, dt, td, th {
  ${fontRule}
  font-size: ${settings.fontSize}px !important;
  line-height: ${settings.lineHeight} !important;
  text-align: ${settings.textAlign} !important;
}
p span, li span, blockquote span {
  font-size: inherit !important;
  line-height: inherit !important;
}
h1, h2, h3, h4, h5, h6 {
  ${fontRule}
  color: ${palette.fg} !important;
}${letterSpacingRule}
a:link, a:visited {
  color: ${palette.link} !important;
}
img, svg, video {
  max-width: 100% !important;
  height: auto !important;
}
img, svg image {
  cursor: pointer !important;
  transition: filter 150ms ease;
}
img:hover, svg image:hover {
  filter: brightness(1.06);
}
pre, code {
  font-family: ${READER_FONTS.mono.stack} !important;
}
`;
}
