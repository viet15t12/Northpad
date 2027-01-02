import type { FoliateAnnotation } from "@/features/reader/foliate";
import type { Highlight } from "@/lib/api";

export const SEARCH_ALL_COLOR = "__search_all__";
export const SEARCH_ACTIVE_COLOR = "__search_active__";
export const SEARCH_ALL_RGBA = "rgba(251, 146, 60, 0.35)";
export const SEARCH_ACTIVE_RGBA = "rgba(249, 115, 22, 0.65)";

export const SEARCH_ALL_KEY_PREFIX = "search-all:";
export const SEARCH_ACTIVE_KEY_PREFIX = "search-active:";

export function searchAllOverlayKey(cfi: string): string {
  return `${SEARCH_ALL_KEY_PREFIX}${cfi}`;
}

export function searchActiveOverlayKey(cfi: string): string {
  return `${SEARCH_ACTIVE_KEY_PREFIX}${cfi}`;
}

export function isSearchOverlayKey(key: string): boolean {
  return (
    key.startsWith(SEARCH_ALL_KEY_PREFIX) ||
    key.startsWith(SEARCH_ACTIVE_KEY_PREFIX)
  );
}

export function userAnnotations(
  highlights: Highlight[],
  visible: boolean,
): FoliateAnnotation[] {
  if (!visible) return [];
  return highlights.map((h) => ({
    value: h.cfiRange,
    color: h.color,
    style: h.style,
    id: h.id,
  }));
}

export function annotationsToRestoreAfterSearch(
  highlights: Highlight[],
  visible: boolean,
  searchCfis: string[],
): FoliateAnnotation[] {
  if (!visible || searchCfis.length === 0) return [];
  const searchSet = new Set(searchCfis);
  return highlights
    .filter((h) => searchSet.has(h.cfiRange))
    .map((h) => ({
      value: h.cfiRange,
      color: h.color,
      style: h.style,
      id: h.id,
    }));
}
