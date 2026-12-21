import { describe, expect, it } from "vitest";
import {
  DEFAULT_READER_SETTINGS,
  parseReaderSettings,
  syncLegacyLayoutFields,
} from "@/features/reader/readerSettings";

describe("parseReaderSettings", () => {
  it("returns defaults with fontFamily original for empty", () => {
    expect(parseReaderSettings(undefined)).toEqual(DEFAULT_READER_SETTINGS);
    expect(parseReaderSettings(undefined).fontFamily).toBe("original");
    expect(parseReaderSettings("")).toEqual(DEFAULT_READER_SETTINGS);
  });

  it("returns defaults for broken JSON", () => {
    expect(parseReaderSettings("{oops")).toEqual(DEFAULT_READER_SETTINGS);
    expect(parseReaderSettings("null")).toEqual(DEFAULT_READER_SETTINGS);
    expect(parseReaderSettings("[]")).toEqual(DEFAULT_READER_SETTINGS);
  });

  it("derives layoutMode from legacy flow/columns", () => {
    expect(parseReaderSettings(JSON.stringify({ flow: "scrolled", columns: 2 })).layoutMode).toBe(
      "scrolled",
    );
    expect(parseReaderSettings(JSON.stringify({ flow: "paginated", columns: 2 })).layoutMode).toBe(
      "double",
    );
    expect(parseReaderSettings(JSON.stringify({ flow: "paginated", columns: 1 })).layoutMode).toBe(
      "auto",
    );
  });

  it("keeps explicit layoutMode and syncs legacy fields", () => {
    const parsed = parseReaderSettings(JSON.stringify({ layoutMode: "single", columns: 2 }));
    expect(parsed.layoutMode).toBe("single");
    expect(parsed.flow).toBe("paginated");
    expect(parsed.columns).toBe(1);
  });

  it("keeps legacy valid fontFamily, missing → original, invalid → serif", () => {
    for (const f of ["original", "serif", "sans", "legible", "mono", "system"]) {
      expect(parseReaderSettings(JSON.stringify({ fontFamily: f })).fontFamily).toBe(f);
    }
    expect(parseReaderSettings(JSON.stringify({ fontSize: 20 })).fontFamily).toBe("original");
    expect(parseReaderSettings(JSON.stringify({ fontFamily: "comic" })).fontFamily).toBe("serif");
  });

  it("fills letterSpacing 0 and showHighlights true; keeps maxWidth 740→0 upgrade", () => {
    const s = parseReaderSettings(JSON.stringify({ maxWidth: 740 }));
    expect(s.letterSpacing).toBe(0);
    expect(s.showHighlights).toBe(true);
    expect(s.maxWidth).toBe(0);
  });

  it("clamps out-of-range numbers", () => {
    const s = parseReaderSettings(
      JSON.stringify({ fontSize: 99, letterSpacing: -3, lineHeight: 5 }),
    );
    expect([s.fontSize, s.letterSpacing, s.lineHeight]).toEqual([28, 0, 2.2]);

    const low = parseReaderSettings(
      JSON.stringify({ fontSize: 4, letterSpacing: 40, lineHeight: 0.5 }),
    );
    expect([low.fontSize, low.letterSpacing, low.lineHeight]).toEqual([13, 12, 1.2]);
  });
});

describe("syncLegacyLayoutFields", () => {
  it("maps each layoutMode", () => {
    const base = DEFAULT_READER_SETTINGS;
    expect(syncLegacyLayoutFields({ ...base, layoutMode: "auto" })).toMatchObject({
      flow: "paginated",
      columns: 1,
    });
    expect(syncLegacyLayoutFields({ ...base, layoutMode: "single" })).toMatchObject({
      flow: "paginated",
      columns: 1,
    });
    expect(syncLegacyLayoutFields({ ...base, layoutMode: "double" })).toMatchObject({
      flow: "paginated",
      columns: 2,
    });
    expect(syncLegacyLayoutFields({ ...base, layoutMode: "scrolled" })).toMatchObject({
      flow: "scrolled",
      columns: 1,
    });
  });
});
