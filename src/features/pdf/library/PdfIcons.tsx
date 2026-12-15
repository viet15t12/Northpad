// Shared SVG icons & drag-and-drop MIME constants for the PDF File Manager UI.

export const DRAG_DOC_MIME = "application/x-esach-pdf-doc";
export const DRAG_FOLDER_MIME = "application/x-esach-pdf-folder";

/** Icon thư mục kiểu trình quản lý file (vàng hổ phách, trạng thái đóng/mở). */
export function FolderSvg({
  open: isOpen,
  className = "h-4 w-4 shrink-0",
}: {
  open?: boolean;
  className?: string;
}) {
  if (isOpen) {
    return (
      <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
        <path
          d="M3 6.5A2.5 2.5 0 0 1 5.5 4h3.67a2 2 0 0 1 1.49.67l1.17 1.33H18.5A2.5 2.5 0 0 1 21 8.5V10H5.5a2 2 0 0 0-1.92 1.45L3 13.5v-7Z"
          fill="#F59E0B"
        />
        <path
          d="M4.55 11.2A1.5 1.5 0 0 1 6 10h15.2a1.2 1.2 0 0 1 1.15 1.53l-1.9 6.65A2.5 2.5 0 0 1 18.05 20H4.5A2.5 2.5 0 0 1 2 17.5l2.55-6.3Z"
          fill="#FBBF24"
        />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
      <path
        d="M3 6.5A2.5 2.5 0 0 1 5.5 4h3.67a2 2 0 0 1 1.49.67l1.17 1.33H18.5A2.5 2.5 0 0 1 21 8.5v9a2.5 2.5 0 0 1-2.5 2.5h-13A2.5 2.5 0 0 1 3 17.5v-11Z"
        fill="#FBBF24"
      />
      <path
        d="M3 8.5h18v9a2.5 2.5 0 0 1-2.5 2.5h-13A2.5 2.5 0 0 1 3 17.5v-9Z"
        fill="#F59E0B"
        fillOpacity="0.28"
      />
    </svg>
  );
}

/** Icon file PDF có góc gập và nhãn đỏ đặc trưng. */
export function PdfFileSvg({ className = "h-5 w-5 shrink-0" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
      <path
        d="M5 3.5A1.5 1.5 0 0 1 6.5 2H14l5 5v13.5a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 5 20.5v-17Z"
        fill="#FFFFFF"
        stroke="#DC2626"
        strokeWidth="1.4"
      />
      <path d="M14 2v4a1 1 0 0 0 1 1h4" fill="#FCA5A5" stroke="#DC2626" strokeWidth="1.2" />
      <rect x="3" y="12.5" width="15" height="6.5" rx="1.5" fill="#DC2626" />
      <text
        x="10.5"
        y="17.2"
        textAnchor="middle"
        fill="#FFFFFF"
        fontSize="5.2"
        fontWeight="700"
        fontFamily="system-ui, sans-serif"
      >
        PDF
      </text>
    </svg>
  );
}

