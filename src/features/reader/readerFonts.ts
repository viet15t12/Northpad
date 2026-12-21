import type { ReaderFontFamily } from "@/features/reader/readerSettings";

import ebGaramondVietnamese400 from "@fontsource/eb-garamond/files/eb-garamond-vietnamese-400-normal.woff2?url";
import ebGaramondLatinExt400 from "@fontsource/eb-garamond/files/eb-garamond-latin-ext-400-normal.woff2?url";
import ebGaramondLatin400 from "@fontsource/eb-garamond/files/eb-garamond-latin-400-normal.woff2?url";
import ebGaramondVietnamese400Italic from "@fontsource/eb-garamond/files/eb-garamond-vietnamese-400-italic.woff2?url";
import ebGaramondLatinExt400Italic from "@fontsource/eb-garamond/files/eb-garamond-latin-ext-400-italic.woff2?url";
import ebGaramondLatin400Italic from "@fontsource/eb-garamond/files/eb-garamond-latin-400-italic.woff2?url";
import ebGaramondVietnamese700 from "@fontsource/eb-garamond/files/eb-garamond-vietnamese-700-normal.woff2?url";
import ebGaramondLatinExt700 from "@fontsource/eb-garamond/files/eb-garamond-latin-ext-700-normal.woff2?url";
import ebGaramondLatin700 from "@fontsource/eb-garamond/files/eb-garamond-latin-700-normal.woff2?url";

import lexendVietnamese400 from "@fontsource/lexend/files/lexend-vietnamese-400-normal.woff2?url";
import lexendLatinExt400 from "@fontsource/lexend/files/lexend-latin-ext-400-normal.woff2?url";
import lexendLatin400 from "@fontsource/lexend/files/lexend-latin-400-normal.woff2?url";
import lexendVietnamese700 from "@fontsource/lexend/files/lexend-vietnamese-700-normal.woff2?url";
import lexendLatinExt700 from "@fontsource/lexend/files/lexend-latin-ext-700-normal.woff2?url";
import lexendLatin700 from "@fontsource/lexend/files/lexend-latin-700-normal.woff2?url";

interface FontFaceSpec {
  family: string;
  style: "normal" | "italic";
  weight: 400 | 700;
  url: string;
  unicodeRange: string;
}

const UNICODE_RANGE = {
  vietnamese:
    "U+0102-0103,U+0110-0111,U+0128-0129,U+0168-0169,U+01A0-01A1,U+01AF-01B0,U+0300-0301,U+0303-0304,U+0308-0309,U+0323,U+0329,U+1EA0-1EF9,U+20AB",
  latinExt:
    "U+0100-02BA,U+02BD-02C5,U+02C7-02CC,U+02CE-02D7,U+02DD-02FF,U+0304,U+0308,U+0329,U+1D00-1DBF,U+1E00-1E9F,U+1EF2-1EFF,U+2020,U+20A0-20AB,U+20AD-20C0,U+2113,U+2C60-2C7F,U+A720-A7FF",
  latin:
    "U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD",
} as const;

const BUNDLED_FONT_FACES: Partial<Record<ReaderFontFamily, FontFaceSpec[]>> = {
  serif: [
    { family: "EB Garamond", style: "normal", weight: 400, url: ebGaramondVietnamese400, unicodeRange: UNICODE_RANGE.vietnamese },
    { family: "EB Garamond", style: "normal", weight: 400, url: ebGaramondLatinExt400, unicodeRange: UNICODE_RANGE.latinExt },
    { family: "EB Garamond", style: "normal", weight: 400, url: ebGaramondLatin400, unicodeRange: UNICODE_RANGE.latin },
    { family: "EB Garamond", style: "italic", weight: 400, url: ebGaramondVietnamese400Italic, unicodeRange: UNICODE_RANGE.vietnamese },
    { family: "EB Garamond", style: "italic", weight: 400, url: ebGaramondLatinExt400Italic, unicodeRange: UNICODE_RANGE.latinExt },
    { family: "EB Garamond", style: "italic", weight: 400, url: ebGaramondLatin400Italic, unicodeRange: UNICODE_RANGE.latin },
    { family: "EB Garamond", style: "normal", weight: 700, url: ebGaramondVietnamese700, unicodeRange: UNICODE_RANGE.vietnamese },
    { family: "EB Garamond", style: "normal", weight: 700, url: ebGaramondLatinExt700, unicodeRange: UNICODE_RANGE.latinExt },
    { family: "EB Garamond", style: "normal", weight: 700, url: ebGaramondLatin700, unicodeRange: UNICODE_RANGE.latin },
  ],
  legible: [
    { family: "Lexend", style: "normal", weight: 400, url: lexendVietnamese400, unicodeRange: UNICODE_RANGE.vietnamese },
    { family: "Lexend", style: "normal", weight: 400, url: lexendLatinExt400, unicodeRange: UNICODE_RANGE.latinExt },
    { family: "Lexend", style: "normal", weight: 400, url: lexendLatin400, unicodeRange: UNICODE_RANGE.latin },
    { family: "Lexend", style: "normal", weight: 700, url: lexendVietnamese700, unicodeRange: UNICODE_RANGE.vietnamese },
    { family: "Lexend", style: "normal", weight: 700, url: lexendLatinExt700, unicodeRange: UNICODE_RANGE.latinExt },
    { family: "Lexend", style: "normal", weight: 700, url: lexendLatin700, unicodeRange: UNICODE_RANGE.latin },
  ],
};

/**
 * Generates @font-face CSS blocks with absolute URLs for bundled EPUB reader fonts
 * so blob-backed foliate-js iframes can load app-hosted woff2 subsets offline.
 */
export function buildFontFaceCss(family: ReaderFontFamily, baseHref: string): string {
  const faces = BUNDLED_FONT_FACES[family];
  if (!faces) return "";

  return faces
    .map((face) => {
      const absUrl = new URL(face.url, baseHref).href;
      return `@font-face {
  font-family: '${face.family}';
  font-style: ${face.style};
  font-display: swap;
  font-weight: ${face.weight};
  src: url("${absUrl}") format("woff2");
  unicode-range: ${face.unicodeRange};
}`;
    })
    .join("\n");
}
