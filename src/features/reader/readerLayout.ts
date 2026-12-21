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
