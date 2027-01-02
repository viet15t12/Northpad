import { searchMatcher } from "foliate-js/search.js";
import { textWalker } from "foliate-js/text-walker.js";
import { buildCfiFromRange } from "@/features/reader/engine/locationCodec";
import type { FoliateBook, FoliateSearchSubitem } from "@/features/reader/foliate";

export interface BookSearchOptions {
  book: FoliateBook;
  query: string;
  matchCase?: boolean;
  matchWholeWords?: boolean;
  matchDiacritics?: boolean;
  getSectionLabel?: (index: number) => string;
  signal?: AbortSignal;
}

export type BookSearchYield =
  | { type: "progress"; progress: number }
  | {
      type: "matches";
      index: number;
      label: string;
      subitems: FoliateSearchSubitem[];
    }
  | { type: "done" };

/**
 * Engine-agnostic full-text search across an opened FoliateBook.
 * Yields progress and per-section match groups without touching any renderer
 * or drawing overlays directly (overlays are synced only for loaded sections).
 */
export async function* searchBookSections(
  options: BookSearchOptions,
): AsyncGenerator<BookSearchYield, void, unknown> {
  const {
    book,
    query,
    matchCase = false,
    matchWholeWords = false,
    matchDiacritics = false,
    getSectionLabel,
    signal,
  } = options;

  const sections = book.sections ?? [];
  if (sections.length === 0 || !query.trim()) {
    yield { type: "done" };
    return;
  }

  const rawLang = book.metadata?.language;
  const defaultLocale = Array.isArray(rawLang) ? rawLang[0] : rawLang;
  const matcher = searchMatcher(textWalker, {
    defaultLocale: defaultLocale || undefined,
    matchCase,
    matchWholeWords,
    matchDiacritics,
  });

  for (let index = 0; index < sections.length; index++) {
    if (signal?.aborted) return;
    const section = sections[index];
    if (!section?.createDocument) {
      yield { type: "progress", progress: (index + 1) / sections.length };
      continue;
    }

    const doc = await section.createDocument();
    if (signal?.aborted) return;

    const subitems: FoliateSearchSubitem[] = [];
    for (const { range, excerpt } of matcher(doc, query)) {
      const cfi = buildCfiFromRange(book, index, range);
      if (cfi) {
        subitems.push({ cfi, excerpt });
      }
    }

    yield { type: "progress", progress: (index + 1) / sections.length };
    if (subitems.length > 0) {
      yield {
        type: "matches",
        index,
        label: getSectionLabel?.(index) ?? "",
        subitems,
      };
    }
  }

  yield { type: "done" };
}
