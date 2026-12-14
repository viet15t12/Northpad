// Khung xem trước Markdown (GFM + KaTeX + Mermaid + Sync Scroll 2 chiều) — triển khai đầy đủ ở P1.

import type { MdTabState } from "@/store/useMarkdownStore";

export interface MarkdownPreviewPaneProps {
  tab: MdTabState;
}

export function MarkdownPreviewPane({ tab }: MarkdownPreviewPaneProps) {
  return (
    <div className="h-full w-full overflow-y-auto bg-background p-6 text-xs text-muted-foreground">
      <p>Markdown Live Preview placeholder — {tab.title} (P1)</p>
    </div>
  );
}

