// Cây thư mục ảo Vault / Link (Loại 1 — triển khai đầy đủ ở P2).

import { useState } from "react";
import { ChevronDown, ChevronRight, FilePlus2, FolderPlus, FileText } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useMarkdownStore } from "@/store/useMarkdownStore";

export function StandaloneTree() {
  const { folders, documents } = useMarkdownStore();
  const [expanded, setExpanded] = useState(true);

  return (
    <div className="p-2">
      <div className="mb-1 flex items-center justify-between">
        <button
          type="button"
          className="flex items-center gap-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground hover:text-foreground"
          onClick={() => setExpanded((v) => !v)}
        >
          {expanded ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
          Kho tài liệu
        </button>
        <div className="flex items-center gap-0.5">
          <Button
            variant="ghost"
            size="icon"
            className="h-6 w-6"
            title="Tạo tài liệu mới (P2)"
            disabled
          >
            <FilePlus2 className="h-3.5 w-3.5" />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            className="h-6 w-6"
            title="Tạo thư mục ảo (P2)"
            disabled
          >
            <FolderPlus className="h-3.5 w-3.5" />
          </Button>
        </div>
      </div>

      {expanded && (
        <div className="space-y-0.5 pl-1 text-xs text-muted-foreground">
          {folders.length === 0 && documents.length === 0 ? (
            <p className="px-2 py-2 text-[11px] italic">
              Chưa có tài liệu Vault/Link nào.
            </p>
          ) : (
            documents.map((doc) => (
              <div
                key={doc.id}
                className="flex items-center gap-1.5 rounded px-2 py-1 text-foreground/90 hover:bg-muted"
              >
                <FileText className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                <span className="truncate">{doc.title}</span>
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
}

