import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  HEADING_LEVELS,
  PREVIEW_HEADING_COLORS_DARK_KEY,
  PREVIEW_HEADING_COLORS_LIGHT_KEY,
  buildPreviewHeadingCssVars,
  headingColorsSettingKey,
  normalizeHexColor,
  parseHeadingColors,
  parsePreviewThemeMode,
  resolvePreviewTheme,
  serializeHeadingColors,
} from "./previewAppearance";
import { renderMarkdown } from "./markdownRenderer";

describe("previewAppearance", () => {
  it("parses and resolves preview theme mode for all app/preview combinations", () => {
    expect(parsePreviewThemeMode(undefined)).toBe("app");
    expect(parsePreviewThemeMode("invalid")).toBe("app");
    expect(parsePreviewThemeMode("light")).toBe("light");
    expect(parsePreviewThemeMode("dark")).toBe("dark");

    // App dark + Preview light
    expect(resolvePreviewTheme("light", "dark")).toBe("light");
    // App light + Preview dark
    expect(resolvePreviewTheme("dark", "light")).toBe("dark");
    // Follow app theme
    expect(resolvePreviewTheme("app", "dark")).toBe("dark");
    expect(resolvePreviewTheme("app", "light")).toBe("light");
  });

  it("uses separate setting keys for light and dark heading colors", () => {
    expect(headingColorsSettingKey("light")).toBe(PREVIEW_HEADING_COLORS_LIGHT_KEY);
    expect(headingColorsSettingKey("dark")).toBe(PREVIEW_HEADING_COLORS_DARK_KEY);
  });

  it("normalizes valid hex colors and rejects invalid values", () => {
    expect(normalizeHexColor("#1D4ED8")).toBe("#1d4ed8");
    expect(normalizeHexColor("1d4ed8")).toBe("#1d4ed8");
    expect(normalizeHexColor("#abc")).toBe("#aabbcc");
    expect(normalizeHexColor("  #F0a  ")).toBe("#ff00aa");
    expect(normalizeHexColor("")).toBeNull();
    expect(normalizeHexColor("#12345")).toBeNull();
    expect(normalizeHexColor("rgb(0,0,0)")).toBeNull();
    expect(normalizeHexColor("#gggggg")).toBeNull();
  });

  it("parses, serializes, and builds scoped CSS variables only for customized headings", () => {
    const raw = JSON.stringify({
      h1: "#1D4ED8",
      h2: "#0f7",
      h3: "invalid",
      h7: "#ffffff",
    });
    const parsed = parseHeadingColors(raw);
    expect(parsed).toEqual({
      h1: "#1d4ed8",
      h2: "#00ff77",
    });

    expect(parseHeadingColors("{bad json")).toEqual({});
    expect(serializeHeadingColors({ h1: "#ABC", h4: "nope" })).toBe('{"h1":"#aabbcc"}');

    expect(buildPreviewHeadingCssVars(parsed)).toEqual({
      "--md-h1-color": "#1d4ed8",
      "--md-h2-color": "#00ff77",
    });
    expect(buildPreviewHeadingCssVars({})).toEqual({});
  });

  it("scopes light/dark CSS variables, heading fallbacks, and hljs syntax rules for both app/preview combinations", () => {
    const css = readFileSync(
      resolve(__dirname, "./markdownPreview.css"),
      "utf8",
    );

    // Container sets explicit background-color and color and overrides local tokens
    expect(css).toContain('.md-preview-surface[data-preview-theme="light"]');
    expect(css).toContain('.md-preview-surface[data-preview-theme="dark"]');
    expect(css).toContain("--background: #ffffff;");
    expect(css).toContain("--background: #111111;");
    expect(css).toContain("background-color: var(--background);");
    expect(css).toContain("color: var(--foreground);");

    // Each heading level H1-H6 falls back explicitly to var(--foreground), not inherit
    for (const level of HEADING_LEVELS) {
      expect(css).toContain(`color: var(--md-${level}-color, var(--foreground));`);
    }

    // Syntax highlighting overrides work for both app-dark/preview-light and app-light/preview-dark
    expect(css).toContain('.md-preview-surface[data-preview-theme="light"] .md-preview-body .hljs-string');
    expect(css).toContain('.md-preview-surface[data-preview-theme="dark"] .md-preview-body .hljs-string');
    expect(css).toContain('.md-preview-surface[data-preview-theme="light"] .md-preview-body .hljs-title');
    expect(css).toContain('.md-preview-surface[data-preview-theme="dark"] .md-preview-body .hljs-title');
  });

  it("renders code blocks and mermaid blocks cleanly under both light and dark preview themes", async () => {
    const md = [
      "# Heading",
      "",
      "```ts",
      "const msg = 'hello';",
      "```",
      "",
      "```mermaid",
      "graph TD;",
      "  A-->B;",
      "```",
    ].join("\n");

    const lightRes = await renderMarkdown(md, { isDark: false });
    const darkRes = await renderMarkdown(md, { isDark: true });

    expect(lightRes.html).toContain("language-ts");
    expect(darkRes.html).toContain("language-ts");
    expect(lightRes.html).toContain("md-mermaid-");
    expect(darkRes.html).toContain("md-mermaid-");
  });
});
