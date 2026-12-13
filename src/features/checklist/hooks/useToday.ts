import { useEffect, useRef, useState } from "react";

function getLocalDateKey(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function msUntilNextMidnight(): number {
  const now = new Date();
  const next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 1, 0);
  return Math.max(1000, next.getTime() - now.getTime());
}

/**
 * Tracks the local calendar date (`YYYY-MM-DD`).
 * Uses a single `setTimeout` until 00:00:01 plus window `focus` and `visibilitychange` checks
 * (anti-drift after OS sleep, spec 3.6). Fires `onDayChanged` whenever the date rolls over.
 */
export function useToday(onDayChanged?: (newDate: string) => void): string {
  const [today, setToday] = useState<string>(() => getLocalDateKey());
  const todayRef = useRef(today);
  const cbRef = useRef(onDayChanged);
  todayRef.current = today;
  cbRef.current = onDayChanged;

  useEffect(() => {
    let timerId: number | undefined;

    const checkDate = () => {
      const current = getLocalDateKey();
      if (current !== todayRef.current) {
        todayRef.current = current;
        setToday(current);
        cbRef.current?.(current);
      }
    };

    const scheduleMidnight = () => {
      window.clearTimeout(timerId);
      timerId = window.setTimeout(() => {
        checkDate();
        scheduleMidnight();
      }, msUntilNextMidnight());
    };

    scheduleMidnight();

    const onFocusOrVisible = () => {
      if (document.visibilityState === "hidden") return;
      checkDate();
      scheduleMidnight();
    };

    window.addEventListener("focus", onFocusOrVisible);
    document.addEventListener("visibilitychange", onFocusOrVisible);
    return () => {
      window.clearTimeout(timerId);
      window.removeEventListener("focus", onFocusOrVisible);
      document.removeEventListener("visibilitychange", onFocusOrVisible);
    };
  }, []);

  return today;
}

