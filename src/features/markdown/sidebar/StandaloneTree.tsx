// Kho tài liệu (Vault / Link — Loại 1): P1 hỗ trợ tạo mới & mở tài liệu nhanh, P2 hoàn thiện cây thư mục ảo.

import { useState } from "react";
import { ChevronDown, ChevronRight, FilePlus2, FileText, FolderPlus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useMarkdownStore } from "@/store/useMarkdownStore";

export function StandaloneTree() {
  const { folders, documents, tabs, activeTabId, createStandaloneDoc, openStandaloneDoc } =
    useMarkdownStore();
  const [expanded, setExpanded] = useState(true);

  const activeDocId = tabs.find((t) => t.id === activeTabId)?.docId ?? null;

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
            title="Tạo tài liệu Markdown mới (Ctrl+N)"
            onClick={() => void createStandaloneDoc()}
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
            <button
              type="button"
              onClick={() => void createStandaloneDoc()}
              className="w-full rounded px-2 py-2 text-left text-[11px] italic hover:bg-muted hover:text-foreground"
            >
              Chưa có tài liệu nào. Bấm để tạo tài liệu mới…
            </button>
          ) : (
            documents.map((doc) => {
              const isActive = doc.id === activeDocId;
              return (
                <button
                  key={doc.id}
                  type="button"
                  onClick={() => void openStandaloneDoc(doc.id)}
                  className={`flex w-full items-center gap-1.5 rounded px-2 py-1 text-left transition-colors ${
                    isActive
                      ? "bg-secondary font-medium text-foreground"
                      : "text-foreground/90 hover:bg-muted"
                  }`}
                >
                  <FileText className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                  <span className="truncate">{doc.title}</span>
                </button>
              );
            })
          )}
        </div>
      )}
    </div>
  );
}
