// Giao diện nổi nhập công thức kiểu MathType (bảng ký hiệu, mẫu ô trống, xem trước KaTeX) — P1 sau E1 (mục 3.7.3).

export interface MathEditorPopupProps {
  open: boolean;
  initialLatex?: string;
  displayMode?: boolean;
  onInsert: (latex: string, displayMode: boolean) => void;
  onClose: () => void;
}

export function MathEditorPopup({ open }: MathEditorPopupProps) {
  if (!open) return null;
  return null;
}

