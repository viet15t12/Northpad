// Danh mục mẫu sơ đồ Mermaid chuẩn cho thanh công cụ soạn thảo Markdown.

export interface MermaidTemplate {
  id: string;
  label: string;
  description: string;
  code: string;
}

export const MERMAID_TEMPLATES: readonly MermaidTemplate[] = [
  {
    id: "flowchart",
    label: "Flowchart",
    description: "Lưu đồ quy trình",
    code: [
      "flowchart TD",
      "    A[Bắt đầu] --> B{Điều kiện?}",
      "    B -->|Có| C[Thực hiện]",
      "    B -->|Không| D[Bỏ qua]",
      "    C --> E[Kết thúc]",
      "    D --> E",
    ].join("\n"),
  },
  {
    id: "sequence",
    label: "Sequence",
    description: "Biểu đồ tuần tự",
    code: [
      "sequenceDiagram",
      "    participant U as Người dùng",
      "    participant A as Ứng dụng",
      "    U->>A: Gửi yêu cầu",
      "    A-->>U: Trả kết quả",
    ].join("\n"),
  },
  {
    id: "class",
    label: "Class",
    description: "Biểu đồ lớp",
    code: [
      "classDiagram",
      "    class Document {",
      "        +String title",
      "        +save()",
      "    }",
      "    class Note",
      "    Document <|-- Note",
    ].join("\n"),
  },
  {
    id: "state",
    label: "State",
    description: "Biểu đồ trạng thái",
    code: [
      "stateDiagram-v2",
      "    [*] --> Nhap",
      "    Nhap --> DangSua: Chỉnh sửa",
      "    DangSua --> DaLuu: Lưu",
      "    DaLuu --> [*]",
    ].join("\n"),
  },
  {
    id: "er",
    label: "ER Diagram",
    description: "Quan hệ thực thể",
    code: [
      "erDiagram",
      "    FOLDER ||--o{ DOCUMENT : contains",
      "    DOCUMENT {",
      "        string id",
      "        string title",
      "    }",
    ].join("\n"),
  },
  {
    id: "gantt",
    label: "Gantt",
    description: "Tiến độ công việc",
    code: [
      "gantt",
      "    title Kế hoạch tuần",
      "    dateFormat YYYY-MM-DD",
      "    section Thiết kế",
      "    Phân tích :a1, 2026-01-01, 2d",
      "    section Triển khai",
      "    Lập trình :after a1, 3d",
    ].join("\n"),
  },
];

export function formatMermaidBlock(code: string): string {
  return `\`\`\`mermaid\n${code.trim()}\n\`\`\``;
}
