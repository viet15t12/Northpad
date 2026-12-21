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

  it("palettes match spec", () => {
    expect(READER_THEMES.light).toEqual({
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
    });
    expect(READER_THEMES.sepia).toEqual({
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
    });
    expect(READER_THEMES.dark).toEqual({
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
