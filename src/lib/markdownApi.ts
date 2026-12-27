// Wrapper Tauri IPC & kiểu dữ liệu TypeScript cho phân hệ Markdown độc lập.

import { convertFileSrc, invoke } from "@tauri-apps/api/core";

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
  fileExists: boolean;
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
  staged: boolean;
  unstaged: boolean;
  untracked: boolean;
  isConflict: boolean;
}

export interface MdGitRepoInfo {
  gitAvailable: boolean;
  isRepo: boolean;
  branch: string | null;
  ahead: number;
  behind: number;
  detached: boolean;
  inMergeOrRebase: boolean;
  files: MdGitFileStatus[];
}

export interface MdGitDiffPayload {
  original: string;
  modified: string;
  isBinary: boolean;
}

export interface MdGitBranchItem {
  name: string;
  isCurrent: boolean;
  isRemote: boolean;
}

export interface MdGitCommitItem {
  hash: string;
  shortHash: string;
  subject: string;
  author: string;
  relativeDate: string;
  files: string[];
}

export interface MdGitStashEntry {
  index: number;
  reference: string;
  message: string;
}

export interface MdGitUserConfig {
  name: string;
  email: string;
}

export interface MdGitRemoteItem {
  name: string;
  fetchUrl: string;
  pushUrl: string;
}

export interface MdRepoEntry {
  name: string;
  relPath: string;
  isDir: boolean;
  isImage: boolean;
  size: number;
}

export interface MdRepoSearchHit {
  repoId: string;
  relPath: string;
  lineNumber: number;
  lineText: string;
}

export interface MdStandaloneSearchHit {
  docId: string;
  title: string;
  lineNumber: number;
  lineText: string;
}

export interface MdIndexedHeading {
  text: string;
  lineNumber: number;
}

export interface MdExtractedLink {
  target: string;
  heading: string | null;
  alias: string | null;
  lineNumber: number;
  context: string;
}

export interface MdIndexedNote {
  key: string;
  sourceKind: MdSourceKind;
  sourceLabel: string;
  docId: string | null;
  repoId: string | null;
  relPath: string | null;
  title: string;
  stem: string;
  mtimeMs: number;
  headings: MdIndexedHeading[];
  links: MdExtractedLink[];
  tags: string[];
}

export interface MdKnowledgeIndexDelta {
  isFull: boolean;
  notes: MdIndexedNote[];
  removedKeys: string[];
}

export interface MdImageInfo {
  sizeBytes: number;
  width: number | null;
  height: number | null;
  ext: string;
}

export interface MdRepoFsEvent {
  repoId: string;
  relPaths: string[];
}

export interface MdBrowserPreviewSession {
  tabId: string;
  url: string;
  port: number;
  token: string;
}

export interface MdFetchedUrl {
  finalUrl: string;
  content: string;
  contentType: string;
}

