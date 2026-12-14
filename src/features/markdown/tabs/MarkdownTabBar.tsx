// Thanh Multi-tab cho phân hệ Markdown (dirty dot, auto-save indicator, đóng tab, click chuột giữa, menu chuột phải).

import { useState } from "react";
import { FileText, Image as ImageIcon, RefreshCw, X } from "lucide-react";
import { useMarkdownStore, type MdTabState } from "@/store/useMarkdownStore";
import { MdContextMenu, type MdContextMenuItem } from "../components/MdContextMenu";

export function MarkdownTabBar() {
  const {
    tabs,
    documents,
    activeTabId,
    setActiveTab,
    closeTab,
    closeOtherTabs,
    closeTabsToRight,
    toggleTabAutosave,
  } = useMarkdownStore();

  const [menu, setMenu] = useState<{ x: number; y: number; tab: MdTabState } | null>(null);

  if (tabs.length === 0) {
    return (
      <div className="flex h-9 items-center px-3 text-xs text-muted-foreground">
        Chưa có tab nào đang mở
      </div>
    );
  }

  const buildMenuItems = (tab: MdTabState): MdContextMenuItem[] => {
    const idx = tabs.findIndex((t) => t.id === tab.id);
    const copyPath = () => {
      if (tab.sourceKind === "repo" && tab.relPath) {
        void navigator.clipboard.writeText(tab.relPath);
      } else if (tab.sourceKind === "standalone" && tab.docId) {
        const doc = documents.find((d) => d.id === tab.docId);
        if (doc) void navigator.clipboard.writeText(doc.filePath);
      }
    };
    return [
      {
        label: "Đóng tab này",
        shortcut: "Ctrl+W",
        onClick: () => closeTab(tab.id),
      },
      {
        label: "Đóng các tab khác",
        disabled: tabs.length <= 1,
        onClick: () => closeOtherTabs(tab.id),
      },
      {
        label: "Đóng các tab bên phải",
        disabled: idx === -1 || idx >= tabs.length - 1,
        onClick: () => closeTabsToRight(tab.id),
      },
      { type: "separator" },
      {
        label: tab.autosave ? "Tắt Auto-save file này" : "Bật Auto-save file này",
        disabled: tab.isImage,
        onClick: () => void toggleTabAutosave(tab.id),
      },
      {
        label: "Sao chép đường dẫn",
        onClick: copyPath,
      },
    ];
  };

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
            onAuxClick={(e) => {
              if (e.button === 1) {
                e.preventDefault();
                closeTab(tab.id);
              }
            }}
            onContextMenu={(e) => {
              e.preventDefault();
              e.stopPropagation();
              setMenu({ x: e.clientX, y: e.clientY, tab });
            }}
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

      {menu && (
        <MdContextMenu
          x={menu.x}
          y={menu.y}
          items={buildMenuItems(menu.tab)}
          onClose={() => setMenu(null)}
        />
      )}
    </div>
  );
}
