// Wrapper Tauri IPC & kiểu dữ liệu TypeScript cho phân hệ Markdown độc lập.

import { invoke } from "@tauri-apps/api/core";

export type MdStorageMode = "vault" | "link";
export type MdSourceKind = "standalone" | "repo";
export type MdViewMode = "editor" | "split" | "preview";
export type MdSnippetKind = "text" | "command";

export interface MdFolder {
  id: string;
  name: string;
  parentId: string | null;
  sort: number;
  createdAt: number;
  updatedAt: number;
}

export interface MdDocument {
  id: string;
  folderId: string | null;
  title: string;
  storageMode: MdStorageMode;
  filePath: string;
  isFavorite: boolean;
  wordCount: number;
  createdAt: number;
  lastOpenedAt: number | null;
  updatedAt: number;
}

export interface MdRepo {
  id: string;
  name: string;
  rootPath: string;
  isGit: boolean;
  sort: number;
  expanded: boolean;
  showAllFiles: boolean;
  addedAt: number;
  lastOpenedAt: number | null;
  updatedAt: number;
}

export interface MdWorkspaceSnapshot {
  folders: MdFolder[];
  documents: MdDocument[];
  repos: MdRepo[];
}

export interface MdOpenTab {
  id: string;
  sourceKind: MdSourceKind;
  docId: string | null;
  repoId: string | null;
  relPath: string | null;
  viewMode: MdViewMode;
  cursorLine: number;
  cursorCol: number;
  scrollTop: number;
  sort: number;
  isActive: boolean;
  updatedAt: number;
}

export interface MdSetting {
  key: string;
  value: string;
  updatedAt: number;
}

export interface MdSnippet {
  id: string;
  keyword: string;
  kind: MdSnippetKind;
  body: string;
  allowInCode: boolean;
  isEnabled: boolean;
  isBuiltin: boolean;
  useCount: number;
  createdAt: number;
  updatedAt: number;
}

export interface MdGitFileStatus {
  relPath: string;
  indexStatus: string;
  worktreeStatus: string;
  isConflict: boolean;
}

export interface MdGitRepoInfo {
  gitAvailable: boolean;
  isRepo: boolean;
  branch: string | null;
  ahead: number;
  behind: number;
  detached: boolean;
  files: MdGitFileStatus[];
}

export const markdownApi = {
  listWorkspace: () => invoke<MdWorkspaceSnapshot>("md_list_workspace"),
  loadOpenTabs: () => invoke<MdOpenTab[]>("md_load_open_tabs"),
  saveOpenTabs: (tabs: MdOpenTab[]) => invoke<void>("md_save_open_tabs", { tabs }),
  getSettings: () => invoke<MdSetting[]>("md_get_settings"),
  setSetting: (key: string, value: string) =>
    invoke<MdSetting>("md_set_setting", { key, value }),
  listSnippets: () => invoke<MdSnippet[]>("md_list_snippets"),
};

