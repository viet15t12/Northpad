// Tab xem ảnh / SVG chỉ đọc (zoom, kéo, kích thước/dung lượng, chèn nhanh vào tài liệu) — P3.

import type { MdTabState } from "@/store/useMarkdownStore";

export interface ImageViewerProps {
  tab: MdTabState;
}

export function ImageViewer({ tab }: ImageViewerProps) {
  return (
    <div className="flex flex-1 items-center justify-center p-6 text-xs text-muted-foreground">
      ImageViewer placeholder — {tab.title} (P3)
    </div>
  );
}

