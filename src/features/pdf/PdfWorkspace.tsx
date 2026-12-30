// Entry point của phân hệ PDF (P1: Quản lý kho PDF hoàn chỉnh với cây thư mục ảo,
// kéo thả từ OS & nội bộ, chống trùng SHA-256, cache thumbnail trang 1, tìm kiếm & sắp xếp).

import { useEffect, useMemo, useState } from "react";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { open, save } from "@tauri-apps/plugin-dialog";
import { Upload, X } from "lucide-react";
import { isTauriRuntime } from "@/lib/api";
import { pdfApi, type PdfFolder } from "@/lib/pdfApi";
import { usePdfStore } from "@/store/usePdfStore";
import { PdfMergeModal } from "./editor/PdfMergeModal";
import { PdfDocumentGrid } from "./library/PdfDocumentGrid";
import { PdfImportBar } from "./library/PdfImportBar";
import { VirtualFolderTree } from "./library/VirtualFolderTree";
import { PdfReaderView } from "./reader/PdfReaderView";
import { PdfTabBar } from "./reader/PdfTabBar";

const EXPANDED_STORAGE_KEY = "esach_pdf_tree_expanded";

function loadExpanded(): Record<string, boolean> {
  try {
    const raw = localStorage.getItem(EXPANDED_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? (parsed as Record<string, boolean>) : {};
  } catch {
    return {};
  }
}

export default function PdfWorkspace() {
  const s = usePdfStore();
  const [expanded, setExpanded] = useState<Record<string, boolean>>(loadExpanded);
  const [osDragging, setOsDragging] = useState(false);
  const [mergeModalOpen, setMergeModalOpen] = useState(false);
  const [backupNotice, setBackupNotice] = useState<string | null>(null);

  useEffect(() => {
    try {
      localStorage.setItem(EXPANDED_STORAGE_KEY, JSON.stringify(expanded));
    } catch {
      // ignore
    }
  }, [expanded]);

  useEffect(() => {
    void s.refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Lắng nghe kéo thả file/thư mục PDF từ hệ điều hành vào thẳng thư mục ảo hiện tại
  useEffect(() => {
    if (!isTauriRuntime()) return;
    let disposed = false;
    let unlisten: (() => void) | undefined;

    void getCurrentWebview()
      .onDragDropEvent((event) => {
        if (disposed) return;
        if (event.payload.type === "over") {
          setOsDragging(true);
        } else if (event.payload.type === "drop") {
          setOsDragging(false);
          const paths = event.payload.paths;
          if (paths.length > 0) {
            void usePdfStore.getState().importPaths(paths);
          }
        } else {
          setOsDragging(false);
        }
      })
      .then((fn) => {
        if (disposed) {
          fn();
        } else {
          unlisten = fn;
        }
      });

    return () => {
      disposed = true;
      if (unlisten) unlisten();
    };
  }, []);

  const folderMap = useMemo(() => {
    const m = new Map<string, PdfFolder>();
    for (const f of s.folders) m.set(f.id, f);
    return m;
  }, [s.folders]);

  const breadcrumb = useMemo(() => {
    if (s.activeView !== "folder" || !s.activeFolderId) return [];
    const chain: PdfFolder[] = [];
    let cur = folderMap.get(s.activeFolderId);
    const seen = new Set<string>();
    while (cur && !seen.has(cur.id)) {
      seen.add(cur.id);
      chain.unshift(cur);
      cur = cur.parentId ? folderMap.get(cur.parentId) : undefined;
    }
    return chain;
  }, [s.activeView, s.activeFolderId, folderMap]);

  // Thư mục con trực tiếp khi ở mục "Tất cả" hoặc trong một thư mục ảo
  const childFolders = useMemo(() => {
    if (s.query.trim()) return [];
    if (s.activeView === "all") {
      return s.folders.filter((f) => f.parentId === null);
    }
    if (s.activeView === "folder" && s.activeFolderId) {
      return s.folders.filter((f) => f.parentId === s.activeFolderId);
    }
    return [];
  }, [s.folders, s.activeView, s.activeFolderId, s.query]);

  // Tập ID thư mục đang xem + toàn bộ thư mục con (khi bật "Hiện cả thư mục con")
  const activeBranchFolderIds = useMemo(() => {
    if (s.activeView !== "folder" || !s.activeFolderId) return null;
    const ids = new Set<string>([s.activeFolderId]);
    if (!s.includeSubfolders) return ids;
    const queue = [s.activeFolderId];
    while (queue.length > 0) {
      const cur = queue.shift()!;
      for (const f of s.folders) {
        if (f.parentId === cur && !ids.has(f.id)) {
          ids.add(f.id);
          queue.push(f.id);
        }
      }
    }
    return ids;
  }, [s.activeView, s.activeFolderId, s.includeSubfolders, s.folders]);

  // Lọc & sắp xếp tức thì trên bộ nhớ (< 5 ms cho hàng nghìn tài liệu)
  const visibleDocuments = useMemo(() => {
    const q = s.query.trim().toLowerCase();

    const filtered = s.documents.filter((d) => {
      if (s.activeView === "recent" && !d.lastOpenedAt) return false;
      if (s.activeView === "favorites" && !d.isFavorite) return false;
      if (s.activeView === "uncategorized" && d.folderId !== null) return false;
      if (s.activeView === "folder") {
        if (!d.folderId || !activeBranchFolderIds?.has(d.folderId)) return false;
      }
      // Ở góc nhìn gốc kiểu trình quản lý file (không tìm kiếm): chỉ hiện file ở cấp gốc
      // (file đã chuyển vào thư mục ảo sẽ nằm gọn bên trong thư mục đó).
      if (s.activeView === "all" && !q && d.folderId !== null) return false;

      if (q) {
        const folderName = d.folderId ? (folderMap.get(d.folderId)?.name ?? "") : "";
        const haystack = `${d.title} ${d.author ?? ""} ${folderName}`.toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });

    const sorted = [...filtered];
    sorted.sort((a, b) => {
      switch (s.sortBy) {
        case "title":
          return a.title.localeCompare(b.title, "vi");
        case "added":
          return b.addedAt - a.addedAt;
        case "size":
          return b.fileSize - a.fileSize;
        case "recent":
        default:
          return (b.lastOpenedAt ?? b.addedAt) - (a.lastOpenedAt ?? a.addedAt);
      }
    });
    return sorted;
  }, [s.documents, s.activeView, activeBranchFolderIds, s.query, s.sortBy, folderMap]);

  function toggleExpand(id: string) {
    setExpanded((prev) => ({ ...prev, [id]: !prev[id] }));
  }

  function expandAllFolders() {
    const next: Record<string, boolean> = {};
    for (const f of s.folders) next[f.id] = true;
    setExpanded(next);
  }

  function collapseAllFolders() {
    setExpanded({});
  }

  function openFolder(id: string) {
    setExpanded((prev) => {
      const next = { ...prev, [id]: true };
      let cur = folderMap.get(id);
      while (cur?.parentId) {
        next[cur.parentId] = true;
        cur = folderMap.get(cur.parentId);
      }
      return next;
    });
    s.setActiveFolder(id);
  }

  async function handleCreateFolder(name: string, parentId: string | null) {
    await s.createFolder(name, parentId);
    if (parentId) {
      setExpanded((prev) => ({ ...prev, [parentId]: true }));
    }
  }

  async function handleExportBackup() {
    const out = await save({
      defaultPath: "esach-pdf-backup.json",
      filters: [{ name: "JSON Backup", extensions: ["json"] }],
    });
    if (!out) return;
    try {
      const r = await pdfApi.exportBackup(out);
      setBackupNotice(
        `Đã xuất sao lưu PDF (${r.folders} thư mục, ${r.documents} tài liệu, ${r.annotations} chú thích, ${r.bookmarks} bookmark).`,
      );
    } catch (e) {
      setBackupNotice(`Xuất sao lưu lỗi: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  async function handleImportBackup() {
    const picked = await open({
      multiple: false,
      filters: [{ name: "JSON Backup", extensions: ["json"] }],
    });
    if (!picked || Array.isArray(picked)) return;
    try {
      const r = await pdfApi.importBackup(picked);
      setBackupNotice(
        `Đã gộp sao lưu PDF (${r.folders} thư mục, ${r.documents} tài liệu, ${r.progress} tiến độ, ${r.annotations} chú thích, ${r.bookmarks} bookmark).`,
      );
      await s.refresh();
    } catch (e) {
      setBackupNotice(`Nhập sao lưu lỗi: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  const dropDestinationName =
    s.activeView === "folder" && s.activeFolderId
      ? (folderMap.get(s.activeFolderId)?.name ?? "Thư mục hiện tại")
      : "Chưa phân loại";

  const openTabs = s.openTabs ?? [];
  const activeTabId = s.activeTabId ?? null;

  return (
    <div className="relative flex h-full flex-col gap-3">
      {/* Trình đọc PDF toàn màn hình (giữ nguyên trạng thái cây thư mục ảo phía sau) */}
      {activeTabId && (
        <div className="fixed inset-0 z-50 flex h-screen w-screen flex-col overflow-hidden bg-background text-foreground">
          <PdfTabBar
            tabs={openTabs}
            activeTabId={activeTabId}
            onSelectLibrary={() => void s.switchTab(null)}
            onSelectTab={(id) => void s.switchTab(id)}
            onCloseTab={(id) => void s.closeTab(id)}
          />
          <div className="min-h-0 flex-1">
            <PdfReaderView
              key={activeTabId}
              docId={activeTabId}
              onClose={() => void s.switchTab(null)}
            />
          </div>
        </div>
      )}

      {/* Hiện thanh tab ngay trong Thư viện khi đang có file PDF mở song song */}
      {!activeTabId && openTabs.length > 0 && (
        <div className="-mx-6 -mt-6">
          <PdfTabBar
            tabs={openTabs}
            activeTabId={null}
            onSelectLibrary={() => void s.switchTab(null)}
            onSelectTab={(id) => void s.switchTab(id)}
            onCloseTab={(id) => void s.closeTab(id)}
          />
        </div>
      )}

      <div className="relative flex min-h-0 flex-1 gap-4">
      {/* Lớp phủ khi kéo thả file/thư mục PDF từ hệ điều hành */}
      {osDragging && (
        <div className="pointer-events-none absolute inset-0 z-30 flex flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed border-primary bg-background/85 backdrop-blur-xs">
          <Upload className="h-10 w-10 text-primary" />
          <p className="text-base font-semibold">Thả file hoặc thư mục PDF vào đây</p>
          <p className="text-xs text-muted-foreground">
            Đích đến: <span className="font-medium text-foreground">{dropDestinationName}</span> ·
            Chế độ:{" "}
            <span className="font-medium text-foreground">
              {s.storageMode === "vault" ? "Kho nội bộ" : "Tham chiếu"}
            </span>
          </p>
        </div>
      )}

      <VirtualFolderTree
        folders={s.folders}
        documents={s.documents}
        activeView={s.activeView}
        activeFolderId={s.activeFolderId}
        expanded={expanded}
        onToggleExpand={toggleExpand}
        onExpandAll={expandAllFolders}
        onCollapseAll={collapseAllFolders}
        onSelectSpecialView={(view) => s.setSpecialView(view)}
        onSelectFolder={openFolder}
        onCreateFolder={handleCreateFolder}
        onRenameFolder={(id, name) => s.renameFolder(id, name)}
        onDeleteFolder={(id, deleteDocuments) => s.deleteFolder(id, deleteDocuments)}
        onMoveDocument={(docId, folderId) => s.moveDocument(docId, folderId)}
        onMoveFolder={(folderId, parentId) => s.moveFolder(folderId, parentId)}
      />

      <div className="flex min-w-0 flex-1 flex-col gap-3 overflow-y-auto pr-1">
        <PdfImportBar
          query={s.query}
          sortBy={s.sortBy}
          layout={s.layout}
          storageMode={s.storageMode}
          importing={s.importProgress !== null}
          onQueryChange={(q) => s.setQuery(q)}
          onSortChange={(sort) => s.setSortBy(sort)}
          onLayoutChange={(layout) => s.setLayout(layout)}
          onStorageModeChange={(mode) => s.setStorageMode(mode)}
          onImportPaths={(paths) => s.importPaths(paths)}
          onOpenMerge={() => setMergeModalOpen(true)}
          onExportBackup={handleExportBackup}
          onImportBackup={handleImportBackup}
        />

        {backupNotice && (
          <div className="flex items-center justify-between rounded-md border border-border bg-muted/35 px-3 py-1.5 text-xs text-muted-foreground">
            <span>{backupNotice}</span>
            <button
              type="button"
              onClick={() => setBackupNotice(null)}
              className="rounded p-0.5 hover:bg-accent"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        {s.importProgress && (
          <div className="flex items-center gap-3 rounded-md border border-border bg-muted/40 px-3 py-2 text-xs">
            <span className="font-medium">
              Đang nhập PDF ({s.importProgress.done}/{s.importProgress.total})…
            </span>
            <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted">
              <div
                className="h-full bg-primary transition-all"
                style={{
                  width: `${
                    s.importProgress.total > 0
                      ? Math.round((s.importProgress.done / s.importProgress.total) * 100)
                      : 0
                  }%`,
                }}
              />
            </div>
          </div>
        )}

        {s.lastImportMessage && (
          <div className="flex items-center justify-between rounded-md border border-border bg-muted/30 px-3 py-1.5 text-xs text-muted-foreground">
            <span>{s.lastImportMessage}</span>
            <button
              type="button"
              onClick={() => s.clearImportMessage()}
              className="rounded p-0.5 hover:bg-accent"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        {s.error && (
          <div className="flex items-start justify-between gap-2 rounded-md border border-destructive/40 bg-destructive/10 p-3 text-xs text-destructive">
            <pre className="whitespace-pre-wrap font-sans">{s.error}</pre>
            <button
              type="button"
              onClick={() => s.clearError()}
              className="shrink-0 rounded p-0.5 hover:bg-destructive/15"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        {s.probe && (
          <div className="relative rounded-md border border-border bg-muted/50 p-3 text-xs">
            <button
              type="button"
              onClick={() => s.clearProbe()}
              className="absolute right-2 top-2 rounded p-1 text-muted-foreground hover:bg-accent"
              title="Đóng kết quả kiểm tra"
            >
              <X className="h-3.5 w-3.5" />
            </button>
            <pre className="overflow-x-auto">
              {s.probe.ok ? "✅ Range 206 hoạt động" : "❌ Range có vấn đề"}
              {"\n"}
              {JSON.stringify(s.probe, null, 2)}
            </pre>
          </div>
        )}

        <PdfDocumentGrid
          layout={s.layout}
          activeView={s.activeView}
          includeSubfolders={s.includeSubfolders}
          breadcrumb={breadcrumb}
          childFolders={childFolders}
          documents={visibleDocuments}
          folderMap={folderMap}
          loading={s.loading}
          onToggleIncludeSubfolders={() => s.setIncludeSubfolders(!s.includeSubfolders)}
          onSelectSpecialView={(view) => s.setSpecialView(view)}
          onOpenFolder={openFolder}
          onOpenDocument={(id) => s.openDocument(id)}
          onMoveDocument={(docId, folderId) => s.moveDocument(docId, folderId)}
          onMoveFolder={(folderId, parentId) => s.moveFolder(folderId, parentId)}
          onRenameDocument={(id, title) => s.renameDocument(id, title)}
          onToggleFavorite={(id) => s.toggleFavorite(id)}
          onDeleteDocument={(id, deleteFile) => s.deleteDocument(id, deleteFile)}
          onRelinkDocument={(id, newPath) => s.relinkDocument(id, newPath)}
          onRunProbe={(id) => s.runProbe(id)}
        />
      </div>
      </div>

      {mergeModalOpen && (
        <PdfMergeModal
          libraryDocs={s.documents}
          activeFolderId={s.activeView === "folder" ? s.activeFolderId : null}
          onClose={() => setMergeModalOpen(false)}
          onMerged={() => s.refresh()}
        />
      )}
    </div>
  );
}
