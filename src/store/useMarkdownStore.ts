// Zustand store độc lập cho phân hệ Markdown (folders, docs, repos, multi-tab, git, settings, snippets).

import { create } from "zustand";
import { isTauriRuntime } from "@/lib/api";
import {
  markdownApi,
  type MdBrowserPreviewSession,
  type MdDocument,
  type MdFolder,
  type MdGitRepoInfo,
  type MdIndexedNote,
  type MdOpenTab,
  type MdRepo,
  type MdRepoEntry,
  type MdSnippet,
  type MdStorageMode,
  type MdUpsertSnippetInput,
  type MdViewMode,
} from "@/lib/markdownApi";
import { parseMarkdownKnowledge } from "@/features/markdown/knowledge/parser";
import { clearTabFoldedLines } from "@/features/markdown/editor/markdownFold";
import {
  clearTabSession,
  pruneTabSessions,
} from "@/features/markdown/editor/tabSessionCache";
import {
  MD_LIBRARY_LAYOUT_SETTING_KEY,
  parseLibraryLayout,
  writeCachedLibraryLayout,
} from "@/features/markdown/library/libraryLayout";
import {
  buildRenameLinkPlan,
  hasInvalidWikilinkTitleChars,
  rewriteWikilinksInMarkdown,
  type RenameLinkPlan,
} from "@/features/markdown/knowledge/renameLinks";
import type { RenameSyncSummary } from "@/features/markdown/components/WikilinkRenameModal";
import {
  buildKnowledgeMaps,
  normalizeWikilinkNeedle,
  noteKeyForTab,
  patchSingleNoteInMaps,
  type MdBacklinkHit,
} from "@/features/markdown/knowledge/wikilink";

export type MdSidebarTab = "files" | "git" | "search" | "tags";
export type MdRightPanelTab = "outline" | "links";
export type MdStandaloneFilter = "all" | "recent" | "favorites" | "uncategorized" | "folder";

// Hàng đợi debounce 250 ms cho sự kiện File Watcher để gom bão sự kiện khi `git checkout`
const watcherIndexPending = new Map<string, Set<string>>();
const watcherIndexTimers = new Map<string, ReturnType<typeof setTimeout>>();

function buildVirtualDocRelPath(
  title: string,
  folderId: string | null,
  folders: MdFolder[],
): string {
  if (!folderId) return `${title}.md`;
  const byId = new Map(folders.map((f) => [f.id, f]));
  const parts: string[] = [];
  let cur: string | null = folderId;
  let guard = 0;
  while (cur && guard < 64) {
    guard++;
    const f = byId.get(cur);
    if (!f) break;
    parts.push(f.name);
    cur = f.parentId;
  }
  parts.reverse();
  return parts.length > 0 ? `${parts.join("/")}/${title}.md` : `${title}.md`;
}

export interface MdTabState extends MdOpenTab {
  title: string;
  isDirty: boolean;
  autosave: boolean;
  content: string;
  mtimeMs: number;
  hasConflict: boolean;
  isImage: boolean;
  loaded: boolean;
}

const DEFAULT_BROWSER_SNIPPETS: MdSnippet[] = [
  {
    id: "builtin-date",
    keyword: "date",
    kind: "text",
    body: "{date}",
    allowInCode: false,
    isEnabled: true,
    isBuiltin: true,
    useCount: 0,
    createdAt: 0,
    updatedAt: 0,
  },
  {
    id: "builtin-time",
    keyword: "time",
    kind: "text",
    body: "{time}",
    allowInCode: false,
    isEnabled: true,
    isBuiltin: true,
    useCount: 0,
    createdAt: 0,
    updatedAt: 0,
  },
  {
    id: "builtin-todo",
    keyword: "todo",
    kind: "text",
    body: "- [ ] {cursor}",
    allowInCode: false,
    isEnabled: true,
    isBuiltin: true,
    useCount: 0,
    createdAt: 0,
    updatedAt: 0,
  },
  {
    id: "builtin-math",
    keyword: "math",
    kind: "command",
    body: "open_math_editor",
    allowInCode: false,
    isEnabled: true,
    isBuiltin: true,
    useCount: 0,
    createdAt: 0,
    updatedAt: 0,
  },
  {
    id: "builtin-table",
    keyword: "table",
    kind: "command",
    body: "open_table_picker",
    allowInCode: false,
    isEnabled: true,
    isBuiltin: true,
    useCount: 0,
    createdAt: 0,
    updatedAt: 0,
  },
];

export interface MdActiveDiff {
  repoId: string;
  relPath: string;
  staged: boolean;
  original: string;
  modified: string;
  isBinary: boolean;
  title?: string;
}

interface MarkdownStoreState {
  folders: MdFolder[];
  documents: MdDocument[];
  repos: MdRepo[];
  repoTreeCache: Record<string, MdRepoEntry[]>;
  pendingJumpLine: number | null;
  tabs: MdTabState[];
  activeTabId: string | null;
  sidebarTab: MdSidebarTab;
  standaloneFilter: MdStandaloneFilter;
  activeFolderId: string | null;
  importMode: MdStorageMode;
  sidebarOpen: boolean;
  outlineOpen: boolean;
  rightPanelTab: MdRightPanelTab;
  syncScroll: boolean;
  snippetModalOpen: boolean;
  knowledgeNotesByKey: Record<string, MdIndexedNote>;
  knowledgeKeysByNeedle: Record<string, string[]>;
  backlinksByTarget: Record<string, MdBacklinkHit[]>;
  knowledgeLoaded: boolean;
  pendingRenamePlan: RenameLinkPlan | null;
  settings: Record<string, string>;
  snippets: MdSnippet[];
  gitInfoByRepo: Record<string, MdGitRepoInfo>;
  browserPreviewByTab: Record<string, MdBrowserPreviewSession>;
  activeDiff: MdActiveDiff | null;
  loading: boolean;
  initialized: boolean;
  error: string | null;

  bootstrap: () => Promise<void>;
  setSidebarTab: (tab: MdSidebarTab) => void;
  setStandaloneFilter: (filter: MdStandaloneFilter, folderId?: string | null) => void;
  setImportMode: (mode: MdStorageMode) => void;
  toggleSidebar: () => void;
  toggleOutline: () => void;
  setRightPanelTab: (tab: MdRightPanelTab) => void;
  toggleSyncScroll: () => void;
  setSnippetModalOpen: (open: boolean) => void;
  refreshKnowledgeIndex: (opts?: {
    full?: boolean;
    changedRepoId?: string | null;
    changedRelPaths?: string[] | null;
    changedDocId?: string | null;
  }) => Promise<void>;
  patchTabKnowledgeInRam: (tabId: string, content: string) => void;
  dismissPendingRenamePlan: () => void;
  applyPendingRenamePlan: (plan: RenameLinkPlan) => Promise<RenameSyncSummary>;

  createFolder: (name: string, parentId?: string | null) => Promise<MdFolder | null>;
  renameFolder: (id: string, name: string) => Promise<void>;
  moveFolder: (id: string, parentId: string | null) => Promise<void>;
  deleteFolder: (id: string) => Promise<void>;

  createStandaloneDoc: (title?: string, folderId?: string | null) => Promise<void>;
  importStandaloneDocs: (paths: string[], folderId?: string | null, mode?: MdStorageMode) => Promise<void>;
  renameStandaloneDoc: (id: string, title: string) => Promise<void>;
  moveStandaloneDoc: (id: string, folderId: string | null) => Promise<void>;
  toggleFavoriteDoc: (id: string) => Promise<void>;
  deleteStandaloneDoc: (id: string, deleteFile?: boolean) => Promise<void>;
  relinkStandaloneDoc: (id: string, newPath: string) => Promise<void>;
  openStandaloneDoc: (docId: string, jumpLine?: number | null) => Promise<void>;

