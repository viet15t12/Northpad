// Store độc lập cho trạng thái Git Remote của các dự án Markdown (không nhồi vào useMarkdownStore).

import { create } from "zustand";
import { isTauriRuntime } from "@/lib/api";
import { markdownApi } from "@/lib/markdownApi";

interface GitRemoteStoreState {
  originUrlByRepo: Record<string, string>;
  loadingByRepo: Record<string, boolean>;
  loadOriginUrl: (repoId: string) => Promise<string>;
  saveOriginUrl: (repoId: string, url: string) => Promise<void>;
}

export const useGitRemoteStore = create<GitRemoteStoreState>((set) => ({
  originUrlByRepo: {},
  loadingByRepo: {},

  loadOriginUrl: async (repoId) => {
    if (!isTauriRuntime()) return "";
    set((s) => ({ loadingByRepo: { ...s.loadingByRepo, [repoId]: true } }));
    try {
      const url = (await markdownApi.gitRemoteGet(repoId)) ?? "";
      set((s) => ({
        originUrlByRepo: { ...s.originUrlByRepo, [repoId]: url },
        loadingByRepo: { ...s.loadingByRepo, [repoId]: false },
      }));
      return url;
    } catch {
      set((s) => ({ loadingByRepo: { ...s.loadingByRepo, [repoId]: false } }));
      return "";
    }
  },

  saveOriginUrl: async (repoId, url) => {
    if (!isTauriRuntime()) return;
    await markdownApi.gitRemoteSet(repoId, url);
    set((s) => ({
      originUrlByRepo: { ...s.originUrlByRepo, [repoId]: url },
    }));
  },
}));
