import { describe, expect, it } from "vitest";
import {
  MD_LIBRARY_LAYOUT_STORAGE_KEY,
  parseLibraryLayout,
  readCachedLibraryLayout,
  resolveLibraryLayout,
  writeCachedLibraryLayout,
} from "./libraryLayout";

function createMemoryStorage() {
  const map = new Map<string, string>();
  return {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => {
      map.set(k, v);
    },
  };
}

describe("libraryLayout", () => {
  it("parses valid layout values and rejects invalid ones", () => {
    expect(parseLibraryLayout("grid")).toBe("grid");
    expect(parseLibraryLayout("list")).toBe("list");
    expect(parseLibraryLayout("table")).toBeNull();
    expect(parseLibraryLayout(undefined)).toBeNull();
    expect(parseLibraryLayout(null)).toBeNull();
  });

  it("avoids flashing list -> grid before bootstrap completes by using cached layout", () => {
    const storage = createMemoryStorage();
    writeCachedLibraryLayout("grid", storage);
    expect(readCachedLibraryLayout(storage)).toBe("grid");
    expect(storage.getItem(MD_LIBRARY_LAYOUT_STORAGE_KEY)).toBe("grid");

    // Cold start: bootstrap() not finished yet, settings["library.layout"] is undefined
    expect(
      resolveLibraryLayout({
        settingValue: undefined,
        initialized: false,
        cachedLayout: readCachedLibraryLayout(storage),
      }),
    ).toBe("grid");

    // After bootstrap() finishes with persisted setting "grid", remains "grid"
    expect(
      resolveLibraryLayout({
        settingValue: "grid",
        initialized: true,
        cachedLayout: readCachedLibraryLayout(storage),
      }),
    ).toBe("grid");
  });

  it("falls back to list when initialized with no saved setting, and honors persisted setting across section switches", () => {
    // Switching away from Markdown and back when initialized with "grid" in store settings
    expect(
      resolveLibraryLayout({
        settingValue: "grid",
        initialized: true,
        cachedLayout: "list",
      }),
    ).toBe("grid");

    // Fresh install with no setting and no cache
    expect(
      resolveLibraryLayout({
        settingValue: undefined,
        initialized: true,
        cachedLayout: null,
      }),
    ).toBe("list");
  });
});
