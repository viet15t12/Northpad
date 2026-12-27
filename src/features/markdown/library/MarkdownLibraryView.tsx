// Tab Thư viện cho phân hệ Markdown (thiết kế theo mô hình phân hệ PDF):
// - Cột trái: Cây điều hướng thống nhất (Kho tài liệu + Dự án & Git)
// - Cột phải: Thanh công cụ, Breadcrumb, Lưới/Danh sách thư mục con & tệp với thao tác độc lập.

import { memo, useEffect, useMemo, useRef, useState } from "react";
import { open } from "@tauri-apps/plugin-dialog";
import {
  AlertTriangle,
  ChevronDown,
  ChevronRight,
  ChevronsDownUp,
  Clock,
  Copy,
  Eye,
  EyeOff,
  FilePlus2,
  FileText,
  Folder,
  FolderGit2,
  FolderInput,
  FolderOpen,
  FolderPlus,
  GitBranch,
  Image as ImageIcon,
  Inbox,
  LayoutGrid,
  Link2,
  List,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Star,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { DeleteFileConfirmModal } from "@/components/DeleteFileConfirmModal";
import { Button } from "@/components/ui/button";
import { isTauriRuntime } from "@/lib/api";
import {
  markdownApi,
  type MdDocument,
  type MdFolder,
  type MdGitFileStatus,
  type MdRepo,
  type MdRepoEntry,
} from "@/lib/markdownApi";
import { useMarkdownStore, type MdStandaloneFilter } from "@/store/useMarkdownStore";
import { CreateRepoModal } from "../components/CreateRepoModal";
import { MdContextMenu, type MdContextMenuItem } from "../components/MdContextMenu";
import {
  MD_LIBRARY_LAYOUT_SETTING_KEY,
  readCachedLibraryLayout,
  resolveLibraryLayout,
  writeCachedLibraryLayout,
  type MarkdownLibraryLayout,
} from "./libraryLayout";

export type LibraryScope =
  | { kind: "standalone"; filter: MdStandaloneFilter; folderId: string | null }
  | { kind: "projects-root" }
  | { kind: "repo"; repoId: string; relDir: string };

type MdRenameTargetPayload =
  | { kind: "folder"; id: string; originalName: string }
  | { kind: "doc"; id: string; originalName: string }
  | {
      kind: "repoEntry";
      repoId: string;
      relPath: string;
      isDir: boolean;
      originalName: string;
    };

type MdRenameTarget = MdRenameTargetPayload & {
  x: number;
  y: number;
  caretOffset: number;
};

const fmtDate = (ms: number | null) => {
  if (!ms) return "—";
  return new Date(ms).toLocaleDateString("vi-VN", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
};

const fmtSize = (bytes: number) => {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
};

export const MarkdownLibraryView = memo(function MarkdownLibraryView() {
  const {
    folders,
    documents,
    repos,
    repoTreeCache,
    gitInfoByRepo,
    importMode,
    setImportMode,
    setSidebarTab,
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
    addRepo,
    createNewRepo,
    removeRepo,
    toggleRepoShowAll,
    loadRepoDir,
    createRepoFile,
    createRepoDir,
    renameRepoEntry,
    deleteRepoEntry,
    openRepoFile,
    refreshGitInfo,
    settings,
    initialized,
    setSetting,
  } = useMarkdownStore();

  const [scope, setScope] = useState<LibraryScope>({
    kind: "standalone",
    filter: "all",
    folderId: null,
  });
  const initialCachedLayoutRef = useRef<MarkdownLibraryLayout | null>(
    readCachedLibraryLayout(),
  );
  const layout = resolveLibraryLayout({
    settingValue: settings[MD_LIBRARY_LAYOUT_SETTING_KEY],
    initialized,
    cachedLayout: initialCachedLayoutRef.current,
  });
  const setLayout = (next: MarkdownLibraryLayout) => {
    initialCachedLayoutRef.current = next;
    writeCachedLibraryLayout(next);
    void setSetting(MD_LIBRARY_LAYOUT_SETTING_KEY, next);
  };
  const [sortBy, setSortBy] = useState<"name-asc" | "name-desc" | "recent" | "size">("name-asc");
  const [treeWidth, setTreeWidth] = useState<number>(260);
  const [query, setQuery] = useState("");

  // Tree expand state
  const [expandedStandalone, setExpandedStandalone] = useState<Record<string, boolean>>({});
  const [expandedRepos, setExpandedRepos] = useState<Record<string, boolean>>({});
  const [expandedDirs, setExpandedDirs] = useState<Record<string, boolean>>({});

  // Inline create / rename state
  const [creatingFolderParent, setCreatingFolderParent] = useState<string | null | undefined>(
    undefined,
  );
  const [newFolderName, setNewFolderName] = useState("");
  const [creatingRepoEntry, setCreatingRepoEntry] = useState<{
    repoId: string;
    parentRel: string;
    kind: "file" | "dir";
    value: string;
  } | null>(null);
  const [renameTarget, setRenameTarget] = useState<MdRenameTarget | null>(null);
  const [renameValue, setRenameValue] = useState("");
  const [renamingBusy, setRenamingBusy] = useState(false);
  const renameInputRef = useRef<HTMLInputElement>(null);

  const [dragOverFolderId, setDragOverFolderId] = useState<string | "root" | null>(null);
  const [dragOverRepoKey, setDragOverRepoKey] = useState<string | null>(null);
  const [createRepoOpen, setCreateRepoOpen] = useState(false);
  const [ctxMenu, setCtxMenu] = useState<{
    x: number;
    y: number;
    items: MdContextMenuItem[];
  } | null>(null);
  const [deletingDoc, setDeletingDoc] = useState<MdDocument | null>(null);
  const [deletingEntry, setDeletingEntry] = useState<{
    repoId: string;
    relPath: string;
    fullPath: string;
    name: string;
  } | null>(null);

  // Maps & lookups
  const folderById = useMemo(() => {
    const m = new Map<string, MdFolder>();
    for (const f of folders) m.set(f.id, f);
    return m;
  }, [folders]);

  const foldersByParent = useMemo(() => {
    const m = new Map<string | null, MdFolder[]>();
    for (const f of folders) {
      const list = m.get(f.parentId) ?? [];
      list.push(f);
      m.set(f.parentId, list);
    }
    return m;
  }, [folders]);

  const docsByFolder = useMemo(() => {
    const m = new Map<string | null, MdDocument[]>();
    for (const d of documents) {
      const list = m.get(d.folderId) ?? [];
      list.push(d);
      m.set(d.folderId, list);
    }
    return m;
  }, [documents]);

  const gitLookupByRepo = useMemo(() => {
    const res: Record<string, { fileMap: Map<string, MdGitFileStatus>; dirtyDirs: Set<string> }> = {};
    for (const [repoId, info] of Object.entries(gitInfoByRepo)) {
      const fileMap = new Map<string, MdGitFileStatus>();
      const dirtyDirs = new Set<string>();
      for (const f of info.files) {
        fileMap.set(f.relPath, f);
        const parts = f.relPath.split("/");
        for (let i = 1; i < parts.length; i++) {
          dirtyDirs.add(parts.slice(0, i).join("/"));
        }
      }
      res[repoId] = { fileMap, dirtyDirs };
    }
    return res;
  }, [gitInfoByRepo]);

  // Load repo dir when selecting a repo scope
  useEffect(() => {
    if (scope.kind === "repo") {
      const key = `${scope.repoId}:${scope.relDir}`;
      if (!repoTreeCache[key]) {
        void loadRepoDir(scope.repoId, scope.relDir);
      }
    }
  }, [scope, repoTreeCache, loadRepoDir]);

  useEffect(() => {
    if (!renameTarget) return;
    const t = window.setTimeout(() => {
      renameInputRef.current?.focus();
      renameInputRef.current?.select();
    }, 0);
    return () => window.clearTimeout(t);
  }, [renameTarget]);

  const isDescendantFolder = (targetId: string | null, draggedFolderId: string): boolean => {
    let cur = targetId;
    while (cur) {
      if (cur === draggedFolderId) return true;
      cur = folderById.get(cur)?.parentId ?? null;
    }
    return false;
  };

  // Actions
  const handleImportDocs = async () => {
    if (!isTauriRuntime()) return;
    const selected = await open({
      multiple: true,
      filters: [{ name: "Markdown", extensions: ["md", "mdx", "txt"] }],
    });
    if (!selected) return;
    const paths = Array.isArray(selected) ? selected : [selected];
    const targetFolder = scope.kind === "standalone" ? scope.folderId : null;
    await importStandaloneDocs(paths, targetFolder, importMode);
  };

  const handleRelinkDoc = async (doc: MdDocument) => {
    if (!isTauriRuntime()) return;
    const selected = await open({
      multiple: false,
      filters: [{ name: "Markdown", extensions: ["md", "mdx", "txt"] }],
    });
    if (typeof selected === "string") {
      await relinkStandaloneDoc(doc.id, selected);
    }
  };

  const handleAddRepo = async () => {
    if (!isTauriRuntime()) return;
    const selected = await open({ directory: true, multiple: false });
    if (typeof selected === "string") {
      const added = await addRepo(selected);
      if (added) {
        setExpandedRepos((m) => ({ ...m, [added.id]: true }));
        setScope({ kind: "repo", repoId: added.id, relDir: "" });
      }
    }
  };

  const handleGitInitRepo = async (repoId: string) => {
    if (!isTauriRuntime()) return;
    try {
      await markdownApi.gitInit(repoId);
      await refreshGitInfo(repoId);
    } catch (err) {
      useMarkdownStore.setState({ error: String(err) });
    }
  };

  const toggleRepoNode = async (repoId: string) => {
    const next = !expandedRepos[repoId];
    setExpandedRepos((m) => ({ ...m, [repoId]: next }));
    if (next && !repoTreeCache[`${repoId}:`]) {
      await loadRepoDir(repoId, "");
    }
  };

  const toggleRepoDir = async (repoId: string, relDir: string) => {
    const key = `${repoId}:${relDir}`;
    const next = !expandedDirs[key];
    setExpandedDirs((m) => ({ ...m, [key]: next }));
    if (next && !repoTreeCache[key]) {
      await loadRepoDir(repoId, relDir);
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
      setExpandedStandalone((m) => ({ ...m, [creatingFolderParent]: true }));
    }
    setNewFolderName("");
    setCreatingFolderParent(undefined);
  };

  const submitCreateRepoEntry = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!creatingRepoEntry) return;
    const name = creatingRepoEntry.value.trim();
    if (name) {
      const rel = creatingRepoEntry.parentRel
        ? `${creatingRepoEntry.parentRel}/${name}`
        : name;
      if (creatingRepoEntry.kind === "file") {
        await createRepoFile(creatingRepoEntry.repoId, rel);
      } else {
        await createRepoDir(creatingRepoEntry.repoId, rel);
      }
    }
    setCreatingRepoEntry(null);
  };

  const openRenamePopover = (
    target: MdRenameTargetPayload,
    anchorX: number,
    anchorY: number,
  ) => {
    const popW = 360;
    const popH = 165;
    const left = Math.max(12, Math.min(anchorX - popW / 2, window.innerWidth - popW - 12));
    const top = Math.max(12, Math.min(anchorY + 10, window.innerHeight - popH - 12));
    const caretOffset = Math.max(24, Math.min(anchorX - left, popW - 24));
    setRenameValue(target.originalName);
    setRenameTarget({ ...target, x: left, y: top, caretOffset });
  };

  const submitRename = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!renameTarget || renamingBusy) return;
    const val = renameValue.trim();
    if (!val || val === renameTarget.originalName) return;
    setRenamingBusy(true);
    try {
      if (renameTarget.kind === "folder") {
        await renameFolder(renameTarget.id, val);
      } else if (renameTarget.kind === "doc") {
        await renameStandaloneDoc(renameTarget.id, val);
      } else if (renameTarget.kind === "repoEntry") {
        const parent = renameTarget.relPath.includes("/")
          ? renameTarget.relPath.slice(0, renameTarget.relPath.lastIndexOf("/"))
          : "";
        const newRel = parent ? `${parent}/${val}` : val;
        if (newRel !== renameTarget.relPath) {
          await renameRepoEntry(renameTarget.repoId, renameTarget.relPath, newRel);
          if (
            renameTarget.isDir &&
            scope.kind === "repo" &&
            scope.repoId === renameTarget.repoId
          ) {
            if (scope.relDir === renameTarget.relPath) {
              setScope({ kind: "repo", repoId: scope.repoId, relDir: newRel });
            } else if (scope.relDir.startsWith(`${renameTarget.relPath}/`)) {
              setScope({
                kind: "repo",
                repoId: scope.repoId,
                relDir: `${newRel}${scope.relDir.slice(renameTarget.relPath.length)}`,
              });
            }
          }
        }
      }
      setRenameTarget(null);
      setRenameValue("");
    } finally {
      setRenamingBusy(false);
    }
  };

  const startTreeResize = (e: React.MouseEvent<HTMLDivElement>) => {
    e.preventDefault();
    const startX = e.clientX;
    const startW = treeWidth;
    const onMove = (ev: MouseEvent) => {
      setTreeWidth(Math.max(180, Math.min(440, startW + (ev.clientX - startX))));
    };
    const onUp = () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  };

  const handleDropOnRepoDir = async (
    e: React.DragEvent,
    targetRepoId: string,
    targetRelDir: string,
  ) => {
    e.preventDefault();
    e.stopPropagation();
    setDragOverRepoKey(null);
    const raw = e.dataTransfer.getData("application/x-northpad-md-repo");
    if (!raw) return;
    try {
      const payload = JSON.parse(raw) as {
        repoId: string;
        relPath: string;
        isDir: boolean;
      };
      if (payload.repoId !== targetRepoId) return;
      const name = payload.relPath.split("/").pop() ?? payload.relPath;
      const newRel = targetRelDir ? `${targetRelDir}/${name}` : name;
      if (newRel === payload.relPath) return;
      if (
        payload.isDir &&
        (targetRelDir === payload.relPath ||
          targetRelDir.startsWith(`${payload.relPath}/`))
      ) {
        return;
      }
      await renameRepoEntry(targetRepoId, payload.relPath, newRel);
      if (targetRelDir) {
        setExpandedDirs((m) => ({ ...m, [`${targetRepoId}:${targetRelDir}`]: true }));
      }
    } catch {
      // ignore invalid drag payload
    }
  };

  const handleDropOnStandaloneFolder = async (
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
      } else if (
        payload.kind === "folder" &&
        payload.id !== targetFolderId &&
        !isDescendantFolder(targetFolderId, payload.id)
      ) {
        await moveFolder(payload.id, targetFolderId);
      }
      if (targetFolderId) {
        setExpandedStandalone((m) => ({ ...m, [targetFolderId]: true }));
      }
    } catch {
      // ignore
    }
  };

  // Filtered right-pane items
  const activeRepo =
    scope.kind === "repo" ? repos.find((r) => r.id === scope.repoId) ?? null : null;
  const activeRepoInfo = activeRepo ? gitInfoByRepo[activeRepo.id] : undefined;

  const standaloneBreadcrumb = useMemo(() => {
    if (scope.kind !== "standalone" || scope.filter !== "folder" || !scope.folderId) return [];
    const chain: MdFolder[] = [];
    let cur = folderById.get(scope.folderId);
    const seen = new Set<string>();
    while (cur && !seen.has(cur.id)) {
      seen.add(cur.id);
      chain.unshift(cur);
      cur = cur.parentId ? folderById.get(cur.parentId) : undefined;
    }
    return chain;
  }, [scope, folderById]);

  const rightStandaloneFolders = useMemo(() => {
    if (scope.kind !== "standalone") return [];
    const q = query.trim().toLowerCase();
    let list: MdFolder[] = [];
    if (scope.filter === "all") {
      list = foldersByParent.get(null) ?? [];
    } else if (scope.filter === "folder" && scope.folderId) {
      list = foldersByParent.get(scope.folderId) ?? [];
    }
    if (q) list = list.filter((f) => f.name.toLowerCase().includes(q));
    return [...list].sort((a, b) =>
      sortBy === "name-desc"
        ? b.name.localeCompare(a.name, "vi")
        : a.name.localeCompare(b.name, "vi"),
    );
  }, [scope, foldersByParent, query, sortBy]);

  const rightStandaloneDocs = useMemo(() => {
    if (scope.kind !== "standalone") return [];
    const q = query.trim().toLowerCase();
    let list = documents;
    if (scope.filter === "recent") {
      list = [...documents]
        .filter((d) => d.lastOpenedAt !== null)
        .sort((a, b) => (b.lastOpenedAt ?? 0) - (a.lastOpenedAt ?? 0));
    } else if (scope.filter === "favorites") {
      list = documents.filter((d) => d.isFavorite);
    } else if (scope.filter === "uncategorized") {
      list = documents.filter((d) => d.folderId === null);
    } else if (scope.filter === "folder") {
      list = documents.filter((d) => d.folderId === scope.folderId);
    }
    if (q) {
      list = list.filter(
        (d) =>
          d.title.toLowerCase().includes(q) || d.filePath.toLowerCase().includes(q),
      );
    }
    if (scope.filter === "recent") return list;
    return [...list].sort((a, b) => {
      if (sortBy === "name-desc") return b.title.localeCompare(a.title, "vi");
      if (sortBy === "recent") return b.updatedAt - a.updatedAt;
      if (sortBy === "size") return b.wordCount - a.wordCount;
      return a.title.localeCompare(b.title, "vi");
    });
  }, [scope, documents, query, sortBy]);

  const rightRepoEntries = useMemo(() => {
    if (scope.kind !== "repo") return [];
    const entries = repoTreeCache[`${scope.repoId}:${scope.relDir}`] ?? [];
    const q = query.trim().toLowerCase();
    const filtered = q
      ? entries.filter((e) => e.name.toLowerCase().includes(q))
      : entries;
    return [...filtered].sort((a, b) => {
      if (a.isDir !== b.isDir) return a.isDir ? -1 : 1;
      if (sortBy === "name-desc") return b.name.localeCompare(a.name, "vi");
      if (sortBy === "size" && !a.isDir && !b.isDir) return b.size - a.size;
      return a.name.localeCompare(b.name, "vi");
    });
  }, [scope, repoTreeCache, query, sortBy]);

  // Left tree renderers
  const renderStandaloneTreeBranch = (parentId: string | null, depth: number) => {
    const children = foldersByParent.get(parentId) ?? [];
    return children.map((folder) => {
      const isExpanded = expandedStandalone[folder.id] ?? false;
      const isSelected =
        scope.kind === "standalone" &&
        scope.filter === "folder" &&
        scope.folderId === folder.id;
      const hasSubfolders = (foldersByParent.get(folder.id)?.length ?? 0) > 0;
      const count = (docsByFolder.get(folder.id) ?? []).length;

      return (
        <div key={folder.id}>
          <div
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
            onDrop={(e) => void handleDropOnStandaloneFolder(e, folder.id)}
            onContextMenu={(e) => {
              e.preventDefault();
              e.stopPropagation();
              const rect = e.currentTarget.getBoundingClientRect();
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
                      setExpandedStandalone((m) => ({ ...m, [folder.id]: true }));
                    },
                  },
                  { type: "separator" },
                  {
                    label: "Đổi tên thư mục",
                    onClick: () =>
                      openRenamePopover(
                        { kind: "folder", id: folder.id, originalName: folder.name },
                        rect.left + rect.width / 2,
                        rect.bottom,
                      ),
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
            className={`group flex items-center gap-1 rounded py-1 pr-1.5 text-xs transition-colors ${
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
                setExpandedStandalone((m) => ({ ...m, [folder.id]: !isExpanded }))
              }
            >
              {hasSubfolders ? (
                isExpanded ? (
                  <ChevronDown className="h-3 w-3" />
                ) : (
                  <ChevronRight className="h-3 w-3" />
                )
              ) : (
                <span className="w-3" />
              )}
            </button>
            <button
              type="button"
              onClick={() => {
                setScope({ kind: "standalone", filter: "folder", folderId: folder.id });
                setExpandedStandalone((m) => ({ ...m, [folder.id]: true }));
              }}
              className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
            >
              {isExpanded ? (
                <FolderOpen className="h-3.5 w-3.5 shrink-0 text-amber-500/80" />
              ) : (
                <Folder className="h-3.5 w-3.5 shrink-0 text-amber-500/80" />
              )}
              <span className="truncate">{folder.name}</span>
              {count > 0 && (
                <span className="ml-auto text-[10px] text-muted-foreground">{count}</span>
              )}
            </button>
          </div>
          {isExpanded && renderStandaloneTreeBranch(folder.id, depth + 1)}
        </div>
      );
    });
  };

  const renderRepoSubtree = (repo: MdRepo, relDir: string, depth: number) => {
    const entries = repoTreeCache[`${repo.id}:${relDir}`];
    if (!entries) {
      return (
        <div
          style={{ paddingLeft: `${depth * 12 + 20}px` }}
          className="py-0.5 text-[11px] italic text-muted-foreground"
        >
          Đang tải…
        </div>
      );
    }
    const dirEntries = entries.filter((e) => e.isDir);
    return dirEntries.map((entry) => {
      const dirKey = `${repo.id}:${entry.relPath}`;
      const isOpen = Boolean(expandedDirs[dirKey]);
      const isSelected =
        scope.kind === "repo" && scope.repoId === repo.id && scope.relDir === entry.relPath;
      const dirty = Boolean(gitLookupByRepo[repo.id]?.dirtyDirs.has(entry.relPath));

      return (
        <div key={entry.relPath}>
          <div
            draggable
            onDragStart={(e) => {
              e.stopPropagation();
              e.dataTransfer.setData(
                "application/x-northpad-md-repo",
                JSON.stringify({ repoId: repo.id, relPath: entry.relPath, isDir: true }),
              );
            }}
            onDragOver={(e) => {
              e.preventDefault();
              e.stopPropagation();
              setDragOverRepoKey(dirKey);
            }}
            onDragLeave={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget as Node)) {
                setDragOverRepoKey(null);
              }
            }}
            onDrop={(e) => void handleDropOnRepoDir(e, repo.id, entry.relPath)}
            onContextMenu={(e) => {
              e.preventDefault();
              e.stopPropagation();
              const rect = e.currentTarget.getBoundingClientRect();
              setCtxMenu({
                x: e.clientX,
                y: e.clientY,
                items: [
                  {
                    label: "Tạo file mới trong thư mục",
                    onClick: () => {
                      setScope({ kind: "repo", repoId: repo.id, relDir: entry.relPath });
                      setCreatingRepoEntry({
                        repoId: repo.id,
                        parentRel: entry.relPath,
                        kind: "file",
                        value: "",
                      });
                    },
                  },
                  {
                    label: "Tạo thư mục con",
                    onClick: () => {
                      setScope({ kind: "repo", repoId: repo.id, relDir: entry.relPath });
                      setCreatingRepoEntry({
                        repoId: repo.id,
                        parentRel: entry.relPath,
                        kind: "dir",
                        value: "",
                      });
                    },
                  },
                  { type: "separator" },
                  {
                    label: "Sao chép đường dẫn tương đối",
                    onClick: () => void navigator.clipboard.writeText(entry.relPath),
                  },
                  {
                    label: "Đổi tên",
                    onClick: () =>
                      openRenamePopover(
                        {
                          kind: "repoEntry",
                          repoId: repo.id,
                          relPath: entry.relPath,
                          isDir: true,
                          originalName: entry.name,
                        },
                        rect.left + rect.width / 2,
                        rect.bottom,
                      ),
                  },
                  { type: "separator" },
                  {
                    label: "Xoá khỏi đĩa",
                    danger: true,
                    onClick: () =>
                      setDeletingEntry({
                        repoId: repo.id,
                        relPath: entry.relPath,
                        fullPath: `${repo.rootPath}/${entry.relPath}`,
                        name: entry.name,
                      }),
                  },
                ],
              });
            }}
            style={{ paddingLeft: `${depth * 12 + 12}px` }}
            className={`flex items-center gap-1 rounded py-1 pr-1.5 text-xs transition-colors ${
              dragOverRepoKey === dirKey
                ? "bg-primary/20 ring-1 ring-primary"
                : isSelected
                  ? "bg-secondary font-medium text-foreground"
                  : "text-foreground/85 hover:bg-muted"
            }`}
          >
            <button
              type="button"
              onClick={() => void toggleRepoDir(repo.id, entry.relPath)}
              className="flex h-4 w-4 shrink-0 items-center justify-center text-muted-foreground"
            >
              {isOpen ? (
                <ChevronDown className="h-3 w-3" />
              ) : (
                <ChevronRight className="h-3 w-3" />
              )}
            </button>
            <button
              type="button"
              onClick={() => {
                setScope({ kind: "repo", repoId: repo.id, relDir: entry.relPath });
                if (!isOpen) void toggleRepoDir(repo.id, entry.relPath);
              }}
              className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
            >
              {isOpen ? (
                <FolderOpen className="h-3.5 w-3.5 shrink-0 text-sky-500/80" />
              ) : (
                <Folder className="h-3.5 w-3.5 shrink-0 text-sky-500/80" />
              )}
              <span className="truncate">{entry.name}</span>
              {dirty && (
                <span className="ml-auto h-1.5 w-1.5 shrink-0 rounded-full bg-amber-500/80" />
              )}
            </button>
          </div>
          {isOpen && renderRepoSubtree(repo, entry.relPath, depth + 1)}
        </div>
      );
    });
  };

  const quickStandaloneFilters: { id: MdStandaloneFilter; label: string; icon: typeof Inbox }[] = [
    { id: "all", label: "Tất cả", icon: Inbox },
    { id: "recent", label: "Mở gần đây", icon: Clock },
    { id: "favorites", label: "Yêu thích", icon: Star },
    { id: "uncategorized", label: "Chưa phân loại", icon: FolderInput },
  ];

  const getGitBadge = (repoId: string, relPath: string) => {
    const st = gitLookupByRepo[repoId]?.fileMap.get(relPath);
    if (!st) return null;
    if (st.isConflict) return { ch: "!", cls: "text-orange-500 bg-orange-500/15" };
    if (st.untracked) return { ch: "U", cls: "text-sky-500 bg-sky-500/15" };
    if (st.worktreeStatus === "D" || st.indexStatus === "D")
      return { ch: "D", cls: "text-red-500 bg-red-500/15" };
    if (st.indexStatus === "A") return { ch: "A", cls: "text-emerald-500 bg-emerald-500/15" };
    return { ch: "M", cls: "text-amber-500 bg-amber-500/15" };
  };

  return (
    <div className="flex min-h-0 flex-1 overflow-hidden bg-background">
      {/* Cột trái: Cây điều hướng có thể kéo giãn độ rộng */}
      <aside
        style={{ width: `${treeWidth}px` }}
        className="flex shrink-0 flex-col bg-card/40"
      >
        <div className="flex-1 space-y-4 overflow-y-auto p-2.5">
          {/* Nhóm 1: Dự án (Root) */}
          <div>
            <div className="mb-1 flex items-center justify-between px-1">
              <button
                type="button"
                onClick={() => setScope({ kind: "projects-root" })}
                className={`text-[11px] font-semibold uppercase tracking-wide transition-colors ${
                  scope.kind === "projects-root"
                    ? "text-primary"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                Dự án ({repos.length})
              </button>
              <div className="flex items-center gap-0.5">
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-6 w-6"
                  title="Thu gọn tất cả cây dự án"
                  onClick={() => {
                    setExpandedRepos({});
                    setExpandedDirs({});
                  }}
                >
                  <ChevronsDownUp className="h-3.5 w-3.5" />
                </Button>
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-6 w-6"
                  title="Tạo dự án mới (chọn chỗ lưu)"
                  onClick={() => setCreateRepoOpen(true)}
                >
                  <FolderPlus className="h-3.5 w-3.5" />
                </Button>
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-6 w-6"
                  title="Gắn thư mục dự án có sẵn"
                  onClick={() => void handleAddRepo()}
                >
                  <Plus className="h-3.5 w-3.5" />
                </Button>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setScope({ kind: "projects-root" })}
              className={`mb-1 flex w-full items-center gap-2 rounded px-2 py-1 text-xs transition-colors ${
                scope.kind === "projects-root"
                  ? "bg-secondary font-medium text-foreground"
                  : "text-muted-foreground hover:bg-muted hover:text-foreground"
              }`}
            >
              <FolderGit2 className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">Tất cả dự án</span>
            </button>

            <div className="space-y-0.5">
              {repos.map((repo) => {
                const isExp = Boolean(expandedRepos[repo.id]);
                const isSelected =
                  scope.kind === "repo" && scope.repoId === repo.id && scope.relDir === "";
                const rootDropKey = `${repo.id}:`;
                return (
                  <div key={repo.id}>
                    <div
                      onDragOver={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        setDragOverRepoKey(rootDropKey);
                      }}
                      onDragLeave={(e) => {
                        if (!e.currentTarget.contains(e.relatedTarget as Node)) {
                          setDragOverRepoKey(null);
                        }
                      }}
                      onDrop={(e) => void handleDropOnRepoDir(e, repo.id, "")}
                      onContextMenu={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        setCtxMenu({
                          x: e.clientX,
                          y: e.clientY,
                          items: [
                            {
                              label: "Tạo file mới trong dự án",
                              onClick: () => {
                                setScope({ kind: "repo", repoId: repo.id, relDir: "" });
                                setCreatingRepoEntry({
                                  repoId: repo.id,
                                  parentRel: "",
                                  kind: "file",
                                  value: "",
                                });
                              },
                            },
                            {
                              label: "Tạo thư mục mới",
                              onClick: () => {
                                setScope({ kind: "repo", repoId: repo.id, relDir: "" });
                                setCreatingRepoEntry({
                                  repoId: repo.id,
                                  parentRel: "",
                                  kind: "dir",
                                  value: "",
                                });
                              },
                            },
                            { type: "separator" },
                            repo.isGit
                              ? {
                                  label: "Mở Source Control (Git)",
                                  onClick: () => setSidebarTab("git"),
                                }
                              : {
                                  label: "Khởi tạo Git (git init)",
                                  onClick: () => void handleGitInitRepo(repo.id),
                                },
                            {
                              label: "Làm mới cây thư mục",
                              onClick: () => void loadRepoDir(repo.id, ""),
                            },
                            { type: "separator" },
                            {
                              label: "Gỡ dự án khỏi danh sách",
                              danger: true,
                              onClick: () => {
                                if (window.confirm(`Gỡ "${repo.name}" khỏi danh sách Dự án?`)) {
                                  void removeRepo(repo.id);
                                }
                              },
                            },
                          ],
                        });
                      }}
                      className={`flex items-center gap-1 rounded py-1 pr-1.5 text-xs transition-colors ${
                        dragOverRepoKey === rootDropKey
                          ? "bg-primary/20 ring-1 ring-primary"
                          : isSelected
                            ? "bg-secondary font-medium text-foreground"
                            : "text-foreground/90 hover:bg-muted"
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => void toggleRepoNode(repo.id)}
                        className="flex h-4 w-4 shrink-0 items-center justify-center text-muted-foreground"
                      >
                        {isExp ? (
                          <ChevronDown className="h-3 w-3" />
                        ) : (
                          <ChevronRight className="h-3 w-3" />
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setScope({ kind: "repo", repoId: repo.id, relDir: "" });
                          if (!isExp) void toggleRepoNode(repo.id);
                        }}
                        className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
                        title={repo.rootPath}
                      >
                        <FolderGit2
                          className={`h-3.5 w-3.5 shrink-0 ${
                            repo.isGit ? "text-orange-500" : "text-sky-500"
                          }`}
                        />
                        <span className="truncate">{repo.name}</span>
                        {repo.isGit && (
                          <span className="ml-auto rounded bg-orange-500/15 px-1 text-[9px] text-orange-600 dark:text-orange-400">
                            Git
                          </span>
                        )}
                      </button>
                    </div>
                    {isExp && renderRepoSubtree(repo, "", 1)}
                  </div>
                );
              })}
            </div>
          </div>

          {/* Nhóm 2: Kho tài liệu (Standalone) */}
          <div className="border-t pt-3">
            <div className="mb-1 flex items-center justify-between px-1">
              <span className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                Kho tài liệu ({documents.length})
              </span>
              <div className="flex items-center gap-0.5">
                {folders.length > 0 && (
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-6 w-6"
                    title="Thu gọn tất cả thư mục ảo"
                    onClick={() => setExpandedStandalone({})}
                  >
                    <ChevronsDownUp className="h-3.5 w-3.5" />
                  </Button>
                )}
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-6 w-6"
                  title="Tạo thư mục ảo"
                  onClick={() => setCreatingFolderParent(null)}
                >
                  <FolderPlus className="h-3.5 w-3.5" />
                </Button>
              </div>
            </div>

            <div className="space-y-0.5">
              {quickStandaloneFilters.map(({ id, label, icon: Icon }) => {
                const active = scope.kind === "standalone" && scope.filter === id;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() =>
                      setScope({ kind: "standalone", filter: id, folderId: null })
                    }
                    onDragOver={(e) => {
                      if (id === "uncategorized") {
                        e.preventDefault();
                        setDragOverFolderId("root");
                      }
                    }}
                    onDragLeave={() => setDragOverFolderId(null)}
                    onDrop={(e) => {
                      if (id === "uncategorized") void handleDropOnStandaloneFolder(e, null);
                    }}
                    className={`flex w-full items-center gap-2 rounded px-2 py-1 text-xs transition-colors ${
                      id === "uncategorized" && dragOverFolderId === "root"
                        ? "bg-primary/20 ring-1 ring-primary"
                        : active
                          ? "bg-secondary font-medium text-foreground"
                          : "text-muted-foreground hover:bg-muted hover:text-foreground"
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5 shrink-0" />
                    <span className="truncate">{label}</span>
                  </button>
                );
              })}
            </div>

            {(folders.length > 0 || creatingFolderParent === null) && (
              <div className="mt-1.5 space-y-0.5 border-t pt-1.5">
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
                {renderStandaloneTreeBranch(null, 0)}
              </div>
            )}
          </div>
        </div>
      </aside>

      {/* Thanh kéo thay đổi độ rộng cột cây thư mục */}
      <div
        onMouseDown={startTreeResize}
        className="w-1 shrink-0 cursor-col-resize bg-border/60 transition-colors hover:bg-primary/60"
        title="Kéo để thay đổi độ rộng cây thư mục"
      />

      {/* Cột phải: Thanh công cụ + Breadcrumb + Nội dung thư mục */}
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        {/* Top Action Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b bg-card/30 px-4 py-2.5">
          <div className="relative min-w-[200px] max-w-xs flex-1">
            <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-muted-foreground" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Lọc theo tên tệp / thư mục…"
              className="h-7 w-full rounded-md border bg-background pl-8 pr-7 text-xs outline-none focus:border-primary"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery("")}
                className="absolute right-1.5 top-1.5 rounded p-0.5 text-muted-foreground hover:text-foreground"
              >
                <X className="h-3 w-3" />
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {scope.kind === "standalone" ? (
              <>
                <div className="flex items-center rounded-md border bg-muted/40 p-0.5 text-[11px]">
                  <button
                    type="button"
                    onClick={() => setImportMode("vault")}
                    className={`rounded px-2 py-0.5 ${
                      importMode === "vault"
                        ? "bg-background font-medium text-foreground shadow-xs"
                        : "text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    Vault
                  </button>
                  <button
                    type="button"
                    onClick={() => setImportMode("link")}
                    className={`rounded px-2 py-0.5 ${
                      importMode === "link"
                        ? "bg-background font-medium text-foreground shadow-xs"
                        : "text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    Link
                  </button>
                </div>
                <Button
                  size="sm"
                  variant="outline"
                  className="h-7 gap-1.5 text-xs"
                  onClick={() => void handleImportDocs()}
                >
                  <Upload className="h-3.5 w-3.5" />
                  Nhập .md
                </Button>
                <Button
                  size="sm"
                  className="h-7 gap-1.5 text-xs"
                  onClick={() => void createStandaloneDoc(undefined, scope.folderId)}
                >
                  <FilePlus2 className="h-3.5 w-3.5" />
                  Tạo tài liệu mới
                </Button>
              </>
            ) : scope.kind === "projects-root" ? (
              <>
                <Button
                  size="sm"
                  variant="outline"
                  className="h-7 gap-1.5 text-xs"
                  onClick={() => void handleAddRepo()}
                >
                  <Plus className="h-3.5 w-3.5" />
                  Gắn dự án có sẵn
                </Button>
                <Button
                  size="sm"
                  className="h-7 gap-1.5 text-xs"
                  onClick={() => setCreateRepoOpen(true)}
                >
                  <FolderPlus className="h-3.5 w-3.5" />
                  Tạo dự án mới (chọn chỗ lưu)
                </Button>
              </>
            ) : activeRepo ? (
              <>
                <Button
                  size="sm"
                  variant="outline"
                  className="h-7 gap-1.5 text-xs"
                  onClick={() =>
                    setCreatingRepoEntry({
                      repoId: activeRepo.id,
                      parentRel: scope.relDir,
                      kind: "file",
                      value: "",
                    })
                  }
                >
                  <FilePlus2 className="h-3.5 w-3.5" />
                  Tạo file
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  className="h-7 gap-1.5 text-xs"
                  onClick={() =>
                    setCreatingRepoEntry({
                      repoId: activeRepo.id,
                      parentRel: scope.relDir,
                      kind: "dir",
                      value: "",
                    })
                  }
                >
                  <FolderPlus className="h-3.5 w-3.5" />
                  Tạo thư mục
                </Button>
                <Button
                  size="sm"
                  variant={activeRepo.showAllFiles ? "secondary" : "outline"}
                  className="h-7 gap-1.5 text-xs"
                  onClick={() => void toggleRepoShowAll(activeRepo.id)}
                  title="Bật/tắt hiển thị tất cả định dạng tệp"
                >
                  {activeRepo.showAllFiles ? (
                    <Eye className="h-3.5 w-3.5" />
                  ) : (
                    <EyeOff className="h-3.5 w-3.5" />
                  )}
                  {activeRepo.showAllFiles ? "Mọi tệp" : ".md + Ảnh"}
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  className="h-7 gap-1.5 text-xs"
                  onClick={() => void loadRepoDir(activeRepo.id, scope.relDir)}
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                </Button>
                {activeRepo.isGit ? (
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-7 gap-1.5 text-xs"
                    onClick={() => setSidebarTab("git")}
                  >
                    <GitBranch className="h-3.5 w-3.5 text-orange-500" />
                    {activeRepoInfo?.branch ?? "Git"}
                    {activeRepoInfo && activeRepoInfo.files.length > 0 && (
                      <span className="rounded bg-amber-500/20 px-1 text-[10px] text-amber-600 dark:text-amber-400">
                        {activeRepoInfo.files.length}
                      </span>
                    )}
                  </Button>
                ) : (
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-7 gap-1.5 text-xs"
                    onClick={() => void handleGitInitRepo(activeRepo.id)}
                  >
                    <GitBranch className="h-3.5 w-3.5" />
                    Khởi tạo Git
                  </Button>
                )}
              </>
            ) : null}

            {scope.kind !== "projects-root" && (
              <select
                value={sortBy}
                onChange={(e) =>
                  setSortBy(e.target.value as "name-asc" | "name-desc" | "recent" | "size")
                }
                title="Sắp xếp"
                className="h-7 rounded-md border bg-background px-2 text-xs text-foreground outline-none focus:border-primary"
              >
                <option value="name-asc">Tên A → Z</option>
                <option value="name-desc">Tên Z → A</option>
                {scope.kind === "standalone" ? (
                  <option value="recent">Mới sửa gần đây</option>
                ) : null}
                <option value="size">
                  {scope.kind === "standalone" ? "Nhiều từ nhất" : "Dung lượng lớn nhất"}
                </option>
              </select>
            )}

            <div className="ml-1 flex items-center rounded-md border bg-muted/40 p-0.5">
              <button
                type="button"
                onClick={() => setLayout("list")}
                className={`rounded p-1 ${
                  layout === "list" ? "bg-background shadow-xs" : "text-muted-foreground"
                }`}
                title="Dạng danh sách"
              >
                <List className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setLayout("grid")}
                className={`rounded p-1 ${
                  layout === "grid" ? "bg-background shadow-xs" : "text-muted-foreground"
                }`}
                title="Dạng lưới"
              >
                <LayoutGrid className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        </div>

        {/* Breadcrumb */}
        <div className="flex items-center gap-1 border-b bg-muted/15 px-4 py-1.5 text-xs text-muted-foreground">
          {scope.kind === "projects-root" && (
            <span className="font-medium text-foreground">Tất cả dự án</span>
          )}
          {scope.kind === "repo" && activeRepo && (
            <>
              <button
                type="button"
                onClick={() => setScope({ kind: "projects-root" })}
                className="hover:text-foreground"
              >
                Dự án
              </button>
              <ChevronRight className="h-3 w-3" />
              <button
                type="button"
                onClick={() => setScope({ kind: "repo", repoId: activeRepo.id, relDir: "" })}
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragOverRepoKey(`${activeRepo.id}:`);
                }}
                onDragLeave={() => setDragOverRepoKey(null)}
                onDrop={(e) => void handleDropOnRepoDir(e, activeRepo.id, "")}
                className={`rounded px-1 ${
                  dragOverRepoKey === `${activeRepo.id}:`
                    ? "bg-primary/20 text-foreground ring-1 ring-primary"
                    : scope.relDir === ""
                      ? "font-medium text-foreground"
                      : "hover:text-foreground"
                }`}
              >
                {activeRepo.name}
              </button>
              {scope.relDir
                .split("/")
                .filter(Boolean)
                .map((seg, idx, arr) => {
                  const subRel = arr.slice(0, idx + 1).join("/");
                  const isLast = idx === arr.length - 1;
                  const segKey = `${activeRepo.id}:${subRel}`;
                  return (
                    <span key={subRel} className="inline-flex items-center gap-1">
                      <ChevronRight className="h-3 w-3" />
                      <button
                        type="button"
                        onClick={() =>
                          setScope({ kind: "repo", repoId: activeRepo.id, relDir: subRel })
                        }
                        onDragOver={(e) => {
                          e.preventDefault();
                          setDragOverRepoKey(segKey);
                        }}
                        onDragLeave={() => setDragOverRepoKey(null)}
                        onDrop={(e) => void handleDropOnRepoDir(e, activeRepo.id, subRel)}
                        className={`rounded px-1 ${
                          dragOverRepoKey === segKey
                            ? "bg-primary/20 text-foreground ring-1 ring-primary"
                            : isLast
                              ? "font-medium text-foreground"
                              : "hover:text-foreground"
                        }`}
                      >
                        {seg}
                      </button>
                    </span>
                  );
                })}
            </>
          )}
          {scope.kind === "standalone" && (
            <>
              <button
                type="button"
                onClick={() =>
                  setScope({ kind: "standalone", filter: "all", folderId: null })
                }
                className={
                  scope.filter === "all" ? "font-medium text-foreground" : "hover:text-foreground"
                }
              >
                Kho tài liệu
              </button>
              {scope.filter !== "all" && scope.filter !== "folder" && (
                <>
                  <ChevronRight className="h-3 w-3" />
                  <span className="font-medium text-foreground">
                    {quickStandaloneFilters.find((x) => x.id === scope.filter)?.label}
                  </span>
                </>
              )}
              {standaloneBreadcrumb.map((f, idx) => (
                <span key={f.id} className="inline-flex items-center gap-1">
                  <ChevronRight className="h-3 w-3" />
                  <button
                    type="button"
                    onClick={() =>
                      setScope({ kind: "standalone", filter: "folder", folderId: f.id })
                    }
                    className={
                      idx === standaloneBreadcrumb.length - 1
                        ? "font-medium text-foreground"
                        : "hover:text-foreground"
                    }
                  >
                    {f.name}
                  </button>
                </span>
              ))}
            </>
          )}
        </div>

        {/* Nội dung chính */}
        <div className="min-h-0 flex-1 overflow-y-auto p-4">
          {/* Inline create file/dir in Repo */}
          {creatingRepoEntry && scope.kind === "repo" && creatingRepoEntry.repoId === scope.repoId && (
            <form onSubmit={submitCreateRepoEntry} className="mb-3 flex items-center gap-2 rounded-md border bg-muted/30 p-2">
              <span className="text-xs text-muted-foreground">
                {creatingRepoEntry.kind === "file" ? "Tên tệp mới:" : "Tên thư mục mới:"}
              </span>
              <input
                autoFocus
                value={creatingRepoEntry.value}
                onChange={(e) =>
                  setCreatingRepoEntry({ ...creatingRepoEntry, value: e.target.value })
                }
                onKeyDown={(e) => {
                  if (e.key === "Escape") {
                    e.preventDefault();
                    setCreatingRepoEntry(null);
                  }
                }}
                placeholder={creatingRepoEntry.kind === "file" ? "ghi-chu.md" : "tai-lieu"}
                className="h-7 flex-1 rounded border bg-background px-2 text-xs outline-none focus:border-primary"
              />
              <Button type="submit" size="sm" className="h-7 text-xs">
                Tạo
              </Button>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                className="h-7 text-xs"
                onClick={() => setCreatingRepoEntry(null)}
              >
                Huỷ
              </Button>
            </form>
          )}

          {/* VIEW 1: Tất cả dự án (Root) */}
          {scope.kind === "projects-root" && (
            <>
              {repos.length === 0 ? (
                <div className="flex h-64 flex-col items-center justify-center gap-3 rounded-xl border border-dashed text-center text-muted-foreground">
                  <FolderGit2 className="h-10 w-10 opacity-40" />
                  <div className="space-y-1">
                    <p className="text-sm font-medium text-foreground">Chưa có dự án nào</p>
                    <p className="text-xs">
                      Gắn thư mục có sẵn hoặc tạo dự án mới (tuỳ chọn khởi tạo Git).
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <Button size="sm" variant="outline" onClick={() => void handleAddRepo()}>
                      <Plus className="mr-1.5 h-3.5 w-3.5" />
                      Gắn dự án có sẵn
                    </Button>
                    <Button size="sm" onClick={() => setCreateRepoOpen(true)}>
                      <FolderPlus className="mr-1.5 h-3.5 w-3.5" />
                      Tạo dự án mới…
                    </Button>
                  </div>
                </div>
              ) : (
                <div
                  className={
                    layout === "grid"
                      ? "grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3"
                      : "space-y-1.5"
                  }
                >
                  {repos.map((repo) => {
                    const info = gitInfoByRepo[repo.id];
                    return (
                      <div
                        key={repo.id}
                        className={`group flex items-center justify-between gap-3 rounded-lg border bg-card/50 p-3 transition-colors hover:bg-muted/50 ${
                          layout === "grid" ? "flex-col items-start" : ""
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => {
                            setExpandedRepos((m) => ({ ...m, [repo.id]: true }));
                            setScope({ kind: "repo", repoId: repo.id, relDir: "" });
                          }}
                          className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
                        >
                          <FolderGit2
                            className={`h-5 w-5 shrink-0 ${
                              repo.isGit ? "text-orange-500" : "text-sky-500"
                            }`}
                          />
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-2">
                              <span className="truncate text-sm font-medium text-foreground">
                                {repo.name}
                              </span>
                              {repo.isGit ? (
                                <span className="rounded bg-orange-500/15 px-1.5 py-0.5 text-[10px] font-medium text-orange-600 dark:text-orange-400">
                                  Git {info?.branch ? `· ${info.branch}` : ""}
                                </span>
                              ) : (
                                <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground">
                                  Thư mục thường
                                </span>
                              )}
                            </div>
                            <p className="truncate text-[11px] text-muted-foreground">
                              {repo.rootPath}
                            </p>
                          </div>
                        </button>
                        <div className="flex items-center gap-1">
                          {!repo.isGit && (
                            <Button
                              size="sm"
                              variant="ghost"
                              className="h-7 px-2 text-[11px]"
                              onClick={() => void handleGitInitRepo(repo.id)}
                            >
                              <GitBranch className="mr-1 h-3 w-3" />
                              Bật Git
                            </Button>
                          )}
                          <Button
                            size="sm"
                            variant="ghost"
                            className="h-7 w-7 p-0 text-muted-foreground hover:text-destructive"
                            title="Gỡ dự án khỏi danh sách (không xoá file)"
                            onClick={() => {
                              if (
                                window.confirm(
                                  `Gỡ "${repo.name}" khỏi danh sách Dự án?`,
                                )
                              ) {
                                void removeRepo(repo.id);
                              }
                            }}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </>
          )}

          {/* VIEW 2: Nội dung một Dự án / Thư mục trong Dự án */}
          {scope.kind === "repo" && activeRepo && (
            <>
              {rightRepoEntries.length === 0 ? (
                <div className="flex h-48 flex-col items-center justify-center gap-2 rounded-xl border border-dashed text-xs text-muted-foreground">
                  <p>Thư mục này chưa có tệp Markdown hoặc thư mục con nào.</p>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() =>
                      setCreatingRepoEntry({
                        repoId: activeRepo.id,
                        parentRel: scope.relDir,
                        kind: "file",
                        value: "",
                      })
                    }
                  >
                    <FilePlus2 className="mr-1.5 h-3.5 w-3.5" />
                    Tạo tệp .md đầu tiên
                  </Button>
                </div>
              ) : (
                <div
                  className={
                    layout === "grid"
                      ? "grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-4"
                      : "space-y-1"
                  }
                >
                  {rightRepoEntries.map((entry: MdRepoEntry) => {
                    const badge = !entry.isDir
                      ? getGitBadge(activeRepo.id, entry.relPath)
                      : null;

                    const entryKey = `${activeRepo.id}:${entry.relPath}`;
                    return (
                      <div
                        key={entry.relPath}
                        draggable
                        onDragStart={(e) => {
                          e.stopPropagation();
                          e.dataTransfer.setData(
                            "application/x-northpad-md-repo",
                            JSON.stringify({
                              repoId: activeRepo.id,
                              relPath: entry.relPath,
                              isDir: entry.isDir,
                            }),
                          );
                        }}
                        onDragOver={(e) => {
                          if (!entry.isDir) return;
                          e.preventDefault();
                          e.stopPropagation();
                          setDragOverRepoKey(entryKey);
                        }}
                        onDragLeave={(e) => {
                          if (
                            entry.isDir &&
                            !e.currentTarget.contains(e.relatedTarget as Node)
                          ) {
                            setDragOverRepoKey(null);
                          }
                        }}
                        onDrop={(e) => {
                          if (entry.isDir) {
                            void handleDropOnRepoDir(e, activeRepo.id, entry.relPath);
                          }
                        }}
                        onContextMenu={(e) => {
                          e.preventDefault();
                          const rect = e.currentTarget.getBoundingClientRect();
                          const items: MdContextMenuItem[] = [];
                          if (!entry.isDir) {
                            items.push({
                              label: "Mở tệp",
                              onClick: () => void openRepoFile(activeRepo.id, entry.relPath),
                            });
                          } else {
                            items.push({
                              label: "Mở thư mục",
                              onClick: () =>
                                setScope({
                                  kind: "repo",
                                  repoId: activeRepo.id,
                                  relDir: entry.relPath,
                                }),
                            });
                          }
                          items.push(
                            { type: "separator" },
                            {
                              label: "Sao chép đường dẫn tương đối",
                              onClick: () =>
                                void navigator.clipboard.writeText(entry.relPath),
                            },
                            {
                              label: "Đổi tên",
                              onClick: () =>
                                openRenamePopover(
                                  {
                                    kind: "repoEntry",
                                    repoId: activeRepo.id,
                                    relPath: entry.relPath,
                                    isDir: entry.isDir,
                                    originalName: entry.name,
                                  },
                                  rect.left + rect.width / 2,
                                  rect.bottom,
                                ),
                            },
                            { type: "separator" },
                            {
                              label: "Xoá khỏi đĩa",
                              danger: true,
                              onClick: () =>
                                setDeletingEntry({
                                  repoId: activeRepo.id,
                                  relPath: entry.relPath,
                                  fullPath: `${activeRepo.rootPath}/${entry.relPath}`,
                                  name: entry.name,
                                }),
                            },
                          );
                          setCtxMenu({ x: e.clientX, y: e.clientY, items });
                        }}
                        className={`group flex items-center justify-between gap-2 rounded-lg border px-3 py-2 text-xs transition-colors ${
                          entry.isDir && dragOverRepoKey === entryKey
                            ? "border-primary bg-primary/15"
                            : "bg-card/40 hover:bg-muted/60"
                        } ${layout === "grid" ? "flex-col items-start py-3" : ""}`}
                      >
                        <button
                          type="button"
                          onClick={() => {
                            if (entry.isDir) {
                              setExpandedDirs((m) => ({
                                ...m,
                                [`${activeRepo.id}:${entry.relPath}`]: true,
                              }));
                              setScope({
                                kind: "repo",
                                repoId: activeRepo.id,
                                relDir: entry.relPath,
                              });
                            } else {
                              void openRepoFile(activeRepo.id, entry.relPath);
                            }
                          }}
                          className="flex min-w-0 flex-1 items-center gap-2 text-left"
                        >
                          {entry.isDir ? (
                            <Folder className="h-4 w-4 shrink-0 text-sky-500" />
                          ) : entry.isImage ? (
                            <ImageIcon className="h-4 w-4 shrink-0 text-emerald-500" />
                          ) : (
                            <FileText className="h-4 w-4 shrink-0 text-muted-foreground" />
                          )}
                          <span className="truncate font-medium text-foreground">
                            {entry.name}
                          </span>
                        </button>

                        <div className="flex shrink-0 items-center gap-2">
                          {!entry.isDir && (
                            <span className="text-[11px] text-muted-foreground">
                              {fmtSize(entry.size)}
                            </span>
                          )}
                          {badge && (
                            <span
                              className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-bold ${badge.cls}`}
                            >
                              {badge.ch}
                            </span>
                          )}
                          <div className="hidden items-center gap-0.5 group-hover:flex">
                            <button
                              type="button"
                              title="Sao chép đường dẫn"
                              onClick={() =>
                                void navigator.clipboard.writeText(entry.relPath)
                              }
                              className="rounded p-1 text-muted-foreground hover:bg-background hover:text-foreground"
                            >
                              <Copy className="h-3 w-3" />
                            </button>
                            <button
                              type="button"
                              title="Đổi tên"
                              onClick={(e) => {
                                const rect = e.currentTarget.getBoundingClientRect();
                                openRenamePopover(
                                  {
                                    kind: "repoEntry",
                                    repoId: activeRepo.id,
                                    relPath: entry.relPath,
                                    isDir: entry.isDir,
                                    originalName: entry.name,
                                  },
                                  rect.left + rect.width / 2,
                                  rect.bottom,
                                );
                              }}
                              className="rounded p-1 text-muted-foreground hover:bg-background hover:text-foreground"
                            >
                              <Pencil className="h-3 w-3" />
                            </button>
                            <button
                              type="button"
                              title="Xoá khỏi đĩa"
                              onClick={() =>
                                setDeletingEntry({
                                  repoId: activeRepo.id,
                                  relPath: entry.relPath,
                                  fullPath: `${activeRepo.rootPath}/${entry.relPath}`,
                                  name: entry.name,
                                })
                              }
                              className="rounded p-1 text-muted-foreground hover:bg-background hover:text-destructive"
                            >
                              <Trash2 className="h-3 w-3" />
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </>
          )}

          {/* VIEW 3: Nội dung Kho tài liệu (Standalone) */}
          {scope.kind === "standalone" && (
            <>
              {rightStandaloneFolders.length === 0 && rightStandaloneDocs.length === 0 ? (
                <div className="flex h-48 flex-col items-center justify-center gap-2 rounded-xl border border-dashed text-xs text-muted-foreground">
                  <p>Chưa có tài liệu nào trong mục này.</p>
                  <Button
                    size="sm"
                    onClick={() => void createStandaloneDoc(undefined, scope.folderId)}
                  >
                    <FilePlus2 className="mr-1.5 h-3.5 w-3.5" />
                    Tạo tài liệu mới
                  </Button>
                </div>
              ) : (
                <div className="space-y-4">
                  {rightStandaloneFolders.length > 0 && (
                    <div>
                      <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                        Thư mục
                      </p>
                      <div
                        className={
                          layout === "grid"
                            ? "grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-4"
                            : "space-y-1"
                        }
                      >
                        {rightStandaloneFolders.map((folder) => {
                          const count = (docsByFolder.get(folder.id) ?? []).length;
                          return (
                            <div
                              key={folder.id}
                              onDragOver={(e) => {
                                e.preventDefault();
                                setDragOverFolderId(folder.id);
                              }}
                              onDragLeave={() => setDragOverFolderId(null)}
                              onDrop={(e) =>
                                void handleDropOnStandaloneFolder(e, folder.id)
                              }
                              className={`group flex items-center justify-between gap-2 rounded-lg border px-3 py-2 text-xs transition-colors ${
                                dragOverFolderId === folder.id
                                  ? "border-primary bg-primary/15"
                                  : "bg-card/40 hover:bg-muted/60"
                              }`}
                            >
                              <button
                                type="button"
                                onClick={() => {
                                  setExpandedStandalone((m) => ({
                                    ...m,
                                    [folder.id]: true,
                                  }));
                                  setScope({
                                    kind: "standalone",
                                    filter: "folder",
                                    folderId: folder.id,
                                  });
                                }}
                                className="flex min-w-0 flex-1 items-center gap-2 text-left"
                              >
                                <Folder className="h-4 w-4 shrink-0 text-amber-500" />
                                <span className="truncate font-medium">
                                  {folder.name}
                                </span>
                                <span className="text-[11px] text-muted-foreground">
                                  ({count})
                                </span>
                              </button>
                              <div className="hidden items-center gap-0.5 group-hover:flex">
                                <button
                                  type="button"
                                  title="Đổi tên thư mục"
                                  onClick={(e) => {
                                    const rect = e.currentTarget.getBoundingClientRect();
                                    openRenamePopover(
                                      {
                                        kind: "folder",
                                        id: folder.id,
                                        originalName: folder.name,
                                      },
                                      rect.left + rect.width / 2,
                                      rect.bottom,
                                    );
                                  }}
                                  className="rounded p-1 text-muted-foreground hover:bg-background hover:text-foreground"
                                >
                                  <Pencil className="h-3 w-3" />
                                </button>
                                <button
                                  type="button"
                                  title="Xoá thư mục"
                                  onClick={() => {
                                    if (
                                      window.confirm(
                                        `Xoá thư mục "${folder.name}"? Tài liệu bên trong sẽ chuyển về Chưa phân loại.`,
                                      )
                                    ) {
                                      void deleteFolder(folder.id);
                                    }
                                  }}
                                  className="rounded p-1 text-muted-foreground hover:bg-background hover:text-destructive"
                                >
                                  <Trash2 className="h-3 w-3" />
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {rightStandaloneDocs.length > 0 && (
                    <div>
                      <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                        Tài liệu ({rightStandaloneDocs.length})
                      </p>
                      <div
                        className={
                          layout === "grid"
                            ? "grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-4"
                            : "space-y-1"
                        }
                      >
                        {rightStandaloneDocs.map((doc) => {
                          const missing =
                            doc.storageMode === "link" && doc.fileExists === false;
                          return (
                            <div
                              key={doc.id}
                              draggable
                              onDragStart={(e) => {
                                e.dataTransfer.setData(
                                  "application/x-northpad-md",
                                  JSON.stringify({ kind: "doc", id: doc.id }),
                                );
                              }}
                              className={`group flex items-center justify-between gap-2 rounded-lg border bg-card/40 px-3 py-2 text-xs transition-colors hover:bg-muted/60 ${
                                layout === "grid" ? "flex-col items-start py-3" : ""
                              }`}
                            >
                              <button
                                type="button"
                                onClick={() => {
                                  if (!missing) void openStandaloneDoc(doc.id);
                                }}
                                className="flex min-w-0 flex-1 items-center gap-2 text-left"
                                title={doc.filePath}
                              >
                                {missing ? (
                                  <AlertTriangle className="h-4 w-4 shrink-0 text-amber-500" />
                                ) : doc.storageMode === "link" ? (
                                  <Link2 className="h-4 w-4 shrink-0 text-sky-500" />
                                ) : (
                                  <FileText className="h-4 w-4 shrink-0 text-muted-foreground" />
                                )}
                                <span
                                  className={`truncate font-medium ${
                                    missing ? "line-through opacity-70" : ""
                                  }`}
                                >
                                  {doc.title}
                                </span>
                              </button>

                              <div className="flex shrink-0 items-center gap-2">
                                <span className="text-[11px] text-muted-foreground">
                                  {doc.wordCount} từ · {fmtDate(doc.updatedAt)}
                                </span>
                                {missing ? (
                                  <Button
                                    size="sm"
                                    variant="outline"
                                    className="h-6 px-2 text-[10px]"
                                    onClick={() => void handleRelinkDoc(doc)}
                                  >
                                    Relink
                                  </Button>
                                ) : (
                                  <div className="flex items-center gap-0.5">
                                    <button
                                      type="button"
                                      title={
                                        doc.isFavorite
                                          ? "Bỏ yêu thích"
                                          : "Đánh dấu yêu thích"
                                      }
                                      onClick={() => void toggleFavoriteDoc(doc.id)}
                                      className={`rounded p-1 ${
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
                                      onClick={(e) => {
                                        const rect = e.currentTarget.getBoundingClientRect();
                                        openRenamePopover(
                                          {
                                            kind: "doc",
                                            id: doc.id,
                                            originalName: doc.title,
                                          },
                                          rect.left + rect.width / 2,
                                          rect.bottom,
                                        );
                                      }}
                                      className="hidden rounded p-1 text-muted-foreground hover:text-foreground group-hover:inline-flex"
                                    >
                                      <Pencil className="h-3 w-3" />
                                    </button>
                                    <button
                                      type="button"
                                      title="Xoá tài liệu"
                                      onClick={() => setDeletingDoc(doc)}
                                      className="hidden rounded p-1 text-muted-foreground hover:text-destructive group-hover:inline-flex"
                                    >
                                      <Trash2 className="h-3 w-3" />
                                    </button>
                                  </div>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </div>
      </div>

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
      {deletingEntry && (
        <DeleteFileConfirmModal
          title={deletingEntry.name}
          fileType="Markdown"
          filePath={deletingEntry.fullPath}
          allowUnlink={false}
          onDeleteFile={() =>
            deleteRepoEntry(deletingEntry.repoId, deletingEntry.relPath)
          }
          onCancel={() => setDeletingEntry(null)}
        />
      )}
      {/* Hộp nổi Đổi tên kiểu GNOME Files (giống thư viện PDF) */}
      {renameTarget && (
        <div
          className="fixed inset-0 z-50"
          onMouseDown={() => {
            if (!renamingBusy) setRenameTarget(null);
          }}
          onKeyDown={(e) => {
            if (e.key === "Escape" && !renamingBusy) setRenameTarget(null);
          }}
        >
          <div
            style={{ left: renameTarget.x, top: renameTarget.y }}
            onMouseDown={(e) => e.stopPropagation()}
            className="fixed w-[360px] rounded-xl border border-border bg-popover/95 p-4 text-popover-foreground shadow-2xl backdrop-blur-md"
          >
            {/* Mũi tên chỉ lên mục đang đổi tên */}
            <div
              style={{ left: renameTarget.caretOffset - 6 }}
              className="absolute -top-1.5 h-3 w-3 rotate-45 border-l border-t border-border bg-popover"
            />
            <h3 className="mb-3 text-center text-sm font-semibold">
              {renameTarget.kind === "folder" ||
              (renameTarget.kind === "repoEntry" && renameTarget.isDir)
                ? "Đổi tên thư mục"
                : "Đổi tên tài liệu"}
            </h3>
            <form onSubmit={(e) => void submitRename(e)} className="space-y-3">
              <input
                ref={renameInputRef}
                type="text"
                value={renameValue}
                disabled={renamingBusy}
                onChange={(e) => setRenameValue(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Escape" && !renamingBusy) setRenameTarget(null);
                }}
                placeholder="Nhập tên mới…"
                className="w-full rounded-lg border-2 border-primary/80 bg-background px-3 py-2 text-sm text-foreground outline-none focus:border-primary"
              />
              <div className="flex items-center justify-end gap-2">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={renamingBusy}
                  onClick={() => setRenameTarget(null)}
                >
                  Huỷ
                </Button>
                <Button
                  type="submit"
                  size="sm"
                  disabled={
                    renamingBusy ||
                    !renameValue.trim() ||
                    renameValue.trim() === renameTarget.originalName
                  }
                >
                  {renamingBusy ? "Đang lưu…" : "Đổi tên"}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}
      <CreateRepoModal
        open={createRepoOpen}
        onClose={() => setCreateRepoOpen(false)}
        onCreate={async (parentPath, name, initGit) => {
          const created = await createNewRepo(parentPath, name, initGit);
          if (created) {
            setExpandedRepos((m) => ({ ...m, [created.id]: true }));
            setScope({ kind: "repo", repoId: created.id, relDir: "" });
          }
        }}
      />
    </div>
  );
});