  addRepo: (rootPath: string) => Promise<MdRepo | null>;
  createNewRepo: (parentPath: string, name: string, initGit: boolean) => Promise<MdRepo | null>;
  removeRepo: (id: string) => Promise<void>;
  toggleRepoShowAll: (id: string) => Promise<void>;
  toggleRepoExpanded: (id: string) => Promise<void>;
  loadRepoDir: (repoId: string, relDir: string) => Promise<MdRepoEntry[]>;
  createRepoFile: (repoId: string, relPath: string) => Promise<void>;
  createRepoDir: (repoId: string, relPath: string) => Promise<void>;
  renameRepoEntry: (repoId: string, oldRelPath: string, newRelPath: string) => Promise<void>;
  deleteRepoEntry: (repoId: string, relPath: string) => Promise<void>;
  openRepoFile: (repoId: string, relPath: string, jumpLine?: number | null) => Promise<void>;
  consumePendingJumpLine: () => number | null;
  reloadTabFromDisk: (tabId: string) => Promise<void>;
  dismissTabConflict: (tabId: string) => void;
  handleRepoFsChange: (repoId: string, relPaths: string[]) => Promise<void>;
  refreshGitInfo: (repoId: string) => Promise<void>;
  openGitDiff: (repoId: string, relPath: string, staged?: boolean) => Promise<void>;
  openCommitFileDiff: (repoId: string, commitHash: string, relPath: string) => Promise<void>;
  closeGitDiff: () => void;
  setBrowserPreviewSession: (tabId: string, session: MdBrowserPreviewSession | null) => void;
  stopBrowserPreview: (tabId: string) => Promise<void>;
  setActiveTab: (tabId: string | null) => void;
  closeTab: (tabId: string, force?: boolean) => void;
  closeOtherTabs: (tabId: string) => void;
  closeTabsToRight: (tabId: string) => void;
  setTabViewMode: (tabId: string, viewMode: MdViewMode) => void;
  markTabDirty: (tabId: string) => void;
  updateTabContent: (tabId: string, content: string) => void;
  updateTabCursor: (tabId: string, line: number, col: number) => void;
  saveTab: (tabId: string, force?: boolean) => Promise<boolean>;
  toggleTabAutosave: (tabId: string) => Promise<void>;
  persistOpenTabs: () => Promise<void>;

  setSetting: (key: string, value: string) => Promise<void>;
  upsertSnippet: (input: MdUpsertSnippetInput) => Promise<MdSnippet | null>;
  deleteSnippet: (id: string) => Promise<void>;
  toggleSnippet: (id: string, isEnabled: boolean) => Promise<void>;
  bumpSnippetUse: (id: string) => void;
  importSnippets: (json: string) => Promise<number>;
  exportSnippets: () => Promise<string>;
  clearError: () => void;
}

const IMAGE_EXT_RE = /\.(png|jpe?g|gif|webp|avif|bmp|svg)$/i;

function resolveTabTitle(
  tab: MdOpenTab,
  documents: MdDocument[],
  repos: MdRepo[],
): string {
  if (tab.sourceKind === "standalone" && tab.docId) {
    return documents.find((d) => d.id === tab.docId)?.title ?? "Tài liệu chưa đặt tên";
  }
  if (tab.sourceKind === "repo" && tab.relPath) {
    const fileName = tab.relPath.split("/").pop() ?? tab.relPath;
    const repo = repos.find((r) => r.id === tab.repoId);
    return repo ? `${fileName} · ${repo.name}` : fileName;
  }
  return "Untitled.md";
}

function toPersistedTabs(tabs: MdTabState[], activeTabId: string | null): MdOpenTab[] {
  return tabs.map((t, index) => ({
    id: t.id,
    sourceKind: t.sourceKind,
    docId: t.docId,
    repoId: t.repoId,
    relPath: t.relPath,
    viewMode: t.viewMode,
    cursorLine: t.cursorLine,
    cursorCol: t.cursorCol,
    scrollTop: t.scrollTop,
    sort: index,
    isActive: t.id === activeTabId,
    updatedAt: t.updatedAt,
  }));
}

let mdBootstrapInFlight: Promise<void> | null = null;

