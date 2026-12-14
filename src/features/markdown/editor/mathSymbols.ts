// Dữ liệu ký hiệu / mẫu công thức LaTeX và gợi ý tự hoàn thành — P1 sau E1 (mục 3.7.3).

export interface MathSymbolItem {
  id: string;
  label: string;
  latex: string;
  category:
    | "basic"
    | "greek"
    | "operators"
    | "relations"
    | "arrows"
    | "brackets"
    | "calculus"
    | "matrix"
    | "functions"
    | "fonts";
}

export const MATH_SYMBOLS: MathSymbolItem[] = [
  { id: "frac", label: "a/b", latex: "\\frac{▢}{▢}", category: "basic" },
  { id: "sqrt", label: "√", latex: "\\sqrt{▢}", category: "basic" },
  { id: "sup", label: "x²", latex: "^{▢}", category: "basic" },
  { id: "sub", label: "xₙ", latex: "_{▢}", category: "basic" },
  { id: "sum", label: "Σ", latex: "\\sum_{▢}^{▢} ▢", category: "calculus" },
  { id: "int", label: "∫", latex: "\\int_{▢}^{▢} ▢", category: "calculus" },
];

