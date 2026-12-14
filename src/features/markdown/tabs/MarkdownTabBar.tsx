// Thanh Multi-tab cho phân hệ Markdown (dirty dot, auto-save indicator, đóng tab, sắp xếp kéo thả).

import { FileText, Image as ImageIcon, RefreshCw, X } from "lucide-react";
import { useMarkdownStore } from "@/store/useMarkdownStore";

export function MarkdownTabBar() {
  const { tabs, activeTabId, setActiveTab, closeTab } = useMarkdownStore();

  if (tabs.length === 0) {
    return (
      <div className="flex h-9 items-center px-3 text-xs text-muted-foreground">
        Chưa có tab nào đang mở
      </div>
    );
  }

  return (
    <div className="flex h-9 items-center overflow-x-auto">
      {tabs.map((tab) => {
        const active = tab.id === activeTabId;
        return (
          <div
            key={tab.id}
            role="tab"
            aria-selected={active}
            onClick={() => setActiveTab(tab.id)}
            className={`group flex h-full max-w-[220px] shrink-0 cursor-pointer items-center gap-1.5 border-r px-3 text-xs transition-colors ${
              active
                ? "bg-background font-medium text-foreground"
                : "bg-muted/30 text-muted-foreground hover:bg-muted/60"
            }`}
          >
            {tab.isImage ? (
              <ImageIcon className="h-3.5 w-3.5 shrink-0" />
            ) : (
              <FileText className="h-3.5 w-3.5 shrink-0" />
            )}
            <span className="truncate">{tab.title}</span>
            {tab.autosave && (
              <RefreshCw
                className="h-3 w-3 shrink-0 text-emerald-500/80"
                aria-label="Auto-save đang bật"
              />
            )}
            {tab.isDirty && (
              <span
                className="h-1.5 w-1.5 shrink-0 rounded-full bg-amber-500"
                title="Có thay đổi chưa lưu"
              />
            )}
            <button
              type="button"
              aria-label={`Đóng tab ${tab.title}`}
              onClick={(e) => {
                e.stopPropagation();
                closeTab(tab.id);
              }}
              className="ml-1 rounded p-0.5 opacity-60 hover:bg-muted hover:opacity-100"
            >
              <X className="h-3 w-3" />
            </button>
          </div>
        );
      })}
    </div>
  );
}

