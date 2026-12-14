// Dữ liệu ký hiệu / mẫu công thức LaTeX cho MathEditorPopup (mục 3.7.3).

export type MathSymbolCategory =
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

export interface MathSymbolItem {
  id: string;
  label: string;
  latex: string;
  title: string;
  category: MathSymbolCategory;
}

export const MATH_CATEGORIES: { id: MathSymbolCategory; label: string }[] = [
  { id: "basic", label: "Cơ bản" },
  { id: "greek", label: "Hy Lạp" },
  { id: "operators", label: "Toán tử" },
  { id: "relations", label: "Quan hệ" },
  { id: "arrows", label: "Mũi tên" },
  { id: "brackets", label: "Ngoặc" },
  { id: "calculus", label: "Tích phân/Σ" },
  { id: "matrix", label: "Ma trận" },
  { id: "functions", label: "Hàm" },
  { id: "fonts", label: "Font" },
];

export const MATH_SYMBOLS: MathSymbolItem[] = [
  // Cơ bản
  { id: "frac", label: "a/b", latex: "\\frac{▢}{▢}", title: "Phân số", category: "basic" },
  { id: "sqrt", label: "√x", latex: "\\sqrt{▢}", title: "Căn bậc hai", category: "basic" },
  { id: "nthroot", label: "ⁿ√x", latex: "\\sqrt[▢]{▢}", title: "Căn bậc n", category: "basic" },
  { id: "sup", label: "x²", latex: "{▢}^{▢}", title: "Số mũ", category: "basic" },
  { id: "sub", label: "xₙ", latex: "{▢}_{▢}", title: "Chỉ số dưới", category: "basic" },
  { id: "subsup", label: "xₙ²", latex: "{▢}_{▢}^{▢}", title: "Chỉ số trên & dưới", category: "basic" },
  { id: "vec", label: "x⃗", latex: "\\vec{▢}", title: "Vector", category: "basic" },
  { id: "hat", label: "x̂", latex: "\\hat{▢}", title: "Mũ", category: "basic" },
  { id: "bar", label: "x̄", latex: "\\overline{▢}", title: "Gạch trên", category: "basic" },
  { id: "binom", label: "(n k)", latex: "\\binom{▢}{▢}", title: "Tổ hợp", category: "basic" },

  // Hy Lạp
  { id: "alpha", label: "α", latex: "\\alpha", title: "Alpha", category: "greek" },
  { id: "beta", label: "β", latex: "\\beta", title: "Beta", category: "greek" },
  { id: "gamma", label: "γ", latex: "\\gamma", title: "Gamma", category: "greek" },
  { id: "delta", label: "δ", latex: "\\delta", title: "Delta", category: "greek" },
  { id: "Delta", label: "Δ", latex: "\\Delta", title: "Delta hoa", category: "greek" },
  { id: "epsilon", label: "ε", latex: "\\varepsilon", title: "Epsilon", category: "greek" },
  { id: "theta", label: "θ", latex: "\\theta", title: "Theta", category: "greek" },
  { id: "lambda", label: "λ", latex: "\\lambda", title: "Lambda", category: "greek" },
  { id: "mu", label: "μ", latex: "\\mu", title: "Mu", category: "greek" },
  { id: "pi", label: "π", latex: "\\pi", title: "Pi", category: "greek" },
  { id: "sigma", label: "σ", latex: "\\sigma", title: "Sigma", category: "greek" },
  { id: "Sigma", label: "Σ", latex: "\\Sigma", title: "Sigma hoa", category: "greek" },
  { id: "phi", label: "φ", latex: "\\varphi", title: "Phi", category: "greek" },
  { id: "omega", label: "ω", latex: "\\omega", title: "Omega", category: "greek" },
  { id: "Omega", label: "Ω", latex: "\\Omega", title: "Omega hoa", category: "greek" },

  // Toán tử
  { id: "pm", label: "±", latex: "\\pm", title: "Cộng trừ", category: "operators" },
  { id: "mp", label: "∓", latex: "\\mp", title: "Trừ cộng", category: "operators" },
  { id: "times", label: "×", latex: "\\times", title: "Nhân", category: "operators" },
  { id: "cdot", label: "·", latex: "\\cdot", title: "Chấm nhân", category: "operators" },
  { id: "div", label: "÷", latex: "\\div", title: "Chia", category: "operators" },
  { id: "infty", label: "∞", latex: "\\infty", title: "Vô cực", category: "operators" },
  { id: "partial", label: "∂", latex: "\\partial", title: "Đạo hàm riêng", category: "operators" },
  { id: "nabla", label: "∇", latex: "\\nabla", title: "Nabla", category: "operators" },
  { id: "forall", label: "∀", latex: "\\forall", title: "Với mọi", category: "operators" },
  { id: "exists", label: "∃", latex: "\\exists", title: "Tồn tại", category: "operators" },

  // Quan hệ
  { id: "leq", label: "≤", latex: "\\leq", title: "Nhỏ hơn hoặc bằng", category: "relations" },
  { id: "geq", label: "≥", latex: "\\geq", title: "Lớn hơn hoặc bằng", category: "relations" },
  { id: "neq", label: "≠", latex: "\\neq", title: "Khác", category: "relations" },
  { id: "approx", label: "≈", latex: "\\approx", title: "Xấp xỉ", category: "relations" },
  { id: "equiv", label: "≡", latex: "\\equiv", title: "Đồng dư / tương đương", category: "relations" },
  { id: "in", label: "∈", latex: "\\in", title: "Thuộc", category: "relations" },
  { id: "notin", label: "∉", latex: "\\notin", title: "Không thuộc", category: "relations" },
  { id: "subset", label: "⊂", latex: "\\subset", title: "Tập con", category: "relations" },
  { id: "subseteq", label: "⊆", latex: "\\subseteq", title: "Tập con hoặc bằng", category: "relations" },
  { id: "cup", label: "∪", latex: "\\cup", title: "Hợp", category: "relations" },
  { id: "cap", label: "∩", latex: "\\cap", title: "Giao", category: "relations" },

  // Mũi tên
  { id: "to", label: "→", latex: "\\to", title: "Mũi tên phải", category: "arrows" },
  { id: "leftarrow", label: "←", latex: "\\leftarrow", title: "Mũi tên trái", category: "arrows" },
  { id: "leftrightarrow", label: "↔", latex: "\\leftrightarrow", title: "Hai chiều", category: "arrows" },
  { id: "Rightarrow", label: "⇒", latex: "\\Rightarrow", title: "Suy ra", category: "arrows" },
  { id: "Leftrightarrow", label: "⇔", latex: "\\Leftrightarrow", title: "Tương đương", category: "arrows" },
  { id: "mapsto", label: "↦", latex: "\\mapsto", title: "Ánh xạ", category: "arrows" },

  // Ngoặc co giãn
  { id: "parens", label: "( )", latex: "\\left( ▢ \\right)", title: "Ngoặc tròn co giãn", category: "brackets" },
  { id: "brackets", label: "[ ]", latex: "\\left[ ▢ \\right]", title: "Ngoặc vuông co giãn", category: "brackets" },
  { id: "braces", label: "{ }", latex: "\\left\\{ ▢ \\right\\}", title: "Ngoặc nhọn co giãn", category: "brackets" },
  { id: "abs", label: "|x|", latex: "\\left| ▢ \\right|", title: "Trị tuyệt đối", category: "brackets" },
  { id: "norm", label: "‖x‖", latex: "\\left\\| ▢ \\right\\|", title: "Chuẩn (norm)", category: "brackets" },
  { id: "floor", label: "⌊x⌋", latex: "\\lfloor ▢ \\rfloor", title: "Sàn (floor)", category: "brackets" },
  { id: "ceil", label: "⌈x⌉", latex: "\\lceil ▢ \\rceil", title: "Trần (ceil)", category: "brackets" },

  // Tích phân / Tổng
  { id: "sum", label: "∑", latex: "\\sum_{▢}^{▢} ▢", title: "Tổng Sigma", category: "calculus" },
  { id: "prod", label: "∏", latex: "\\prod_{▢}^{▢} ▢", title: "Tích Pi", category: "calculus" },
  { id: "int", label: "∫", latex: "\\int_{▢}^{▢} ▢ \\, dx", title: "Tích phân xác định", category: "calculus" },
  { id: "oint", label: "∮", latex: "\\oint_{▢} ▢", title: "Tích phân đường kín", category: "calculus" },
  { id: "lim", label: "lim", latex: "\\lim_{▢ \\to ▢} ▢", title: "Giới hạn", category: "calculus" },
  { id: "deriv", label: "dy/dx", latex: "\\frac{d▢}{d▢}", title: "Đạo hàm", category: "calculus" },
  { id: "pderiv", label: "∂f/∂x", latex: "\\frac{\\partial ▢}{\\partial ▢}", title: "Đạo hàm riêng", category: "calculus" },

  // Ma trận & hệ phương trình
  {
    id: "pmatrix2",
    label: "(2×2)",
    latex: "\\begin{pmatrix}\n▢ & ▢ \\\\\n▢ & ▢\n\\end{pmatrix}",
    title: "Ma trận ngoặc tròn 2×2",
    category: "matrix",
  },
  {
    id: "bmatrix2",
    label: "[2×2]",
    latex: "\\begin{bmatrix}\n▢ & ▢ \\\\\n▢ & ▢\n\\end{bmatrix}",
    title: "Ma trận ngoặc vuông 2×2",
    category: "matrix",
  },
  {
    id: "cases",
    label: "{ hệ",
    latex: "\\begin{cases}\n▢, & ▢ \\\\\n▢, & ▢\n\\end{cases}",
    title: "Hệ phương trình / hàm phân nhánh",
    category: "matrix",
  },
  {
    id: "aligned",
    label: "align",
    latex: "\\begin{aligned}\n▢ &= ▢ \\\\\n  &= ▢\n\\end{aligned}",
    title: "Nhiều dòng căn dấu =",
    category: "matrix",
  },

  // Hàm
  { id: "sin", label: "sin", latex: "\\sin(▢)", title: "Sin", category: "functions" },
  { id: "cos", label: "cos", latex: "\\cos(▢)", title: "Cos", category: "functions" },
  { id: "tan", label: "tan", latex: "\\tan(▢)", title: "Tan", category: "functions" },
  { id: "log", label: "log", latex: "\\log_{▢}(▢)", title: "Logarit", category: "functions" },
  { id: "ln", label: "ln", latex: "\\ln(▢)", title: "Logarit tự nhiên", category: "functions" },
  { id: "exp", label: "exp", latex: "\\exp(▢)", title: "Hàm mũ", category: "functions" },
  { id: "max", label: "max", latex: "\\max_{▢} ▢", title: "Giá trị lớn nhất", category: "functions" },
  { id: "min", label: "min", latex: "\\min_{▢} ▢", title: "Giá trị nhỏ nhất", category: "functions" },

  // Kiểu chữ
  { id: "mathbb", label: "ℝ", latex: "\\mathbb{R}", title: "Tập số thực", category: "fonts" },
  { id: "mathbbN", label: "ℕ", latex: "\\mathbb{N}", title: "Tập số tự nhiên", category: "fonts" },
  { id: "mathbbZ", label: "ℤ", latex: "\\mathbb{Z}", title: "Tập số nguyên", category: "fonts" },
  { id: "mathbf", label: "𝐁", latex: "\\mathbf{▢}", title: "Chữ đậm toán học", category: "fonts" },
  { id: "mathcal", label: "ℒ", latex: "\\mathcal{▢}", title: "Chữ hoa viết tay", category: "fonts" },
  { id: "text", label: "abc", latex: "\\text{▢}", title: "Văn bản thường trong công thức", category: "fonts" },
];
