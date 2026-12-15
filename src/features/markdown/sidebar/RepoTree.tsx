// Dự án & Git (Loại 2 — P3):
// Gắn nhiều thư mục / repo, cây thư mục thực lazy-load lọc mặc định (.md/.mdx/.txt + ảnh + SVG),
// toggle "Hiện tất cả tệp", CRUD file/folder trên đĩa, sao chép đường dẫn tương đối, kéo ảnh vào editor.

import { useState } from "react";
import { open } from "@tauri-apps/plugin-dialog";
import {
  ChevronDown,
  ChevronRight,
  Copy,
  Eye,
  EyeOff,
  FilePlus2,
  FileText,
  Folder,
  FolderGit2,
  FolderOpen,
  FolderPlus,
  Image as ImageIcon,
  Pencil,
  Plus,
  RefreshCw,
  Trash2,
  X,
} from "lucide-react";
import { DeleteFileConfirmModal } from "@/components/DeleteFileConfirmModal";
import { Button } from "@/components/ui/button";
import { isTauriRuntime } from "@/lib/api";
import { markdownApi, type MdRepo, type MdRepoEntry } from "@/lib/markdownApi";
import { useMarkdownStore } from "@/store/useMarkdownStore";
import { MdContextMenu, type MdContextMenuItem } from "../components/MdContextMenu";

