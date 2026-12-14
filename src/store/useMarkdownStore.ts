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
  type MdViewMode,
} from "@/lib/markdownApi";

export type MdSidebarTab = "files" | "git" | "search";

export interface MdTabState extends MdOpenTab {
  title: string;
  isDirty: boolean;
  autosave: boolean;
  content: string;
  isImage: boolean;
}

interface MarkdownStoreState {
  folders: MdFolder[];
  documents: MdDocument[];
  repos: MdRepo[];
  tabs: MdTabState[];
  activeTabId: string | null;
  sidebarTab: MdSidebarTab;
  sidebarOpen: boolean;
  outlineOpen: boolean;
  settings: Record<string, string>;
  snippets: MdSnippet[];
  gitInfoByRepo: Record<string, MdGitRepoInfo>;
  loading: boolean;
  initialized: boolean;
  error: string | null;

  bootstrap: () => Promise<void>;
  setSidebarTab: (tab: MdSidebarTab) => void;
  toggleSidebar: () => void;
  toggleOutline: () => void;
  setActiveTab: (tabId: string | null) => void;
  closeTab: (tabId: string) => void;
  setTabViewMode: (tabId: string, viewMode: MdViewMode) => void;
  persistOpenTabs: () => Promise<void>;
  setSetting: (key: string, value: string) => Promise<void>;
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
  sidebarOpen: true,
  outlineOpen: false,
  settings: {},
  snippets: [],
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

      const hydratedTabs: MdTabState[] = openTabs.map((tab) => ({
        ...tab,
        title: resolveTabTitle(tab, workspace.documents, workspace.repos),
        isDirty: false,
        autosave: tab.sourceKind === "standalone",
        content: "",
        isImage: Boolean(tab.relPath && IMAGE_EXT_RE.test(tab.relPath)),
      }));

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
    } catch (err) {
      set({ loading: false, initialized: true, error: String(err) });
    }
  },

  setSidebarTab: (sidebarTab) => set({ sidebarTab, sidebarOpen: true }),
  toggleSidebar: () => set((s) => ({ sidebarOpen: !s.sidebarOpen })),
  toggleOutline: () => set((s) => ({ outlineOpen: !s.outlineOpen })),

  setActiveTab: (activeTabId) => {
    set({ activeTabId });
    void get().persistOpenTabs();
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

  clearError: () => set({ error: null }),
}));

