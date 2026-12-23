import { convertFileSrc, invoke } from "@tauri-apps/api/core";
import { open as openDialog, save as saveDialog } from "@tauri-apps/plugin-dialog";

export interface AppInfo {
  appName: string;
  version: string;
  deviceId: string;
  schemaVersion: number;
  dbPath: string;
}

export interface TranslateResult {
  translatedText: string;
  detectedSourceLang: string | null;
  targetLang: string;
  provider: string;
}

export type BookStatus = "unread" | "reading" | "finished";

export interface Book {
  id: string;
  hash: string;
  title: string | null;
  author: string | null;
  language: string | null;
  coverPath: string | null;
  filePath: string | null;
  addedAt: number;
  lastOpenedAt: number | null;
  status: BookStatus;
  progressPercent: number;
  lastCfi: string | null;
  categoryIds: string[];
}

export interface Category {
  id: string;
  name: string;
  parentId: string | null;
  sort: number;
  createdAt: number;
  updatedAt: number;
  deletedAt: number | null;
  deviceId: string | null;
}

export interface CreateCategoryInput {
  name: string;
  parentId?: string | null;
}

export interface UpdateCategoryInput {
  id: string;
  name?: string;
  parentId?: string | null;
}

export interface ReadingProgress {
  bookId: string;
  cfi: string | null;
  percent: number;
  updatedAt: number;
  deviceId: string | null;
}

export interface ImportResult {
  added: Book[];
  skipped: number;
  errors: string[];
}

export interface ColorLabel {
  color: string;
  label: string;
  hex: string;
  sort: number;
}

export type HighlightStyle = "highlight" | "underline" | "squiggly";

export interface Highlight {
  id: string;
  bookId: string;
  cfiRange: string;
  quote: string | null;
  chapter: string | null;
  color: string;
  style: HighlightStyle;
  createdAt: number;
  updatedAt: number;
  deletedAt: number | null;
  deviceId: string | null;
  tags: string[];
}

export interface CreateHighlightInput {
  bookId: string;
  cfiRange: string;
  quote?: string | null;
  chapter?: string | null;
  color: string;
  style: HighlightStyle;
}

export interface UpdateHighlightInput {
  id: string;
  color?: string;
  style?: HighlightStyle;
}

export type NoteType = "highlight_note" | "bookmark" | "book" | "chapter";

export interface Note {
  id: string;
  bookId: string;
  type: NoteType;
  highlightId: string | null;
  cfi: string | null;
  chapter: string | null;
  title: string | null;
  bodyMd: string;
  createdAt: number;
  updatedAt: number;
  deletedAt: number | null;
  deviceId: string | null;
  tags: string[];
}

export interface CreateNoteInput {
  bookId: string;
  type: NoteType;
  highlightId?: string | null;
  cfi?: string | null;
  chapter?: string | null;
  title?: string | null;
  bodyMd: string;
  tags?: string[];
}

export interface UpdateNoteInput {
  id: string;
  title?: string | null;
  bodyMd?: string;
  chapter?: string | null;
  tags?: string[];
}

export interface Tag {
  id: string;
  name: string;
}

export type ExportFormat = "markdown" | "html" | "json";

export interface BackupExportResult {
  outputPath: string;
  booksCount: number;
  highlightsCount: number;
  notesCount: number;
  epubsIncluded: number;
}

export interface BackupImportResult {
  booksImported: number;
  booksMatched: number;
  highlightsMerged: number;
  notesMerged: number;
  categoriesMerged: number;
  progressMerged: number;
}

export interface SettingEntry {
  key: string;
  value: string;
  updatedAt: number;
}

