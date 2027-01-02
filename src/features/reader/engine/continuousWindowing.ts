export interface SectionLayoutEstimateInput {
  byteSize: number | undefined;
  fontSize: number;
  lineHeight: number;
  containerWidth: number;
  maxWidth: number;
}

export const MIN_ESTIMATED_SECTION_HEIGHT = 240;
export const MAX_ESTIMATED_SECTION_HEIGHT = 24000;
export const DEFAULT_ESTIMATED_SECTION_HEIGHT = 1200;

/**
 * Estimate a section's rendered height before its iframe is mounted.
 * Scales with font size, line height, and effective text column width.
 */
export function estimateSectionHeight(input: SectionLayoutEstimateInput): number {
  const { byteSize, fontSize, lineHeight, containerWidth, maxWidth } = input;
  if (typeof byteSize !== "number" || !Number.isFinite(byteSize) || byteSize <= 0) {
    return DEFAULT_ESTIMATED_SECTION_HEIGHT;
  }

  const effectiveWidth =
    maxWidth > 0 ? Math.min(containerWidth || maxWidth, maxWidth) : containerWidth || 720;
  const widthFactor = 720 / Math.max(320, effectiveWidth);
  const fontFactor = Math.max(0.7, fontSize / 18);
  const lineFactor = Math.max(0.7, lineHeight / 1.65);

  // Empirically ~2.6 bytes of XHTML per vertical pixel at 18px / 1.65 / 720px width
  const raw = (byteSize / 2.6) * fontFactor * lineFactor * widthFactor;
  return Math.round(
    Math.max(MIN_ESTIMATED_SECTION_HEIGHT, Math.min(MAX_ESTIMATED_SECTION_HEIGHT, raw)),
  );
}

export interface WindowRangeInput {
  heights: number[];
  scrollTop: number;
  viewportHeight: number;
  mountedIndices: ReadonlySet<number>;
  /** Multiplier of viewportHeight loaded above and below viewport */
  loadBufferScreens?: number;
  /** Multiplier of viewportHeight kept before unloading (hysteresis) */
  unloadBufferScreens?: number;
  /** Minimum pixel buffer for load window */
  minLoadBufferPx?: number;
  /** Minimum pixel buffer for unload window */
  minUnloadBufferPx?: number;
}

export interface WindowRangeResult {
  toMount: number[];
  toUnmount: number[];
  visibleRange: [number, number] | null;
}

/**
 * Height-based virtualized load window: mounts every section overlapping
 * [scrollTop - loadBuffer, scrollTop + viewportHeight + loadBuffer] and
 * unmounts mounted sections outside the wider unload hysteresis band.
 */
export function computeLoadWindow(input: WindowRangeInput): WindowRangeResult {
  const {
    heights,
    scrollTop,
    viewportHeight,
    mountedIndices,
    loadBufferScreens = 1.25,
    unloadBufferScreens = 2.25,
    minLoadBufferPx = 800,
    minUnloadBufferPx = 1500,
  } = input;

  const vp = Math.max(200, viewportHeight);
  const loadBuffer = Math.max(minLoadBufferPx, Math.round(vp * loadBufferScreens));
  const unloadBuffer = Math.max(
    loadBuffer + 300,
    minUnloadBufferPx,
    Math.round(vp * unloadBufferScreens),
  );

  const viewTop = scrollTop;
  const viewBottom = scrollTop + vp;
  const loadTop = viewTop - loadBuffer;
  const loadBottom = viewBottom + loadBuffer;
  const keepTop = viewTop - unloadBuffer;
  const keepBottom = viewBottom + unloadBuffer;

  const toMount: number[] = [];
  const toUnmount: number[] = [];
  let firstVisible = -1;
  let lastVisible = -1;

  let cursor = 0;
  for (let i = 0; i < heights.length; i++) {
    const h = Math.max(1, heights[i]);
    const top = cursor;
    const bottom = cursor + h;
    cursor = bottom;

    if (bottom > viewTop && top < viewBottom) {
      if (firstVisible === -1) firstVisible = i;
      lastVisible = i;
    }

    const inLoadBand = bottom >= loadTop && top <= loadBottom;
    const inKeepBand = bottom >= keepTop && top <= keepBottom;

    if (inLoadBand && !mountedIndices.has(i)) {
      toMount.push(i);
    } else if (!inKeepBand && mountedIndices.has(i)) {
      toUnmount.push(i);
    }
  }

  return {
    toMount,
    toUnmount,
    visibleRange: firstVisible === -1 ? null : [firstVisible, lastVisible],
  };
}
