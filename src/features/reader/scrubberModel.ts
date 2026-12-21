export interface ChapterMark {
  start: number;
  label: string;
}

/**
 * Build sorted, consecutively-deduplicated chapter marks from section start
 * fractions and their resolved TOC labels.
 */
export function buildChapterMarks(
  sectionFractions: number[],
  labels: (string | null | undefined)[],
): ChapterMark[] {
  const count = Math.min(sectionFractions.length, labels.length);
  const raw: ChapterMark[] = [];

  for (let i = 0; i < count; i++) {
    const start = sectionFractions[i];
    const trimmed = labels[i]?.trim();
    if (!Number.isFinite(start) || !trimmed) continue;
    raw.push({ start, label: trimmed });
  }

  raw.sort((a, b) => a.start - b.start);

  const deduped: ChapterMark[] = [];
  for (const mark of raw) {
    const prev = deduped[deduped.length - 1];
    if (prev && prev.label === mark.label) continue;
    deduped.push(mark);
  }

  return deduped;
}

/**
 * Find the chapter label active at `fraction` (the last mark with `start <= fraction`).
 */
export function findChapterAt(marks: ChapterMark[], fraction: number): string | null {
  if (!Number.isFinite(fraction) || marks.length === 0) return null;

  let match: ChapterMark | null = null;
  for (const mark of marks) {
    if (mark.start <= fraction && (!match || mark.start >= match.start)) {
      match = mark;
    }
  }
  return match ? match.label : null;
}

/**
 * Split the scrub preview into an optional chapter label and location/percentage text.
 */
export function formatScrubParts(
  chapter: string | null,
  fraction: number,
  totalLoc: number | null,
): { chapter: string | null; location: string } {
  const clamped = Math.max(0, Math.min(1, Number.isFinite(fraction) ? fraction : 0));
  const pct = Math.round(clamped * 100);
  const trimmedChapter = chapter?.trim() || null;

  const hasTotal = typeof totalLoc === "number" && Number.isFinite(totalLoc) && totalLoc > 0;
  const location = hasTotal
    ? `${Math.max(1, Math.round(clamped * totalLoc))} / ${totalLoc} (${pct}%)`
    : `${pct}%`;

  return { chapter: trimmedChapter, location };
}

/**
 * Format the preview label used in the scrubber tooltip and `aria-valuetext`.
 */
export function formatScrubLabel(
  chapter: string | null,
  fraction: number,
  totalLoc: number | null,
): string {
  const parts = formatScrubParts(chapter, fraction, totalLoc);
  return parts.chapter ? `${parts.chapter} · ${parts.location}` : parts.location;
}

/**
 * Clamp the floating tooltip horizontally inside track bounds while keeping
 * its downward caret aimed at `anchorX`.
 */
export function computeTooltipPosition(
  anchorX: number,
  trackWidth: number,
  tooltipWidth: number,
): { pillLeft: number; caretLeft: number } {
  const safeTrack = Math.max(0, Number.isFinite(trackWidth) ? trackWidth : 0);
  const safeTooltip = Math.max(0, Number.isFinite(tooltipWidth) ? tooltipWidth : 0);
  const safeAnchor = Math.max(0, Math.min(safeTrack, Number.isFinite(anchorX) ? anchorX : 0));

  const maxLeft = Math.max(0, safeTrack - safeTooltip);
  const pillLeft = Math.max(0, Math.min(maxLeft, safeAnchor - safeTooltip / 2));

  const caretPad = Math.min(14, safeTooltip / 2);
  const caretLeft = Math.max(
    caretPad,
    Math.min(safeTooltip - caretPad, safeAnchor - pillLeft),
  );

  return { pillLeft, caretLeft };
}
