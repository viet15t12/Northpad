// Cây điều hướng Dự án & Thư mục thực trên ổ đĩa cho trang Thư viện Markdown.

import {
  ChevronDown,
  ChevronRight,
  ChevronsDownUp,
  Folder,
  FolderGit2,
  FolderOpen,
  FolderPlus,
  Plus,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import type { MdGitFileStatus, MdRepo, MdRepoEntry } from "@/lib/markdownApi";
import type { MdContextMenuItem } from "../components/MdContextMenu";
import type { LibraryScope } from "./libraryLayout";

export interface ProjectFolderTreeProps {
  repos: MdRepo[];
  repoTreeCache: Record<string, MdRepoEntry[]>;
  gitLookupByRepo: Record<
    string,
    { fileMap: Map<string, MdGitFileStatus>; dirtyDirs: Set<string> }
  >;
  scope: LibraryScope;
  expandedRepos: Record<string, boolean>;
  expandedDirs: Record<string, boolean>;
  dragOverRepoKey: string | null;
  onSelectScope: (scope: LibraryScope) => void;
  onCollapseAll: () => void;
  onOpenCreateRepo: () => void;
  onAddRepo: () => void;
  onToggleRepoNode: (repoId: string) => void;
  onToggleRepoDir: (repoId: string, relDir: string) => void;
  onSetDragOverRepoKey: (key: string | null) => void;
  onDropOnRepoDir: (e: React.DragEvent, repoId: string, relDir: string) => void;
  onStartCreateEntry: (repoId: string, parentRel: string, kind: "file" | "dir") => void;
  onOpenRenameEntry: (
    repoId: string,
    relPath: string,
    isDir: boolean,
    name: string,
    anchorX: number,
    anchorY: number,
  ) => void;
  onRequestDeleteEntry: (entry: {
    repoId: string;
    relPath: string;
    fullPath: string;
    name: string;
    isDir?: boolean;
  }) => void;
  onOpenGitPanel: () => void;
  onGitInitRepo: (repoId: string) => void;
  onReloadRepoDir: (repoId: string, relDir: string) => void;
  onRemoveRepo: (repoId: string) => void;
  onOpenContextMenu: (menu: { x: number; y: number; items: MdContextMenuItem[] }) => void;
}

export function ProjectFolderTree({
  repos,
  repoTreeCache,
  gitLookupByRepo,
  scope,
  expandedRepos,
  expandedDirs,
  dragOverRepoKey,
  onSelectScope,
  onCollapseAll,
  onOpenCreateRepo,
  onAddRepo,
  onToggleRepoNode,
  onToggleRepoDir,
  onSetDragOverRepoKey,
  onDropOnRepoDir,
  onStartCreateEntry,
  onOpenRenameEntry,
  onRequestDeleteEntry,
  onOpenGitPanel,
  onGitInitRepo,
  onReloadRepoDir,
  onRemoveRepo,
  onOpenContextMenu,
}: ProjectFolderTreeProps) {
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
              onSetDragOverRepoKey(dirKey);
            }}
            onDragLeave={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget as Node)) {
                onSetDragOverRepoKey(null);
              }
            }}
            onDrop={(e) => onDropOnRepoDir(e, repo.id, entry.relPath)}
            onContextMenu={(e) => {
              e.preventDefault();
              e.stopPropagation();
              const rect = e.currentTarget.getBoundingClientRect();
              onOpenContextMenu({
                x: e.clientX,
                y: e.clientY,
                items: [
                  {
                    label: "Tạo file mới trong thư mục",
                    onClick: () => {
                      onSelectScope({ kind: "repo", repoId: repo.id, relDir: entry.relPath });
                      onStartCreateEntry(repo.id, entry.relPath, "file");
                    },
                  },
                  {
                    label: "Tạo thư mục con",
                    onClick: () => {
                      onSelectScope({ kind: "repo", repoId: repo.id, relDir: entry.relPath });
                      onStartCreateEntry(repo.id, entry.relPath, "dir");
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
                      onOpenRenameEntry(
                        repo.id,
                        entry.relPath,
                        true,
                        entry.name,
                        rect.left + rect.width / 2,
                        rect.bottom,
                      ),
                  },
                  { type: "separator" },
                  {
                    label: "Xoá khỏi đĩa",
                    danger: true,
                    onClick: () =>
                      onRequestDeleteEntry({
                        repoId: repo.id,
                        relPath: entry.relPath,
                        fullPath: `${repo.rootPath}/${entry.relPath}`,
                        name: entry.name,
                        isDir: true,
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
              onClick={() => onToggleRepoDir(repo.id, entry.relPath)}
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
                onSelectScope({ kind: "repo", repoId: repo.id, relDir: entry.relPath });
                if (!isOpen) onToggleRepoDir(repo.id, entry.relPath);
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

  return (
    <div>
      <div className="mb-1 flex items-center justify-between px-1">
        <button
          type="button"
          onClick={() => onSelectScope({ kind: "projects-root" })}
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
            onClick={onCollapseAll}
          >
            <ChevronsDownUp className="h-3.5 w-3.5" />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            className="h-6 w-6"
            title="Tạo dự án mới (chọn chỗ lưu)"
            onClick={onOpenCreateRepo}
          >
            <FolderPlus className="h-3.5 w-3.5" />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            className="h-6 w-6"
            title="Gắn thư mục dự án có sẵn"
            onClick={onAddRepo}
          >
            <Plus className="h-3.5 w-3.5" />
          </Button>
        </div>
      </div>

      <button
        type="button"
        onClick={() => onSelectScope({ kind: "projects-root" })}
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
                  onSetDragOverRepoKey(rootDropKey);
                }}
                onDragLeave={(e) => {
                  if (!e.currentTarget.contains(e.relatedTarget as Node)) {
                    onSetDragOverRepoKey(null);
                  }
                }}
                onDrop={(e) => onDropOnRepoDir(e, repo.id, "")}
                onContextMenu={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  onOpenContextMenu({
                    x: e.clientX,
                    y: e.clientY,
                    items: [
                      {
                        label: "Tạo file mới trong dự án",
                        onClick: () => {
                          onSelectScope({ kind: "repo", repoId: repo.id, relDir: "" });
                          onStartCreateEntry(repo.id, "", "file");
                        },
                      },
                      {
                        label: "Tạo thư mục mới",
                        onClick: () => {
                          onSelectScope({ kind: "repo", repoId: repo.id, relDir: "" });
                          onStartCreateEntry(repo.id, "", "dir");
                        },
                      },
                      { type: "separator" },
                      repo.isGit
                        ? {
                            label: "Mở Source Control (Git)",
                            onClick: onOpenGitPanel,
                          }
                        : {
                            label: "Khởi tạo Git (git init)",
                            onClick: () => onGitInitRepo(repo.id),
                          },
                      {
                        label: "Làm mới cây thư mục",
                        onClick: () => onReloadRepoDir(repo.id, ""),
                      },
                      { type: "separator" },
                      {
                        label: "Gỡ dự án khỏi danh sách",
                        danger: true,
                        onClick: () => {
                          if (window.confirm(`Gỡ "${repo.name}" khỏi danh sách Dự án?`)) {
                            onRemoveRepo(repo.id);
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
                  onClick={() => onToggleRepoNode(repo.id)}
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
                    onSelectScope({ kind: "repo", repoId: repo.id, relDir: "" });
                    if (!isExp) onToggleRepoNode(repo.id);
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
  );
}
