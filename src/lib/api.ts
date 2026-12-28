import { convertFileSrc, invoke } from "@tauri-apps/api/core";
import { open as openDialog, save as saveDialog } from "@tauri-apps/plugin-dialog";
import { libraryApi } from "@/features/library/api";

export type {
  Book,
  BookStatus,
  Category,
  CreateCategoryInput,
  ImportResult,
  ReadingProgress,
  UpdateCategoryInput,
} from "@/features/library/api";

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

  // Library, Progress, Binary EPUB loading & Native dialogs (re-exported from libraryApi)
  ...libraryApi,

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
};