export const useMarkdownStore = create<MarkdownStoreState>((set, get) => ({
  folders: [],
  documents: [],
  repos: [],
  repoTreeCache: {},
  pendingJumpLine: null,
  tabs: [],
  activeTabId: null,
  sidebarTab: "files",
  standaloneFilter: "all",
  activeFolderId: null,
  importMode: "vault",
  sidebarOpen: false,
  outlineOpen: false,
  rightPanelTab: "outline",
  syncScroll: true,
  snippetModalOpen: false,
  knowledgeNotesByKey: {},
  knowledgeKeysByNeedle: {},
  backlinksByTarget: {},
  knowledgeLoaded: false,
  pendingRenamePlan: null,
  settings: {},
  snippets: DEFAULT_BROWSER_SNIPPETS,
  gitInfoByRepo: {},
  browserPreviewByTab: {},
  activeDiff: null,
  loading: false,
  initialized: false,
  error: null,

  bootstrap: async () => {
    if (mdBootstrapInFlight) return mdBootstrapInFlight;
    if (!isTauriRuntime()) {
      set({ initialized: true, loading: false });
      return;
    }
    mdBootstrapInFlight = (async () => {
      set({ loading: true, error: null });
      try {
      const [workspace, openTabs, settingRows, snippets] = await Promise.all([
        markdownApi.listWorkspace(),
        markdownApi.loadOpenTabs(),
        markdownApi.getSettings(),
        markdownApi.listSnippets(),
      ]);

      const settings: Record<string, string> = {};
      for (const row of settingRows) {
        settings[row.key] = row.value;
      }

      const hydratedTabs: MdTabState[] = await Promise.all(
        openTabs.map(async (tab) => {
          const isImage = Boolean(tab.relPath && IMAGE_EXT_RE.test(tab.relPath));
          let autosave = tab.sourceKind === "standalone";
          if (tab.sourceKind === "repo" && tab.repoId && tab.relPath) {
            try {
              const pref = await markdownApi.getFilePref(tab.repoId, tab.relPath);
              autosave = pref.autosave;
            } catch {
              autosave = false;
            }
          }
          return {
            ...tab,
            title: resolveTabTitle(tab, workspace.documents, workspace.repos),
            isDirty: false,
            autosave,
            content: "",
            mtimeMs: 0,
            hasConflict: false,
            isImage,
            loaded: isImage,
          };
        }),
      );

      const active =
        hydratedTabs.find((t) => t.isActive)?.id ?? hydratedTabs[0]?.id ?? null;

      pruneTabSessions(hydratedTabs.map((t) => t.id));
      const persistedLayout = parseLibraryLayout(settings[MD_LIBRARY_LAYOUT_SETTING_KEY]);
      if (persistedLayout) {
        writeCachedLibraryLayout(persistedLayout);
      }

      set({
        folders: workspace.folders,
        documents: workspace.documents,
        repos: workspace.repos,
        tabs: hydratedTabs,
        activeTabId: active,
        settings,
        snippets,
        loading: false,
        initialized: true,
      });

      // Khởi động File Watcher cho các repo đã gắn, nạp sẵn cấp gốc mọi repo và trạng thái Git
      void markdownApi.startRepoWatchers().catch(() => { });
      for (const repo of workspace.repos) {
        void get().loadRepoDir(repo.id, "");
        void get().refreshGitInfo(repo.id);
      }
      // Quét nền Knowledge Index lần đầu (full snapshot có cache mtime phía Rust)
      void get().refreshKnowledgeIndex({ full: true });

      // Nạp nội dung tab đang active ngay sau khi khôi phục
      if (active) {
        const activeTab = hydratedTabs.find((t) => t.id === active);
        if (activeTab && !activeTab.loaded && !activeTab.isImage) {
          try {
            const file = await markdownApi.readFile({
              sourceKind: activeTab.sourceKind,
              docId: activeTab.docId,
              repoId: activeTab.repoId,
              relPath: activeTab.relPath,
            });
            set((s) => ({
              tabs: s.tabs.map((t) =>
                t.id === active
                  ? { ...t, content: file.content, mtimeMs: file.mtimeMs, loaded: true }
                  : t,
              ),
            }));
          } catch (err) {
            set({ error: String(err) });
          }
        }
      }
    } catch (err) {
      set({ loading: false, initialized: true, error: String(err) });
    } finally {
      mdBootstrapInFlight = null;
    }
    })();
    return mdBootstrapInFlight;
  },

  setSidebarTab: (sidebarTab) => set({ sidebarTab, sidebarOpen: true }),
  setStandaloneFilter: (standaloneFilter, folderId = null) =>
    set({
      standaloneFilter,
      activeFolderId: standaloneFilter === "folder" ? folderId : null,
    }),
  setImportMode: (importMode) => set({ importMode }),
  toggleSidebar: () => set((s) => ({ sidebarOpen: !s.sidebarOpen })),
  toggleOutline: () => set((s) => ({ outlineOpen: !s.outlineOpen })),
  setRightPanelTab: (rightPanelTab) => set({ rightPanelTab, outlineOpen: true }),
  toggleSyncScroll: () => set((s) => ({ syncScroll: !s.syncScroll })),
  setSnippetModalOpen: (snippetModalOpen) => set({ snippetModalOpen }),

  refreshKnowledgeIndex: async (opts) => {
    if (!isTauriRuntime()) {
      set({ knowledgeLoaded: true });
      return;
    }
    const full = opts?.full ?? false;
    try {
      const delta = await markdownApi.scanKnowledgeIndex({
        full,
        changedRepoId: opts?.changedRepoId ?? null,
        changedRelPaths: opts?.changedRelPaths ?? null,
        changedDocId: opts?.changedDocId ?? null,
      });

      set((s) => {
        // Chống race condition: không ghi đè các note thuộc tab đang dirty (bản trên RAM mới hơn bản đĩa)
        const dirtyKeys = new Set<string>();
        for (const t of s.tabs) {
          if (t.isDirty && !t.isImage) {
            const k = noteKeyForTab(t);
            if (k) dirtyKeys.add(k);
          }
        }

        if (delta.isFull) {
          const nextNotesByKey: Record<string, MdIndexedNote> = {};
          for (const note of delta.notes) {
            if (dirtyKeys.has(note.key) && s.knowledgeNotesByKey[note.key]) {
              nextNotesByKey[note.key] = s.knowledgeNotesByKey[note.key];
            } else {
              nextNotesByKey[note.key] = note;
            }
          }
          // Giữ lại các tab dirty mới tạo chưa có trên đĩa nếu có
          for (const dk of dirtyKeys) {
            if (!nextNotesByKey[dk] && s.knowledgeNotesByKey[dk]) {
              nextNotesByKey[dk] = s.knowledgeNotesByKey[dk];
            }
          }
          const maps = buildKnowledgeMaps(nextNotesByKey);
          return {
            knowledgeNotesByKey: nextNotesByKey,
            knowledgeKeysByNeedle: maps.keysByNeedle,
            backlinksByTarget: maps.backlinksByTarget,
            knowledgeLoaded: true,
          };
        }

        // Incremental delta: chỉ vá cục bộ những note thay đổi / bị xoá
        let notesByKey = s.knowledgeNotesByKey;
        let keysByNeedle = s.knowledgeKeysByNeedle;
        let backlinksByTarget = s.backlinksByTarget;

        for (const rk of delta.removedKeys) {
          if (dirtyKeys.has(rk)) continue;
          const patched = patchSingleNoteInMaps(
            notesByKey,
            keysByNeedle,
            backlinksByTarget,
            null,
            rk,
          );
          notesByKey = patched.notesByKey;
          keysByNeedle = patched.keysByNeedle;
          backlinksByTarget = patched.backlinksByTarget;
        }

        for (const note of delta.notes) {
          if (dirtyKeys.has(note.key)) continue;
          const patched = patchSingleNoteInMaps(
            notesByKey,
            keysByNeedle,
            backlinksByTarget,
            note,
          );
          notesByKey = patched.notesByKey;
          keysByNeedle = patched.keysByNeedle;
          backlinksByTarget = patched.backlinksByTarget;
        }

        return {
          knowledgeNotesByKey: notesByKey,
          knowledgeKeysByNeedle: keysByNeedle,
          backlinksByTarget,
          knowledgeLoaded: true,
        };
      });
    } catch {
      // Không chặn luồng chính nếu quét nền gặp lỗi tạm thời
    }
  },

  patchTabKnowledgeInRam: (tabId, content) => {
    const s = get();
    const tab = s.tabs.find((t) => t.id === tabId);
    if (!tab || tab.isImage) return;
    const key = noteKeyForTab(tab);
    if (!key) return;

    const parsed = parseMarkdownKnowledge(content);
    const existing = s.knowledgeNotesByKey[key];
    let title = existing?.title ?? tab.title;
    let sourceLabel = existing?.sourceLabel ?? "Vault";
    let relPath = existing?.relPath ?? tab.relPath;

    if (!existing) {
      if (tab.sourceKind === "standalone" && tab.docId) {
        const doc = s.documents.find((d) => d.id === tab.docId);
        title = doc?.title ?? tab.title;
        sourceLabel = doc?.storageMode === "link" ? "Link" : "Vault";
        relPath = buildVirtualDocRelPath(title, doc?.folderId ?? null, s.folders);
      } else if (tab.sourceKind === "repo" && tab.repoId && tab.relPath) {
        const repo = s.repos.find((r) => r.id === tab.repoId);
        sourceLabel = repo?.name ?? "Repo";
        const fileName = tab.relPath.split("/").pop() ?? tab.relPath;
        title = fileName.replace(/\.(md|mdx)$/i, "");
        relPath = tab.relPath;
      }
    }

    const nextNote: MdIndexedNote = {
      key,
      sourceKind: tab.sourceKind,
      sourceLabel,
      docId: tab.docId,
      repoId: tab.repoId,
      relPath,
      title,
      stem: normalizeWikilinkNeedle(title),
      mtimeMs: tab.mtimeMs || Date.now(),
      headings: parsed.headings,
      links: parsed.links,
      tags: parsed.tags,
    };

    const patched = patchSingleNoteInMaps(
      s.knowledgeNotesByKey,
      s.knowledgeKeysByNeedle,
      s.backlinksByTarget,
      nextNote,
    );
    set({
      knowledgeNotesByKey: patched.notesByKey,
      knowledgeKeysByNeedle: patched.keysByNeedle,
      backlinksByTarget: patched.backlinksByTarget,
    });
  },

  dismissPendingRenamePlan: () => set({ pendingRenamePlan: null }),

  applyPendingRenamePlan: async (plan) => {
    let updatedFiles = 0;
    let updatedLinks = 0;
    const failures: RenameSyncSummary["failures"] = [];

    for (const { sourceNote } of plan.affectedSources) {
      const openTab = get().tabs.find(
        (t) =>
          t.loaded &&
          !t.isImage &&
          ((sourceNote.sourceKind === "standalone" &&
            t.sourceKind === "standalone" &&
            t.docId === sourceNote.docId) ||
            (sourceNote.sourceKind === "repo" &&
              t.sourceKind === "repo" &&
              t.repoId === sourceNote.repoId &&
              t.relPath === sourceNote.relPath)),
      );

      if (openTab) {
        const res = rewriteWikilinksInMarkdown(openTab.content, sourceNote, plan);
        if (res.replacedCount === 0) continue;
        const wasDirty = openTab.isDirty;
        get().updateTabContent(openTab.id, res.content);
        get().patchTabKnowledgeInRam(openTab.id, res.content);
        if (!wasDirty) {
          const ok = await get().saveTab(openTab.id);
          if (!ok) {
            failures.push({
              title: sourceNote.title,
              relPath: sourceNote.relPath,
              reason: "Không thể lưu tab do xung đột mtime ngoài đĩa (đã giữ bản sửa trên RAM).",
            });
            continue;
          }
        }
        updatedFiles++;
        updatedLinks += res.replacedCount;
        continue;
      }

      if (!isTauriRuntime()) continue;
      try {
        const file = await markdownApi.readFile({
          sourceKind: sourceNote.sourceKind,
          docId: sourceNote.docId,
          repoId: sourceNote.repoId,
          relPath: sourceNote.relPath,
        });
        const res = rewriteWikilinksInMarkdown(file.content, sourceNote, plan);
        if (res.replacedCount === 0) continue;

        await markdownApi.writeFile({
          sourceKind: sourceNote.sourceKind,
          docId: sourceNote.docId,
          repoId: sourceNote.repoId,
          relPath: sourceNote.relPath,
          content: res.content,
          expectedMtimeMs: file.mtimeMs,
        });
        updatedFiles++;
        updatedLinks += res.replacedCount;

        if (sourceNote.sourceKind === "standalone" && sourceNote.docId) {
          void get().refreshKnowledgeIndex({ full: false, changedDocId: sourceNote.docId });
        } else if (sourceNote.sourceKind === "repo" && sourceNote.repoId && sourceNote.relPath) {
          void get().refreshKnowledgeIndex({
            full: false,
            changedRepoId: sourceNote.repoId,
            changedRelPaths: [sourceNote.relPath],
          });
        }
      } catch (err) {
        const msg = String(err);
        failures.push({
          title: sourceNote.title,
          relPath: sourceNote.relPath,
          reason: msg.includes("CONFLICT:")
            ? "File đã thay đổi ngoài đĩa trong lúc cập nhật (lệch mtime) — đã bỏ qua."
            : msg,
        });
      }
    }

    if (failures.length === 0) {
      set({ pendingRenamePlan: null });
    }
    return { updatedFiles, updatedLinks, failures };
  },

  createFolder: async (name, parentId = null) => {
    const trimmed = name.trim();
    if (!trimmed) return null;
    if (!isTauriRuntime()) {
      const now = Date.now();
      const folder: MdFolder = {
        id: crypto.randomUUID(),
        name: trimmed,
        parentId,
        sort: 0,
        createdAt: now,
        updatedAt: now,
      };
      set((s) => ({ folders: [...s.folders, folder] }));
      return folder;
    }
    try {
      const created = await markdownApi.createFolder(trimmed, parentId);
      set((s) => ({ folders: [...s.folders, created] }));
      return created;
    } catch (err) {
      set({ error: String(err) });
      return null;
    }
  },

  renameFolder: async (id, name) => {
    const trimmed = name.trim();
    if (!trimmed) return;
    if (isTauriRuntime()) {
      try {
        await markdownApi.renameFolder(id, trimmed);
      } catch (err) {
        set({ error: String(err) });
        return;
      }
    }
    set((s) => ({
      folders: s.folders.map((f) =>
        f.id === id ? { ...f, name: trimmed, updatedAt: Date.now() } : f,
      ),
    }));
  },

  moveFolder: async (id, parentId) => {
    if (id === parentId) return;
    if (isTauriRuntime()) {
      try {
        await markdownApi.moveFolder(id, parentId);
      } catch (err) {
        set({ error: String(err) });
        return;
      }
    }
    set((s) => ({
      folders: s.folders.map((f) =>
        f.id === id ? { ...f, parentId, updatedAt: Date.now() } : f,
      ),
    }));
  },

  deleteFolder: async (id) => {
    if (isTauriRuntime()) {
      try {
        await markdownApi.deleteFolder(id);
      } catch (err) {
        set({ error: String(err) });
        return;
      }
    }
    set((s) => {
      const removedIds = new Set<string>([id]);
      let grew = true;
      while (grew) {
        grew = false;
        for (const f of s.folders) {
          if (f.parentId && removedIds.has(f.parentId) && !removedIds.has(f.id)) {
            removedIds.add(f.id);
            grew = true;
          }
        }
      }
      const activeRemoved = Boolean(s.activeFolderId && removedIds.has(s.activeFolderId));
      return {
        folders: s.folders.filter((f) => !removedIds.has(f.id)),
        documents: s.documents.map((d) =>
          d.folderId && removedIds.has(d.folderId) ? { ...d, folderId: null } : d,
        ),
        activeFolderId: activeRemoved ? null : s.activeFolderId,
        standaloneFilter: activeRemoved ? "all" : s.standaloneFilter,
      };
    });
  },

  importStandaloneDocs: async (paths, folderId, mode) => {
    if (paths.length === 0 || !isTauriRuntime()) return;
    const targetFolder = folderId !== undefined ? folderId : get().activeFolderId;
    const storageMode = mode ?? get().importMode;
    try {
      const imported = await markdownApi.importDocs(paths, targetFolder, storageMode);
      set((s) => ({ documents: [...imported, ...s.documents] }));
      if (imported.length === 1) {
        await get().openStandaloneDoc(imported[0].id);
      }
    } catch (err) {
      set({ error: String(err) });
    }
  },

  renameStandaloneDoc: async (id, title) => {
    const trimmed = title.trim();
    if (!trimmed) return;
    if (hasInvalidWikilinkTitleChars(trimmed)) {
      set({
        error: "Tên tài liệu không được chứa các ký tự |, #, [, ] vì sẽ làm hỏng cú pháp wikilink.",
      });
      return;
    }

    // Chụp snapshot TRƯỚC khi rename để tránh race với watcher/index
    const preState = get();
    const oldNote = preState.knowledgeNotesByKey[`standalone:${id}`] ?? null;
    const oldDoc = preState.documents.find((d) => d.id === id) ?? null;
    const newVirtualRel = buildVirtualDocRelPath(
      trimmed,
      oldDoc?.folderId ?? null,
      preState.folders,
    );
    const renamePlan =
      oldNote && oldNote.title !== trimmed
        ? buildRenameLinkPlan({
            oldNote,
            newTitle: trimmed,
            newRelPath: newVirtualRel,
            preNotesByKey: preState.knowledgeNotesByKey,
            preKeysByNeedle: preState.knowledgeKeysByNeedle,
            preBacklinksByTarget: preState.backlinksByTarget,
          })
        : null;

    if (isTauriRuntime()) {
      try {
        await markdownApi.renameDoc(id, trimmed);
      } catch (err) {
        set({ error: String(err) });
        return;
      }
    }
    set((s) => ({
      documents: s.documents.map((d) =>
        d.id === id ? { ...d, title: trimmed, updatedAt: Date.now() } : d,
      ),
      tabs: s.tabs.map((t) =>
        t.sourceKind === "standalone" && t.docId === id ? { ...t, title: trimmed } : t,
      ),
      ...(renamePlan ? { pendingRenamePlan: renamePlan } : {}),
    }));
    void get().refreshKnowledgeIndex({ full: false, changedDocId: id });
  },

  moveStandaloneDoc: async (id, folderId) => {
    if (isTauriRuntime()) {
      try {
        await markdownApi.moveDoc(id, folderId);
      } catch (err) {
        set({ error: String(err) });
        return;
      }
    }
    set((s) => ({
      documents: s.documents.map((d) =>
        d.id === id ? { ...d, folderId, updatedAt: Date.now() } : d,
      ),
    }));
    void get().refreshKnowledgeIndex({ full: false, changedDocId: id });
  },

  toggleFavoriteDoc: async (id) => {
    const doc = get().documents.find((d) => d.id === id);
    if (!doc) return;
    const next = !doc.isFavorite;
    if (isTauriRuntime()) {
      try {
        await markdownApi.toggleFavorite(id, next);
      } catch (err) {
        set({ error: String(err) });
        return;
      }
    }
    set((s) => ({
      documents: s.documents.map((d) => (d.id === id ? { ...d, isFavorite: next } : d)),
    }));
  },

  deleteStandaloneDoc: async (id, deleteFile = false) => {
    if (isTauriRuntime()) {
      try {
        await markdownApi.deleteDoc(id, deleteFile);
      } catch (err) {
        set({ error: String(err) });
        return;
      }
    }
    const tab = get().tabs.find((t) => t.sourceKind === "standalone" && t.docId === id);
    if (tab) {
      get().closeTab(tab.id, true);
    }
    set((s) => ({
      documents: s.documents.filter((d) => d.id !== id),
    }));
    void get().refreshKnowledgeIndex({ full: false, changedDocId: id });
  },

  relinkStandaloneDoc: async (id, newPath) => {
    if (!isTauriRuntime()) return;
    try {
      const updated = await markdownApi.relinkDoc(id, newPath);
      set((s) => ({
        documents: s.documents.map((d) => (d.id === id ? updated : d)),
      }));
    } catch (err) {
      set({ error: String(err) });
    }
  },

  addRepo: async (rootPath) => {
    if (!isTauriRuntime()) return null;
    try {
      const repo = await markdownApi.addRepo(rootPath);
      set((s) => ({
        repos: s.repos.some((r) => r.id === repo.id) ? s.repos : [...s.repos, repo],
      }));
      await get().loadRepoDir(repo.id, "");
      await get().refreshGitInfo(repo.id);
      void get().refreshKnowledgeIndex({ full: false, changedRepoId: repo.id, changedRelPaths: [] });
      return repo;
    } catch (err) {
      set({ error: String(err) });
      return null;
    }
  },

  createNewRepo: async (parentPath, name, initGit) => {
    if (!isTauriRuntime()) return null;
    try {
      const repo = await markdownApi.createNewRepo(parentPath, name, initGit);
      set((s) => ({
        repos: s.repos.some((r) => r.id === repo.id) ? s.repos : [...s.repos, repo],
      }));
      await get().loadRepoDir(repo.id, "");
      await get().refreshGitInfo(repo.id);
      void get().refreshKnowledgeIndex({ full: false, changedRepoId: repo.id, changedRelPaths: [] });
      return repo;
    } catch (err) {
      set({ error: String(err) });
      return null;
    }
  },

  removeRepo: async (id) => {
    if (isTauriRuntime()) {
      try {
        await markdownApi.removeRepo(id);
      } catch (err) {
        set({ error: String(err) });
        return;
      }
    }
    const removedRepoTabs = get().tabs.filter((t) => t.repoId === id);
    for (const t of removedRepoTabs) {
      clearTabFoldedLines(t.id);
      clearTabSession(t.id);
    }
    set((s) => {
      const nextTabs = s.tabs.filter((t) => t.repoId !== id);
      const nextActive = nextTabs.some((t) => t.id === s.activeTabId)
        ? s.activeTabId
        : (nextTabs[0]?.id ?? null);
      const nextCache: Record<string, MdRepoEntry[]> = {};
      for (const [k, v] of Object.entries(s.repoTreeCache)) {
        if (!k.startsWith(`${id}:`)) nextCache[k] = v;
      }
      return {
        repos: s.repos.filter((r) => r.id !== id),
        repoTreeCache: nextCache,
        tabs: nextTabs,
        activeTabId: nextActive,
      };
    });
    void get().persistOpenTabs();
    void get().refreshKnowledgeIndex({ full: false, changedRepoId: id, changedRelPaths: [] });
  },

  toggleRepoShowAll: async (id) => {
    const repo = get().repos.find((r) => r.id === id);
    if (!repo) return;
    const next = !repo.showAllFiles;
    set((s) => ({
      repos: s.repos.map((r) => (r.id === id ? { ...r, showAllFiles: next } : r)),
    }));
    if (isTauriRuntime()) {
      try {
        await markdownApi.setRepoShowAll(id, next);
      } catch (err) {
        set({ error: String(err) });
      }
    }
    // Nạp lại tất cả thư mục đang cached của repo này
    const cachedKeys = Object.keys(get().repoTreeCache).filter((k) => k.startsWith(`${id}:`));
    if (cachedKeys.length === 0) {
      await get().loadRepoDir(id, "");
    } else {
      await Promise.all(
        cachedKeys.map((k) => get().loadRepoDir(id, k.slice(id.length + 1))),
      );
    }
  },

  toggleRepoExpanded: async (id) => {
    const repo = get().repos.find((r) => r.id === id);
    if (!repo) return;
    const next = !repo.expanded;
    set((s) => ({
      repos: s.repos.map((r) => (r.id === id ? { ...r, expanded: next } : r)),
    }));
    if (isTauriRuntime()) {
      void markdownApi.setRepoExpanded(id, next).catch(() => { });
    }
    if (next && !get().repoTreeCache[`${id}:`]) {
      await get().loadRepoDir(id, "");
    }
  },

  loadRepoDir: async (repoId, relDir) => {
    if (!isTauriRuntime()) return [];
    const repo = get().repos.find((r) => r.id === repoId);
    const showAll = repo?.showAllFiles ?? false;
    try {
      const entries = await markdownApi.listRepoTree(repoId, relDir, showAll);
      set((s) => ({
        repoTreeCache: { ...s.repoTreeCache, [`${repoId}:${relDir}`]: entries },
      }));
      return entries;
    } catch (err) {
      set({ error: String(err) });
      return [];
    }
  },

  createRepoFile: async (repoId, relPath) => {
    if (!isTauriRuntime()) return;
    try {
      const createdRel = await markdownApi.repoCreateFile(repoId, relPath, "");
      const parentDir = createdRel.includes("/")
        ? createdRel.slice(0, createdRel.lastIndexOf("/"))
        : "";
      await get().loadRepoDir(repoId, parentDir);
      await get().openRepoFile(repoId, createdRel);
      void get().refreshKnowledgeIndex({
        full: false,
        changedRepoId: repoId,
        changedRelPaths: [createdRel],
      });
    } catch (err) {
      set({ error: String(err) });
    }
  },

  createRepoDir: async (repoId, relPath) => {
    if (!isTauriRuntime()) return;
    try {
      const createdRel = await markdownApi.repoCreateDir(repoId, relPath);
      const parentDir = createdRel.includes("/")
        ? createdRel.slice(0, createdRel.lastIndexOf("/"))
        : "";
      await get().loadRepoDir(repoId, parentDir);
    } catch (err) {
      set({ error: String(err) });
    }
  },

  renameRepoEntry: async (repoId, oldRelPath, newRelPath) => {
    if (!isTauriRuntime()) return;
    // Chụp snapshot TRƯỚC khi rename/move để không bị watcher xoá key cũ trước khi tính backlinks
    const preState = get();
    const normOld = oldRelPath.replace(/\\/g, "/").replace(/^\/+/, "");
    const oldNote = preState.knowledgeNotesByKey[`repo:${repoId}:${normOld}`] ?? null;

    try {
      const finalRel = await markdownApi.repoRenameEntry(repoId, oldRelPath, newRelPath);
      const normFinal = finalRel.replace(/\\/g, "/").replace(/^\/+/, "");
      const newFileName = normFinal.split("/").pop() ?? normFinal;
      const newTitle = newFileName.replace(/\.(md|mdx)$/i, "");
      const renamePlan =
        oldNote && /\.(md|mdx)$/i.test(normFinal) && normOld !== normFinal
          ? buildRenameLinkPlan({
              oldNote,
              newTitle,
              newRelPath: normFinal,
              preNotesByKey: preState.knowledgeNotesByKey,
              preKeysByNeedle: preState.knowledgeKeysByNeedle,
              preBacklinksByTarget: preState.backlinksByTarget,
            })
          : null;

      const repo = get().repos.find((r) => r.id === repoId);
      const oldPrefix = `${oldRelPath}/`;
      const cachePrefix = `${repoId}:${oldRelPath}`;
      const cacheSubPrefix = `${repoId}:${oldRelPath}/`;
      set((s) => {
        const nextCache: Record<string, MdRepoEntry[]> = {};
        for (const [k, v] of Object.entries(s.repoTreeCache)) {
          if (k !== cachePrefix && !k.startsWith(cacheSubPrefix)) {
            nextCache[k] = v;
          }
        }
        return {
          repoTreeCache: nextCache,
          ...(renamePlan ? { pendingRenamePlan: renamePlan } : {}),
          tabs: s.tabs.map((t) => {
            if (t.sourceKind !== "repo" || t.repoId !== repoId || !t.relPath) return t;
            if (t.relPath === oldRelPath) {
              const fileName = finalRel.split("/").pop() ?? finalRel;
              return {
                ...t,
                relPath: finalRel,
                title: repo ? `${fileName} · ${repo.name}` : fileName,
              };
            }
            if (t.relPath.startsWith(oldPrefix)) {
              const updatedRel = `${finalRel}/${t.relPath.slice(oldPrefix.length)}`;
              const fileName = updatedRel.split("/").pop() ?? updatedRel;
              return {
                ...t,
                relPath: updatedRel,
                title: repo ? `${fileName} · ${repo.name}` : fileName,
              };
            }
            return t;
          }),
        };
      });
      const oldParent = oldRelPath.includes("/")
        ? oldRelPath.slice(0, oldRelPath.lastIndexOf("/"))
        : "";
      const newParent = finalRel.includes("/")
        ? finalRel.slice(0, finalRel.lastIndexOf("/"))
        : "";
      await get().loadRepoDir(repoId, oldParent);
      if (newParent !== oldParent) {
        await get().loadRepoDir(repoId, newParent);
      }
      void get().refreshKnowledgeIndex({
        full: false,
        changedRepoId: repoId,
        changedRelPaths: [normOld, normFinal],
      });
    } catch (err) {
      set({ error: String(err) });
    }
  },

  deleteRepoEntry: async (repoId, relPath) => {
    if (!isTauriRuntime()) return;
    try {
      await markdownApi.repoDeleteEntry(repoId, relPath);
      const subPrefix = `${relPath}/`;
      const affectedTabs = get().tabs.filter(
        (t) =>
          t.sourceKind === "repo" &&
          t.repoId === repoId &&
          t.relPath &&
          (t.relPath === relPath || t.relPath.startsWith(subPrefix)),
      );
      for (const tab of affectedTabs) {
        get().closeTab(tab.id, true);
      }
      const cachePrefix = `${repoId}:${relPath}`;
      const cacheSubPrefix = `${repoId}:${relPath}/`;
      set((s) => {
        const nextCache: Record<string, MdRepoEntry[]> = {};
        for (const [k, v] of Object.entries(s.repoTreeCache)) {
          if (k !== cachePrefix && !k.startsWith(cacheSubPrefix)) {
            nextCache[k] = v;
          }
        }
        return { repoTreeCache: nextCache };
      });
      const parentDir = relPath.includes("/") ? relPath.slice(0, relPath.lastIndexOf("/")) : "";
      await get().loadRepoDir(repoId, parentDir);
    } catch (err) {
      set({ error: String(err) });
    }
  },

  openRepoFile: async (repoId, relPath, jumpLine = null) => {
    const existing = get().tabs.find(
      (t) => t.sourceKind === "repo" && t.repoId === repoId && t.relPath === relPath,
    );
    if (existing) {
      if (jumpLine) set({ pendingJumpLine: jumpLine });
      get().setActiveTab(existing.id);
      return;
    }

    const repo = get().repos.find((r) => r.id === repoId);
    const fileName = relPath.split("/").pop() ?? relPath;
    const isImage = IMAGE_EXT_RE.test(relPath);

    let content = "";
    let mtimeMs = 0;
    let autosave = false;

    if (isTauriRuntime() && !isImage) {
      try {
        const [file, pref] = await Promise.all([
          markdownApi.readFile({ sourceKind: "repo", repoId, relPath }),
          markdownApi.getFilePref(repoId, relPath).catch(() => ({ autosave: false })),
        ]);
        content = file.content;
        mtimeMs = file.mtimeMs;
        autosave = pref.autosave;
      } catch (err) {
        set({ error: String(err) });
        return;
      }
    }

    const now = Date.now();
    const tabId = crypto.randomUUID();
    const newTab: MdTabState = {
      id: tabId,
      sourceKind: "repo",
      docId: null,
      repoId,
      relPath,
      viewMode: "split",
      cursorLine: jumpLine ?? 1,
      cursorCol: 1,
      scrollTop: 0,
      sort: get().tabs.length,
      isActive: true,
      updatedAt: now,
      title: repo ? `${fileName} · ${repo.name}` : fileName,
      isDirty: false,
      autosave,
      content,
      mtimeMs,
      hasConflict: false,
      isImage,
      loaded: true,
    };

    set((s) => ({
      tabs: [...s.tabs, newTab],
      activeTabId: tabId,
      activeDiff: null,
      pendingJumpLine: jumpLine,
    }));
    void get().persistOpenTabs();
  },

  consumePendingJumpLine: () => {
    const ln = get().pendingJumpLine;
    if (ln !== null) set({ pendingJumpLine: null });
    return ln;
  },

  reloadTabFromDisk: async (tabId) => {
    const tab = get().tabs.find((t) => t.id === tabId);
    if (!tab || tab.isImage || !isTauriRuntime()) return;
    try {
      const file = await markdownApi.readFile({
        sourceKind: tab.sourceKind,
        docId: tab.docId,
        repoId: tab.repoId,
        relPath: tab.relPath,
      });
      set((s) => ({
        tabs: s.tabs.map((t) =>
          t.id === tabId
            ? {
              ...t,
              content: file.content,
              mtimeMs: file.mtimeMs,
              isDirty: false,
              hasConflict: false,
              loaded: true,
            }
            : t,
        ),
      }));
    } catch (err) {
      set({ error: String(err) });
    }
  },

  dismissTabConflict: (tabId) => {
    set((s) => ({
      tabs: s.tabs.map((t) => (t.id === tabId ? { ...t, hasConflict: false } : t)),
    }));
  },

  handleRepoFsChange: async (repoId, relPaths) => {
    // 1. Làm mới các thư mục cha đang cached trong cây Repo
    const dirsToRefresh = new Set<string>();
    const cache = get().repoTreeCache;
    for (const rel of relPaths) {
      const parent = rel.includes("/") ? rel.slice(0, rel.lastIndexOf("/")) : "";
      if (`${repoId}:${parent}` in cache) {
        dirsToRefresh.add(parent);
      }
      if (`${repoId}:` in cache) {
        dirsToRefresh.add("");
      }
    }
    await Promise.all(Array.from(dirsToRefresh).map((d) => get().loadRepoDir(repoId, d)));

    // 2. Kiểm tra các tab đang mở thuộc repo này: nếu sạch -> tự nạp lại; nếu đang sửa -> báo xung đột
    const affectedTabs = get().tabs.filter(
      (t) =>
        t.sourceKind === "repo" &&
        t.repoId === repoId &&
        !t.isImage &&
        t.relPath &&
        relPaths.includes(t.relPath),
    );
    for (const tab of affectedTabs) {
      try {
        const disk = await markdownApi.readFile({
          sourceKind: "repo",
          repoId,
          relPath: tab.relPath,
        });
        if (disk.mtimeMs === tab.mtimeMs || disk.content === tab.content) {
          continue;
        }
        if (tab.isDirty) {
          set((s) => ({
            tabs: s.tabs.map((t) => (t.id === tab.id ? { ...t, hasConflict: true } : t)),
          }));
        } else {
          set((s) => ({
            tabs: s.tabs.map((t) =>
              t.id === tab.id
                ? { ...t, content: disk.content, mtimeMs: disk.mtimeMs, hasConflict: false }
                : t,
            ),
          }));
        }
      } catch {
        // File có thể đã bị xoá ngoài OS
      }
    }

    // 3. Làm mới trạng thái Git của repo
    void get().refreshGitInfo(repoId);

    // 4. Quét tăng dần Knowledge Index với debounce 250 ms (gom bão sự kiện từ git checkout)
    let pending = watcherIndexPending.get(repoId);
    if (!pending) {
      pending = new Set<string>();
      watcherIndexPending.set(repoId, pending);
    }
    for (const rel of relPaths) {
      pending.add(rel);
    }
    const prevTimer = watcherIndexTimers.get(repoId);
    if (prevTimer) clearTimeout(prevTimer);
    watcherIndexTimers.set(
      repoId,
      setTimeout(() => {
        watcherIndexTimers.delete(repoId);
        const batch = watcherIndexPending.get(repoId);
        watcherIndexPending.delete(repoId);
        if (!batch) return;
        const paths = Array.from(batch);
        // Nếu quá nhiều file thay đổi cùng lúc (ví dụ git checkout), gửi mảng rỗng để quét lại cả repo với mtime cache
        void get().refreshKnowledgeIndex({
          full: false,
          changedRepoId: repoId,
          changedRelPaths: paths.length > 60 ? [] : paths,
        });
      }, 250),
    );
  },

  refreshGitInfo: async (repoId) => {
    if (!isTauriRuntime()) return;
    try {
      const info = await markdownApi.gitInfo(repoId);
      set((s) => ({
        gitInfoByRepo: { ...s.gitInfoByRepo, [repoId]: info },
        repos: s.repos.map((r) =>
          r.id === repoId ? { ...r, isGit: info.isRepo } : r,
        ),
      }));
    } catch {
      // ignore transient git errors
    }
  },

  openGitDiff: async (repoId, relPath, staged = false) => {
    if (!isTauriRuntime()) return;
    try {
      const payload = await markdownApi.gitDiff(repoId, relPath, staged);
      set({
        activeDiff: {
          repoId,
          relPath,
          staged,
          original: payload.original,
          modified: payload.modified,
          isBinary: payload.isBinary,
        },
      });
    } catch (err) {
      set({ error: String(err) });
    }
  },

  openCommitFileDiff: async (repoId, commitHash, relPath) => {
    if (!isTauriRuntime()) return;
    try {
      const [parentContent, commitContent] = await Promise.all([
        markdownApi.gitShowFileAt(repoId, `${commitHash}~1`, relPath).catch(() => ""),
        markdownApi.gitShowFileAt(repoId, commitHash, relPath).catch(() => ""),
      ]);
      set({
        activeDiff: {
          repoId,
          relPath,
          staged: true,
          original: parentContent,
          modified: commitContent,
          isBinary: false,
          title: `${relPath} (${commitHash.slice(0, 7)})`,
        },
      });
    } catch (err) {
      set({ error: String(err) });
    }
  },

  closeGitDiff: () => set({ activeDiff: null }),

  setBrowserPreviewSession: (tabId, session) => {
    set((s) => {
      const next = { ...s.browserPreviewByTab };
      if (session) next[tabId] = session;
      else delete next[tabId];
      return { browserPreviewByTab: next };
    });
  },

  stopBrowserPreview: async (tabId) => {
    if (isTauriRuntime()) {
      try {
        await markdownApi.browserPreviewStop(tabId);
      } catch {
        // ignore
      }
    }
    get().setBrowserPreviewSession(tabId, null);
  },

  createStandaloneDoc: async (title, folderId = null) => {
    const defaultTitle =
      title?.trim() || `Ghi chú ${new Date().toLocaleDateString("vi-VN")}`;
    const starter = `# ${defaultTitle}\n\n`;

    if (!isTauriRuntime()) {
      const id = crypto.randomUUID();
      const now = Date.now();
      const doc: MdDocument = {
        id,
        folderId,
        title: defaultTitle,
        storageMode: "vault",
        filePath: `md_vault/${id}.md`,
        fileExists: true,
        isFavorite: false,
        wordCount: 2,
        createdAt: now,
        lastOpenedAt: now,
        updatedAt: now,
      };
      const tabId = crypto.randomUUID();
      const newTab: MdTabState = {
        id: tabId,
        sourceKind: "standalone",
        docId: id,
        repoId: null,
        relPath: null,
        viewMode: "split",
        cursorLine: 3,
        cursorCol: 1,
        scrollTop: 0,
        sort: get().tabs.length,
        isActive: true,
        updatedAt: now,
        title: defaultTitle,
        isDirty: false,
        autosave: true,
        content: starter,
        mtimeMs: now,
        hasConflict: false,
        isImage: false,
        loaded: true,
      };
      set((s) => ({
        documents: [doc, ...s.documents],
        tabs: [...s.tabs, newTab],
        activeTabId: tabId,
        activeDiff: null,
      }));
      return;
    }

    try {
      const doc = await markdownApi.createDoc(defaultTitle, folderId, starter);
      set((s) => ({ documents: [doc, ...s.documents] }));
      await get().openStandaloneDoc(doc.id);
      void get().refreshKnowledgeIndex({ full: false, changedDocId: doc.id });
    } catch (err) {
      set({ error: String(err) });
    }
  },

  openStandaloneDoc: async (docId, jumpLine = null) => {
    const existing = get().tabs.find(
      (t) => t.sourceKind === "standalone" && t.docId === docId,
    );
    if (existing) {
      if (jumpLine) set({ pendingJumpLine: jumpLine });
      get().setActiveTab(existing.id);
      return;
    }

    const doc = get().documents.find((d) => d.id === docId);
    if (!doc) return;

    let content = `# ${doc.title}\n\n`;
    let mtimeMs = doc.updatedAt;
    if (isTauriRuntime()) {
      try {
        const res = await markdownApi.readFile({
          sourceKind: "standalone",
          docId,
        });
        content = res.content;
        mtimeMs = res.mtimeMs;
      } catch (err) {
        set({ error: String(err) });
        return;
      }
    }

    const now = Date.now();
    const tabId = crypto.randomUUID();
    const newTab: MdTabState = {
      id: tabId,
      sourceKind: "standalone",
      docId,
      repoId: null,
      relPath: null,
      viewMode: "split",
      cursorLine: jumpLine ?? 1,
      cursorCol: 1,
      scrollTop: 0,
      sort: get().tabs.length,
      isActive: true,
      updatedAt: now,
      title: doc.title,
      isDirty: false,
      autosave: true,
      content,
      mtimeMs,
      hasConflict: false,
      isImage: false,
      loaded: true,
    };

    set((s) => ({
      tabs: [...s.tabs, newTab],
      activeTabId: tabId,
      activeDiff: null,
      pendingJumpLine: jumpLine,
    }));
    void get().persistOpenTabs();
  },

  setActiveTab: (activeTabId) => {
    set({ activeTabId, activeDiff: null });
    void get().persistOpenTabs();
    if (!activeTabId || !isTauriRuntime()) return;
    const tab = get().tabs.find((t) => t.id === activeTabId);
    if (tab && !tab.loaded && !tab.isImage) {
      void markdownApi
        .readFile({
          sourceKind: tab.sourceKind,
          docId: tab.docId,
          repoId: tab.repoId,
          relPath: tab.relPath,
        })
        .then((file) => {
          set((s) => ({
            tabs: s.tabs.map((t) =>
              t.id === activeTabId
                ? { ...t, content: file.content, mtimeMs: file.mtimeMs, loaded: true }
                : t,
            ),
          }));
        })
        .catch((err) => set({ error: String(err) }));
    }
  },

  closeTab: (tabId, force = false) => {
    const state = get();
    const idx = state.tabs.findIndex((t) => t.id === tabId);
    if (idx === -1) return;
    const target = state.tabs[idx];
    if (!force && target.isDirty) {
      const ok = window.confirm(
        `Tab "${target.title}" có thay đổi chưa lưu. Đóng mà không lưu?`,
      );
      if (!ok) return;
    }
    clearTabFoldedLines(tabId);
    clearTabSession(tabId);
    const nextTabs = state.tabs.filter((t) => t.id !== tabId);
    if (state.browserPreviewByTab[tabId]) {
      void get().stopBrowserPreview(tabId);
    }
    let nextActive = state.activeTabId;
    if (state.activeTabId === tabId) {
      nextActive = nextTabs[Math.min(idx, nextTabs.length - 1)]?.id ?? null;
    }
    set({ tabs: nextTabs, activeTabId: nextActive });
    void get().persistOpenTabs();
  },

  closeOtherTabs: (tabId) => {
    const state = get();
    const keep = state.tabs.find((t) => t.id === tabId);
    if (!keep) return;
    const toClose = state.tabs.filter((t) => t.id !== tabId);
    const dirtyCount = toClose.filter((t) => t.isDirty).length;
    if (
      dirtyCount > 0 &&
      typeof window !== "undefined" &&
      !window.confirm(
        `Có ${dirtyCount} tab chưa lưu thay đổi. Đóng các tab khác và bỏ các thay đổi chưa lưu?`,
      )
    ) {
      return;
    }
    for (const t of toClose) {
      clearTabFoldedLines(t.id);
      clearTabSession(t.id);
      if (state.browserPreviewByTab[t.id]) {
        void get().stopBrowserPreview(t.id);
      }
    }
    set({ tabs: [keep], activeTabId: keep.id });
    void get().persistOpenTabs();
  },

  closeTabsToRight: (tabId) => {
    const state = get();
    const idx = state.tabs.findIndex((t) => t.id === tabId);
    if (idx === -1) return;
    const removed = state.tabs.slice(idx + 1);
    const dirtyCount = removed.filter((t) => t.isDirty).length;
    if (
      dirtyCount > 0 &&
      typeof window !== "undefined" &&
      !window.confirm(
        `Có ${dirtyCount} tab bên phải chưa lưu thay đổi. Đóng và bỏ các thay đổi chưa lưu?`,
      )
    ) {
      return;
    }
    for (const t of removed) {
      clearTabFoldedLines(t.id);
      clearTabSession(t.id);
      if (state.browserPreviewByTab[t.id]) {
        void get().stopBrowserPreview(t.id);
      }
    }
    const nextTabs = state.tabs.slice(0, idx + 1);
    const nextActive = nextTabs.some((t) => t.id === state.activeTabId)
      ? state.activeTabId
      : tabId;
    set({ tabs: nextTabs, activeTabId: nextActive });
    void get().persistOpenTabs();
  },

  setTabViewMode: (tabId, viewMode) => {
    set((s) => ({
      tabs: s.tabs.map((t) => (t.id === tabId ? { ...t, viewMode } : t)),
    }));
    void get().persistOpenTabs();
  },

  markTabDirty: (tabId) => {
    const target = get().tabs.find((t) => t.id === tabId);
    if (!target || target.isDirty) return;
    set((s) => ({
      tabs: s.tabs.map((t) => (t.id === tabId ? { ...t, isDirty: true } : t)),
    }));
  },

  updateTabContent: (tabId, content) => {
    set((s) => ({
      tabs: s.tabs.map((t) =>
        t.id === tabId ? { ...t, content, isDirty: true, updatedAt: Date.now() } : t,
      ),
    }));
  },

  updateTabCursor: (tabId, line, col) => {
    set((s) => ({
      tabs: s.tabs.map((t) =>
        t.id === tabId ? { ...t, cursorLine: line, cursorCol: col } : t,
      ),
    }));
  },

  saveTab: async (tabId, force = false) => {
    const tab = get().tabs.find((t) => t.id === tabId);
    if (!tab || tab.isImage) return false;
    if (!isTauriRuntime()) {
      set((s) => ({
        tabs: s.tabs.map((t) =>
          t.id === tabId ? { ...t, isDirty: false, hasConflict: false } : t,
        ),
      }));
      return true;
    }
    const savedContent = tab.content;
    try {
      const res = await markdownApi.writeFile({
        sourceKind: tab.sourceKind,
        docId: tab.docId,
        repoId: tab.repoId,
        relPath: tab.relPath,
        content: savedContent,
        expectedMtimeMs: force ? null : tab.mtimeMs || null,
      });
      set((s) => ({
        tabs: s.tabs.map((t) =>
          t.id === tabId
            ? {
                ...t,
                isDirty: t.content !== savedContent,
                hasConflict: false,
                mtimeMs: res.mtimeMs,
              }
            : t,
        ),
        documents:
          tab.sourceKind === "standalone" && tab.docId
            ? s.documents.map((d) =>
              d.id === tab.docId
                ? { ...d, wordCount: res.wordCount, updatedAt: Date.now() }
                : d,
            )
            : s.documents,
      }));
      if (tab.sourceKind === "repo" && tab.repoId) {
        void get().refreshGitInfo(tab.repoId);
        if (tab.relPath) {
          void get().refreshKnowledgeIndex({
            full: false,
            changedRepoId: tab.repoId,
            changedRelPaths: [tab.relPath],
          });
        }
      } else if (tab.sourceKind === "standalone" && tab.docId) {
        void get().refreshKnowledgeIndex({
          full: false,
          changedDocId: tab.docId,
        });
      }
      return true;
    } catch (err) {
      const msg = String(err);
      if (msg.includes("CONFLICT:")) {
        set((s) => ({
          tabs: s.tabs.map((t) => (t.id === tabId ? { ...t, hasConflict: true } : t)),
          error: "File đã bị thay đổi từ bên ngoài. Hãy lưu đè hoặc tải lại.",
        }));
      } else {
        set({ error: msg });
      }
      return false;
    }
  },

  toggleTabAutosave: async (tabId) => {
    const tab = get().tabs.find((t) => t.id === tabId);
    if (!tab) return;
    const next = !tab.autosave;
    set((s) => ({
      tabs: s.tabs.map((t) => (t.id === tabId ? { ...t, autosave: next } : t)),
    }));
    if (isTauriRuntime() && tab.sourceKind === "repo" && tab.repoId && tab.relPath) {
      try {
        await markdownApi.setFileAutosave(tab.repoId, tab.relPath, next);
      } catch (err) {
        set({ error: String(err) });
      }
    }
  },

  persistOpenTabs: async () => {
    if (!isTauriRuntime()) return;
    try {
      const { tabs, activeTabId } = get();
      await markdownApi.saveOpenTabs(toPersistedTabs(tabs, activeTabId));
    } catch (err) {
      set({ error: String(err) });
    }
  },

  setSetting: async (key, value) => {
    if (key === MD_LIBRARY_LAYOUT_SETTING_KEY) {
      const parsed = parseLibraryLayout(value);
      if (parsed) writeCachedLibraryLayout(parsed);
    }
    set((s) => ({ settings: { ...s.settings, [key]: value } }));
    if (!isTauriRuntime()) return;
    try {
      await markdownApi.setSetting(key, value);
    } catch (err) {
      set({ error: String(err) });
    }
  },

  upsertSnippet: async (input) => {
    if (!isTauriRuntime()) {
      const now = Date.now();
      const id = input.id || crypto.randomUUID();
      const snippet: MdSnippet = {
        id,
        keyword: input.keyword.trim().toLowerCase(),
        kind: input.kind,
        body: input.body,
        allowInCode: input.allowInCode,
        isEnabled: input.isEnabled,
        isBuiltin: false,
        useCount: 0,
        createdAt: now,
        updatedAt: now,
      };
      set((s) => {
        const exists = s.snippets.some((x) => x.id === id);
        return {
          snippets: exists
            ? s.snippets.map((x) => (x.id === id ? { ...x, ...snippet } : x))
            : [...s.snippets, snippet],
        };
      });
      return snippet;
    }
    try {
      const saved = await markdownApi.upsertSnippet(input);
      const snippets = await markdownApi.listSnippets();
      set({ snippets });
      return saved;
    } catch (err) {
      set({ error: String(err) });
      return null;
    }
  },

  deleteSnippet: async (id) => {
    if (!isTauriRuntime()) {
      set((s) => ({ snippets: s.snippets.filter((x) => x.id !== id || x.isBuiltin) }));
      return;
    }
    try {
      await markdownApi.deleteSnippet(id);
      set((s) => ({ snippets: s.snippets.filter((x) => x.id !== id) }));
    } catch (err) {
      set({ error: String(err) });
    }
  },

  toggleSnippet: async (id, isEnabled) => {
    set((s) => ({
      snippets: s.snippets.map((x) => (x.id === id ? { ...x, isEnabled } : x)),
    }));
    if (!isTauriRuntime()) return;
    try {
      await markdownApi.toggleSnippet(id, isEnabled);
    } catch (err) {
      set({ error: String(err) });
    }
  },

  bumpSnippetUse: (id) => {
    set((s) => ({
      snippets: s.snippets.map((x) =>
        x.id === id ? { ...x, useCount: x.useCount + 1 } : x,
      ),
    }));
    if (isTauriRuntime()) {
      void markdownApi.bumpSnippetUse(id).catch(() => { });
    }
  },

  importSnippets: async (json) => {
    if (!isTauriRuntime()) return 0;
    try {
      const count = await markdownApi.importSnippets(json);
      const snippets = await markdownApi.listSnippets();
      set({ snippets });
      return count;
    } catch (err) {
      set({ error: String(err) });
      return 0;
    }
  },

  exportSnippets: async () => {
    if (!isTauriRuntime()) {
      return JSON.stringify(get().snippets, null, 2);
    }
    return markdownApi.exportSnippets();
  },

  clearError: () => set({ error: null }),
}));
