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

export interface MdUpsertSnippetInput {
  id?: string | null;
  keyword: string;
  kind: MdSnippetKind;
  body: string;
  allowInCode: boolean;
  isEnabled: boolean;
}

export interface MdFileContent {
  content: string;
  mtimeMs: number;
  sha256: string;
}

export interface MdWriteResult {
  mtimeMs: number;
  sha256: string;
  wordCount: number;
}

export interface MdFilePref {
  repoId: string;
  relPath: string;
  autosave: boolean;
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
  createDoc: (title: string, folderId: string | null = null, initialContent?: string) =>
    invoke<MdDocument>("md_create_doc", {
      title,
      folderId,
      initialContent: initialContent ?? null,
    }),
  readFile: (args: {
    sourceKind: MdSourceKind;
    docId?: string | null;
    repoId?: string | null;
    relPath?: string | null;
  }) =>
    invoke<MdFileContent>("md_read_file", {
      sourceKind: args.sourceKind,
      docId: args.docId ?? null,
      repoId: args.repoId ?? null,
      relPath: args.relPath ?? null,
    }),
  writeFile: (args: {
    sourceKind: MdSourceKind;
    docId?: string | null;
    repoId?: string | null;
    relPath?: string | null;
    content: string;
    expectedMtimeMs?: number | null;
  }) =>
    invoke<MdWriteResult>("md_write_file", {
      sourceKind: args.sourceKind,
      docId: args.docId ?? null,
      repoId: args.repoId ?? null,
      relPath: args.relPath ?? null,
      content: args.content,
      expectedMtimeMs: args.expectedMtimeMs ?? null,
    }),
  getFilePref: (repoId: string, relPath: string) =>
    invoke<MdFilePref>("md_get_file_pref", { repoId, relPath }),
  setFileAutosave: (repoId: string, relPath: string, autosave: boolean) =>
    invoke<MdFilePref>("md_set_file_autosave", { repoId, relPath, autosave }),
  loadOpenTabs: () => invoke<MdOpenTab[]>("md_load_open_tabs"),
  saveOpenTabs: (tabs: MdOpenTab[]) => invoke<void>("md_save_open_tabs", { tabs }),
  getSettings: () => invoke<MdSetting[]>("md_get_settings"),
  setSetting: (key: string, value: string) =>
    invoke<MdSetting>("md_set_setting", { key, value }),
  listSnippets: () => invoke<MdSnippet[]>("md_list_snippets"),
  upsertSnippet: (input: MdUpsertSnippetInput) =>
    invoke<MdSnippet>("md_upsert_snippet", { input }),
  deleteSnippet: (id: string) => invoke<void>("md_delete_snippet", { id }),
  toggleSnippet: (id: string, isEnabled: boolean) =>
    invoke<void>("md_toggle_snippet", { id, isEnabled }),
  bumpSnippetUse: (id: string) => invoke<void>("md_bump_snippet_use", { id }),
  exportSnippets: () => invoke<string>("md_export_snippets"),
  importSnippets: (json: string) => invoke<number>("md_import_snippets", { json }),
};