export function buildMdAssetUrl(scopeId: string, relPath: string): string {
  const cleaned = relPath.replace(/^\.\//, "").replace(/^\/+/, "");
  return convertFileSrc(`asset/${scopeId}/${cleaned}`, "esach-md");
}

export const markdownApi = {
  listWorkspace: () => invoke<MdWorkspaceSnapshot>("md_list_workspace"),
  createFolder: (name: string, parentId: string | null = null) =>
    invoke<MdFolder>("md_create_folder", { name, parentId }),
  renameFolder: (id: string, name: string) =>
    invoke<void>("md_rename_folder", { id, name }),
  moveFolder: (id: string, parentId: string | null) =>
    invoke<void>("md_move_folder", { id, parentId }),
  deleteFolder: (id: string) => invoke<void>("md_delete_folder", { id }),
  createDoc: (title: string, folderId: string | null = null, initialContent?: string) =>
    invoke<MdDocument>("md_create_doc", {
      title,
      folderId,
      initialContent: initialContent ?? null,
    }),
  importDocs: (
    paths: string[],
    folderId: string | null,
    storageMode: MdStorageMode,
  ) =>
    invoke<MdDocument[]>("md_import_docs", {
      paths,
      folderId,
      storageMode,
    }),
  renameDoc: (id: string, title: string) =>
    invoke<void>("md_rename_doc", { id, title }),
  moveDoc: (id: string, folderId: string | null) =>
    invoke<void>("md_move_doc", { id, folderId }),
  deleteDoc: (id: string, deleteFile = false) =>
    invoke<void>("md_delete_doc", { id, deleteFile }),
  relinkDoc: (id: string, newPath: string) =>
    invoke<MdDocument>("md_relink_doc", { id, newPath }),
  toggleFavorite: (id: string, isFavorite: boolean) =>
    invoke<void>("md_toggle_favorite", { id, isFavorite }),
  savePastedImage: (args: {
    sourceKind: MdSourceKind;
    docId?: string | null;
    repoId?: string | null;
    relPath?: string | null;
    bytes: number[];
    ext: string;
  }) =>
    invoke<string>("md_save_pasted_image", {
      sourceKind: args.sourceKind,
      docId: args.docId ?? null,
      repoId: args.repoId ?? null,
      relPath: args.relPath ?? null,
      bytes: args.bytes,
      ext: args.ext,
    }),
  startRepoWatchers: () => invoke<void>("md_start_repo_watchers"),
  addRepo: (rootPath: string, name?: string) =>
    invoke<MdRepo>("md_add_repo", { rootPath, name: name ?? null }),
  createNewRepo: (parentPath: string, name: string, initGit: boolean) =>
    invoke<MdRepo>("md_create_new_repo", { parentPath, name, initGit }),
  removeRepo: (id: string) => invoke<void>("md_remove_repo", { id }),
  setRepoShowAll: (id: string, showAllFiles: boolean) =>
    invoke<void>("md_set_repo_show_all", { id, showAllFiles }),
  setRepoExpanded: (id: string, expanded: boolean) =>
    invoke<void>("md_set_repo_expanded", { id, expanded }),
  listRepoTree: (repoId: string, relDir: string, showAllFiles: boolean) =>
    invoke<MdRepoEntry[]>("md_list_repo_tree", { repoId, relDir, showAllFiles }),
  repoCreateFile: (repoId: string, relPath: string, initialContent?: string) =>
    invoke<string>("md_repo_create_file", {
      repoId,
      relPath,
      initialContent: initialContent ?? null,
    }),
  repoCreateDir: (repoId: string, relPath: string) =>
    invoke<string>("md_repo_create_dir", { repoId, relPath }),
  repoDirHiddenCount: (repoId: string, relDir: string) =>
    invoke<number>("md_repo_dir_hidden_count", { repoId, relDir }),
  repoRenameEntry: (repoId: string, oldRelPath: string, newRelPath: string) =>
    invoke<string>("md_repo_rename_entry", { repoId, oldRelPath, newRelPath }),
  repoDeleteEntry: (repoId: string, relPath: string) =>
    invoke<void>("md_repo_delete_entry", { repoId, relPath }),
  searchInRepo: (repoId: string, query: string, caseSensitive = false) =>
    invoke<MdRepoSearchHit[]>("md_search_in_repo", { repoId, query, caseSensitive }),
  scanKnowledgeIndex: (args: {
    full: boolean;
    changedRepoId?: string | null;
    changedRelPaths?: string[] | null;
    changedDocId?: string | null;
  }) =>
    invoke<MdKnowledgeIndexDelta>("md_scan_knowledge_index", {
      full: args.full,
      changedRepoId: args.changedRepoId ?? null,
      changedRelPaths: args.changedRelPaths ?? null,
      changedDocId: args.changedDocId ?? null,
    }),
  searchStandalone: (query: string, caseSensitive = false) =>
    invoke<MdStandaloneSearchHit[]>("md_search_standalone", { query, caseSensitive }),
  imageInfo: (repoId: string, relPath: string) =>
    invoke<MdImageInfo>("md_image_info", { repoId, relPath }),
  gitInfo: (repoId: string) => invoke<MdGitRepoInfo>("md_git_info", { repoId }),
  gitDiff: (repoId: string, relPath: string, staged: boolean) =>
    invoke<MdGitDiffPayload>("md_git_diff", { repoId, relPath, staged }),
  gitStage: (repoId: string, paths: string[]) =>
    invoke<void>("md_git_stage", { repoId, paths }),
  gitUnstage: (repoId: string, paths: string[]) =>
    invoke<void>("md_git_unstage", { repoId, paths }),
  gitDiscard: (repoId: string, relPath: string, untracked: boolean) =>
    invoke<void>("md_git_discard", { repoId, relPath, untracked }),
  gitCommit: (repoId: string, message: string, amend = false) =>
    invoke<string>("md_git_commit", { repoId, message, amend }),
  gitUndoLastCommit: (repoId: string) =>
    invoke<void>("md_git_undo_last_commit", { repoId }),
  gitFetch: (repoId: string) => invoke<string>("md_git_fetch", { repoId }),
  gitPull: (repoId: string) => invoke<string>("md_git_pull", { repoId }),
  gitPush: (repoId: string, setUpstream = false) =>
    invoke<string>("md_git_push", { repoId, setUpstream }),
  gitBranches: (repoId: string) => invoke<MdGitBranchItem[]>("md_git_branches", { repoId }),
  gitCheckout: (repoId: string, branch: string) =>
    invoke<string>("md_git_checkout", { repoId, branch }),
  gitCreateBranch: (repoId: string, name: string, checkout = true) =>
    invoke<string>("md_git_create_branch", { repoId, name, checkout }),
  gitLog: (repoId: string, limit = 50, relPath?: string | null) =>
    invoke<MdGitCommitItem[]>("md_git_log", {
      repoId,
      limit,
      relPath: relPath ?? null,
    }),
  gitShowFileAt: (repoId: string, commit: string, relPath: string) =>
    invoke<string>("md_git_show_file_at", { repoId, commit, relPath }),
  gitInit: (repoId: string) => invoke<string>("md_git_init", { repoId }),
  gitStash: (repoId: string, message?: string | null, includeUntracked = true) =>
    invoke<string>("md_git_stash", {
      repoId,
      message: message ?? null,
      includeUntracked,
    }),
  gitStashList: (repoId: string) => invoke<MdGitStashEntry[]>("md_git_stash_list", { repoId }),
  gitStashPop: (repoId: string, index?: number | null) =>
    invoke<string>("md_git_stash_pop", { repoId, index: index ?? null }),
  gitStashDrop: (repoId: string, index: number) =>
    invoke<string>("md_git_stash_drop", { repoId, index }),
  gitRemoteList: (repoId: string) =>
    invoke<MdGitRemoteItem[]>("md_git_remote_list", { repoId }),
  gitRemoteAdd: (repoId: string, name: string, url: string) =>
    invoke<MdGitRemoteItem>("md_git_remote_add", { repoId, name, url }),
  gitRemoteGet: (repoId: string) => invoke<string | null>("md_git_remote_get", { repoId }),
  gitRemoteSet: (repoId: string, url: string) =>
    invoke<void>("md_git_remote_set", { repoId, url }),
  gitConfigUserGet: (repoId: string) =>
    invoke<MdGitUserConfig>("md_git_config_user_get", { repoId }),
  gitConfigUserSet: (repoId: string, name: string, email: string, global: boolean) =>
    invoke<void>("md_git_config_user_set", { repoId, name, email, global }),
  gitResolveConflict: (repoId: string, relPath: string, strategy: "ours" | "theirs" | "both") =>
    invoke<void>("md_git_resolve_conflict", { repoId, relPath, strategy }),
  gitAbortOperation: (repoId: string) =>
    invoke<string>("md_git_abort_operation", { repoId }),
  browserPreviewStart: (args: {
    tabId: string;
    sourceKind: MdSourceKind;
    docId?: string | null;
    repoId?: string | null;
    title: string;
    html: string;
    theme: "light" | "dark";
  }) =>
    invoke<MdBrowserPreviewSession>("md_browser_preview_start", {
      tabId: args.tabId,
      sourceKind: args.sourceKind,
      docId: args.docId ?? null,
      repoId: args.repoId ?? null,
      title: args.title,
      html: args.html,
      theme: args.theme,
    }),
  browserPreviewPush: (args: {
    tabId: string;
    title: string;
    html: string;
    theme: "light" | "dark";
  }) => invoke<void>("md_browser_preview_push", args),
  browserPreviewStop: (tabId: string) =>
    invoke<void>("md_browser_preview_stop", { tabId }),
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
  writeExportFile: (outputPath: string, content: string) =>
    invoke<void>("md_write_export_file", { outputPath, content }),
  fetchMarkdownUrl: (url: string) => invoke<MdFetchedUrl>("md_fetch_markdown_url", { url }),
};
