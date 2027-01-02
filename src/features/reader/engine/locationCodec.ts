import * as CFI from "foliate-js/epubcfi.js";
import type { FoliateBook, FoliateRelocateDetail } from "@/features/reader/foliate";
import type { ReaderEngineLocation } from "@/features/reader/engine/types";

export interface ResolvedCfiTarget {
  index: number;
  anchor: (doc: Document) => Range | Element;
}

/**
 * Pure locator conversion between foliate-js relocate payloads and
 * the shared ReaderEngineLocation structure.
 */
export function toEngineLocation(
  detail: FoliateRelocateDetail | null | undefined,
): ReaderEngineLocation | null {
  if (!detail) return null;
  const fraction = typeof detail.fraction === "number" ? detail.fraction : 0;
  const cfi = detail.cfi ?? null;
  const tocItem = detail.tocItem ?? null;
  const location =
    typeof detail.location?.current === "number" &&
    typeof detail.location?.total === "number"
      ? {
          current: detail.location.current,
          total: detail.location.total,
        }
      : null;

  return { cfi, fraction, tocItem, location };
}

/**
 * Build an EPUB CFI for a section index and optional DOM Range,
 * matching foliate-js/view.js#getCFI so locators are identical across engines.
 */
export function buildCfiFromRange(
  book: FoliateBook | null | undefined,
  index: number,
  range?: Range | null,
): string | null {
  const section = book?.sections?.[index];
  const baseCfi = section?.cfi ?? CFI.fake.fromIndex(index);
  if (!baseCfi) return null;
  if (!range) return baseCfi;
  return CFI.joinIndir(baseCfi, CFI.fromRange(range));
}

/**
 * Resolve an EPUB CFI string into a section index and document anchor resolver,
 * matching foliate-js/view.js#resolveCFI.
 */
export function resolveCfiOnBook(
  book: FoliateBook | null | undefined,
  cfi: string,
): ResolvedCfiTarget | null {
  if (!cfi || !CFI.isCFI.test(cfi)) return null;
  try {
    if (book?.resolveCFI) {
      return book.resolveCFI(cfi);
    }
    const parts = CFI.parse(cfi);
    const parentParts = (parts as { parent?: unknown[] }).parent ?? (parts as unknown[]);
    const index = CFI.fake.toIndex(parentParts.shift());
    if (typeof index !== "number" || !Number.isFinite(index) || index < 0) {
      return null;
    }
    const anchor = (doc: Document) => CFI.toRange(doc, parts);
    return { index, anchor };
  } catch {
    return null;
  }
}