export function isTauriRuntime(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

export function resolveCoverUrl(coverPath: string | null): string | null {
  if (!coverPath) return null;
  if (!isTauriRuntime()) return coverPath;
  return convertFileSrc(coverPath);
}

/**
 * Single gateway between the React frontend and the Rust/Tauri backend.
 * Components and stores must call `api.*` rather than `invoke()` directly.
 */
export const api = {
  getAppInfo: (): Promise<AppInfo> => invoke<AppInfo>("get_app_info"),
  getSettings: (): Promise<SettingEntry[]> => invoke<SettingEntry[]>("get_settings"),
  setSetting: (key: string, value: string): Promise<SettingEntry> =>
    invoke<SettingEntry>("set_setting", { key, value }),
  getColorLabels: (): Promise<ColorLabel[]> => invoke<ColorLabel[]>("get_color_labels"),
  updateColorLabel: (color: string, label: string, hex?: string): Promise<ColorLabel> =>
    invoke<ColorLabel>("update_color_label", { color, label, hex: hex ?? null }),

  // Highlights
  listHighlights: (bookId?: string): Promise<Highlight[]> =>
    invoke<Highlight[]>("list_highlights", { bookId: bookId ?? null }),
  createHighlight: (input: CreateHighlightInput): Promise<Highlight> =>
    invoke<Highlight>("create_highlight", { input }),
  updateHighlight: (input: UpdateHighlightInput): Promise<Highlight> =>
    invoke<Highlight>("update_highlight", { input }),
  deleteHighlight: (id: string): Promise<void> => invoke<void>("delete_highlight", { id }),

  // Notes & Bookmarks
  listNotes: (bookId?: string): Promise<Note[]> =>
    invoke<Note[]>("list_notes", { bookId: bookId ?? null }),
  createNote: (input: CreateNoteInput): Promise<Note> =>
    invoke<Note>("create_note", { input }),
  updateNote: (input: UpdateNoteInput): Promise<Note> =>
    invoke<Note>("update_note", { input }),
  deleteNote: (id: string): Promise<void> => invoke<void>("delete_note", { id }),

  // Tags
  listTags: (): Promise<Tag[]> => invoke<Tag[]>("list_tags"),
  setItemTags: (
    itemId: string,
    itemType: "highlight" | "note",
    tags: string[],
  ): Promise<string[]> =>
    invoke<string[]>("set_item_tags", { itemId, itemType, tags }),

  // Export
  exportNotes: (
    bookId: string | null,
    format: ExportFormat,
    outputPath: string,
  ): Promise<string> =>
    invoke<string>("export_notes", { bookId, format, outputPath }),
  pickExportPath: async (defaultName: string, format: ExportFormat): Promise<string | null> => {
    const extMap: Record<ExportFormat, { name: string; ext: string }> = {
      markdown: { name: "Markdown", ext: "md" },
      html: { name: "HTML", ext: "html" },
      json: { name: "JSON", ext: "json" },
    };
    const { name, ext } = extMap[format];
    const selected = await saveDialog({
      defaultPath: `${defaultName}.${ext}`,
      filters: [{ name, extensions: [ext] }],
    });
    return typeof selected === "string" ? selected : null;
  },

  // Backup / Restore (.zip)
  exportBackup: (outputPath: string, includeEpubs: boolean): Promise<BackupExportResult> =>
    invoke<BackupExportResult>("export_backup", { outputPath, includeEpubs }),
  importBackup: (inputPath: string): Promise<BackupImportResult> =>
    invoke<BackupImportResult>("import_backup", { inputPath }),
  pickBackupSavePath: async (): Promise<string | null> => {
    const date = new Date().toISOString().slice(0, 10);
    const selected = await saveDialog({
      defaultPath: `esach-backup-${date}.zip`,
      filters: [{ name: "Northpad Backup", extensions: ["zip"] }],
    });
    return typeof selected === "string" ? selected : null;
  },
  pickBackupOpenPath: async (): Promise<string | null> => {
    const selected = await openDialog({
      multiple: false,
      filters: [{ name: "Northpad Backup", extensions: ["zip"] }],
    });
    return typeof selected === "string" ? selected : null;
  },

  // Library
  listBooks: (): Promise<Book[]> => invoke<Book[]>("list_books"),
  listCategories: (): Promise<Category[]> => invoke<Category[]>("list_categories"),
  createCategory: (input: CreateCategoryInput): Promise<Category> =>
    invoke<Category>("create_category", { input }),
  updateCategory: (input: UpdateCategoryInput): Promise<Category> =>
    invoke<Category>("update_category", { input }),
  deleteCategory: (id: string): Promise<void> => invoke<void>("delete_category", { id }),
  setBookCategories: (bookId: string, categoryIds: string[]): Promise<string[]> =>
    invoke<string[]>("set_book_categories", { bookId, categoryIds }),
  getBook: (bookId: string): Promise<Book> => invoke<Book>("get_book", { bookId }),
  importBooks: (paths: string[]): Promise<ImportResult> =>
    invoke<ImportResult>("import_books", { paths }),
  deleteBook: (bookId: string, deleteFile = false): Promise<void> =>
    invoke<void>("delete_book", { bookId, deleteFile }),
  updateBookStatus: (bookId: string, status: BookStatus): Promise<void> =>
    invoke<void>("update_book_status", { bookId, status }),
  markBookOpened: (bookId: string): Promise<void> =>
    invoke<void>("mark_book_opened", { bookId }),

  // Progress
  getProgress: (bookId: string): Promise<ReadingProgress | null> =>
    invoke<ReadingProgress | null>("get_progress", { bookId }),
  saveProgress: (
    bookId: string,
    cfi: string | null,
    percent: number,
  ): Promise<ReadingProgress> =>
    invoke<ReadingProgress>("save_progress", { bookId, cfi, percent }),

  // Binary EPUB loading (Tauri 2 IPC raw bytes)
  readBookFile: async (bookId: string): Promise<Uint8Array> => {
    const data = await invoke<ArrayBuffer | number[]>("read_book_file", { bookId });
    return data instanceof ArrayBuffer ? new Uint8Array(data) : new Uint8Array(data);
  },

  // Translation (provider-agnostic)
  translateText: (
    text: string,
    targetLang: string,
    sourceLang?: string | null,
  ): Promise<TranslateResult> =>
    invoke<TranslateResult>("translate_text", {
      text,
      targetLang,
      sourceLang: sourceLang ?? null,
    }),

  // Native dialogs
  pickEpubFiles: async (): Promise<string[]> => {
    const selected = await openDialog({
      multiple: true,
      filters: [{ name: "EPUB", extensions: ["epub"] }],
    });
    if (!selected) return [];
    return Array.isArray(selected) ? selected : [selected];
  },
  pickFolder: async (): Promise<string[]> => {
    const selected = await openDialog({
      directory: true,
      multiple: false,
    });
    if (!selected) return [];
    return Array.isArray(selected) ? selected : [selected];
  },
};
