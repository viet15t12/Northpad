// Lưu & đọc kiểu hiển thị Thư viện Markdown ("list" | "grid") bền vững qua `md_settings`
// kèm bản sao đồng bộ trong `localStorage` để tránh nháy "dòng -> lưới" trước khi `bootstrap()` hoàn tất.

import type { MdStandaloneFilter } from "@/store/useMarkdownStore";

export type MarkdownLibraryLayout = "grid" | "list";

export type LibraryScope =
  | { kind: "standalone"; filter: MdStandaloneFilter; folderId: string | null }
  | { kind: "projects-root" }
  | { kind: "repo"; repoId: string; relDir: string };

export const MD_LIBRARY_LAYOUT_SETTING_KEY = "library.layout";
export const MD_LIBRARY_LAYOUT_STORAGE_KEY = "northpad:md:library.layout";

export function parseLibraryLayout(raw: string | null | undefined): MarkdownLibraryLayout | null {
  if (raw === "grid" || raw === "list") return raw;
  return null;
}

export function readCachedLibraryLayout(
  storage: Pick<Storage, "getItem"> | null | undefined =
    typeof window !== "undefined" ? window.localStorage : null,
): MarkdownLibraryLayout | null {
  if (!storage) return null;
  try {
    return parseLibraryLayout(storage.getItem(MD_LIBRARY_LAYOUT_STORAGE_KEY));
  } catch {
    return null;
  }
}

export function writeCachedLibraryLayout(
  layout: MarkdownLibraryLayout,
  storage: Pick<Storage, "setItem"> | null | undefined =
    typeof window !== "undefined" ? window.localStorage : null,
): void {
  if (!storage) return;
  try {
    storage.setItem(MD_LIBRARY_LAYOUT_STORAGE_KEY, layout);
  } catch {
    // ignore storage quota/privacy errors
  }
}

/**
 * Xác định kiểu hiển thị hiện tại mà không gây nháy khi `bootstrap()` chưa nạp xong SQLite:
 * - Nếu `settings["library.layout"]` đã có giá trị hợp lệ -> ưu tiên dùng.
 * - Nếu `bootstrap()` chưa hoàn tất -> dùng bản sao đồng bộ từ `localStorage` (nếu có).
 * - Mặc định fallback `"list"`.
 */
export function resolveLibraryLayout(args: {
  settingValue: string | undefined;
  initialized: boolean;
  cachedLayout?: MarkdownLibraryLayout | null;
}): MarkdownLibraryLayout {
  const fromSetting = parseLibraryLayout(args.settingValue);
  if (fromSetting) return fromSetting;
  if (!args.initialized && args.cachedLayout) {
    return args.cachedLayout;
  }
  return "list";
}
