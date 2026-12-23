import type {
  ReaderFlow,
  ReaderLayoutMode,
  ReaderTheme,
} from "@/features/reader/readerSettings";

export interface EffectiveLayout {
  flow: ReaderFlow;
  columns: 1 | 2;
}

export const AUTO_LAYOUT_UP = 1024;
export const AUTO_LAYOUT_DOWN = 960;

export function resolveEffectiveLayout(
  mode: ReaderLayoutMode,
  containerWidth: number,
  prevColumns: 1 | 2,
): EffectiveLayout {
  switch (mode) {
    case "scrolled":
      return { flow: "scrolled", columns: 1 };
    case "single":
      return { flow: "paginated", columns: 1 };
    case "double":
      return { flow: "paginated", columns: 2 };
    case "auto": {
      let columns: 1 | 2 = prevColumns;
      if (prevColumns === 1 && containerWidth >= AUTO_LAYOUT_UP) {
        columns = 2;
      } else if (prevColumns === 2 && containerWidth < AUTO_LAYOUT_DOWN) {
        columns = 1;
      }
      return { flow: "paginated", columns };
    }
  }
}

export function spineGradient(theme: ReaderTheme): string {
  switch (theme) {
    case "dark":
      return "linear-gradient(to right, transparent 0%, rgba(0, 0, 0, 0.14) 35%, rgba(0, 0, 0, 0.34) 50%, rgba(0, 0, 0, 0.14) 65%, transparent 100%)";
    case "sepia":
      return "linear-gradient(to right, transparent 0%, rgba(59, 47, 32, 0.04) 35%, rgba(59, 47, 32, 0.11) 50%, rgba(59, 47, 32, 0.04) 65%, transparent 100%)";
    case "light":
    default:
      return "linear-gradient(to right, transparent 0%, rgba(0, 0, 0, 0.03) 35%, rgba(0, 0, 0, 0.08) 50%, rgba(0, 0, 0, 0.03) 65%, transparent 100%)";
  }
}

export interface HighlightToolbarPositionInput {
  x: number;
  y: number;
  toolbarWidth: number;
  viewportWidth: number;
  viewportHeight: number;
  margin?: number;
}

export interface HighlightToolbarPosition {
  left: number;
  top: number;
  placeBelow: boolean;
}

export function computeHighlightToolbarPosition({
  x,
  y,
  toolbarWidth,
  viewportWidth,
  viewportHeight,
  margin = 12,
}: HighlightToolbarPositionInput): HighlightToolbarPosition {
  const effectiveWidth = Math.max(0, toolbarWidth);
  const maxLeft = Math.max(margin, viewportWidth - effectiveWidth - margin);
  const desiredLeft = x - effectiveWidth / 2;
  const left = Math.max(margin, Math.min(maxLeft, desiredLeft));

  const placeBelow = y < 96;
  const top = placeBelow
    ? Math.min(viewportHeight - 80, y + 36)
    : Math.max(56, y - 12);

  return { left, top, placeBelow };
}
