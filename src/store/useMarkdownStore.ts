// Zustand store độc lập cho phân hệ Markdown (folders, docs, repos, multi-tab, git, settings, snippets).

import { create } from "zustand";
import { isTauriRuntime } from "@/lib/api";
import {
  markdownApi,
  type MdDocument,
  type MdFolder,
  type MdGitRepoInfo,
  type MdOpenTab,
  type MdRepo,
  type MdSnippet,
  type MdStorageMode,
  type MdUpsertSnippetInput,
  type MdViewMode,
} from "@/lib/markdownApi";

export type MdSidebarTab = "files" | "git" | "search";
export type MdStandaloneFilter = "all" | "recent" | "favorites" | "uncategorized" | "folder";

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

interface MarkdownStoreState {
  folders: MdFolder[];
  documents: MdDocument[];
  repos: MdRepo[];
  tabs: MdTabState[];
  activeTabId: string | null;
  sidebarTab: MdSidebarTab;
  standaloneFilter: MdStandaloneFilter;
  activeFolderId: string | null;
  importMode: MdStorageMode;
  sidebarOpen: boolean;
  outlineOpen: boolean;
  syncScroll: boolean;
  snippetModalOpen: boolean;
  settings: Record<string, string>;
  snippets: MdSnippet[];
  gitInfoByRepo: Record<string, MdGitRepoInfo>;
  loading: boolean;
  initialized: boolean;
  error: string | null;

  bootstrap: () => Promise<void>;
  setSidebarTab: (tab: MdSidebarTab) => void;
  setStandaloneFilter: (filter: MdStandaloneFilter, folderId?: string | null) => void;
  setImportMode: (mode: MdStorageMode) => void;
  toggleSidebar: () => void;
  toggleOutline: () => void;
  toggleSyncScroll: () => void;
  setSnippetModalOpen: (open: boolean) => void;

  createFolder: (name: string, parentId?: string | null) => Promise<MdFolder | null>;
  renameFolder: (id: string, name: string) => Promise<void>;
  moveFolder: (id: string, parentId: string | null) => Promise<void>;
  deleteFolder: (id: string) => Promise<void>;

  createStandaloneDoc: (title?: string, folderId?: string | null) => Promise<void>;
  importStandaloneDocs: (paths: string[], folderId?: string | null, mode?: MdStorageMode) => Promise<void>;
  renameStandaloneDoc: (id: string, title: string) => Promise<void>;
  moveStandaloneDoc: (id: string, folderId: string | null) => Promise<void>;
  toggleFavoriteDoc: (id: string) => Promise<void>;
  deleteStandaloneDoc: (id: string) => Promise<void>;
  relinkStandaloneDoc: (id: string, newPath: string) => Promise<void>;
  openStandaloneDoc: (docId: string) => Promise<void>;
  setActiveTab: (tabId: string | null) => void;
  closeTab: (tabId: string) => void;
  setTabViewMode: (tabId: string, viewMode: MdViewMode) => void;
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

export const useMarkdownStore = create<MarkdownStoreState>((set, get) => ({
  folders: [],
  documents: [],
  repos: [],
  tabs: [],
  activeTabId: null,
  sidebarTab: "files",
  standaloneFilter: "all",
  activeFolderId: null,
  importMode: "vault",
  sidebarOpen: true,
  outlineOpen: false,
  syncScroll: true,
  snippetModalOpen: false,
  settings: {},
  snippets: DEFAULT_BROWSER_SNIPPETS,
  gitInfoByRepo: {},
  loading: false,
  initialized: false,
  error: null,

  bootstrap: async () => {
    if (!isTauriRuntime()) {
      set({ initialized: true, loading: false });
      return;
    }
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
    }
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
  toggleSyncScroll: () => set((s) => ({ syncScroll: !s.syncScroll })),
  setSnippetModalOpen: (snippetModalOpen) => set({ snippetModalOpen }),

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
    set((s) => ({
      folders: s.folders.filter((f) => f.id !== id && f.parentId !== id),
      documents: s.documents.map((d) => (d.folderId === id ? { ...d, folderId: null } : d)),
      activeFolderId: s.activeFolderId === id ? null : s.activeFolderId,
      standaloneFilter: s.activeFolderId === id ? "all" : s.standaloneFilter,
    }));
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
    }));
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

  deleteStandaloneDoc: async (id) => {
    if (isTauriRuntime()) {
      try {
        await markdownApi.deleteDoc(id);
      } catch (err) {
        set({ error: String(err) });
        return;
      }
    }
    const tab = get().tabs.find((t) => t.sourceKind === "standalone" && t.docId === id);
    if (tab) {
      get().closeTab(tab.id);
    }
    set((s) => ({
      documents: s.documents.filter((d) => d.id !== id),
    }));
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
      }));
      return;
    }

    try {
      const doc = await markdownApi.createDoc(defaultTitle, folderId, starter);
      set((s) => ({ documents: [doc, ...s.documents] }));
      await get().openStandaloneDoc(doc.id);
    } catch (err) {
      set({ error: String(err) });
    }
  },

  openStandaloneDoc: async (docId) => {
    const existing = get().tabs.find(
      (t) => t.sourceKind === "standalone" && t.docId === docId,
    );
    if (existing) {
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
      cursorLine: 1,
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
    }));
    void get().persistOpenTabs();
  },

  setActiveTab: (activeTabId) => {
    set({ activeTabId });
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

  closeTab: (tabId) => {
    const state = get();
    const idx = state.tabs.findIndex((t) => t.id === tabId);
    if (idx === -1) return;
    const nextTabs = state.tabs.filter((t) => t.id !== tabId);
    let nextActive = state.activeTabId;
    if (state.activeTabId === tabId) {
      nextActive = nextTabs[Math.min(idx, nextTabs.length - 1)]?.id ?? null;
    }
    set({ tabs: nextTabs, activeTabId: nextActive });
    void get().persistOpenTabs();
  },

  setTabViewMode: (tabId, viewMode) => {
    set((s) => ({
      tabs: s.tabs.map((t) => (t.id === tabId ? { ...t, viewMode } : t)),
    }));
    void get().persistOpenTabs();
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
    try {
      const res = await markdownApi.writeFile({
        sourceKind: tab.sourceKind,
        docId: tab.docId,
        repoId: tab.repoId,
        relPath: tab.relPath,
        content: tab.content,
        expectedMtimeMs: force ? null : tab.mtimeMs || null,
      });
      set((s) => ({
        tabs: s.tabs.map((t) =>
          t.id === tabId
            ? { ...t, isDirty: false, hasConflict: false, mtimeMs: res.mtimeMs }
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
      void markdownApi.bumpSnippetUse(id).catch(() => {});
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
