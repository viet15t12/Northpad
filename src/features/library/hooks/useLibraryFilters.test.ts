import { describe, expect, it } from "vitest";
import type { Book, Category } from "@/features/library/api";
import {
  computeStatusCounts,
  filterAndSortBooks,
  getContinueReadingBook,
  scopeBooksBySelection,
} from "@/features/library/hooks/useLibraryFilters";

function makeBook(overrides: Partial<Book> & { id: string }): Book {
  return {
    hash: `hash-${overrides.id}`,
    title: `Book ${overrides.id}`,
    author: "Author",
    language: "vi",
    coverPath: null,
    filePath: `/tmp/${overrides.id}.epub`,
    addedAt: 1000,
    lastOpenedAt: null,
    status: "unread",
    progressPercent: 0,
    lastCfi: null,
    categoryIds: [],
    isFavorite: false,
    ...overrides,
  };
}

const CATEGORIES: Category[] = [
  {
    id: "tech",
    name: "Kỹ thuật",
    parentId: null,
    sort: 0,
    createdAt: 1,
    updatedAt: 1,
    deletedAt: null,
    deviceId: null,
  },
  {
    id: "linux",
    name: "Linux",
    parentId: "tech",
    sort: 0,
    createdAt: 1,
    updatedAt: 1,
    deletedAt: null,
    deviceId: null,
  },
];

const BOOKS: Book[] = [
  makeBook({
    id: "b1",
    title: "Linux Kernel",
    author: "Robert Love",
    status: "reading",
    progressPercent: 0.4,
    lastOpenedAt: 5000,
    categoryIds: ["linux"],
    isFavorite: true,
  }),
  makeBook({
    id: "b2",
    title: "Rust Programming",
    author: "Steve Klabnik",
    status: "finished",
    progressPercent: 1.0,
    lastOpenedAt: 3000,
    categoryIds: ["tech"],
    isFavorite: true,
  }),
  makeBook({
    id: "b3",
    title: "Clean Code",
    author: "Robert Martin",
    status: "unread",
    addedAt: 6000,
    categoryIds: [],
    isFavorite: false,
  }),
];

describe("useLibraryFilters helpers", () => {
  it("filters favorites combined with search query and progress status", () => {
    const favs = scopeBooksBySelection(BOOKS, CATEGORIES, "favorites");
    expect(favs.map((b) => b.id)).toEqual(["b1", "b2"]);

    const counts = computeStatusCounts(favs);
    expect(counts).toEqual({ all: 2, unread: 0, reading: 1, finished: 1 });

    // Combine favorites + search query (by author)
    const favByRobert = filterAndSortBooks(favs, "all", "robert", "recent");
    expect(favByRobert.map((b) => b.id)).toEqual(["b1"]);

    // Combine favorites + status filter
    const favFinished = filterAndSortBooks(favs, "finished", "", "recent");
    expect(favFinished.map((b) => b.id)).toEqual(["b2"]);

    // Combine favorites + status + non-matching query -> empty
    expect(filterAndSortBooks(favs, "finished", "linux", "recent")).toEqual([]);
  });

  it("includes descendant shelves when selecting a parent shelf and filters uncategorized", () => {
    const techBooks = scopeBooksBySelection(BOOKS, CATEGORIES, "tech");
    expect(techBooks.map((b) => b.id).sort()).toEqual(["b1", "b2"]);

    const linuxBooks = scopeBooksBySelection(BOOKS, CATEGORIES, "linux");
    expect(linuxBooks.map((b) => b.id)).toEqual(["b1"]);

    const unshelved = scopeBooksBySelection(BOOKS, CATEGORIES, "uncategorized");
    expect(unshelved.map((b) => b.id)).toEqual(["b3"]);
  });

  it("only shows Continue Reading on 'all' when no status filter or search query is active", () => {
    expect(getContinueReadingBook(BOOKS, "all", "all", "")?.id).toBe("b1");
    expect(getContinueReadingBook(BOOKS, "favorites", "all", "")).toBeNull();
    expect(getContinueReadingBook(BOOKS, "tech", "all", "")).toBeNull();
    expect(getContinueReadingBook(BOOKS, "all", "reading", "")).toBeNull();
    expect(getContinueReadingBook(BOOKS, "all", "all", "linux")).toBeNull();
  });
});
