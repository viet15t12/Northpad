import { useEffect, useRef, useState } from "react";
import type { ReaderThemePalette } from "@/features/reader/readerStyles";

export type ReaderPopoverId = "toc" | "search" | "appearance";

export interface ReaderPopoverProps {
  label: string;
  onClose: () => void;
  returnFocusTo?: HTMLElement | null;
  palette: ReaderThemePalette;
  className?: string;
  children: React.ReactNode;
}

const FOCUSABLE_SELECTOR =
  'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])';

export function ReaderPopover({
  label,
  onClose,
  returnFocusTo,
  palette,
  className = "",
  children,
}: ReaderPopoverProps) {
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const returnFocusRef = useRef<HTMLElement | null | undefined>(returnFocusTo);
  returnFocusRef.current = returnFocusTo;
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const el = dialogRef.current;
    if (el) {
      const firstFocusable = el.querySelector<HTMLElement>(FOCUSABLE_SELECTOR);
      (firstFocusable ?? el).focus();
    }

    const rafId = window.requestAnimationFrame(() => {
      setVisible(true);
    });

    return () => {
      window.cancelAnimationFrame(rafId);
      const active = document.activeElement;
      if (
        (el?.contains(active) ?? false) ||
        active === document.body ||
        active === null
      ) {
        returnFocusRef.current?.focus();
      }
    };
  }, []);

  return (
    <div
      ref={dialogRef}
      role="dialog"
      aria-label={label}
      tabIndex={-1}
      onMouseDown={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.preventDefault();
          e.stopPropagation();
          onClose();
        }
      }}
      style={{
        backgroundColor: palette.popoverBg,
        borderColor: palette.border,
        color: palette.fg,
      }}
      className={`absolute top-14 right-4 z-30 rounded-2xl border shadow-2xl transition-opacity duration-150 outline-none ${
        visible ? "opacity-100" : "opacity-0"
      } ${className}`}
    >
      {children}
    </div>
  );
}
