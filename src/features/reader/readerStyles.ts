import type {
  ReaderFontFamily,
  ReaderSettings,
  ReaderTheme,
} from "@/store/useAppStore";

export interface ReaderThemePalette {
  label: string;
  bg: string;
  surface: string;
  fg: string;
  muted: string;
  border: string;
  link: string;
  colorScheme: "light" | "dark";
}

export const READER_THEMES: Record<ReaderTheme, ReaderThemePalette> = {
  light: {
    label: "Sáng",
    bg: "#faf9f6",
    surface: "#ffffff",
    fg: "#1c1917",
    muted: "#78716c",
    border: "#e7e5e4",
    link: "#2563eb",
    colorScheme: "light",
  },
  sepia: {
    label: "Sepia",
    bg: "#f4ecd8",
    surface: "#efe4c8",
    fg: "#3b2f20",
    muted: "#78664d",
    border: "#dfd0b0",
    link: "#8b4513",
    colorScheme: "light",
  },
  dark: {
    label: "Tối",
    bg: "#141210",
    surface: "#1c1917",
    fg: "#e7e5e4",
    muted: "#a8a29e",
    border: "#292524",
    link: "#60a5fa",
    colorScheme: "dark",
  },
};

export const READER_FONTS: Record<ReaderFontFamily, { label: string; stack: string }> = {
  original: {
    label: "Nguyên gốc",
    stack: "",
  },
  serif: {
    label: "Serif (Garamond)",
    stack: '"Noto Serif", Georgia, Cambria, "Times New Roman", serif',
  },
  sans: {
    label: "Sans",
    stack: 'Inter, "Noto Sans", system-ui, -apple-system, sans-serif',
  },
  legible: {
    label: "Dễ đọc (Atkinson)",
    stack: '"Atkinson Hyperlegible Next", Verdana, "Noto Sans", sans-serif',
  },
  mono: {
    label: "Mono",
    stack: '"JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, monospace',
  },
  system: {
    label: "Hệ thống",
    stack: 'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
  },
};

export function buildReaderCss(settings: ReaderSettings): string {
  const palette = READER_THEMES[settings.theme];
  const fontStack = READER_FONTS[settings.fontFamily].stack;
  const fontRule = fontStack ? `font-family: ${fontStack} !important;` : "";

  return `
@namespace epub "http://www.idpf.org/2007/ops";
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
}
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

