// Entry point chính của phân hệ Markdown (P0: Layout Sidebar + TabBar + Editor/Preview + StatusBar).

import { useEffect } from "react";
import {
  FileCode2,
  Files,
  GitBranch,
  ListTree,
  PanelLeftClose,
  PanelLeftOpen,
  Search,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { useMarkdownStore } from "@/store/useMarkdownStore";
import { CodeMirrorEditor } from "./editor/CodeMirrorEditor";
import { EditorToolbar } from "./editor/EditorToolbar";
import { ImageViewer } from "./editor/ImageViewer";
import { OutlinePanel } from "./editor/OutlinePanel";
import { MarkdownPreviewPane } from "./preview/MarkdownPreviewPane";
import { GitPanel } from "./sidebar/GitPanel";
import { RepoSearchPanel } from "./sidebar/RepoSearchPanel";
import { RepoTree } from "./sidebar/RepoTree";
import { StandaloneTree } from "./sidebar/StandaloneTree";
import { MarkdownTabBar } from "./tabs/MarkdownTabBar";

export default function MarkdownWorkspace() {
  const {
    tabs,
    activeTabId,
    sidebarTab,
    sidebarOpen,
    outlineOpen,
    error,
    initialized,
    bootstrap,
    setSidebarTab,
    toggleSidebar,
    toggleOutline,
    clearError,
  } = useMarkdownStore();

  useEffect(() => {
    if (!initialized) {
      void bootstrap();
    }
  }, [initialized, bootstrap]);

  const activeTab = tabs.find((t) => t.id === activeTabId) ?? null;

  return (
    <div className="-m-6 flex h-[calc(100%+3rem)] w-[calc(100%+3rem)] overflow-hidden bg-background text-foreground">
      {/* Sidebar trái: Files (Vault/Link + Repos) / Git / Search */}
      {sidebarOpen && (
        <aside className="flex w-72 shrink-0 flex-col border-r bg-card/60">
          <div className="flex items-center justify-between border-b px-2 py-1.5">
            <div className="flex items-center gap-1">
              <Button
                variant={sidebarTab === "files" ? "secondary" : "ghost"}
                size="sm"
                className="h-7 gap-1.5 px-2 text-xs"
                onClick={() => setSidebarTab("files")}
                title="Tài liệu & Repo"
              >
                <Files className="h-3.5 w-3.5" />
                Tệp
              </Button>
              <Button
                variant={sidebarTab === "git" ? "secondary" : "ghost"}
                size="sm"
                className="h-7 gap-1.5 px-2 text-xs"
                onClick={() => setSidebarTab("git")}
                title="Source Control (Ctrl+Shift+G)"
              >
                <GitBranch className="h-3.5 w-3.5" />
                Git
              </Button>
              <Button
                variant={sidebarTab === "search" ? "secondary" : "ghost"}
                size="sm"
                className="h-7 gap-1.5 px-2 text-xs"
                onClick={() => setSidebarTab("search")}
                title="Tìm trong Repo (Ctrl+Shift+F)"
              >
                <Search className="h-3.5 w-3.5" />
                Tìm
              </Button>
            </div>
            <Button
              variant="ghost"
              size="icon"
              className="h-7 w-7"
              onClick={toggleSidebar}
              title="Ẩn thanh bên Markdown"
            >
              <PanelLeftClose className="h-3.5 w-3.5" />
            </Button>
          </div>

          <div className="flex-1 overflow-y-auto">
            {sidebarTab === "files" && (
              <div className="flex flex-col divide-y">
                <StandaloneTree />
                <RepoTree />
              </div>
            )}
            {sidebarTab === "git" && <GitPanel />}
            {sidebarTab === "search" && <RepoSearchPanel />}
          </div>
        </aside>
      )}

      {/* Vùng làm việc chính: TabBar + Toolbar + Editor/Preview + Outline + StatusBar */}
      <section className="flex min-w-0 flex-1 flex-col">
        <div className="flex items-center border-b bg-muted/20">
          {!sidebarOpen && (
            <Button
              variant="ghost"
              size="icon"
              className="h-9 w-9 shrink-0 rounded-none border-r"
              onClick={toggleSidebar}
              title="Hiện thanh bên Markdown"
            >
              <PanelLeftOpen className="h-4 w-4" />
            </Button>
          )}
          <div className="min-w-0 flex-1">
            <MarkdownTabBar />
          </div>
          <Button
            variant={outlineOpen ? "secondary" : "ghost"}
            size="icon"
            className="h-9 w-9 shrink-0 rounded-none border-l"
            onClick={toggleOutline}
            title="Mục lục tài liệu (Outline)"
          >
            <ListTree className="h-4 w-4" />
          </Button>
        </div>

        {error && (
          <div className="flex items-center justify-between border-b border-destructive/40 bg-destructive/10 px-3 py-1.5 text-xs text-destructive">
            <span>{error}</span>
            <button type="button" className="underline" onClick={clearError}>
              Đóng
            </button>
          </div>
        )}

        {activeTab ? (
          <>
            {!activeTab.isImage && <EditorToolbar tab={activeTab} />}
            <div className="flex min-h-0 flex-1 overflow-hidden">
              {activeTab.isImage ? (
                <ImageViewer tab={activeTab} />
              ) : (
                <>
                  {(activeTab.viewMode === "editor" || activeTab.viewMode === "split") && (
                    <div
                      className={`min-w-0 flex-1 overflow-hidden ${
                        activeTab.viewMode === "split" ? "border-r" : ""
                      }`}
                    >
                      <CodeMirrorEditor tab={activeTab} />
                    </div>
                  )}
                  {(activeTab.viewMode === "preview" || activeTab.viewMode === "split") && (
                    <div className="min-w-0 flex-1 overflow-hidden">
                      <MarkdownPreviewPane tab={activeTab} />
                    </div>
                  )}
                </>
              )}
              {outlineOpen && !activeTab.isImage && <OutlinePanel content={activeTab.content} />}
            </div>
          </>
        ) : (
          <div className="flex flex-1 flex-col items-center justify-center gap-3 p-8 text-center text-muted-foreground">
            <FileCode2 className="h-10 w-10 opacity-40" />
            <div className="space-y-1">
              <p className="text-sm font-medium text-foreground">
                Không gian soạn thảo Markdown &amp; Git Repo
              </p>
              <p className="max-w-md text-xs">
                Chọn một tài liệu trong kho Vault/Link hoặc gắn một thư mục Repo ở thanh bên trái để
                bắt đầu soạn thảo.
              </p>
            </div>
          </div>
        )}

        {/* Thanh trạng thái đáy (Status Bar) */}
        <footer className="flex h-7 shrink-0 items-center justify-between border-t bg-muted/30 px-3 text-[11px] text-muted-foreground">
          <div className="flex items-center gap-3">
            <span className="inline-flex items-center gap-1">
              <GitBranch className="h-3 w-3" />
              Chưa chọn repo
            </span>
          </div>
          <div className="flex items-center gap-3">
            {activeTab ? (
              <>
                <span>
                  Ln {activeTab.cursorLine}, Col {activeTab.cursorCol}
                </span>
                <span>{activeTab.autosave ? "Auto-save: Bật" : "Lưu thủ công (Ctrl+S)"}</span>
                <span>{activeTab.isDirty ? "Chưa lưu" : "Đã lưu"}</span>
              </>
            ) : (
              <span>Sẵn sàng · Markdown P0</span>
            )}
          </div>
        </footer>
      </section>
    </div>
  );
}

