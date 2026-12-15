// Cây thư mục ảo kiểu trình quản lý file: mục đặc biệt, lồng nhiều cấp,
// đếm tổng tài liệu cả nhánh, ghim thư mục, kéo giãn sidebar, điều hướng phím mũi tên/F2,
// tạo/đổi tên/xoá (có hộp thoại nêu rõ số thư mục con & tài liệu bị ảnh hưởng) và kéo thả.

import { useEffect, useMemo, useRef, useState } from "react";
import {
  Check,
  ChevronDown,
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  Clock,
  FolderOpen,
  FolderPlus,
  FolderUp,
  HardDrive,
  Inbox,
  Pencil,
  Pin,
  PinOff,
  Plus,
  Star,
  Trash2,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { type PdfDocument, type PdfFolder } from "@/lib/pdfApi";
import { type PdfNavView } from "@/store/usePdfStore";
import { DeletePdfFolderModal } from "./DeletePdfFolderModal";
import { DRAG_DOC_MIME, DRAG_FOLDER_MIME, FolderSvg } from "./PdfIcons";

interface FolderNode extends PdfFolder {
  children: FolderNode[];
}

function buildFolderTree(folders: PdfFolder[]): FolderNode[] {
  const map = new Map<string, FolderNode>();
  for (const f of folders) {
    map.set(f.id, { ...f, children: [] });
  }
  const roots: FolderNode[] = [];
  for (const node of map.values()) {
    if (node.parentId && map.has(node.parentId)) {
      map.get(node.parentId)!.children.push(node);
    } else {
      roots.push(node);
    }
  }
  return roots;
}

const PINNED_STORAGE_KEY = "esach_pdf_pinned_folders";
const WIDTH_STORAGE_KEY = "esach_pdf_sidebar_width";
const MIN_WIDTH = 208;
const MAX_WIDTH = 440;
const DEFAULT_WIDTH = 264;

function loadPinned(): string[] {
  try {
    const raw = localStorage.getItem(PINNED_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

function loadSidebarWidth(): number {
  try {
    const raw = Number(localStorage.getItem(WIDTH_STORAGE_KEY));
    if (Number.isFinite(raw) && raw >= MIN_WIDTH && raw <= MAX_WIDTH) return raw;
  } catch {
    // ignore
  }
  return DEFAULT_WIDTH;
}

interface VirtualFolderTreeProps {
  folders: PdfFolder[];
  documents: PdfDocument[];
  activeView: PdfNavView;
  activeFolderId: string | null;
  expanded: Record<string, boolean>;
  onToggleExpand: (id: string) => void;
  onExpandAll: () => void;
  onCollapseAll: () => void;
  onSelectSpecialView: (view: Exclude<PdfNavView, "folder">) => void;
  onSelectFolder: (id: string) => void;
  onCreateFolder: (name: string, parentId: string | null) => Promise<void>;
  onRenameFolder: (id: string, name: string) => Promise<void>;
  onDeleteFolder: (id: string, deleteDocuments: boolean) => Promise<void>;
  onMoveDocument: (docId: string, folderId: string | null) => Promise<void>;
  onMoveFolder: (folderId: string, parentId: string | null) => Promise<void>;
}

export function VirtualFolderTree({
  folders,
  documents,
  activeView,
  activeFolderId,
  expanded,
  onToggleExpand,
  onExpandAll,
  onCollapseAll,
  onSelectSpecialView,
  onSelectFolder,
  onCreateFolder,
  onRenameFolder,
  onDeleteFolder,
  onMoveDocument,
  onMoveFolder,
}: VirtualFolderTreeProps) {
  const [creatingParentId, setCreatingParentId] = useState<string | null | undefined>(undefined);
  const [newFolderName, setNewFolderName] = useState("");
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState("");
  const [deletingFolder, setDeletingFolder] = useState<PdfFolder | null>(null);
  const [dropTarget, setDropTarget] = useState<string | null>(null);
  const [draggingFolderId, setDraggingFolderId] = useState<string | null>(null);
  const [pinnedIds, setPinnedIds] = useState<string[]>(loadPinned);
  const [sidebarWidth, setSidebarWidth] = useState<number>(loadSidebarWidth);
  const [resizing, setResizing] = useState(false);
  const [folderMenu, setFolderMenu] = useState<{ folder: PdfFolder; x: number; y: number } | null>(
    null,
  );
  const treeNavRef = useRef<HTMLElement>(null);

  useEffect(() => {
    if (!folderMenu) return;
    const close = () => setFolderMenu(null);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
    };
    window.addEventListener("click", close);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("click", close);
      window.removeEventListener("keydown", onKey);
    };
  }, [folderMenu]);

  // Kéo giãn độ rộng sidebar
  useEffect(() => {
    if (!resizing) return;
    const onMove = (e: MouseEvent) => {
      const aside = treeNavRef.current?.closest("aside");
      if (!aside) return;
      const rect = aside.getBoundingClientRect();
      const next = Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, Math.round(e.clientX - rect.left)));
      setSidebarWidth(next);
    };
    const onUp = () => {
      setResizing(false);
      try {
        localStorage.setItem(WIDTH_STORAGE_KEY, String(sidebarWidth));
      } catch {
        // ignore
      }
    };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
    return () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };
  }, [resizing, sidebarWidth]);

  const tree = useMemo(() => buildFolderTree(folders), [folders]);

  const folderMap = useMemo(() => {
    const m = new Map<string, PdfFolder>();
    for (const f of folders) m.set(f.id, f);
    return m;
  }, [folders]);

  // Bản đồ hậu duệ (chống kéo thư mục cha vào con + tính tổng số tài liệu & thư mục con)
  const treeMetrics = useMemo(() => {
    const directDocs = new Map<string, number>();
    let recent = 0;
    let favorites = 0;
    let uncategorized = 0;

    for (const d of documents) {
      if (d.lastOpenedAt) recent += 1;
      if (d.isFavorite) favorites += 1;
      if (!d.folderId) {
        uncategorized += 1;
      } else {
        directDocs.set(d.folderId, (directDocs.get(d.folderId) ?? 0) + 1);
      }
    }

    const subtreeDocs = new Map<string, number>();
    const subtreeFolders = new Map<string, number>();
    const descendants = new Map<string, Set<string>>();

    function visit(node: FolderNode): { docs: number; subCount: number; desc: Set<string> } {
      let docs = directDocs.get(node.id) ?? 0;
      let subCount = 0;
      const desc = new Set<string>();
      for (const child of node.children) {
        const res = visit(child);
        docs += res.docs;
        subCount += 1 + res.subCount;
        desc.add(child.id);
        for (const id of res.desc) desc.add(id);
      }
      subtreeDocs.set(node.id, docs);
      subtreeFolders.set(node.id, subCount);
      descendants.set(node.id, desc);
      return { docs, subCount, desc };
    }

    for (const root of tree) visit(root);

    return {
      total: documents.length,
      recent,
      favorites,
      uncategorized,
      directDocs,
      subtreeDocs,
      subtreeFolders,
      descendants,
    };
  }, [documents, tree]);

  // Danh sách phẳng các thư mục đang hiển thị (dùng cho phím mũi tên ↑/↓)
  const visibleFlatNodes = useMemo(() => {
    const list: FolderNode[] = [];
    function walk(nodes: FolderNode[]) {
      for (const n of nodes) {
        list.push(n);
        if (n.children.length > 0 && expanded[n.id]) {
          walk(n.children);
        }
      }
    }
    walk(tree);
    return list;
  }, [tree, expanded]);

  const pinnedFolders = useMemo(
    () => pinnedIds.map((id) => folderMap.get(id)).filter((f): f is PdfFolder => Boolean(f)),
    [pinnedIds, folderMap],
  );

  const togglePin = (id: string) => {
    setPinnedIds((prev) => {
      const next = prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id];
      try {
        localStorage.setItem(PINNED_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
  };

  async function submitCreate(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = newFolderName.trim();
    if (!trimmed) return;
    const parentId = creatingParentId === undefined ? null : creatingParentId;
    await onCreateFolder(trimmed, parentId);
    setNewFolderName("");
    setCreatingParentId(undefined);
  }

  async function submitRename(e: React.FormEvent, id: string) {
    e.preventDefault();
    const trimmed = renameValue.trim();
    if (!trimmed) return;
    await onRenameFolder(id, trimmed);
    setRenamingId(null);
    setRenameValue("");
  }

  function isInvalidFolderDrop(targetFolderId: string | null): boolean {
    if (!draggingFolderId || !targetFolderId) return false;
    if (draggingFolderId === targetFolderId) return true;
    return treeMetrics.descendants.get(draggingFolderId)?.has(targetFolderId) ?? false;
  }

  function handleDragOver(e: React.DragEvent, targetKey: string, targetFolderId: string | null) {
    const types = e.dataTransfer.types;
    if (types.includes(DRAG_DOC_MIME) || types.includes(DRAG_FOLDER_MIME)) {
      if (types.includes(DRAG_FOLDER_MIME) && isInvalidFolderDrop(targetFolderId)) {
        return;
      }
      e.preventDefault();
      e.dataTransfer.dropEffect = "move";
      if (dropTarget !== targetKey) setDropTarget(targetKey);
    }
  }

  function handleDrop(e: React.DragEvent, targetFolderId: string | null) {
    e.preventDefault();
    setDropTarget(null);
    const docId = e.dataTransfer.getData(DRAG_DOC_MIME);
    if (docId) {
      void onMoveDocument(docId, targetFolderId);
      return;
    }
    const draggedId = e.dataTransfer.getData(DRAG_FOLDER_MIME);
    setDraggingFolderId(null);
    if (draggedId && draggedId !== targetFolderId && !isInvalidFolderDrop(targetFolderId)) {
      void onMoveFolder(draggedId, targetFolderId);
    }
  }

  function handleTreeKeyDown(e: React.KeyboardEvent) {
    if (renamingId || creatingParentId !== undefined || deletingFolder) return;
    if (visibleFlatNodes.length === 0) return;

    const currentIdx =
      activeView === "folder" && activeFolderId
        ? visibleFlatNodes.findIndex((n) => n.id === activeFolderId)
        : -1;
    const currentNode = currentIdx >= 0 ? visibleFlatNodes[currentIdx] : null;

    if (e.key === "ArrowDown") {
      e.preventDefault();
      const next = visibleFlatNodes[Math.min(visibleFlatNodes.length - 1, currentIdx + 1)];
      if (next) onSelectFolder(next.id);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      const prev =
        currentIdx <= 0 ? visibleFlatNodes[0] : visibleFlatNodes[currentIdx - 1];
      if (prev) onSelectFolder(prev.id);
    } else if (e.key === "ArrowRight" && currentNode) {
      if (currentNode.children.length > 0) {
        e.preventDefault();
        if (!expanded[currentNode.id]) {
          onToggleExpand(currentNode.id);
        } else {
          onSelectFolder(currentNode.children[0].id);
        }
      }
    } else if (e.key === "ArrowLeft" && currentNode) {
      e.preventDefault();
      if (currentNode.children.length > 0 && expanded[currentNode.id]) {
        onToggleExpand(currentNode.id);
      } else if (currentNode.parentId) {
        onSelectFolder(currentNode.parentId);
      }
    } else if (e.key === "F2" && currentNode) {
      e.preventDefault();
      setRenamingId(currentNode.id);
      setRenameValue(currentNode.name);
    } else if (e.key === "Delete" && currentNode) {
      e.preventDefault();
      setDeletingFolder(currentNode);
    }
  }

  const anyExpanded = folders.some((f) => expanded[f.id]);

  function renderTreeNodes(nodes: FolderNode[], depth = 0) {
    return nodes.map((node) => {
      const hasChildren = node.children.length > 0;
      const isExpanded = !!expanded[node.id];
      const isActive = activeView === "folder" && activeFolderId === node.id;
      const isDropping = dropTarget === node.id;
      const totalDocs = treeMetrics.subtreeDocs.get(node.id) ?? 0;
      const directDocs = treeMetrics.directDocs.get(node.id) ?? 0;
      const isPinned = pinnedIds.includes(node.id);

      if (renamingId === node.id) {
        return (
          <li key={node.id} style={{ paddingLeft: `${depth * 14 + 6}px` }} className="py-0.5 pr-1">
            <form
              onSubmit={(e) => void submitRename(e, node.id)}
              className="flex items-center gap-1"
            >
              <input
                autoFocus
                type="text"
                value={renameValue}
                onChange={(e) => setRenameValue(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Escape") setRenamingId(null);
                }}
                className="min-w-0 flex-1 rounded border border-input bg-background px-1.5 py-0.5 text-xs outline-none focus:ring-1 focus:ring-ring"
              />
              <button
                type="submit"
                className="rounded p-1 text-emerald-600 hover:bg-accent"
                title="Lưu"
              >
                <Check className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setRenamingId(null)}
                className="rounded p-1 text-muted-foreground hover:bg-accent"
                title="Huỷ"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </form>
          </li>
        );
      }

      return (
        <li key={node.id}>
          <div
            draggable
            onContextMenu={(e) => {
              e.preventDefault();
              e.stopPropagation();
              setFolderMenu({
                folder: node,
                x: Math.min(e.clientX, window.innerWidth - 210),
                y: Math.min(e.clientY, window.innerHeight - 260),
              });
            }}
            onDragStart={(e) => {
              setDraggingFolderId(node.id);
              e.dataTransfer.setData(DRAG_FOLDER_MIME, node.id);
              e.dataTransfer.effectAllowed = "move";
            }}
            onDragEnd={() => {
              setDraggingFolderId(null);
              setDropTarget(null);
            }}
            onDragOver={(e) => handleDragOver(e, node.id, node.id)}
            onDragLeave={() => {
              if (dropTarget === node.id) setDropTarget(null);
            }}
            onDrop={(e) => handleDrop(e, node.id)}
            className={`group flex items-center gap-1 rounded-md px-1.5 py-1 text-sm transition-colors ${
              isDropping
                ? "bg-primary/15 ring-2 ring-primary"
                : isActive
                  ? "bg-primary/15 font-semibold text-primary ring-1 ring-primary/30"
                  : "text-foreground/85 hover:bg-accent hover:text-accent-foreground"
            }`}
            style={{ paddingLeft: `${depth * 14 + 6}px` }}
          >
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onToggleExpand(node.id);
              }}
              className={`flex h-4 w-4 shrink-0 items-center justify-center rounded hover:bg-background/60 ${
                hasChildren ? "opacity-75 hover:opacity-100" : "invisible"
              }`}
              aria-label={isExpanded ? "Thu gọn" : "Mở rộng"}
            >
              {isExpanded ? (
                <ChevronDown className="h-3.5 w-3.5" />
              ) : (
                <ChevronRight className="h-3.5 w-3.5" />
              )}
            </button>

            <button
              type="button"
              onClick={() => onSelectFolder(node.id)}
              title={
                totalDocs > directDocs
                  ? `${node.name} (${directDocs} trực tiếp · ${totalDocs} cả nhánh)`
                  : node.name
              }
              className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
            >
              <FolderSvg open={isActive || isExpanded} className="h-4 w-4 shrink-0" />
              <span className="truncate">{node.name}</span>
              {isPinned && (
                <Pin className="h-2.5 w-2.5 shrink-0 text-amber-500 opacity-75" />
              )}
            </button>

            {totalDocs > 0 && (
              <span
                title={
                  totalDocs > directDocs
                    ? `${directDocs} trực tiếp · ${totalDocs} tổng cả thư mục con`
                    : `${totalDocs} tài liệu`
                }
                className={`shrink-0 rounded px-1 text-[11px] tabular-nums group-hover:hidden ${
                  isActive
                    ? "bg-primary/15 font-semibold text-primary"
                    : "text-muted-foreground"
                }`}
              >
                {totalDocs}
              </span>
            )}

            <div className="hidden shrink-0 items-center gap-0.5 group-hover:flex">
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setCreatingParentId(node.id);
                  setNewFolderName("");
                }}
                className="rounded p-0.5 text-muted-foreground hover:bg-background/60 hover:text-foreground"
                title={`Tạo thư mục con trong "${node.name}"`}
              >
                <Plus className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setRenamingId(node.id);
                  setRenameValue(node.name);
                }}
                className="rounded p-0.5 text-muted-foreground hover:bg-background/60 hover:text-foreground"
                title="Đổi tên thư mục (F2)"
              >
                <Pencil className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setDeletingFolder(node);
                }}
                className="rounded p-0.5 text-muted-foreground hover:bg-destructive/15 hover:text-destructive"
                title="Xoá thư mục"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          {hasChildren && isExpanded && (
            <ul className="ml-3 border-l border-border/60 pl-0.5">
              {renderTreeNodes(node.children, depth + 1)}
            </ul>
          )}
        </li>
      );
    });
  }

  const creatingParentName =
    creatingParentId && folderMap.get(creatingParentId)
      ? folderMap.get(creatingParentId)!.name
      : "Cấp gốc";

  const specialItems: {
    id: Exclude<PdfNavView, "folder">;
    label: string;
    icon: typeof HardDrive;
    iconClass: string;
    count: number;
    droppable?: boolean;
  }[] = [
    {
      id: "all",
      label: "Tất cả tài liệu",
      icon: HardDrive,
      iconClass: "text-sky-500",
      count: treeMetrics.total,
    },
    {
      id: "recent",
      label: "Mở gần đây",
      icon: Clock,
      iconClass: "text-indigo-500",
      count: treeMetrics.recent,
    },
    {
      id: "favorites",
      label: "Yêu thích",
      icon: Star,
      iconClass: "text-amber-500",
      count: treeMetrics.favorites,
    },
    {
      id: "uncategorized",
      label: "Chưa phân loại",
      icon: Inbox,
      iconClass: "text-muted-foreground",
      count: treeMetrics.uncategorized,
      droppable: true,
    },
  ];

  return (
    <aside
      style={{ width: `${sidebarWidth}px` }}
      className="relative flex shrink-0 flex-col border-r border-border pr-3 select-none"
    >
      {/* Mục đặc biệt */}
      <ul className="flex flex-col gap-0.5">
        {specialItems.map(({ id, label, icon: Icon, iconClass, count, droppable }) => {
          const isActive = activeView === id;
          const isDropping = droppable && dropTarget === "__uncategorized__";
          return (
            <li key={id}>
              <button
                type="button"
                onClick={() => onSelectSpecialView(id)}
                onDragOver={
                  droppable ? (e) => handleDragOver(e, "__uncategorized__", null) : undefined
                }
                onDragLeave={
                  droppable
                    ? () => {
                        if (dropTarget === "__uncategorized__") setDropTarget(null);
                      }
                    : undefined
                }
                onDrop={droppable ? (e) => handleDrop(e, null) : undefined}
                className={`flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm transition-colors ${
                  isDropping
                    ? "bg-primary/15 ring-2 ring-primary"
                    : isActive
                      ? "bg-primary/15 font-semibold text-primary ring-1 ring-primary/30"
                      : "text-foreground/85 hover:bg-accent hover:text-accent-foreground"
                }`}
              >
                <Icon className={`h-4 w-4 shrink-0 ${iconClass}`} />
                <span className="flex-1 truncate">{label}</span>
                {count > 0 && (
                  <span
                    className={`text-[11px] tabular-nums ${
                      isActive ? "font-semibold text-primary" : "text-muted-foreground"
                    }`}
                  >
                    {count}
                  </span>
                )}
              </button>
            </li>
          );
        })}
      </ul>

      {/* Thư mục đã ghim */}
      {pinnedFolders.length > 0 && (
        <>
          <div className="my-2 border-t border-border/70" />
          <div className="mb-1 flex items-center gap-1 px-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
            <Pin className="h-3 w-3 text-amber-500" />
            <span>Đã ghim</span>
          </div>
          <ul className="flex flex-col gap-0.5">
            {pinnedFolders.map((f) => {
              const isActive = activeView === "folder" && activeFolderId === f.id;
              const totalDocs = treeMetrics.subtreeDocs.get(f.id) ?? 0;
              return (
                <li key={`pin-${f.id}`}>
                  <div
                    className={`group flex items-center gap-1.5 rounded-md px-2 py-1 text-sm transition-colors ${
                      isActive
                        ? "bg-primary/15 font-semibold text-primary ring-1 ring-primary/30"
                        : "text-foreground/85 hover:bg-accent hover:text-accent-foreground"
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => onSelectFolder(f.id)}
                      title={f.name}
                      className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
                    >
                      <FolderSvg open={isActive} className="h-4 w-4 shrink-0" />
                      <span className="truncate">{f.name}</span>
                    </button>
                    {totalDocs > 0 && (
                      <span className="text-[11px] tabular-nums text-muted-foreground group-hover:hidden">
                        {totalDocs}
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={() => togglePin(f.id)}
                      title="Bỏ ghim"
                      className="hidden rounded p-0.5 text-muted-foreground hover:bg-background/60 hover:text-foreground group-hover:inline-flex"
                    >
                      <PinOff className="h-3 w-3" />
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        </>
      )}

      <div className="my-2.5 border-t border-border/70" />

      {/* Header cây thư mục ảo (cũng là vùng thả để đưa thư mục con về cấp gốc) */}
      <div
        onDragOver={(e) => handleDragOver(e, "__root__", null)}
        onDragLeave={() => {
          if (dropTarget === "__root__") setDropTarget(null);
        }}
        onDrop={(e) => handleDrop(e, null)}
        className={`mb-1.5 flex items-center justify-between rounded px-1.5 py-0.5 transition-colors ${
          dropTarget === "__root__" ? "bg-primary/15 ring-2 ring-primary" : ""
        }`}
      >
        <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
          Thư mục ảo
        </span>
        <div className="flex items-center gap-0.5">
          {folders.length > 0 && (
            <Button
              variant="ghost"
              size="icon"
              className="h-6 w-6"
              title={anyExpanded ? "Thu gọn tất cả" : "Mở rộng tất cả"}
              onClick={anyExpanded ? onCollapseAll : onExpandAll}
            >
              {anyExpanded ? (
                <ChevronsDownUp className="h-3.5 w-3.5" />
              ) : (
                <ChevronsUpDown className="h-3.5 w-3.5" />
              )}
            </Button>
          )}
          <Button
            variant="ghost"
            size="icon"
            className="h-6 w-6"
            title="Tạo thư mục gốc mới"
            onClick={() => {
              setCreatingParentId(creatingParentId === null ? undefined : null);
              setNewFolderName("");
            }}
          >
            <FolderPlus className="h-3.5 w-3.5" />
          </Button>
        </div>
      </div>

      {creatingParentId !== undefined && (
        <form
          onSubmit={(e) => void submitCreate(e)}
          className="mb-2.5 rounded-md border border-border bg-muted/30 p-2"
        >
          <div className="mb-1.5 truncate text-[11px] text-muted-foreground">
            Trong: <span className="font-medium text-foreground">{creatingParentName}</span>
          </div>
          <input
            autoFocus
            type="text"
            placeholder="Tên thư mục mới…"
            value={newFolderName}
            onChange={(e) => setNewFolderName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                setCreatingParentId(undefined);
                setNewFolderName("");
              }
            }}
            className="mb-2 w-full rounded border border-input bg-background px-2 py-1 text-xs outline-none focus:ring-1 focus:ring-ring"
          />
          <div className="flex justify-end gap-1">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-6 px-2 text-xs"
              onClick={() => {
                setCreatingParentId(undefined);
                setNewFolderName("");
              }}
            >
              Huỷ
            </Button>
            <Button type="submit" size="sm" className="h-6 px-2.5 text-xs">
              Tạo
            </Button>
          </div>
        </form>
      )}

      {/* Cây thư mục đệ quy (hỗ trợ phím mũi tên ↑↓←→, F2, Delete) */}
      <nav
        ref={treeNavRef}
        tabIndex={0}
        onKeyDown={handleTreeKeyDown}
        aria-label="Cây thư mục PDF"
        className="flex-1 overflow-y-auto outline-none"
      >
        {tree.length === 0 ? (
          <p className="px-2 py-3 text-xs text-muted-foreground">
            Chưa có thư mục. Bấm biểu tượng <FolderPlus className="inline h-3 w-3" /> để tạo.
          </p>
        ) : (
          <ul className="flex flex-col gap-0.5">{renderTreeNodes(tree)}</ul>
        )}
      </nav>

      {/* Thanh kéo giãn độ rộng sidebar */}
      <div
        role="separator"
        aria-orientation="vertical"
        title="Kéo để thay đổi độ rộng thanh thư mục"
        onMouseDown={(e) => {
          e.preventDefault();
          setResizing(true);
        }}
        className={`absolute top-0 right-0 bottom-0 w-1.5 cursor-col-resize transition-colors hover:bg-primary/40 ${
          resizing ? "bg-primary/60" : ""
        }`}
      />

      {/* Menu chuột phải cho thư mục ảo */}
      {folderMenu && (
        <div
          onClick={(e) => e.stopPropagation()}
          style={{ left: folderMenu.x, top: folderMenu.y }}
          className="fixed z-50 w-52 rounded-lg border border-border bg-popover p-1 text-xs text-popover-foreground shadow-xl"
        >
          <button
            type="button"
            onClick={() => {
              onSelectFolder(folderMenu.folder.id);
              setFolderMenu(null);
            }}
            className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left hover:bg-accent"
          >
            <FolderOpen className="h-3.5 w-3.5 text-amber-500" />
            <span>Mở thư mục</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setCreatingParentId(folderMenu.folder.id);
              setNewFolderName("");
              setFolderMenu(null);
            }}
            className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left hover:bg-accent"
          >
            <FolderPlus className="h-3.5 w-3.5 text-muted-foreground" />
            <span>Tạo thư mục con</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setRenamingId(folderMenu.folder.id);
              setRenameValue(folderMenu.folder.name);
              setFolderMenu(null);
            }}
            className="flex w-full items-center justify-between gap-2 rounded-md px-2.5 py-1.5 text-left hover:bg-accent"
          >
            <span className="flex items-center gap-2">
              <Pencil className="h-3.5 w-3.5 text-muted-foreground" />
              <span>Đổi tên thư mục</span>
            </span>
            <kbd className="rounded bg-muted px-1 text-[10px] text-muted-foreground">F2</kbd>
          </button>
          <button
            type="button"
            onClick={() => {
              togglePin(folderMenu.folder.id);
              setFolderMenu(null);
            }}
            className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left hover:bg-accent"
          >
            {pinnedIds.includes(folderMenu.folder.id) ? (
              <>
                <PinOff className="h-3.5 w-3.5 text-muted-foreground" />
                <span>Bỏ ghim</span>
              </>
            ) : (
              <>
                <Pin className="h-3.5 w-3.5 text-amber-500" />
                <span>Ghim lên đầu</span>
              </>
            )}
          </button>
          {folderMenu.folder.parentId && (
            <button
              type="button"
              onClick={() => {
                void onMoveFolder(folderMenu.folder.id, null);
                setFolderMenu(null);
              }}
              className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left hover:bg-accent"
            >
              <FolderUp className="h-3.5 w-3.5 text-muted-foreground" />
              <span>Đưa ra cấp gốc</span>
            </button>
          )}
          <div className="my-1 border-t border-border/70" />
          <button
            type="button"
            onClick={() => {
              const target = folderMenu.folder;
              setFolderMenu(null);
              setDeletingFolder(target);
            }}
            className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-destructive hover:bg-destructive/15"
          >
            <Trash2 className="h-3.5 w-3.5" />
            <span>Xoá thư mục…</span>
          </button>
        </div>
      )}

      {/* Hộp thoại xác nhận xoá thư mục ảo có nêu rõ số lượng bị ảnh hưởng */}
      {deletingFolder && (
        <DeletePdfFolderModal
          folderName={deletingFolder.name}
          subfolderCount={treeMetrics.subtreeFolders.get(deletingFolder.id) ?? 0}
          documentCount={treeMetrics.subtreeDocs.get(deletingFolder.id) ?? 0}
          onDelete={(deleteDocuments) => onDeleteFolder(deletingFolder.id, deleteDocuments)}
          onCancel={() => setDeletingFolder(null)}
        />
      )}
    </aside>
  );
}
