// Thanh công cụ định dạng nhanh + chuyển View Mode (Editor / Split / Preview / Browser).

import { Columns2, Eye, Globe, PenLine } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useMarkdownStore, type MdTabState } from "@/store/useMarkdownStore";

export interface EditorToolbarProps {
  tab: MdTabState;
}

export function EditorToolbar({ tab }: EditorToolbarProps) {
  const setTabViewMode = useMarkdownStore((s) => s.setTabViewMode);

  return (
    <div className="flex h-9 shrink-0 items-center justify-between border-b bg-card/40 px-2">
      <div className="flex items-center gap-1 text-xs text-muted-foreground">
        <span className="px-1 text-[11px]">Thanh định dạng nhanh (P1)</span>
      </div>

      <div className="flex items-center gap-1">
        <Button
          variant={tab.viewMode === "editor" ? "secondary" : "ghost"}
          size="sm"
          className="h-7 gap-1 px-2 text-xs"
          onClick={() => setTabViewMode(tab.id, "editor")}
          title="Chỉ soạn thảo"
        >
          <PenLine className="h-3.5 w-3.5" />
          Soạn
        </Button>
        <Button
          variant={tab.viewMode === "split" ? "secondary" : "ghost"}
          size="sm"
          className="h-7 gap-1 px-2 text-xs"
          onClick={() => setTabViewMode(tab.id, "split")}
          title="Song song (Ctrl+\\)"
        >
          <Columns2 className="h-3.5 w-3.5" />
          Song song
        </Button>
        <Button
          variant={tab.viewMode === "preview" ? "secondary" : "ghost"}
          size="sm"
          className="h-7 gap-1 px-2 text-xs"
          onClick={() => setTabViewMode(tab.id, "preview")}
          title="Xem trước (Ctrl+Shift+V)"
        >
          <Eye className="h-3.5 w-3.5" />
          Xem trước
        </Button>
        <Button
          variant="ghost"
          size="sm"
          className="h-7 gap-1 px-2 text-xs"
          title="Mở trên trình duyệt ngoài (P5 · Ctrl+Shift+B)"
          disabled
        >
          <Globe className="h-3.5 w-3.5" />
          Trình duyệt
        </Button>
      </div>
    </div>
  );
}

