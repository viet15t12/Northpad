// Cấu hình bố cục trình soạn thảo Markdown: tỉ lệ chia soạn:xem, đọc cài đặt boolean,
// và hàm khớp phím tắt Alt+Z / Escape an toàn với event.defaultPrevented.

export interface SplitRatioPreset {
  label: string;
  editorPart: number;
  previewPart: number;
  percent: number;
}

export const MIN_SPLIT_RATIO = 15;
export const MAX_SPLIT_RATIO = 85;
export const DEFAULT_SPLIT_RATIO = 50;

const RAW_PRESETS: ReadonlyArray<readonly [number, number]> = [
  [1, 5],
  [1, 4],
  [1, 3],
  [1, 2],
  [1, 1],
  [2, 1],
  [3, 1],
  [4, 1],
  [5, 1],
];

export const SPLIT_RATIO_PRESETS: readonly SplitRatioPreset[] = RAW_PRESETS.map(
  ([editorPart, previewPart]) => ({
    label: `${editorPart}:${previewPart}`,
    editorPart,
    previewPart,
    percent: (editorPart / (editorPart + previewPart)) * 100,
  }),
);

export function clampSplitRatio(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_SPLIT_RATIO;
  return Math.max(MIN_SPLIT_RATIO, Math.min(MAX_SPLIT_RATIO, value));
}

export function parseSplitRatioSetting(
  raw: string | undefined,
  fallback = DEFAULT_SPLIT_RATIO,
): number {
  if (raw === undefined || raw.trim() === "") return clampSplitRatio(fallback);
  const parsed = Number(raw);
  if (!Number.isFinite(parsed)) return clampSplitRatio(fallback);
  return clampSplitRatio(parsed);
}

export function findNearestSplitPreset(ratio: number): string {
  const safe = clampSplitRatio(ratio);
  let best: SplitRatioPreset | null = null;
  let bestDiff = Infinity;
  for (const preset of SPLIT_RATIO_PRESETS) {
    const diff = Math.abs(preset.percent - safe);
    if (diff < bestDiff) {
      bestDiff = diff;
      best = preset;
    }
  }
  if (best && bestDiff <= 1.5) {
    return best.label;
  }
  return `${Math.round(safe)}%`;
}

export function parseBooleanSetting(
  raw: string | undefined,
  defaultValue: boolean,
): boolean {
  if (raw === "true") return true;
  if (raw === "false") return false;
  return defaultValue;
}

export function isWordWrapShortcut(
  e: Pick<
    KeyboardEvent,
    "defaultPrevented" | "altKey" | "ctrlKey" | "metaKey" | "shiftKey" | "code"
  >,
): boolean {
  if (e.defaultPrevented) return false;
  return e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey && e.code === "KeyZ";
}

export function shouldExitFocusModeOnEscape(
  e: Pick<KeyboardEvent, "defaultPrevented" | "key">,
  opts: { focusMode: boolean; hasOpenOverlay: boolean },
): boolean {
  if (!opts.focusMode || opts.hasOpenOverlay) return false;
  if (e.defaultPrevented) return false;
  return e.key === "Escape";
}
