import { describe, expect, it } from "vitest";
import {
  buildCfiFromRange,
  resolveCfiOnBook,
  toEngineLocation,
} from "@/features/reader/engine/locationCodec";
import type { FoliateBook } from "@/features/reader/foliate";

describe("locationCodec", () => {
  it("normalizes relocate detail into ReaderEngineLocation", () => {
    expect(toEngineLocation(null)).toBeNull();
    expect(
      toEngineLocation({
        cfi: "epubcfi(/6/4!/4/2)",
        fraction: 0.42,
        tocItem: { label: "Chương 2", href: "ch2.xhtml" },
        location: { current: 10, total: 100 },
      }),
    ).toEqual({
      cfi: "epubcfi(/6/4!/4/2)",
      fraction: 0.42,
      tocItem: { label: "Chương 2", href: "ch2.xhtml" },
      location: { current: 10, total: 100 },
    });
  });

  it("builds section base CFI using section.cfi or fake index fallback", () => {
    const bookWithCfi: FoliateBook = {
      sections: [{ cfi: "epubcfi(/6/2)" }, { cfi: "epubcfi(/6/4)" }],
    };
    expect(buildCfiFromRange(bookWithCfi, 1)).toBe("epubcfi(/6/4)");

    const bookWithoutCfi: FoliateBook = { sections: [{}, {}] };
    expect(buildCfiFromRange(bookWithoutCfi, 0)).toBe("epubcfi(/6/2)");
    expect(buildCfiFromRange(bookWithoutCfi, 2)).toBe("epubcfi(/6/6)");
  });

  it("resolves CFI via book.resolveCFI when available and rejects non-CFI strings", () => {
    expect(resolveCfiOnBook(null, "not-a-cfi")).toBeNull();

    const customAnchor = (doc: Document) => doc.body;
    const book: FoliateBook = {
      resolveCFI: () => ({ index: 3, anchor: customAnchor }),
    };
    const resolved = resolveCfiOnBook(book, "epubcfi(/6/8!/4/2)");
    expect(resolved?.index).toBe(3);
    expect(resolved?.anchor).toBe(customAnchor);
  });
});