export function RepoTree() {
  const {
    repos,
    repoTreeCache,
    gitInfoByRepo,
    tabs,
    activeTabId,
    addRepo,
    removeRepo,
    toggleRepoShowAll,
    toggleRepoExpanded,
    loadRepoDir,
    createRepoFile,
    createRepoDir,
    renameRepoEntry,
    deleteRepoEntry,
    openRepoFile,
    openGitDiff,
    refreshGitInfo,
  } = useMarkdownStore();

  const [sectionOpen, setSectionOpen] = useState(true);
  const [expandedDirs, setExpandedDirs] = useState<Record<string, boolean>>({});
  const [creating, setCreating] = useState<{
    repoId: string;
    parentRel: string;
    kind: "file" | "dir";
    value: string;
  } | null>(null);
  const [renaming, setRenaming] = useState<{
    repoId: string;
    relPath: string;
    value: string;
  } | null>(null);
  const [ctxMenu, setCtxMenu] = useState<{
    x: number;
    y: number;
    items: MdContextMenuItem[];
  } | null>(null);
  const [deletingEntry, setDeletingEntry] = useState<{
    repoId: string;
    relPath: string;
    fullPath: string;
    name: string;
  } | null>(null);

  const activeTab = tabs.find((t) => t.id === activeTabId) ?? null;

  const handleAddRepo = async () => {
    if (!isTauriRuntime()) return;
    const selected = await open({ directory: true, multiple: false });
    if (typeof selected === "string") {
      await addRepo(selected);
    }
  };

  const toggleDir = async (repoId: string, relPath: string) => {
    const key = `${repoId}:${relPath}`;
    const next = !expandedDirs[key];
    setExpandedDirs((m) => ({ ...m, [key]: next }));
    if (next && !repoTreeCache[key]) {
      await loadRepoDir(repoId, relPath);
    }
  };

  const submitCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!creating) return;
    const name = creating.value.trim();
    if (name) {
      const rel = creating.parentRel ? `${creating.parentRel}/${name}` : name;
      if (creating.kind === "file") {
        await createRepoFile(creating.repoId, rel);
      } else {
        await createRepoDir(creating.repoId, rel);
      }
    }
    setCreating(null);
  };

  const submitRename = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!renaming) return;
    const nextName = renaming.value.trim();
    if (nextName) {
      const parent = renaming.relPath.includes("/")
        ? renaming.relPath.slice(0, renaming.relPath.lastIndexOf("/"))
        : "";
      const newRel = parent ? `${parent}/${nextName}` : nextName;
      if (newRel !== renaming.relPath) {
        await renameRepoEntry(renaming.repoId, renaming.relPath, newRel);
      }
    }
    setRenaming(null);
  };

  const renderEntries = (repo: MdRepo, relDir: string, depth: number) => {
    const key = `${repo.id}:${relDir}`;
    const entries: MdRepoEntry[] | undefined = repoTreeCache[key];

    return (
      <div>
        {creating && creating.repoId === repo.id && creating.parentRel === relDir && (
          <form
            onSubmit={submitCreate}
            style={{ paddingLeft: `${depth * 12 + 12}px` }}
            className="my-1 pr-2"
          >
            <input
              autoFocus
              value={creating.value}
              onChange={(e) => setCreating({ ...creating, value: e.target.value })}
              onBlur={() => setCreating(null)}
              placeholder={creating.kind === "file" ? "ten-file.md" : "ten-thu-muc"}
              className="h-6 w-full rounded border bg-background px-1.5 text-xs"
            />
          </form>
        )}

        {entries === undefined ? (
          <div
            style={{ paddingLeft: `${depth * 12 + 16}px` }}
            className="py-1 text-[11px] italic text-muted-foreground"
          >
            Đang tải…
          </div>
        ) : entries.length === 0 ? (
          <div
            style={{ paddingLeft: `${depth * 12 + 16}px` }}
            className="py-1 text-[11px] italic text-muted-foreground"
          >
            Trống
          </div>
        ) : (
          entries.map((entry) => {
            const dirKey = `${repo.id}:${entry.relPath}`;
            const isOpen = Boolean(expandedDirs[dirKey]);
            const isActiveFile =
              activeTab?.sourceKind === "repo" &&
              activeTab.repoId === repo.id &&
              activeTab.relPath === entry.relPath;
            const isRenaming =
              renaming?.repoId === repo.id && renaming.relPath === entry.relPath;
            const gitStatus = !entry.isDir
              ? gitInfoByRepo[repo.id]?.files.find((f) => f.relPath === entry.relPath)
              : undefined;
            const gitBadge = gitStatus
              ? gitStatus.isConflict
                ? { ch: "!", cls: "text-orange-500" }
                : gitStatus.untracked
                  ? { ch: "U", cls: "text-sky-500" }
                  : gitStatus.worktreeStatus === "D" || gitStatus.indexStatus === "D"
                    ? { ch: "D", cls: "text-red-500" }
                    : gitStatus.indexStatus === "A"
                      ? { ch: "A", cls: "text-emerald-500" }
                      : { ch: "M", cls: "text-amber-500" }
              : null;

            return (
              <div key={entry.relPath}>
                <div
                  draggable={entry.isImage}
                  onDragStart={(e) => {
                    if (entry.isImage) {
                      e.dataTransfer.setData("text/plain", `![](${entry.relPath})`);
                    }
                  }}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    const items: MdContextMenuItem[] = [];
                    if (entry.isDir) {
                      items.push(
                        {
                          label: "Tạo file mới trong thư mục",
                          onClick: () => {
                            setExpandedDirs((m) => ({ ...m, [dirKey]: true }));
                            setCreating({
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
                            setExpandedDirs((m) => ({ ...m, [dirKey]: true }));
                            setCreating({
                              repoId: repo.id,
                              parentRel: entry.relPath,
                              kind: "dir",
                              value: "",
                            });
                          },
                        },
                        { type: "separator" },
                      );
                    } else {
                      items.push({
                        label: "Mở tệp",
                        onClick: () => void openRepoFile(repo.id, entry.relPath),
                      });
                      if (repo.isGit && gitStatus) {
                        items.push({ type: "separator" });
                        items.push({
                          label: "Xem Diff (Git)",
                          onClick: () =>
                            void openGitDiff(repo.id, entry.relPath, Boolean(gitStatus.staged && !gitStatus.unstaged)),
                        });
                        if (gitStatus.unstaged || gitStatus.untracked) {
                          items.push({
                            label: "Stage thay đổi",
                            onClick: () =>
                              void markdownApi
                                .gitStage(repo.id, [entry.relPath])
                                .then(() => refreshGitInfo(repo.id)),
                          });
                        }
                        if (gitStatus.staged) {
                          items.push({
                            label: "Unstage thay đổi",
                            onClick: () =>
                              void markdownApi
                                .gitUnstage(repo.id, [entry.relPath])
                                .then(() => refreshGitInfo(repo.id)),
                          });
                        }
                        if (gitStatus.unstaged || gitStatus.untracked) {
                          items.push({
                            label: "Huỷ thay đổi (Discard)",
                            danger: true,
                            onClick: () => {
                              if (
                                window.confirm(
                                  `Bỏ thay đổi của "${entry.relPath}"? Không thể hoàn tác.`,
                                )
                              ) {
                                void markdownApi
                                  .gitDiscard(repo.id, entry.relPath, gitStatus.untracked)
                                  .then(() => refreshGitInfo(repo.id));
                              }
                            },
                          });
                        }
                      }
                      items.push({ type: "separator" });
                    }
                    items.push(
                      {
                        label: "Sao chép đường dẫn tương đối",
                        onClick: () => void navigator.clipboard.writeText(entry.relPath),
                      },
                      {
                        label: "Đổi tên",
                        onClick: () =>
                          setRenaming({
                            repoId: repo.id,
                            relPath: entry.relPath,
                            value: entry.name,
                          }),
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
                    );
                    setCtxMenu({ x: e.clientX, y: e.clientY, items });
                  }}
                  style={{ paddingLeft: `${depth * 12 + 6}px` }}
                  className={`group flex items-center gap-1 rounded py-1 pr-1 text-xs transition-colors ${
                    isActiveFile
                      ? "bg-secondary font-medium text-foreground"
                      : "text-foreground/90 hover:bg-muted"
                  }`}
                >
                  {isRenaming ? (
                    <form onSubmit={submitRename} className="flex-1">
                      <input
                        autoFocus
                        value={renaming.value}
                        onChange={(e) => setRenaming({ ...renaming, value: e.target.value })}
                        onBlur={() => setRenaming(null)}
                        className="h-5 w-full rounded border bg-background px-1 text-xs"
                      />
                    </form>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        if (entry.isDir) {
                          void toggleDir(repo.id, entry.relPath);
                        } else {
                          void openRepoFile(repo.id, entry.relPath);
                        }
                      }}
                      className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
                      title={entry.relPath}
                    >
                      {entry.isDir ? (
                        <>
                          {isOpen ? (
                            <ChevronDown className="h-3 w-3 shrink-0 text-muted-foreground" />
                          ) : (
                            <ChevronRight className="h-3 w-3 shrink-0 text-muted-foreground" />
                          )}
                          {isOpen ? (
                            <FolderOpen className="h-3.5 w-3.5 shrink-0 text-sky-500/80" />
                          ) : (
                            <Folder className="h-3.5 w-3.5 shrink-0 text-sky-500/80" />
                          )}
                        </>
                      ) : entry.isImage ? (
                        <ImageIcon className="ml-4 h-3.5 w-3.5 shrink-0 text-emerald-500/80" />
                      ) : (
                        <FileText className="ml-4 h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                      )}
                      <span className="truncate">{entry.name}</span>
                      {gitBadge && (
                        <span
                          className={`ml-auto shrink-0 pr-1 font-mono text-[10px] font-bold ${gitBadge.cls}`}
                          title={`Git: ${gitBadge.ch}`}
                        >
                          {gitBadge.ch}
                        </span>
                      )}
                    </button>
                  )}

                  {!isRenaming && (
                    <div className="hidden items-center gap-0.5 group-hover:flex">
                      {entry.isDir && (
                        <>
                          <button
                            type="button"
                            title="Tạo file mới trong thư mục này"
                            onClick={() => {
                              setExpandedDirs((m) => ({ ...m, [dirKey]: true }));
                              setCreating({
                                repoId: repo.id,
                                parentRel: entry.relPath,
                                kind: "file",
                                value: "",
                              });
                            }}
                            className="rounded p-0.5 text-muted-foreground hover:bg-background hover:text-foreground"
                          >
                            <FilePlus2 className="h-3 w-3" />
                          </button>
                          <button
                            type="button"
                            title="Tạo thư mục con"
                            onClick={() => {
                              setExpandedDirs((m) => ({ ...m, [dirKey]: true }));
                              setCreating({
                                repoId: repo.id,
                                parentRel: entry.relPath,
                                kind: "dir",
                                value: "",
                              });
                            }}
                            className="rounded p-0.5 text-muted-foreground hover:bg-background hover:text-foreground"
                          >
                            <FolderPlus className="h-3 w-3" />
                          </button>
                        </>
                      )}
                      <button
                        type="button"
                        title="Sao chép đường dẫn tương đối"
                        onClick={() => void navigator.clipboard.writeText(entry.relPath)}
                        className="rounded p-0.5 text-muted-foreground hover:bg-background hover:text-foreground"
                      >
                        <Copy className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        title="Đổi tên"
                        onClick={() =>
                          setRenaming({
                            repoId: repo.id,
                            relPath: entry.relPath,
                            value: entry.name,
                          })
                        }
                        className="rounded p-0.5 text-muted-foreground hover:bg-background hover:text-foreground"
                      >
                        <Pencil className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        title="Xoá khỏi đĩa"
                        onClick={() =>
                          setDeletingEntry({
                            repoId: repo.id,
                            relPath: entry.relPath,
                            fullPath: `${repo.rootPath}/${entry.relPath}`,
                            name: entry.name,
                          })
                        }
                        className="rounded p-0.5 text-muted-foreground hover:bg-background hover:text-destructive"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                  )}
                </div>

                {entry.isDir && isOpen && renderEntries(repo, entry.relPath, depth + 1)}
              </div>
            );
          })
        )}
      </div>
    );
  };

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
          Dự án &amp; Git
        </button>
        <Button
          variant="ghost"
          size="icon"
          className="h-6 w-6"
          title="Gắn thư mục dự án / Git Repo"
          onClick={() => void handleAddRepo()}
        >
          <Plus className="h-3.5 w-3.5" />
        </Button>
      </div>

      {sectionOpen && (
        <div className="space-y-1.5">
          {repos.length === 0 ? (
            <button
              type="button"
              onClick={() => void handleAddRepo()}
              className="w-full rounded px-2 py-2 text-left text-[11px] italic text-muted-foreground hover:bg-muted hover:text-foreground"
            >
              Chưa gắn thư mục dự án nào. Bấm để gắn thư mục / Git repo…
            </button>
          ) : (
            repos.map((repo) => (
              <div key={repo.id} className="rounded border bg-background/40">
                <div className="group flex items-center gap-1 px-1.5 py-1 text-xs font-medium">
                  <button
                    type="button"
                    onClick={() => void toggleRepoExpanded(repo.id)}
                    className="flex min-w-0 flex-1 items-center gap-1 text-left"
                    title={repo.rootPath}
                  >
                    {repo.expanded ? (
                      <ChevronDown className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                    ) : (
                      <ChevronRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                    )}
                    <FolderGit2
                      className={`h-3.5 w-3.5 shrink-0 ${
                        repo.isGit ? "text-orange-500" : "text-muted-foreground"
                      }`}
                    />
                    <span className="truncate">{repo.name}</span>
                    {repo.isGit && (
                      <span className="rounded bg-orange-500/15 px-1 text-[9px] text-orange-600 dark:text-orange-400">
                        Git
                      </span>
                    )}
                  </button>

                  <div className="hidden items-center gap-0.5 group-hover:flex">
                    <button
                      type="button"
                      title="Tạo file mới"
                      onClick={() => {
                        if (!repo.expanded) void toggleRepoExpanded(repo.id);
                        setCreating({ repoId: repo.id, parentRel: "", kind: "file", value: "" });
                      }}
                      className="rounded p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground"
                    >
                      <FilePlus2 className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      title="Tạo thư mục mới"
                      onClick={() => {
                        if (!repo.expanded) void toggleRepoExpanded(repo.id);
                        setCreating({ repoId: repo.id, parentRel: "", kind: "dir", value: "" });
                      }}
                      className="rounded p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground"
                    >
                      <FolderPlus className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      title={
                        repo.showAllFiles
                          ? "Đang hiện tất cả tệp (bấm để chỉ hiện .md + ảnh)"
                          : "Hiện tất cả tệp (JSON, YAML, code…)"
                      }
                      onClick={() => void toggleRepoShowAll(repo.id)}
                      className={`rounded p-0.5 hover:bg-muted ${
                        repo.showAllFiles ? "text-primary" : "text-muted-foreground"
                      }`}
                    >
                      {repo.showAllFiles ? (
                        <Eye className="h-3 w-3" />
                      ) : (
                        <EyeOff className="h-3 w-3" />
                      )}
                    </button>
                    <button
                      type="button"
                      title="Làm mới cây thư mục"
                      onClick={() => void loadRepoDir(repo.id, "")}
                      className="rounded p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground"
                    >
                      <RefreshCw className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      title="Gỡ dự án khỏi danh sách (không xoá file trên đĩa)"
                      onClick={() => {
                        if (window.confirm(`Gỡ "${repo.name}" khỏi danh sách Dự án & Git?`)) {
                          void removeRepo(repo.id);
                        }
                      }}
                      className="rounded p-0.5 text-muted-foreground hover:bg-muted hover:text-destructive"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </div>
                </div>

                {repo.expanded && (
                  <div className="border-t py-1">{renderEntries(repo, "", 0)}</div>
                )}
              </div>
            ))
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
      {deletingEntry && (
        <DeleteFileConfirmModal
          title={deletingEntry.name}
          fileType="Markdown"
          filePath={deletingEntry.fullPath}
          allowUnlink={false}
          onDeleteFile={() => deleteRepoEntry(deletingEntry.repoId, deletingEntry.relPath)}
          onCancel={() => setDeletingEntry(null)}
        />
      )}
    </div>
  );
}
