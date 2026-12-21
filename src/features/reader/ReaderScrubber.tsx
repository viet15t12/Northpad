import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import type { ReaderThemePalette } from "@/features/reader/readerStyles";
import {
  type ChapterMark,
  computeTooltipPosition,
  findChapterAt,
  formatScrubLabel,
  formatScrubParts,
} from "@/features/reader/scrubberModel";

export interface ReaderScrubberProps {
  fraction: number;
  locationInfo: { current: number; total: number } | null;
  marks: ChapterMark[];
  palette: ReaderThemePalette;
  showTopBorder?: boolean;
  remainingText: string | null;
  onSeek: (fraction: number) => void;
  onPrev: () => void;
  onNext: () => void;
}

/**
 * Play Books-style reader footer with a chapter-preview scrubbing bar
 * and a right-aligned pagination cluster.
 */
export function ReaderScrubber({
  fraction,
  locationInfo,
  marks,
  palette,
  showTopBorder = false,
  remainingText,
  onSeek,
  onPrev,
  onNext,
}: ReaderScrubberProps) {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const tooltipRef = useRef<HTMLDivElement | null>(null);
  const pendingSeekRef = useRef<number | null>(null);
  const lastCommittedRef = useRef<number | null>(null);

  const [dragFraction, setDragFraction] = useState<number | null>(null);
  const [dragging, setDragging] = useState(false);
  const [hover, setHover] = useState<{ fraction: number; x: number } | null>(null);
  const [pillMetrics, setPillMetrics] = useState<{ trackWidth: number; tooltipWidth: number }>({
    trackWidth: 0,
    tooltipWidth: 0,
  });

  const displayFraction = dragFraction ?? fraction;
  const pctDisplay = Math.round(
    Math.max(0, Math.min(1, Number.isFinite(displayFraction) ? displayFraction : 0)) * 100,
  );
  const totalLoc = locationInfo?.total ?? null;
  const activeChapter = findChapterAt(marks, displayFraction);
  const ariaValueText = formatScrubLabel(activeChapter, displayFraction, totalLoc);

  const showTooltip = dragging || hover !== null;
  const tooltipFraction = dragging ? displayFraction : (hover?.fraction ?? displayFraction);
  const tooltipChapter = findChapterAt(marks, tooltipFraction);
  const tooltipParts = formatScrubParts(tooltipChapter, tooltipFraction, totalLoc);
  const tooltipLabel = tooltipParts.chapter
    ? `${tooltipParts.chapter} · ${tooltipParts.location}`
    : tooltipParts.location;

  const updateHoverFromPointer = useCallback((clientX: number) => {
    const rect = trackRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0) return;
    const x = Math.max(0, Math.min(rect.width, clientX - rect.left));
    setHover({ fraction: x / rect.width, x });
  }, []);

  const commitSeek = useCallback(
    (value: number) => {
      setDragFraction(null);
      setDragging(false);
      const hadPending = pendingSeekRef.current !== null;
      pendingSeekRef.current = null;
      if (!hadPending && lastCommittedRef.current === value) {
        return;
      }
      if (!hadPending && value === fraction) {
        return;
      }
      lastCommittedRef.current = value;
      onSeek(value);
    },
    [fraction, onSeek],
  );

  useEffect(() => {
    if (!dragging) return;
    const handleWindowRelease = (e: PointerEvent) => {
      if (e.pointerType !== "mouse") {
        setHover(null);
      }
      const pending = pendingSeekRef.current;
      setDragFraction(null);
      setDragging(false);
      if (pending !== null) {
        pendingSeekRef.current = null;
        lastCommittedRef.current = pending;
        onSeek(pending);
      }
    };
    window.addEventListener("pointerup", handleWindowRelease);
    window.addEventListener("pointercancel", handleWindowRelease);
    return () => {
      window.removeEventListener("pointerup", handleWindowRelease);
      window.removeEventListener("pointercancel", handleWindowRelease);
    };
  }, [dragging, onSeek]);

  const anchorX = dragging
    ? displayFraction * (trackRef.current?.clientWidth || pillMetrics.trackWidth)
    : (hover?.x ?? 0);

  useLayoutEffect(() => {
    if (!showTooltip) return;
    const trackWidth = trackRef.current?.clientWidth ?? 0;
    const tooltipWidth = tooltipRef.current?.offsetWidth ?? 0;
    setPillMetrics((prev) =>
      prev.trackWidth === trackWidth && prev.tooltipWidth === tooltipWidth
        ? prev
        : { trackWidth, tooltipWidth },
    );
  }, [showTooltip, tooltipLabel, anchorX]);

  const { pillLeft, caretLeft } = computeTooltipPosition(
    anchorX,
    pillMetrics.trackWidth,
    pillMetrics.tooltipWidth,
  );

  const hoverBtnClass =
    palette.colorScheme === "dark" ? "hover:bg-white/10" : "hover:bg-black/5";

  return (
    <footer
      style={{
        backgroundColor: palette.popoverBg,
        color: palette.fg,
        borderTop: showTopBorder ? `1px solid ${palette.border}` : undefined,
      }}
      className="relative z-20 flex h-11 shrink-0 items-center gap-3 px-4"
    >
      <div
        ref={trackRef}
        onPointerMove={(e) => {
          if (e.pointerType === "mouse" || dragging) {
            updateHoverFromPointer(e.clientX);
          }
        }}
        onPointerLeave={() => setHover(null)}
        className="relative flex min-w-0 flex-1 items-center"
      >
        {showTooltip && (
          <div
            ref={tooltipRef}
            role="tooltip"
            style={{ left: `${pillLeft}px` }}
            className="pointer-events-none absolute bottom-full mb-2.5 z-30 flex max-w-full items-center gap-1 rounded-full border border-white/10 bg-[#202124] px-3 py-1 text-xs font-medium text-[#E8EAED] shadow-lg"
          >
            {tooltipParts.chapter && (
              <>
                <span className="min-w-0 truncate">{tooltipParts.chapter}</span>
                <span aria-hidden="true" className="shrink-0 opacity-70">
                  ·
                </span>
              </>
            )}
            <span className="shrink-0 whitespace-nowrap">{tooltipParts.location}</span>
            <span
              aria-hidden="true"
              style={{ left: `${caretLeft}px` }}
              className="absolute -bottom-1 h-2 w-2 -translate-x-1/2 rotate-45 border-r border-b border-white/10 bg-[#202124]"
            />
          </div>
        )}

        <input
          type="range"
          min={0}
          max={1}
          step={0.001}
          value={displayFraction}
          aria-label="Tiến độ đọc"
          aria-valuetext={ariaValueText}
          style={{ accentColor: palette.accent }}
          onPointerDown={(e) => {
            lastCommittedRef.current = null;
            setDragging(true);
            updateHoverFromPointer(e.clientX);
          }}
          onChange={(e) => {
            const val = Number(e.target.value);
            lastCommittedRef.current = null;
            pendingSeekRef.current = val;
            setDragFraction(val);
          }}
          onPointerUp={(e) => {
            if (e.pointerType !== "mouse") setHover(null);
            commitSeek(Number(e.currentTarget.value));
          }}
          onPointerCancel={(e) => {
            if (e.pointerType !== "mouse") setHover(null);
            commitSeek(Number(e.currentTarget.value));
          }}
          onMouseUp={(e) => commitSeek(Number(e.currentTarget.value))}
          onTouchEnd={(e) => commitSeek(Number(e.currentTarget.value))}
          onKeyUp={(e) => {
            if (
              e.key === "ArrowLeft" ||
              e.key === "ArrowRight" ||
              e.key === "Home" ||
              e.key === "End"
            ) {
              commitSeek(Number(e.currentTarget.value));
            }
          }}
          className="h-1.5 w-full cursor-pointer"
        />
      </div>

      <div
        style={{ color: palette.muted }}
        className="flex shrink-0 items-center gap-1.5 text-xs tabular-nums"
      >
        {(locationInfo || remainingText) && (
          <span className="hidden md:inline mr-1 opacity-85">
            {pctDisplay}%{remainingText ? ` · ${remainingText}` : ""}
          </span>
        )}
        <button
          type="button"
          title="Trang trước (←)"
          aria-label="Trang trước"
          onClick={onPrev}
          style={{ color: palette.fg }}
          className={`rounded-md p-1.5 transition-colors ${hoverBtnClass}`}
        >
          <ChevronLeft className="h-4 w-4" />
        </button>
        <span className="min-w-[3.5rem] text-center">
          {locationInfo ? `${locationInfo.current} / ${locationInfo.total}` : `${pctDisplay}%`}
        </span>
        <button
          type="button"
          title="Trang sau (→)"
          aria-label="Trang sau"
          onClick={onNext}
          style={{ color: palette.fg }}
          className={`rounded-md p-1.5 transition-colors ${hoverBtnClass}`}
        >
          <ChevronRight className="h-4 w-4" />
        </button>
      </div>
    </footer>
  );
}
