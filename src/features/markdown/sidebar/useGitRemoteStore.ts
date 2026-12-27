// Store độc lập cho trạng thái Git Remote của các dự án Markdown (không nhồi vào useMarkdownStore).

import { create } from "zustand";
import { isTauriRuntime } from "@/lib/api";
import { markdownApi, type MdGitRemoteItem } from "@/lib/markdownApi";
import { sanitizeRemoteError, sanitizeRemoteUrl } from "./gitRemoteValidation";

interface GitRemoteStoreState {
  remotesByRepo: Record<string, MdGitRemoteItem[]>;
  loadingByRepo: Record<string, boolean>;
  loadRemotes: (repoId: string) => Promise<MdGitRemoteItem[]>;
  addRemote: (repoId: string, name: string, url: string) => Promise<MdGitRemoteItem>;
}

export const useGitRemoteStore = create<GitRemoteStoreState>((set) => ({
  remotesByRepo: {},
  loadingByRepo: {},

  loadRemotes: async (repoId) => {
    if (!isTauriRuntime()) return [];
    set((s) => ({ loadingByRepo: { ...s.loadingByRepo, [repoId]: true } }));
    try {
      const list = await markdownApi.gitRemoteList(repoId);
      const sanitized = list.map((item) => ({
        ...item,
        fetchUrl: sanitizeRemoteUrl(item.fetchUrl),
        pushUrl: sanitizeRemoteUrl(item.pushUrl),
      }));
      set((s) => ({
        remotesByRepo: { ...s.remotesByRepo, [repoId]: sanitized },
        loadingByRepo: { ...s.loadingByRepo, [repoId]: false },
      }));
      return sanitized;
    } catch {
      set((s) => ({ loadingByRepo: { ...s.loadingByRepo, [repoId]: false } }));
      return [];
    }
  },

  addRemote: async (repoId, name, url) => {
    if (!isTauriRuntime()) {
      const cleanUrl = sanitizeRemoteUrl(url.trim());
      const fake: MdGitRemoteItem = {
        name: name.trim(),
        fetchUrl: cleanUrl,
        pushUrl: cleanUrl,
      };
      set((s) => ({
        remotesByRepo: {
          ...s.remotesByRepo,
          [repoId]: [...(s.remotesByRepo[repoId] ?? []), fake],
        },
      }));
      return fake;
    }
    try {
      const created = await markdownApi.gitRemoteAdd(repoId, name, url);
      const sanitized: MdGitRemoteItem = {
        ...created,
        fetchUrl: sanitizeRemoteUrl(created.fetchUrl),
        pushUrl: sanitizeRemoteUrl(created.pushUrl),
      };
      set((s) => ({
        remotesByRepo: {
          ...s.remotesByRepo,
          [repoId]: [...(s.remotesByRepo[repoId] ?? []), sanitized],
        },
      }));
      return sanitized;
    } catch (err) {
      throw new Error(sanitizeRemoteError(String(err)));
    }
  },
}));
