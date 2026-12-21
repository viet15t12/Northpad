import { describe, expect, it } from "vitest";
import { DEFAULT_READER_SETTINGS } from "@/features/reader/readerSettings";
import { buildFontFaceCss } from "@/features/reader/readerFonts";
import {
  buildReaderCss,
  READER_FONTS,
  READER_THEMES,
} from "@/features/reader/readerStyles";

describe("readerStyles & readerFonts", () => {
  const base = { ...DEFAULT_READER_SETTINGS };

  it("original font emits no font-family on text selectors", () => {
    const css = buildReaderCss({ ...base, fontFamily: "original" });
    expect(css).not.toMatch(/body[^}]*font-family/);
    expect(css).toMatch(/pre, code[^}]*font-family/);
  });

  it("serif font applies stack with !important", () => {
    const css = buildReaderCss({ ...base, fontFamily: "serif" });
    expect(css).toContain('"EB Garamond"');
    expect(css).toMatch(/font-family:[^;]*!important/);
  });

  it("legible font uses Lexend stack and metadata", () => {
    expect(READER_FONTS.legible.label).toBe("Dễ đọc (Lexend)");
    expect(READER_FONTS.legible.bundled).toBe(true);
    expect(READER_FONTS.legible.stack).toContain('"Lexend"');
    expect(READER_FONTS.original.stack).toBe("");
    expect(READER_FONTS.original.bundled).toBe(false);
    expect(READER_FONTS.serif.bundled).toBe(true);
    expect(READER_FONTS.sans.bundled).toBe(false);
    expect(READER_FONTS.mono.bundled).toBe(false);
    expect(READER_FONTS.system.bundled).toBe(false);
  });

  it("letterSpacing 0 emits no letter-spacing; 5 emits 0.05em on div/span too, not pre", () => {
    expect(buildReaderCss({ ...base, letterSpacing: 0 })).not.toContain("letter-spacing");
    const css = buildReaderCss({ ...base, letterSpacing: 5 });
    expect(css).toContain("letter-spacing: 0.05em !important");
    expect(css).toMatch(/div[^{]*span[^{]*\{[^}]*letter-spacing/);
    expect(css).not.toMatch(/pre,\s*code[^}]*letter-spacing/);
  });

  it("prepends fontFaceCss", () => {
    expect(buildReaderCss(base, "@font-face{x}").startsWith("@font-face{x}")).toBe(true);
  });

  it("palettes match Northpad theme tokens", () => {
    expect(READER_THEMES.light).toEqual({
      label: "Sáng",
      bg: "#faf9f6",
      popoverBg: "#ffffff",
      fg: "#1c1917",
      muted: "#57534e",
      border: "#e5e2dc",
      accent: "#f97316",
      accentSoft: "rgba(249, 115, 22, 0.14)",
      link: "#2563eb",
      colorScheme: "light",
    });
    expect(READER_THEMES.sepia).toEqual({
      label: "Sepia",
      bg: "#f4ecd8",
      popoverBg: "#faf4e6",
      fg: "#3b2f20",
      muted: "#78664d",
      border: "#dfd0b0",
      accent: "#c2590c",
      accentSoft: "#e6d3ae",
      link: "#8b4513",
      colorScheme: "light",
    });
    expect(READER_THEMES.dark).toEqual({
      label: "Tối",
      bg: "#141210",
      popoverBg: "#1d1a18",
      fg: "#f5f5f4",
      muted: "#a8a29e",
      border: "#302b28",
      accent: "#fb923c",
      accentSoft: "rgba(251, 146, 60, 0.18)",
      link: "#60a5fa",
      colorScheme: "dark",
    });
  });

  it("buildFontFaceCss uses absolute URLs and only for bundled fonts", () => {
    expect(buildFontFaceCss("original", "http://tauri.localhost/")).toBe("");
    expect(buildFontFaceCss("sans", "http://tauri.localhost/")).toBe("");
    expect(buildFontFaceCss("mono", "http://tauri.localhost/")).toBe("");
    expect(buildFontFaceCss("system", "http://tauri.localhost/")).toBe("");

    const serifCss = buildFontFaceCss("serif", "http://tauri.localhost/");
    expect(serifCss).toMatch(/font-family:\s*'EB Garamond'/);
    expect(serifCss).toMatch(/url\("http:\/\/tauri\.localhost\/[^"]+\.woff2"\)/);
    expect(serifCss).toContain("font-style: italic;");
    expect(serifCss).toContain("font-weight: 700;");
    expect(serifCss).toContain("unicode-range:");

    const legibleCss = buildFontFaceCss("legible", "http://tauri.localhost/");
    expect(legibleCss).toMatch(/font-family:\s*'Lexend'/);
    expect(legibleCss).toMatch(/url\("http:\/\/tauri\.localhost\/[^"]+\.woff2"\)/);
    expect(legibleCss).toContain("font-weight: 700;");
    expect(legibleCss).toContain("unicode-range:");
  });
});
