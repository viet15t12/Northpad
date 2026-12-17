// Panel Source Control (Ctrl+Shift+G — mục 3.2 & 3.2b):
// Bộ chọn Repo, Fetch/Pull/Push, Branch picker (chuyển & tạo nhánh), Commit / Commit & Push / Amend / Hoàn tác,
// Staged Changes & Changes (Stage/Unstage/Discard/Diff), Merge Conflicts (ours/theirs/both),
// Stash / Stash list / pop / drop, Remote URL, user.name/email, Lịch sử 50 commit gần nhất.

import { useEffect, useRef, useState } from "react";
import { open } from "@tauri-apps/plugin-dialog";
import {
  AlertTriangle,
  Archive,
  ArrowDown,
  ArrowUp,
  Check,
  ChevronDown,
  ChevronRight,
  FolderPlus,
  GitBranch,
  History,
  Minus,
  MoreHorizontal,
  Plus,
  RefreshCw,
  RotateCcw,
  Undo2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { isTauriRuntime } from "@/lib/api";
import {
  markdownApi,
  type MdGitBranchItem,
  type MdGitCommitItem,
  type MdGitFileStatus,
  type MdGitStashEntry,
} from "@/lib/markdownApi";
import { useMarkdownStore } from "@/store/useMarkdownStore";
import { CreateRepoModal } from "../components/CreateRepoModal";

export function GitPanel() {
  const {
    repos,
    gitInfoByRepo,
    addRepo,
    createNewRepo,
    refreshGitInfo,
    openGitDiff,
    openCommitFileDiff,
    openRepoFile,
  } = useMarkdownStore();

  const [createRepoOpen, setCreateRepoOpen] = useState(false);

  const [selectedRepoId, setSelectedRepoId] = useState<string>(repos[0]?.id ?? "");
  const [commitMsg, setCommitMsg] = useState("");
  const [recentMsgs, setRecentMsgs] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [gitError, setGitError] = useState<string | null>(null);

  const [commitMenuOpen, setCommitMenuOpen] = useState(false);
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const panelRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!commitMenuOpen && !moreMenuOpen) return;
    const onMouseDown = (e: MouseEvent) => {
      if (panelRef.current && !panelRef.current.contains(e.target as Node)) {
        setCommitMenuOpen(false);
        setMoreMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setCommitMenuOpen(false);
        setMoreMenuOpen(false);
      }
    };
    window.addEventListener("mousedown", onMouseDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("mousedown", onMouseDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [commitMenuOpen, moreMenuOpen]);
  const [branchPickerOpen, setBranchPickerOpen] = useState(false);
  const [branches, setBranches] = useState<MdGitBranchItem[]>([]);
  const [newBranchName, setNewBranchName] = useState("");

  const [historyOpen, setHistoryOpen] = useState(false);
  const [commits, setCommits] = useState<MdGitCommitItem[]>([]);
  const [expandedCommit, setExpandedCommit] = useState<string | null>(null);

  const [stashPanelOpen, setStashPanelOpen] = useState(false);
  const [stashes, setStashes] = useState<MdGitStashEntry[]>([]);

  const [configModal, setConfigModal] = useState<
    | { kind: "remote"; url: string }
    | { kind: "user"; name: string; email: string; global: boolean }
    | null
  >(null);

  useEffect(() => {
    if (!selectedRepoId && repos.length > 0) {
      setSelectedRepoId(repos[0].id);
    } else if (selectedRepoId && !repos.some((r) => r.id === selectedRepoId)) {
      setSelectedRepoId(repos[0]?.id ?? "");
    }
  }, [repos, selectedRepoId]);

  const activeRepo = repos.find((r) => r.id === selectedRepoId) ?? null;
  const info = activeRepo ? gitInfoByRepo[activeRepo.id] : undefined;

  useEffect(() => {
    if (activeRepo && isTauriRuntime()) {
      void refreshGitInfo(activeRepo.id);
    }
  }, [activeRepo?.id, refreshGitInfo]);

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 2600);
  };

  const runGitOp = async (fn: () => Promise<void>, successToast?: string) => {
    if (!activeRepo || busy) return;
    setBusy(true);
    setGitError(null);
    try {
      await fn();
      await refreshGitInfo(activeRepo.id);
      if (successToast) showToast(successToast);
    } catch (err) {
      setGitError(String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleAddExistingRepo = async () => {
    if (!isTauriRuntime()) return;
    const selected = await open({ directory: true, multiple: false });
    if (typeof selected === "string") {
      const added = await addRepo(selected);
      if (added) setSelectedRepoId(added.id);
    }
  };

  if (repos.length === 0) {
    return (
      <div className="flex flex-col gap-3 p-3 text-xs text-muted-foreground">
        <div className="flex items-center gap-1.5 font-semibold uppercase tracking-wide text-foreground/80">
          <GitBranch className="h-3.5 w-3.5" />
          Source Control
        </div>
        <p className="text-[11px] leading-relaxed">
          Chưa gắn thư mục dự án nào. Bạn có thể gắn một thư mục/Git repo có sẵn hoặc tạo mới và chọn nơi lưu:
        </p>
        <div className="flex flex-col gap-1.5">
          <Button
            variant="outline"
            size="sm"
            className="h-8 justify-start gap-2 text-xs"
            onClick={() => void handleAddExistingRepo()}
          >
            <Plus className="h-3.5 w-3.5" />
            Gắn thư mục / Repo có sẵn…
          </Button>
          <Button
            variant="outline"
            size="sm"
            className="h-8 justify-start gap-2 text-xs"
            onClick={() => setCreateRepoOpen(true)}
          >
            <FolderPlus className="h-3.5 w-3.5" />
            Tạo dự án / Repo mới (chọn chỗ lưu)…
          </Button>
        </div>
        <CreateRepoModal
          open={createRepoOpen}
          onClose={() => setCreateRepoOpen(false)}
          onCreate={async (parentPath, name, initGit) => {
            const created = await createNewRepo(parentPath, name, initGit);
            if (created) setSelectedRepoId(created.id);
          }}
        />
      </div>
    );
  }

  const conflicts = info?.files.filter((f) => f.isConflict) ?? [];
  const stagedFiles = info?.files.filter((f) => f.staged && !f.isConflict) ?? [];
  const unstagedFiles = info?.files.filter((f) => (f.unstaged || f.untracked) && !f.isConflict) ?? [];

  const handleCommit = async (opts: { pushAfter?: boolean; amend?: boolean } = {}) => {
    if (!activeRepo) return;
    const msg = commitMsg.trim();
    if (!msg) return;
    if (opts.amend && info && info.ahead === 0) {
      if (!window.confirm("Commit gần nhất có thể đã được push. Vẫn tiếp tục Amend?")) return;
    }

    await runGitOp(async () => {
      // Kiểm tra user.name / user.email trước khi commit
      const user = await markdownApi.gitConfigUserGet(activeRepo.id);
      if (!user.name || !user.email) {
        setConfigModal({ kind: "user", name: user.name, email: user.email, global: true });
        throw new Error("Thiếu cấu hình git user.name / user.email. Vui lòng nhập bên dưới.");
      }

      if (!opts.amend && stagedFiles.length === 0 && unstagedFiles.length > 0) {
        if (!window.confirm("Chưa có file nào được Stage. Stage tất cả rồi commit?")) return;
        await markdownApi.gitStage(activeRepo.id, []);
      }

      const hash = await markdownApi.gitCommit(activeRepo.id, msg, Boolean(opts.amend));
      setRecentMsgs((prev) => [msg, ...prev.filter((m) => m !== msg)].slice(0, 15));
      setCommitMsg("");
      showToast(`Đã commit ${hash}`);

      if (opts.pushAfter) {
        await markdownApi.gitPush(activeRepo.id, false);
        showToast(`Đã commit ${hash} & push`);
      }
    });
  };

  const handlePush = async () => {
    if (!activeRepo) return;
    await runGitOp(async () => {
      try {
        await markdownApi.gitPush(activeRepo.id, false);
        showToast("Đã push lên remote");
      } catch (err) {
        const msg = String(err);
        if (msg.includes("no upstream") || msg.includes("set-upstream")) {
          if (window.confirm("Nhánh hiện tại chưa có upstream. Thiết lập upstream (-u origin) và push?")) {
            await markdownApi.gitPush(activeRepo.id, true);
            showToast("Đã đặt upstream & push");
            return;
          }
        }
        throw err;
      }
    });
  };

  const openBranchPicker = async () => {
    if (!activeRepo) return;
    const next = !branchPickerOpen;
    setBranchPickerOpen(next);
    if (next) {
      try {
        setBranches(await markdownApi.gitBranches(activeRepo.id));
      } catch (err) {
        setGitError(String(err));
      }
    }
  };

  const toggleHistory = async () => {
    if (!activeRepo) return;
    const next = !historyOpen;
    setHistoryOpen(next);
    if (next) {
      try {
        setCommits(await markdownApi.gitLog(activeRepo.id, 50));
      } catch (err) {
        setGitError(String(err));
      }
    }
  };

  const openStashList = async () => {
    if (!activeRepo) return;
    setMoreMenuOpen(false);
    setStashPanelOpen((v) => !v);
    try {
      setStashes(await markdownApi.gitStashList(activeRepo.id));
    } catch (err) {
      setGitError(String(err));
    }
  };

  const renderStatusBadge = (f: MdGitFileStatus, forStaged: boolean) => {
    if (f.isConflict) return <span className="font-mono font-bold text-orange-500">!</span>;
    if (f.untracked) return <span className="font-mono font-bold text-sky-500">U</span>;
    const code = forStaged ? f.indexStatus : f.worktreeStatus;
    const cls =
      code === "A"
        ? "text-emerald-500"
        : code === "D"
          ? "text-red-500"
          : "text-amber-500";
    return <span className={`font-mono font-bold ${cls}`}>{code}</span>;
  };

  const firstLineLen = commitMsg.split("\n")[0].length;

  return (
    <div ref={panelRef} className="flex h-full flex-col text-xs">
      {/* Header: chọn repo + Refresh / Pull / Push / Menu */}
      <div className="flex items-center justify-between gap-1 border-b px-2 py-1.5">
        <select
          value={selectedRepoId}
          onChange={(e) => setSelectedRepoId(e.target.value)}
          className="h-7 min-w-0 flex-1 truncate rounded border bg-background px-1.5 text-xs font-medium"
        >
          {repos.map((r) => (
            <option key={r.id} value={r.id}>
              {r.name}
            </option>
          ))}
        </select>

        <Button
          variant="ghost"
          size="icon"
          className="h-7 w-7 shrink-0"
          title="Gắn thêm thư mục / Repo có sẵn"
          onClick={() => void handleAddExistingRepo()}
        >
          <Plus className="h-3.5 w-3.5" />
        </Button>
        <Button
          variant="ghost"
          size="icon"
          className="h-7 w-7 shrink-0"
          title="Tạo dự án / Repo mới (chọn chỗ lưu)"
          onClick={() => setCreateRepoOpen(true)}
        >
          <FolderPlus className="h-3.5 w-3.5" />
        </Button>

        {info?.isRepo && (
          <div className="relative flex items-center gap-0.5">
            <Button
              variant="ghost"
              size="icon"
              className="h-7 w-7"
              title="Làm mới trạng thái Git"
              disabled={busy}
              onClick={() => activeRepo && void refreshGitInfo(activeRepo.id)}
            >
              <RefreshCw className={`h-3.5 w-3.5 ${busy ? "animate-spin" : ""}`} />
            </Button>
            <Button
              variant="ghost"
              size="icon"
              className="h-7 w-7"
              title="Pull"
              disabled={busy}
              onClick={() =>
                void runGitOp(async () => {
                  await markdownApi.gitPull(activeRepo!.id);
                }, "Đã Pull từ remote")
              }
            >
              <ArrowDown className="h-3.5 w-3.5" />
            </Button>
            <Button
              variant="ghost"
              size="icon"
              className="h-7 w-7"
              title="Push"
              disabled={busy}
              onClick={() => void handlePush()}
            >
              <ArrowUp className="h-3.5 w-3.5" />
            </Button>
            <Button
              variant="ghost"
              size="icon"
              className="h-7 w-7"
              title="Thêm thao tác Git"
              onClick={() => setMoreMenuOpen((v) => !v)}
            >
              <MoreHorizontal className="h-3.5 w-3.5" />
            </Button>

            {moreMenuOpen && (
              <div className="absolute right-0 top-8 z-50 w-44 rounded-md border bg-popover p-1 text-xs shadow-lg">
                <button
                  type="button"
                  className="flex w-full items-center rounded px-2 py-1.5 text-left hover:bg-muted"
                  onClick={() => {
                    setMoreMenuOpen(false);
                    void runGitOp(
                      async () => {
                        await markdownApi.gitFetch(activeRepo!.id);
                      },
                      "Đã Fetch từ remote",
                    );
                  }}
                >
                  Fetch từ remote
                </button>
                <button
                  type="button"
                  className="flex w-full items-center rounded px-2 py-1.5 text-left hover:bg-muted"
                  onClick={() => {
                    setMoreMenuOpen(false);
                    const msg = window.prompt("Tên Stash (để trống nếu không cần):") ?? "";
                    void runGitOp(
                      async () => {
                        await markdownApi.gitStash(activeRepo!.id, msg || null, true);
                      },
                      "Đã cất thay đổi vào Stash",
                    );
                  }}
                >
                  Stash thay đổi…
                </button>
                <button
                  type="button"
                  className="flex w-full items-center rounded px-2 py-1.5 text-left hover:bg-muted"
                  onClick={() => void openStashList()}
                >
                  Danh sách Stash
                </button>
                <div className="my-1 border-t" />
                <button
                  type="button"
                  className="flex w-full items-center rounded px-2 py-1.5 text-left hover:bg-muted"
                  onClick={async () => {
                    setMoreMenuOpen(false);
                    const url = (await markdownApi.gitRemoteGet(activeRepo!.id)) ?? "";
                    setConfigModal({ kind: "remote", url });
                  }}
                >
                  Thêm / sửa Remote origin
                </button>
                <button
                  type="button"
                  className="flex w-full items-center rounded px-2 py-1.5 text-left hover:bg-muted"
                  onClick={async () => {
                    setMoreMenuOpen(false);
                    const u = await markdownApi.gitConfigUserGet(activeRepo!.id);
                    setConfigModal({ kind: "user", name: u.name, email: u.email, global: true });
                  }}
                >
                  Cấu hình user.name / email
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Trạng thái chưa cài Git hoặc chưa git init */}
      {info && !info.gitAvailable ? (
        <div className="p-3 text-[11px] text-muted-foreground">
          Chưa phát hiện lệnh <code>git</code> trên hệ thống. Hãy cài đặt Git để dùng Source Control;
          việc soạn thảo Markdown vẫn hoạt động bình thường.
        </div>
      ) : info && !info.isRepo ? (
        <div className="space-y-2 p-3">
          <p className="text-[11px] text-muted-foreground">
            Thư mục <strong>{activeRepo?.name}</strong> chưa được khởi tạo Git repository.
          </p>
          <Button
            size="sm"
            className="h-7 w-full text-xs"
            disabled={busy}
            onClick={() => {
              if (!window.confirm(`Khởi tạo Git (git init) trong "${activeRepo?.name}"?`)) return;
              void runGitOp(async () => {
                await markdownApi.gitInit(activeRepo!.id);
              }, "Đã khởi tạo Git repository");
            }}
          >
            Khởi tạo Git (git init)
          </Button>
        </div>
      ) : (
        <div className="flex-1 space-y-2 overflow-y-auto p-2">
          {/* Thanh nhánh + ahead/behind */}
          {info && (
            <div className="flex items-center justify-between rounded bg-muted/40 px-2 py-1">
              <button
                type="button"
                onClick={() => void openBranchPicker()}
                className="flex items-center gap-1 font-mono text-xs font-medium hover:text-primary"
                title="Chuyển nhánh hoặc tạo nhánh mới"
              >
                <GitBranch className="h-3.5 w-3.5 text-primary" />
                <span>{info.branch ?? "HEAD"}</span>
                {info.detached && (
                  <span className="rounded bg-amber-500/20 px-1 text-[9px] text-amber-600">
                    detached
                  </span>
                )}
              </button>
              <span className="font-mono text-[11px] text-muted-foreground">
                ↑{info.ahead} ↓{info.behind}
              </span>
            </div>
          )}

          {/* Bộ chọn nhánh */}
          {branchPickerOpen && activeRepo && (
            <div className="space-y-1.5 rounded border bg-background p-2">
              <form
                className="flex gap-1"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!newBranchName.trim()) return;
                  const name = newBranchName.trim();
                  setNewBranchName("");
                  setBranchPickerOpen(false);
                  void runGitOp(
                    async () => {
                      await markdownApi.gitCreateBranch(activeRepo.id, name, true);
                    },
                    `Đã tạo và chuyển sang nhánh ${name}`,
                  );
                }}
              >
                <input
                  value={newBranchName}
                  onChange={(e) => setNewBranchName(e.target.value)}
                  placeholder="Tên nhánh mới…"
                  className="h-6 flex-1 rounded border bg-background px-1.5 text-[11px]"
                />
                <Button type="submit" size="sm" className="h-6 px-2 text-[11px]">
                  + Tạo
                </Button>
              </form>
              <div className="max-h-36 space-y-0.5 overflow-y-auto">
                {branches.map((b) => (
                  <button
                    key={b.name}
                    type="button"
                    disabled={b.isCurrent || busy}
                    onClick={() => {
                      setBranchPickerOpen(false);
                      void runGitOp(
                        async () => {
                          await markdownApi.gitCheckout(activeRepo.id, b.name);
                        },
                        `Đã chuyển sang nhánh ${b.name}`,
                      );
                    }}
                    className={`flex w-full items-center justify-between rounded px-1.5 py-1 text-left font-mono text-[11px] ${
                      b.isCurrent ? "bg-secondary font-semibold" : "hover:bg-muted"
                    }`}
                  >
                    <span className="truncate">{b.name}</span>
                    {b.isCurrent && <Check className="h-3 w-3 text-primary" />}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Banner đang merge/rebase */}
          {info?.inMergeOrRebase && activeRepo && (
            <div className="flex items-center justify-between rounded border border-amber-500/40 bg-amber-500/10 p-2 text-[11px] text-amber-700 dark:text-amber-300">
              <span>Đang giữa quá trình Merge/Rebase</span>
              <Button
                size="sm"
                variant="outline"
                className="h-6 px-2 text-[10px]"
                onClick={() =>
                  void runGitOp(
                    async () => {
                      await markdownApi.gitAbortOperation(activeRepo.id);
                    },
                    "Đã huỷ Merge/Rebase",
                  )
                }
              >
                Huỷ (Abort)
              </Button>
            </div>
          )}

          {/* Form cấu hình Remote hoặc user.name/email */}
          {configModal && activeRepo && (
            <div className="space-y-2 rounded border bg-background p-2">
              {configModal.kind === "remote" ? (
                <form
                  className="space-y-1.5"
                  onSubmit={(e) => {
                    e.preventDefault();
                    const url = configModal.url;
                    setConfigModal(null);
                    void runGitOp(
                      async () => {
                        await markdownApi.gitRemoteSet(activeRepo.id, url);
                      },
                      "Đã cập nhật remote origin",
                    );
                  }}
                >
                  <div className="font-medium">Remote origin URL</div>
                  <input
                    value={configModal.url}
                    onChange={(e) => setConfigModal({ ...configModal, url: e.target.value })}
                    placeholder="https://github.com/user/repo.git"
                    className="h-7 w-full rounded border bg-background px-2 font-mono text-[11px]"
                  />
                  <div className="flex justify-end gap-1">
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="h-6 text-[11px]"
                      onClick={() => setConfigModal(null)}
                    >
                      Huỷ
                    </Button>
                    <Button type="submit" size="sm" className="h-6 text-[11px]">
                      Lưu
                    </Button>
                  </div>
                </form>
              ) : (
                <form
                  className="space-y-1.5"
                  onSubmit={(e) => {
                    e.preventDefault();
                    const { name, email, global } = configModal;
                    setConfigModal(null);
                    void runGitOp(
                      async () => {
                        await markdownApi.gitConfigUserSet(activeRepo.id, name, email, global);
                      },
                      "Đã lưu cấu hình Git user",
                    );
                  }}
                >
                  <div className="font-medium">Cấu hình tác giả Git</div>
                  <input
                    required
                    value={configModal.name}
                    onChange={(e) => setConfigModal({ ...configModal, name: e.target.value })}
                    placeholder="Tên tác giả (user.name)"
                    className="h-7 w-full rounded border bg-background px-2 text-[11px]"
                  />
                  <input
                    required
                    type="email"
                    value={configModal.email}
                    onChange={(e) => setConfigModal({ ...configModal, email: e.target.value })}
                    placeholder="Email (user.email)"
                    className="h-7 w-full rounded border bg-background px-2 text-[11px]"
                  />
                  <label className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                    <input
                      type="checkbox"
                      checked={configModal.global}
                      onChange={(e) => setConfigModal({ ...configModal, global: e.target.checked })}
                    />
                    Lưu toàn cục (--global)
                  </label>
                  <div className="flex justify-end gap-1">
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="h-6 text-[11px]"
                      onClick={() => setConfigModal(null)}
                    >
                      Huỷ
                    </Button>
                    <Button type="submit" size="sm" className="h-6 text-[11px]">
                      Lưu
                    </Button>
                  </div>
                </form>
              )}
            </div>
          )}

          {/* Danh sách Stash */}
          {stashPanelOpen && activeRepo && (
            <div className="space-y-1 rounded border bg-background p-2">
              <div className="flex items-center justify-between font-medium">
                <span className="inline-flex items-center gap-1">
                  <Archive className="h-3 w-3" /> Stash ({stashes.length})
                </span>
                <button
                  type="button"
                  className="text-[10px] text-muted-foreground hover:underline"
                  onClick={() => setStashPanelOpen(false)}
                >
                  Đóng
                </button>
              </div>
              {stashes.length === 0 ? (
                <p className="text-[11px] italic text-muted-foreground">Không có stash nào.</p>
              ) : (
                stashes.map((st) => (
                  <div
                    key={st.reference}
                    className="flex items-center justify-between gap-1 rounded px-1 py-0.5 hover:bg-muted"
                  >
                    <span className="truncate font-mono text-[10px]" title={st.message}>
                      {st.message}
                    </span>
                    <div className="flex shrink-0 gap-1">
                      <button
                        type="button"
                        className="text-[10px] text-primary hover:underline"
                        onClick={() =>
                          void runGitOp(async () => {
                            await markdownApi.gitStashPop(activeRepo.id, st.index);
                            setStashes(await markdownApi.gitStashList(activeRepo.id));
                          }, "Đã áp dụng Stash")
                        }
                      >
                        Pop
                      </button>
                      <button
                        type="button"
                        className="text-[10px] text-destructive hover:underline"
                        onClick={() => {
                          if (!window.confirm(`Xoá ${st.reference}?`)) return;
                          void runGitOp(async () => {
                            await markdownApi.gitStashDrop(activeRepo.id, st.index);
                            setStashes(await markdownApi.gitStashList(activeRepo.id));
                          }, "Đã xoá Stash");
                        }}
                      >
                        Xoá
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          )}

          {/* Thông báo / lỗi */}
          {toast && (
            <div className="rounded bg-emerald-500/15 px-2 py-1 text-[11px] text-emerald-700 dark:text-emerald-300">
              {toast}
            </div>
          )}
          {gitError && (
            <div className="space-y-1 rounded border border-destructive/40 bg-destructive/10 p-2 text-[11px] text-destructive">
              <p className="break-words">{gitError}</p>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  className="underline"
                  onClick={() => void navigator.clipboard.writeText(gitError)}
                >
                  Sao chép chi tiết
                </button>
                <button type="button" className="underline" onClick={() => setGitError(null)}>
                  Đóng
                </button>
              </div>
            </div>
          )}

          {/* Ô nhập Commit message + nút Commit / Commit & Push / Amend / Hoàn tác */}
          <div className="space-y-1.5">
            <div className="relative">
              <textarea
                rows={3}
                value={commitMsg}
                onChange={(e) => setCommitMsg(e.target.value)}
                onKeyDown={(e) => {
                  if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
                    e.preventDefault();
                    void handleCommit();
                  } else if (e.key === "ArrowUp" && !commitMsg && recentMsgs.length > 0) {
                    e.preventDefault();
                    setCommitMsg(recentMsgs[0]);
                  }
                }}
                placeholder="Nhập commit message… (Ctrl+Enter để commit)"
                className="w-full resize-none rounded border bg-background p-2 text-xs focus:outline-none focus:ring-1 focus:ring-primary"
              />
              <span
                className={`pointer-events-none absolute bottom-1.5 right-2 font-mono text-[10px] ${
                  firstLineLen > 72 ? "text-amber-500" : "text-muted-foreground"
                }`}
              >
                {firstLineLen}/72
              </span>
            </div>

            <div className="relative flex gap-1">
              <Button
                size="sm"
                className="h-7 flex-1 gap-1 text-xs"
                disabled={busy || !commitMsg.trim()}
                onClick={() => void handleCommit()}
              >
                <Check className="h-3.5 w-3.5" />
                Commit
              </Button>
              <Button
                size="sm"
                variant="secondary"
                className="h-7 px-2"
                disabled={busy}
                onClick={() => setCommitMenuOpen((v) => !v)}
              >
                <ChevronDown className="h-3.5 w-3.5" />
              </Button>

              {commitMenuOpen && activeRepo && (
                <div className="absolute right-0 top-8 z-50 w-44 rounded-md border bg-popover p-1 text-xs shadow-lg">
                  <button
                    type="button"
                    disabled={!commitMsg.trim()}
                    className="flex w-full items-center rounded px-2 py-1.5 text-left hover:bg-muted disabled:opacity-40"
                    onClick={() => {
                      setCommitMenuOpen(false);
                      void handleCommit({ pushAfter: true });
                    }}
                  >
                    Commit &amp; Push
                  </button>
                  <button
                    type="button"
                    disabled={!commitMsg.trim()}
                    className="flex w-full items-center rounded px-2 py-1.5 text-left hover:bg-muted disabled:opacity-40"
                    onClick={() => {
                      setCommitMenuOpen(false);
                      void handleCommit({ amend: true });
                    }}
                  >
                    Amend commit gần nhất
                  </button>
                  <button
                    type="button"
                    className="flex w-full items-center gap-1.5 rounded px-2 py-1.5 text-left text-amber-600 hover:bg-muted dark:text-amber-400"
                    onClick={() => {
                      setCommitMenuOpen(false);
                      if (!window.confirm("Hoàn tác commit gần nhất (soft reset, giữ nguyên file ở Staged)?")) {
                        return;
                      }
                      void runGitOp(
                        async () => {
                          await markdownApi.gitUndoLastCommit(activeRepo.id);
                        },
                        "Đã hoàn tác commit gần nhất",
                      );
                    }}
                  >
                    <Undo2 className="h-3 w-3" />
                    Hoàn tác commit
                  </button>
                </div>
              )}
            </div>
          </div>

          {/* Merge Conflicts */}
          {conflicts.length > 0 && activeRepo && (
            <div className="space-y-1 rounded border border-orange-500/40 bg-orange-500/5 p-1.5">
              <div className="flex items-center gap-1 text-[11px] font-semibold text-orange-600 dark:text-orange-400">
                <AlertTriangle className="h-3 w-3" />
                Merge Conflicts ({conflicts.length})
              </div>
              {conflicts.map((f) => (
                <div key={f.relPath} className="space-y-1 rounded bg-background/70 p-1.5">
                  <button
                    type="button"
                    onClick={() => void openRepoFile(activeRepo.id, f.relPath)}
                    className="block w-full truncate text-left font-mono text-[11px] hover:underline"
                  >
                    {f.relPath}
                  </button>
                  <div className="flex flex-wrap gap-1">
                    <button
                      type="button"
                      className="rounded border px-1.5 py-0.5 text-[10px] hover:bg-muted"
                      onClick={() =>
                        void runGitOp(
                          () => markdownApi.gitResolveConflict(activeRepo.id, f.relPath, "ours"),
                          "Đã giữ bản của tôi & Stage",
                        )
                      }
                    >
                      Giữ bản của tôi
                    </button>
                    <button
                      type="button"
                      className="rounded border px-1.5 py-0.5 text-[10px] hover:bg-muted"
                      onClick={() =>
                        void runGitOp(
                          () => markdownApi.gitResolveConflict(activeRepo.id, f.relPath, "theirs"),
                          "Đã giữ bản remote & Stage",
                        )
                      }
                    >
                      Giữ bản remote
                    </button>
                    <button
                      type="button"
                      className="rounded border px-1.5 py-0.5 text-[10px] hover:bg-muted"
                      onClick={() =>
                        void runGitOp(
                          () => markdownApi.gitResolveConflict(activeRepo.id, f.relPath, "both"),
                          "Đã giữ cả hai & Stage",
                        )
                      }
                    >
                      Giữ cả hai
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Staged Changes */}
          {activeRepo && (
            <div className="space-y-0.5">
              <div className="flex items-center justify-between px-1 py-0.5 text-[11px] font-semibold text-muted-foreground">
                <span>Staged Changes ({stagedFiles.length})</span>
                {stagedFiles.length > 0 && (
                  <button
                    type="button"
                    title="Unstage tất cả"
                    onClick={() =>
                      void runGitOp(() => markdownApi.gitUnstage(activeRepo.id, []))
                    }
                    className="rounded px-1 hover:bg-muted hover:text-foreground"
                  >
                    − tất cả
                  </button>
                )}
              </div>
              {stagedFiles.map((f) => (
                <div
                  key={`staged-${f.relPath}`}
                  className="group flex items-center gap-1.5 rounded px-1.5 py-1 hover:bg-muted"
                >
                  {renderStatusBadge(f, true)}
                  <button
                    type="button"
                    onClick={() => void openGitDiff(activeRepo.id, f.relPath, true)}
                    className="min-w-0 flex-1 truncate text-left font-mono text-[11px]"
                    title={f.relPath}
                  >
                    {f.relPath}
                  </button>
                  <button
                    type="button"
                    title="Unstage"
                    onClick={() =>
                      void runGitOp(() => markdownApi.gitUnstage(activeRepo.id, [f.relPath]))
                    }
                    className="hidden rounded p-0.5 hover:bg-background group-hover:inline-flex"
                  >
                    <Minus className="h-3 w-3" />
                  </button>
                </div>
              ))}
            </div>
          )}

          {/* Changes (Unstaged + Untracked) */}
          {activeRepo && (
            <div className="space-y-0.5">
              <div className="flex items-center justify-between px-1 py-0.5 text-[11px] font-semibold text-muted-foreground">
                <span>Changes ({unstagedFiles.length})</span>
                {unstagedFiles.length > 0 && (
                  <button
                    type="button"
                    title="Stage tất cả"
                    onClick={() => void runGitOp(() => markdownApi.gitStage(activeRepo.id, []))}
                    className="rounded px-1 hover:bg-muted hover:text-foreground"
                  >
                    + tất cả
                  </button>
                )}
              </div>
              {unstagedFiles.length === 0 && stagedFiles.length === 0 && conflicts.length === 0 && (
                <p className="px-1.5 py-2 text-[11px] italic text-muted-foreground">
                  Cây thư mục sạch — không có thay đổi nào.
                </p>
              )}
              {unstagedFiles.map((f) => (
                <div
                  key={`chg-${f.relPath}`}
                  className="group flex items-center gap-1.5 rounded px-1.5 py-1 hover:bg-muted"
                >
                  {renderStatusBadge(f, false)}
                  <button
                    type="button"
                    onClick={() => void openGitDiff(activeRepo.id, f.relPath, false)}
                    className="min-w-0 flex-1 truncate text-left font-mono text-[11px]"
                    title={f.relPath}
                  >
                    {f.relPath}
                  </button>
                  <div className="hidden items-center gap-0.5 group-hover:flex">
                    <button
                      type="button"
                      title="Huỷ thay đổi (Discard)"
                      onClick={() => {
                        if (
                          !window.confirm(
                            `Bỏ thay đổi của "${f.relPath}"? Hành động này không thể hoàn tác.`,
                          )
                        ) {
                          return;
                        }
                        void runGitOp(
                          () => markdownApi.gitDiscard(activeRepo.id, f.relPath, f.untracked),
                          `Đã bỏ thay đổi ${f.relPath}`,
                        );
                      }}
                      className="rounded p-0.5 text-destructive/80 hover:bg-background hover:text-destructive"
                    >
                      <RotateCcw className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      title="Stage"
                      onClick={() =>
                        void runGitOp(() => markdownApi.gitStage(activeRepo.id, [f.relPath]))
                      }
                      className="rounded p-0.5 hover:bg-background"
                    >
                      <Plus className="h-3 w-3" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Lịch sử 50 commit gần nhất */}
          {activeRepo && (
            <div className="border-t pt-1.5">
              <button
                type="button"
                onClick={() => void toggleHistory()}
                className="flex w-full items-center gap-1 px-1 py-0.5 text-[11px] font-semibold text-muted-foreground hover:text-foreground"
              >
                {historyOpen ? (
                  <ChevronDown className="h-3.5 w-3.5" />
                ) : (
                  <ChevronRight className="h-3.5 w-3.5" />
                )}
                <History className="h-3 w-3" />
                Lịch sử commit (50 gần nhất)
              </button>

              {historyOpen && (
                <div className="mt-1 space-y-1">
                  {commits.length === 0 ? (
                    <p className="px-2 py-1 text-[11px] italic text-muted-foreground">
                      Chưa có commit nào.
                    </p>
                  ) : (
                    commits.map((c) => {
                      const open = expandedCommit === c.hash;
                      return (
                        <div key={c.hash} className="rounded border bg-background/50 p-1.5">
                          <button
                            type="button"
                            onClick={() => setExpandedCommit(open ? null : c.hash)}
                            className="w-full text-left"
                          >
                            <div className="flex items-center justify-between gap-1">
                              <span className="font-mono text-[10px] text-primary">
                                {c.shortHash}
                              </span>
                              <span className="text-[10px] text-muted-foreground">
                                {c.relativeDate}
                              </span>
                            </div>
                            <p className="truncate text-[11px] font-medium">{c.subject}</p>
                            <p className="text-[10px] text-muted-foreground">{c.author}</p>
                          </button>

                          {open && c.files.length > 0 && (
                            <div className="mt-1.5 space-y-0.5 border-t pt-1">
                              {c.files.map((fp) => (
                                <button
                                  key={fp}
                                  type="button"
                                  onClick={() => void openCommitFileDiff(activeRepo.id, c.hash, fp)}
                                  className="block w-full truncate rounded px-1 py-0.5 text-left font-mono text-[10px] text-muted-foreground hover:bg-muted hover:text-foreground"
                                >
                                  {fp}
                                </button>
                              ))}
                            </div>
                          )}
                        </div>
                      );
                    })
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      )}
      <CreateRepoModal
        open={createRepoOpen}
        onClose={() => setCreateRepoOpen(false)}
        onCreate={async (parentPath, name, initGit) => {
          const created = await createNewRepo(parentPath, name, initGit);
          if (created) setSelectedRepoId(created.id);
        }}
      />
    </div>
  );
}
