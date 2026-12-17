// Kho tài liệu (Loại 1 — P2):
// Cây thư mục ảo nhiều cấp (tạo/đổi tên/xoá/kéo-thả sắp xếp), mục truy cập nhanh
// (Tất cả / Gần đây / Yêu thích / Chưa phân loại), nhập file .md theo chế độ Vault hoặc Link, và Relink khi file bị di chuyển.

import { memo, useEffect, useMemo, useState } from "react";
import { open } from "@tauri-apps/plugin-dialog";
import {
  AlertTriangle,
  ChevronDown,
  ChevronRight,
  Clock,
  FilePlus2,
  FileText,
  Folder,
  FolderInput,
  FolderOpen,
  FolderPlus,
  Inbox,
  Link2,
  Pencil,
  Star,
  Trash2,
  Upload,
} from "lucide-react";
import { DeleteFileConfirmModal } from "@/components/DeleteFileConfirmModal";
import { Button } from "@/components/ui/button";
import { isTauriRuntime } from "@/lib/api";
import type { MdDocument, MdFolder } from "@/lib/markdownApi";
import { useMarkdownStore, type MdStandaloneFilter } from "@/store/useMarkdownStore";
import { MdContextMenu, type MdContextMenuItem } from "../components/MdContextMenu";

export const StandaloneTree = memo(function StandaloneTree() {
  const {
    folders,
    documents,
    tabs,
    activeTabId,
    standaloneFilter,
    activeFolderId,
    importMode,
    setStandaloneFilter,
    setImportMode,
    createFolder,
    renameFolder,
    moveFolder,
    deleteFolder,
    createStandaloneDoc,
    importStandaloneDocs,
    renameStandaloneDoc,
    moveStandaloneDoc,
    toggleFavoriteDoc,
    deleteStandaloneDoc,
    relinkStandaloneDoc,
    openStandaloneDoc,
  } = useMarkdownStore();

  const [sectionOpen, setSectionOpen] = useState(true);
  const [expandedFolders, setExpandedFolders] = useState<Record<string, boolean>>({});
  const [creatingFolderParent, setCreatingFolderParent] = useState<string | null | undefined>(
    undefined,
  );
  const [newFolderName, setNewFolderName] = useState("");
  const [editingTarget, setEditingTarget] = useState<{
    kind: "folder" | "doc";
    id: string;
    value: string;
  } | null>(null);
  const [dragOverFolderId, setDragOverFolderId] = useState<string | "root" | null>(null);
  const [ctxMenu, setCtxMenu] = useState<{
    x: number;
    y: number;
    items: MdContextMenuItem[];
  } | null>(null);
  const [deletingDoc, setDeletingDoc] = useState<MdDocument | null>(null);

  const activeDocId = tabs.find((t) => t.id === activeTabId)?.docId ?? null;

  const foldersByParent = useMemo(() => {
    const map = new Map<string | null, MdFolder[]>();
    for (const f of folders) {
      const list = map.get(f.parentId) ?? [];
      list.push(f);
      map.set(f.parentId, list);
    }
    return map;
  }, [folders]);

  const folderById = useMemo(() => {
    const map = new Map<string, MdFolder>();
    for (const f of folders) map.set(f.id, f);
    return map;
  }, [folders]);

  const docsByFolder = useMemo(() => {
    const map = new Map<string | null, MdDocument[]>();
    for (const d of documents) {
      const list = map.get(d.folderId) ?? [];
      list.push(d);
      map.set(d.folderId, list);
    }
    return map;
  }, [documents]);

  const isDescendantFolder = (targetId: string | null, draggedFolderId: string): boolean => {
    let cur = targetId;
    while (cur) {
      if (cur === draggedFolderId) return true;
      cur = folderById.get(cur)?.parentId ?? null;
    }
    return false;
  };

  // Tự động mở các thư mục cha của tài liệu đang mở
  useEffect(() => {
    if (!activeDocId) return;
    const doc = documents.find((d) => d.id === activeDocId);
    if (!doc?.folderId) return;
    const ancestors: string[] = [];
    let cur: string | null = doc.folderId;
    while (cur) {
      ancestors.push(cur);
      cur = folderById.get(cur)?.parentId ?? null;
    }
    if (ancestors.length === 0) return;
    setExpandedFolders((prev) => {
      let changed = false;
      const next = { ...prev };
      for (const id of ancestors) {
        if (!next[id]) {
          next[id] = true;
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [activeDocId, documents, folderById]);

  const visibleDocs = useMemo(() => {
    let list = documents;
    if (standaloneFilter === "recent") {
      list = [...documents]
        .filter((d) => d.lastOpenedAt !== null)
        .sort((a, b) => (b.lastOpenedAt ?? 0) - (a.lastOpenedAt ?? 0));
    } else if (standaloneFilter === "favorites") {
      list = documents.filter((d) => d.isFavorite);
    } else if (standaloneFilter === "uncategorized") {
      list = documents.filter((d) => d.folderId === null);
    } else if (standaloneFilter === "folder") {
      list = documents.filter((d) => d.folderId === activeFolderId);
    }
    return list;
  }, [documents, standaloneFilter, activeFolderId]);

  const handleImportClick = async () => {
    if (!isTauriRuntime()) return;
    const selected = await open({
      multiple: true,
      filters: [{ name: "Markdown", extensions: ["md", "mdx", "txt"] }],
    });
    if (!selected) return;
    const paths = Array.isArray(selected) ? selected : [selected];
    await importStandaloneDocs(paths, activeFolderId, importMode);
  };

  const handleRelinkClick = async (doc: MdDocument) => {
    if (!isTauriRuntime()) return;
    const selected = await open({
      multiple: false,
      filters: [{ name: "Markdown", extensions: ["md", "mdx", "txt"] }],
    });
    if (typeof selected === "string") {
      await relinkStandaloneDoc(doc.id, selected);
    }
  };

  const submitCreateFolder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newFolderName.trim()) {
      setCreatingFolderParent(undefined);
      return;
    }
    const created = await createFolder(newFolderName, creatingFolderParent ?? null);
    if (created && creatingFolderParent) {
      setExpandedFolders((m) => ({ ...m, [creatingFolderParent]: true }));
    }
    setNewFolderName("");
    setCreatingFolderParent(undefined);
  };

  const submitRename = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingTarget) return;
    if (editingTarget.value.trim()) {
      if (editingTarget.kind === "folder") {
        await renameFolder(editingTarget.id, editingTarget.value);
      } else {
        await renameStandaloneDoc(editingTarget.id, editingTarget.value);
      }
    }
    setEditingTarget(null);
  };

  const handleDropOnFolder = async (
    e: React.DragEvent,
    targetFolderId: string | null,
  ) => {
    e.preventDefault();
    e.stopPropagation();
    setDragOverFolderId(null);
    const raw = e.dataTransfer.getData("application/x-northpad-md");
    if (!raw) return;
    try {
      const payload = JSON.parse(raw) as { kind: "doc" | "folder"; id: string };
      if (payload.kind === "doc") {
        await moveStandaloneDoc(payload.id, targetFolderId);
        if (targetFolderId) {
          setExpandedFolders((m) => ({ ...m, [targetFolderId]: true }));
        }
      } else if (
        payload.kind === "folder" &&
        payload.id !== targetFolderId &&
        !isDescendantFolder(targetFolderId, payload.id)
      ) {
        await moveFolder(payload.id, targetFolderId);
        if (targetFolderId) {
          setExpandedFolders((m) => ({ ...m, [targetFolderId]: true }));
        }
      }
    } catch {
      // ignore invalid drag data
    }
  };

  const renderDocRow = (doc: MdDocument, depth: number) => {
    const isActive = doc.id === activeDocId;
    const isEditing = editingTarget?.kind === "doc" && editingTarget.id === doc.id;
    const missing = doc.storageMode === "link" && doc.fileExists === false;

    return (
      <div
        key={doc.id}
        draggable
        onDragStart={(e) => {
          e.stopPropagation();
          e.dataTransfer.setData(
            "application/x-northpad-md",
            JSON.stringify({ kind: "doc", id: doc.id }),
          );
        }}
        onContextMenu={(e) => {
          e.preventDefault();
          e.stopPropagation();
          const items: MdContextMenuItem[] = [
            {
              label: "Mở tài liệu",
              disabled: missing,
              onClick: () => void openStandaloneDoc(doc.id),
            },
            {
              label: doc.isFavorite ? "Bỏ yêu thích" : "Đánh dấu yêu thích",
              onClick: () => void toggleFavoriteDoc(doc.id),
            },
            { type: "separator" },
            {
              label: "Đổi tên",
              onClick: () =>
                setEditingTarget({ kind: "doc", id: doc.id, value: doc.title }),
            },
            {
              label: "Sao chép đường dẫn",
              onClick: () => void navigator.clipboard.writeText(doc.filePath),
            },
          ];
          if (missing) {
            items.push({
              label: "Định vị lại file (Relink)",
              onClick: () => void handleRelinkClick(doc),
            });
          }
          items.push(
            { type: "separator" },
            {
              label: "Xoá tài liệu",
              danger: true,
              onClick: () => setDeletingDoc(doc),
            },
          );
          setCtxMenu({ x: e.clientX, y: e.clientY, items });
        }}
        style={{ paddingLeft: `${depth * 12 + 8}px` }}
        className={`group flex items-center gap-1 rounded py-1 pr-1 text-xs transition-colors ${
          isActive
            ? "bg-secondary font-medium text-foreground"
            : "text-foreground/90 hover:bg-muted"
        }`}
      >
        {isEditing ? (
          <form onSubmit={submitRename} className="flex-1">
            <input
              autoFocus
              value={editingTarget.value}
              onChange={(e) =>
                setEditingTarget({ ...editingTarget, value: e.target.value })
              }
              onKeyDown={(e) => {
                if (e.key === "Escape") {
                  e.preventDefault();
                  setEditingTarget(null);
                }
              }}
              onBlur={() => setEditingTarget(null)}
              className="h-5 w-full rounded border bg-background px-1 text-xs"
            />
          </form>
        ) : (
          <button
            type="button"
            onClick={() => {
              if (!missing) void openStandaloneDoc(doc.id);
            }}
            className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
            title={
              missing
                ? `File gốc không còn tồn tại: ${doc.filePath}`
                : doc.filePath
            }
          >
            {missing ? (
              <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-500" />
            ) : doc.storageMode === "link" ? (
              <Link2 className="h-3.5 w-3.5 shrink-0 text-sky-500" />
            ) : (
              <FileText className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
            )}
            <span className={`truncate ${missing ? "line-through opacity-70" : ""}`}>
              {doc.title}
            </span>
          </button>
        )}

        {missing ? (
          <button
            type="button"
            onClick={() => void handleRelinkClick(doc)}
            className="shrink-0 rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-medium text-amber-600 hover:bg-amber-500/25 dark:text-amber-400"
          >
            Relink
          </button>
        ) : (
          !isEditing && (
            <div className="flex items-center gap-0.5">
              <button
                type="button"
                title={doc.isFavorite ? "Bỏ yêu thích" : "Đánh dấu yêu thích"}
                onClick={() => void toggleFavoriteDoc(doc.id)}
                className={`rounded p-0.5 ${
                  doc.isFavorite
                    ? "text-amber-500"
                    : "hidden text-muted-foreground hover:text-foreground group-hover:inline-flex"
                }`}
              >
                <Star
                  className="h-3 w-3"
                  fill={doc.isFavorite ? "currentColor" : "none"}
                />
              </button>
              <button
                type="button"
                title="Đổi tên"
                onClick={() =>
                  setEditingTarget({ kind: "doc", id: doc.id, value: doc.title })
                }
                className="hidden rounded p-0.5 text-muted-foreground hover:text-foreground group-hover:inline-flex"
              >
                <Pencil className="h-3 w-3" />
              </button>
              <button
                type="button"
                title="Xoá tài liệu"
                onClick={() => setDeletingDoc(doc)}
                className="hidden rounded p-0.5 text-muted-foreground hover:text-destructive group-hover:inline-flex"
              >
                <Trash2 className="h-3 w-3" />
              </button>
            </div>
          )
        )}
      </div>
    );
  };

  const renderFolderBranch = (parentId: string | null, depth: number) => {
    const children = foldersByParent.get(parentId) ?? [];
    return children.map((folder) => {
      const isExpanded = expandedFolders[folder.id] ?? false;
      const isSelected = standaloneFilter === "folder" && activeFolderId === folder.id;
      const folderDocs = docsByFolder.get(folder.id) ?? [];
      const hasChildren =
        (foldersByParent.get(folder.id)?.length ?? 0) > 0 || folderDocs.length > 0;
      const docCount = folderDocs.length;
      const isEditing = editingTarget?.kind === "folder" && editingTarget.id === folder.id;

      return (
        <div key={folder.id}>
          <div
            draggable
            onDragStart={(e) => {
              e.stopPropagation();
              e.dataTransfer.setData(
                "application/x-northpad-md",
                JSON.stringify({ kind: "folder", id: folder.id }),
              );
            }}
            onDragOver={(e) => {
              e.preventDefault();
              e.stopPropagation();
              setDragOverFolderId(folder.id);
            }}
            onDragLeave={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget as Node)) {
                setDragOverFolderId(null);
              }
            }}
            onDrop={(e) => void handleDropOnFolder(e, folder.id)}
            onContextMenu={(e) => {
              e.preventDefault();
              e.stopPropagation();
              setCtxMenu({
                x: e.clientX,
                y: e.clientY,
                items: [
                  {
                    label: "Tạo tài liệu mới trong thư mục",
                    onClick: () => void createStandaloneDoc(undefined, folder.id),
                  },
                  {
                    label: "Tạo thư mục con",
                    onClick: () => {
                      setCreatingFolderParent(folder.id);
                      setExpandedFolders((m) => ({ ...m, [folder.id]: true }));
                    },
                  },
                  { type: "separator" },
                  {
                    label: "Đổi tên thư mục",
                    onClick: () =>
                      setEditingTarget({ kind: "folder", id: folder.id, value: folder.name }),
                  },
                  {
                    label: "Xoá thư mục",
                    danger: true,
                    onClick: () => {
                      if (
                        window.confirm(
                          `Xoá thư mục "${folder.name}"? Tài liệu bên trong sẽ chuyển về Chưa phân loại.`,
                        )
                      ) {
                        void deleteFolder(folder.id);
                      }
                    },
                  },
                ],
              });
            }}
            style={{ paddingLeft: `${depth * 12 + 4}px` }}
            className={`group flex items-center gap-1 rounded py-1 pr-1 text-xs transition-colors ${
              dragOverFolderId === folder.id
                ? "bg-primary/20 ring-1 ring-primary"
                : isSelected
                  ? "bg-secondary font-medium text-foreground"
                  : "text-foreground/85 hover:bg-muted"
            }`}
          >
            <button
              type="button"
              className="flex h-4 w-4 shrink-0 items-center justify-center text-muted-foreground"
              onClick={() =>
                setExpandedFolders((m) => ({ ...m, [folder.id]: !isExpanded }))
              }
            >
              {hasChildren ? (
                isExpanded ? (
                  <ChevronDown className="h-3 w-3" />
                ) : (
                  <ChevronRight className="h-3 w-3" />
                )
              ) : (
                <span className="w-3" />
              )}
            </button>

            {isEditing ? (
              <form onSubmit={submitRename} className="flex-1">
                <input
                  autoFocus
                  value={editingTarget.value}
                  onChange={(e) =>
                    setEditingTarget({ ...editingTarget, value: e.target.value })
                  }
                  onKeyDown={(e) => {
                    if (e.key === "Escape") {
                      e.preventDefault();
                      setEditingTarget(null);
                    }
                  }}
                  onBlur={() => setEditingTarget(null)}
                  className="h-5 w-full rounded border bg-background px-1 text-xs"
                />
              </form>
            ) : (
              <button
                type="button"
                className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
                onClick={() => {
                  setExpandedFolders((m) => ({ ...m, [folder.id]: !isExpanded }));
                  setStandaloneFilter("folder", folder.id);
                }}
              >
                {isExpanded ? (
                  <FolderOpen className="h-3.5 w-3.5 shrink-0 text-amber-500/80" />
                ) : (
                  <Folder className="h-3.5 w-3.5 shrink-0 text-amber-500/80" />
                )}
                <span className="truncate">{folder.name}</span>
                {docCount > 0 && (
                  <span className="ml-auto text-[10px] text-muted-foreground">
                    {docCount}
                  </span>
                )}
              </button>
            )}

            {!isEditing && (
              <div className="hidden items-center gap-0.5 group-hover:flex">
                <button
                  type="button"
                  title="Tạo thư mục con"
                  onClick={() => {
                    setCreatingFolderParent(folder.id);
                    setExpandedFolders((m) => ({ ...m, [folder.id]: true }));
                  }}
                  className="rounded p-0.5 text-muted-foreground hover:bg-background hover:text-foreground"
                >
                  <FolderPlus className="h-3 w-3" />
                </button>
                <button
                  type="button"
                  title="Đổi tên thư mục"
                  onClick={() =>
                    setEditingTarget({ kind: "folder", id: folder.id, value: folder.name })
                  }
                  className="rounded p-0.5 text-muted-foreground hover:bg-background hover:text-foreground"
                >
                  <Pencil className="h-3 w-3" />
                </button>
                <button
                  type="button"
                  title="Xoá thư mục"
                  onClick={() => {
                    if (window.confirm(`Xoá thư mục "${folder.name}"? Tài liệu bên trong sẽ chuyển về Chưa phân loại.`)) {
                      void deleteFolder(folder.id);
                    }
                  }}
                  className="rounded p-0.5 text-muted-foreground hover:bg-background hover:text-destructive"
                >
                  <Trash2 className="h-3 w-3" />
                </button>
              </div>
            )}
          </div>

          {creatingFolderParent === folder.id && (
            <form
              onSubmit={submitCreateFolder}
              style={{ paddingLeft: `${(depth + 1) * 12 + 20}px` }}
              className="my-1 pr-2"
            >
              <input
                autoFocus
                value={newFolderName}
                onChange={(e) => setNewFolderName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Escape") {
                    e.preventDefault();
                    setCreatingFolderParent(undefined);
                  }
                }}
                onBlur={() => setCreatingFolderParent(undefined)}
                placeholder="Tên thư mục con…"
                className="h-6 w-full rounded border bg-background px-1.5 text-xs"
              />
            </form>
          )}

          {isExpanded && (
            <>
              {renderFolderBranch(folder.id, depth + 1)}
              {folderDocs.map((d) => renderDocRow(d, depth + 1))}
            </>
          )}
        </div>
      );
    });
  };

  const quickItems: { id: MdStandaloneFilter; label: string; icon: typeof Inbox }[] = [
    { id: "all", label: "Tất cả", icon: Inbox },
    { id: "recent", label: "Mở gần đây", icon: Clock },
    { id: "favorites", label: "Yêu thích", icon: Star },
    { id: "uncategorized", label: "Chưa phân loại", icon: FolderInput },
  ];

  return (
    <div className="p-2">
      <div className="mb-1.5 flex items-center justify-between">
        <button
          type="button"
          className="flex items-center gap-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground hover:text-foreground"
          onClick={() => setSectionOpen((v) => !v)}
        >
          {sectionOpen ? (
            <ChevronDown className="h-3.5 w-3.5" />
          ) : (
            <ChevronRight className="h-3.5 w-3.5" />
          )}
          Kho tài liệu
        </button>
        <div className="flex items-center gap-0.5">
          <Button
            variant="ghost"
            size="icon"
            className="h-6 w-6"
            title="Tạo tài liệu mới (Ctrl+N)"
            onClick={() => void createStandaloneDoc(undefined, activeFolderId)}
          >
            <FilePlus2 className="h-3.5 w-3.5" />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            className="h-6 w-6"
            title="Tạo thư mục ảo"
            onClick={() => setCreatingFolderParent(null)}
          >
            <FolderPlus className="h-3.5 w-3.5" />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            className="h-6 w-6"
            title={`Nhập file .md (${importMode === "vault" ? "Lưu vào Vault" : "Liên kết file gốc"})`}
            onClick={() => void handleImportClick()}
          >
            <Upload className="h-3.5 w-3.5" />
          </Button>
        </div>
      </div>

      {sectionOpen && (
        <div className="space-y-2">
          {/* Chế độ nhập file (Vault vs Link) */}
          <div className="flex items-center justify-between rounded bg-muted/40 px-2 py-1 text-[10px] text-muted-foreground">
            <span>Chế độ nhập:</span>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setImportMode("vault")}
                className={`rounded px-1.5 py-0.5 ${
                  importMode === "vault"
                    ? "bg-background font-medium text-foreground shadow-xs"
                    : "hover:text-foreground"
                }`}
              >
                Vault
              </button>
              <button
                type="button"
                onClick={() => setImportMode("link")}
                className={`rounded px-1.5 py-0.5 ${
                  importMode === "link"
                    ? "bg-background font-medium text-foreground shadow-xs"
                    : "hover:text-foreground"
                }`}
              >
                Link
              </button>
            </div>
          </div>

          {/* Truy cập nhanh */}
          <div className="grid grid-cols-2 gap-1">
            {quickItems.map(({ id, label, icon: Icon }) => {
              const active = standaloneFilter === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => setStandaloneFilter(id)}
                  onDragOver={(e) => {
                    if (id === "uncategorized") {
                      e.preventDefault();
                      setDragOverFolderId("root");
                    }
                  }}
                  onDragLeave={() => setDragOverFolderId(null)}
                  onDrop={(e) => {
                    if (id === "uncategorized") void handleDropOnFolder(e, null);
                  }}
                  className={`flex items-center gap-1.5 rounded px-2 py-1 text-[11px] transition-colors ${
                    id === "uncategorized" && dragOverFolderId === "root"
                      ? "bg-primary/20 ring-1 ring-primary"
                      : active
                        ? "bg-secondary font-medium text-foreground"
                        : "text-muted-foreground hover:bg-muted hover:text-foreground"
                  }`}
                >
                  <Icon className="h-3 w-3 shrink-0" />
                  <span className="truncate">{label}</span>
                </button>
              );
            })}
          </div>

          {/* Cây thư mục & tài liệu thống nhất (khi ở "Tất cả" hoặc đang chọn thư mục) */}
          {(standaloneFilter === "all" || standaloneFilter === "folder") ? (
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setDragOverFolderId("root");
              }}
              onDragLeave={(e) => {
                if (!e.currentTarget.contains(e.relatedTarget as Node)) {
                  setDragOverFolderId(null);
                }
              }}
              onDrop={(e) => void handleDropOnFolder(e, null)}
              className={`space-y-0.5 rounded border-t pt-1.5 transition-colors ${
                dragOverFolderId === "root" ? "bg-primary/10 ring-1 ring-primary/50" : ""
              }`}
            >
              {creatingFolderParent === null && (
                <form onSubmit={submitCreateFolder} className="mb-1 px-1">
                  <input
                    autoFocus
                    value={newFolderName}
                    onChange={(e) => setNewFolderName(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Escape") {
                        e.preventDefault();
                        setCreatingFolderParent(undefined);
                      }
                    }}
                    onBlur={() => setCreatingFolderParent(undefined)}
                    placeholder="Tên thư mục mới…"
                    className="h-6 w-full rounded border bg-background px-1.5 text-xs"
                  />
                </form>
              )}
              {renderFolderBranch(null, 0)}
              {(docsByFolder.get(null) ?? []).map((doc) => renderDocRow(doc, 0))}
              {folders.length === 0 && documents.length === 0 && creatingFolderParent !== null && (
                <button
                  type="button"
                  onClick={() => void createStandaloneDoc(undefined, activeFolderId)}
                  className="w-full rounded px-2 py-2 text-left text-[11px] italic text-muted-foreground hover:bg-muted hover:text-foreground"
                >
                  Chưa có tài liệu nào. Bấm để tạo mới hoặc kéo thả file .md vào đây…
                </button>
              )}
            </div>
          ) : (
            /* Danh sách tài liệu theo bộ lọc nhanh (Gần đây / Yêu thích / Chưa phân loại) */
            <div className="space-y-0.5 border-t pt-1.5">
              {visibleDocs.length === 0 ? (
                <p className="px-2 py-2 text-[11px] italic text-muted-foreground">
                  Không có tài liệu nào trong mục này.
                </p>
              ) : (
                visibleDocs.map((doc) => renderDocRow(doc, 0))
              )}
            </div>
          )}
        </div>
      )}
      {ctxMenu && (
        <MdContextMenu
          x={ctxMenu.x}
          y={ctxMenu.y}
          items={ctxMenu.items}
          onClose={() => setCtxMenu(null)}
        />
      )}
      {deletingDoc && (
        <DeleteFileConfirmModal
          title={deletingDoc.title}
          fileType="Markdown"
          filePath={deletingDoc.filePath}
          fileExists={deletingDoc.fileExists !== false}
          onUnlink={() => deleteStandaloneDoc(deletingDoc.id, false)}
          onDeleteFile={() => deleteStandaloneDoc(deletingDoc.id, true)}
          onCancel={() => setDeletingDoc(null)}
        />
      )}
    </div>
  );
});
