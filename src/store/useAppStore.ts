import { create } from "zustand";
import {
  api,
  isTauriRuntime,
  type AppInfo,
  type Book,
  type BookStatus,
  type Category,
  type ColorLabel,
  type CreateCategoryInput,
  type CreateHighlightInput,
  type CreateNoteInput,
  type ExportFormat,
  type Highlight,
  type ImportResult,
  type Note,
  type Tag,
  type UpdateCategoryInput,
  type UpdateHighlightInput,
  type UpdateNoteInput,
} from "@/lib/api";
import { markAppBootstrapDone, measureStartupIpc } from "@/lib/startupProfile";

import {
  DEFAULT_READER_SETTINGS,
  parseReaderSettings,
  syncLegacyLayoutFields,
  type ReaderSettings,
} from "@/features/reader/readerSettings";

export * from "@/features/reader/readerSettings";

export type NavSection = "home" | "library" | "pdf" | "markdown" | "notes" | "checklist" | "calendar" | "settings";
export type ThemeMode = "light" | "dark" | "system";

interface AppState {
  activeSection: NavSection;
  activeBookId: string | null;
  pendingJumpCfi: string | null;
  theme: ThemeMode;
  readerSettings: ReaderSettings;
  appInfo: AppInfo | null;
  books: Book[];
  categories: Category[];
  colorLabels: ColorLabel[];
  highlights: Highlight[];
  notes: Note[];
  tags: Tag[];
  loading: boolean;
  importing: boolean;
  error: string | null;

  setActiveSection: (section: NavSection) => void;
  setTheme: (theme: ThemeMode) => Promise<void>;
  updateReaderSettings: (patch: Partial<ReaderSettings>) => Promise<void>;
  bootstrap: () => Promise<void>;
  refreshBooks: () => Promise<void>;
  importPaths: (paths: string[]) => Promise<ImportResult | null>;
  deleteBook: (bookId: string, deleteFile?: boolean) => Promise<void>;
  updateBookStatus: (bookId: string, status: BookStatus) => Promise<void>;
  setBookFavorite: (bookIds: string[], isFavorite: boolean) => Promise<void>;
  createCategory: (input: CreateCategoryInput) => Promise<Category | null>;
  updateCategory: (input: UpdateCategoryInput) => Promise<Category | null>;
  deleteCategory: (id: string) => Promise<void>;
  setBookCategories: (bookId: string, categoryIds: string[]) => Promise<void>;
  addBooksToCategory: (bookIds: string[], categoryId: string) => Promise<void>;
  removeBooksFromAllCategories: (bookIds: string[]) => Promise<void>;
  openBook: (bookId: string, jumpCfi?: string | null) => Promise<void>;
  consumePendingJumpCfi: () => string | null;
  closeBook: () => Promise<void>;
  updateBookProgressLocal: (bookId: string, cfi: string | null, percent: number) => void;
  refreshHighlights: () => Promise<void>;
  createHighlight: (input: CreateHighlightInput) => Promise<Highlight | null>;
  updateHighlight: (input: UpdateHighlightInput) => Promise<Highlight | null>;
  deleteHighlight: (id: string) => Promise<void>;
  createNote: (input: CreateNoteInput) => Promise<Note | null>;
  updateNote: (input: UpdateNoteInput) => Promise<Note | null>;
  deleteNote: (id: string) => Promise<void>;
  setItemTags: (itemId: string, itemType: "highlight" | "note", tags: string[]) => Promise<void>;
  exportNotes: (bookId: string | null, format: ExportFormat, defaultName: string) => Promise<string | null>;
  updateColorLabel: (color: string, label: string, hex?: string) => Promise<void>;
  clearError: () => void;
}

export function applyThemeClass(theme: ThemeMode) {
  if (typeof document === "undefined") return;
  const isDark =
    theme === "dark" ||
    (theme === "system" &&
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.classList.toggle("dark", isDark);
}

export const useAppStore = create<AppState>((set, get) => ({
  activeSection: "home",
  activeBookId: null,
  pendingJumpCfi: null,
  theme: "light",
  readerSettings: DEFAULT_READER_SETTINGS,
  appInfo: null,
  books: [],
  categories: [],
  colorLabels: [],
  highlights: [],
  notes: [],
  tags: [],
  loading: false,
  importing: false,
  error: null,

  setActiveSection: (activeSection) => set({ activeSection }),
  clearError: () => set({ error: null }),

  setTheme: async (theme) => {
    applyThemeClass(theme);
    set({ theme });
    if (isTauriRuntime()) {
      try {
        await api.setSetting("theme", theme);
      } catch (err) {
        set({ error: String(err) });
      }
    }
  },

  updateReaderSettings: async (patch) => {
    const next = syncLegacyLayoutFields({ ...get().readerSettings, ...patch });
    set({ readerSettings: next });
    if (isTauriRuntime()) {
      try {
        await api.setSetting("reader_settings", JSON.stringify(next));
      } catch (err) {
        set({ error: String(err) });
      }
    }
  },

  bootstrap: async () => {
    if (!isTauriRuntime()) {
      set({
        loading: false,
        error: null,
        colorLabels: [
          { color: "yellow", label: "Quan trọng", hex: "#FDE047", sort: 1 },
          { color: "green", label: "Ví dụ", hex: "#86EFAC", sort: 2 },
          { color: "blue", label: "Tham khảo", hex: "#93C5FD", sort: 3 },
          { color: "pink", label: "Chưa hiểu", hex: "#F9A8D4", sort: 4 },
          { color: "orange", label: "Cần xem lại", hex: "#FDBA74", sort: 5 },
          { color: "purple", label: "Ý tưởng", hex: "#D8B4FE", sort: 6 },
        ],
      });
      return;
    }

    set({ loading: true, error: null });
    try {
      const [appInfo, settings, colorLabels, books, categories, highlights, notes, tags] =
        await Promise.all([
          measureStartupIpc("get_app_info", () => api.getAppInfo()),
          measureStartupIpc("get_settings", () => api.getSettings()),
          measureStartupIpc("get_color_labels", () => api.getColorLabels()),
          measureStartupIpc("list_books", () => api.listBooks()),
          measureStartupIpc("list_categories", () => api.listCategories()),
          measureStartupIpc("list_highlights", () => api.listHighlights()),
          measureStartupIpc("list_notes", () => api.listNotes()),
          measureStartupIpc("list_tags", () => api.listTags()),
        ]);

      const savedTheme = settings.find((s) => s.key === "theme")?.value;
      const theme: ThemeMode =
        savedTheme === "dark" || savedTheme === "light" || savedTheme === "system"
          ? savedTheme
          : "system";
      applyThemeClass(theme);

      const readerSettings = parseReaderSettings(
        settings.find((s) => s.key === "reader_settings")?.value,
      );

      set({
        appInfo,
        colorLabels,
        books,
        categories,
        highlights,
        notes,
        tags,
        theme,
        readerSettings,
        loading: false,
      });
      markAppBootstrapDone();
    } catch (err) {
      set({ loading: false, error: String(err) });
      markAppBootstrapDone();
    }
  },

  refreshBooks: async () => {
    if (!isTauriRuntime()) return;
    try {
      const books = await api.listBooks();
      set({ books });
    } catch (err) {
      set({ error: String(err) });
    }
  },

  importPaths: async (paths) => {
    if (!isTauriRuntime() || paths.length === 0) return null;
    set({ importing: true, error: null });
    try {
      const result = await api.importBooks(paths);
      const books = await api.listBooks();
      set({ books, importing: false });
      return result;
    } catch (err) {
      set({ importing: false, error: String(err) });
      return null;
    }
  },

  deleteBook: async (bookId, deleteFile = false) => {
    if (!isTauriRuntime()) return;
    try {
      await api.deleteBook(bookId, deleteFile);
      set((state) => ({
        books: state.books.filter((b) => b.id !== bookId),
        activeBookId: state.activeBookId === bookId ? null : state.activeBookId,
      }));
    } catch (err) {
      set({ error: String(err) });
    }
  },

  updateBookStatus: async (bookId, status) => {
    if (!isTauriRuntime()) return;
    try {
      await api.updateBookStatus(bookId, status);
      set((state) => ({
        books: state.books.map((b) => (b.id === bookId ? { ...b, status } : b)),
      }));
    } catch (err) {
      set({ error: String(err) });
    }
  },

  setBookFavorite: async (bookIds, isFavorite) => {
    if (bookIds.length === 0) return;
    const idSet = new Set(bookIds);
    if (!isTauriRuntime()) {
      set((state) => ({
        books: state.books.map((b) => (idSet.has(b.id) ? { ...b, isFavorite } : b)),
      }));
      return;
    }
    try {
      await api.setBookFavorite(bookIds, isFavorite);
      set((state) => ({
        books: state.books.map((b) => (idSet.has(b.id) ? { ...b, isFavorite } : b)),
      }));
    } catch (err) {
      set({ error: String(err) });
    }
  },

  createCategory: async (input) => {
    if (!isTauriRuntime()) return null;
    try {
      const created = await api.createCategory(input);
      const categories = await api.listCategories();
      set({ categories });
      return created;
    } catch (err) {
      set({ error: String(err) });
      return null;
    }
  },

  updateCategory: async (input) => {
    if (!isTauriRuntime()) return null;
    try {
      const updated = await api.updateCategory(input);
      const categories = await api.listCategories();
      set({ categories });
      return updated;
    } catch (err) {
      set({ error: String(err) });
      return null;
    }
  },

  deleteCategory: async (id) => {
    if (!isTauriRuntime()) return;
    try {
      await api.deleteCategory(id);
      const [categories, books] = await Promise.all([
        api.listCategories(),
        api.listBooks(),
      ]);
      set({ categories, books });
    } catch (err) {
      set({ error: String(err) });
    }
  },

  setBookCategories: async (bookId, categoryIds) => {
    if (!isTauriRuntime()) return;
    try {
      const saved = await api.setBookCategories(bookId, categoryIds);
      set((state) => ({
        books: state.books.map((b) =>
          b.id === bookId ? { ...b, categoryIds: saved } : b,
        ),
      }));
    } catch (err) {
      set({ error: String(err) });
    }
  },

  addBooksToCategory: async (bookIds, categoryId) => {
    if (bookIds.length === 0) return;
    const idSet = new Set(bookIds);
    if (!isTauriRuntime()) {
      set((state) => ({
        books: state.books.map((b) => {
          if (!idSet.has(b.id)) return b;
          const prev = b.categoryIds ?? [];
          return prev.includes(categoryId)
            ? b
            : { ...b, categoryIds: [...prev, categoryId] };
        }),
      }));
      return;
    }
    try {
      await api.addBooksToCategory(bookIds, categoryId);
      set((state) => ({
        books: state.books.map((b) => {
          if (!idSet.has(b.id)) return b;
          const prev = b.categoryIds ?? [];
          return prev.includes(categoryId)
            ? b
            : { ...b, categoryIds: [...prev, categoryId] };
        }),
      }));
    } catch (err) {
      set({ error: String(err) });
    }
  },

  removeBooksFromAllCategories: async (bookIds) => {
    if (bookIds.length === 0) return;
    const idSet = new Set(bookIds);
    if (!isTauriRuntime()) {
      set((state) => ({
        books: state.books.map((b) => (idSet.has(b.id) ? { ...b, categoryIds: [] } : b)),
      }));
      return;
    }
    try {
      await api.removeBooksFromAllCategories(bookIds);
      set((state) => ({
        books: state.books.map((b) => (idSet.has(b.id) ? { ...b, categoryIds: [] } : b)),
      }));
    } catch (err) {
      set({ error: String(err) });
    }
  },

  openBook: async (bookId, jumpCfi = null) => {
    set({ activeBookId: bookId, pendingJumpCfi: jumpCfi });
    if (isTauriRuntime()) {
      try {
        await api.markBookOpened(bookId);
      } catch (err) {
        set({ error: String(err) });
      }
    }
  },

  consumePendingJumpCfi: () => {
    const cfi = get().pendingJumpCfi;
    if (cfi !== null) set({ pendingJumpCfi: null });
    return cfi;
  },

  closeBook: async () => {
    set({ activeBookId: null, pendingJumpCfi: null });
    await get().refreshBooks();
  },

  updateBookProgressLocal: (bookId, cfi, percent) => {
    set((state) => ({
      books: state.books.map((b) =>
        b.id === bookId
          ? {
              ...b,
              lastCfi: cfi,
              progressPercent: percent,
              status: percent >= 0.99 ? "finished" : b.status === "unread" ? "reading" : b.status,
            }
          : b,
      ),
    }));
  },

  refreshHighlights: async () => {
    if (!isTauriRuntime()) return;
    try {
      const highlights = await api.listHighlights();
      set({ highlights });
    } catch (err) {
      set({ error: String(err) });
    }
  },

  createHighlight: async (input) => {
    if (!isTauriRuntime()) return null;
    try {
      const created = await api.createHighlight(input);
      set((state) => ({ highlights: [created, ...state.highlights] }));
      return created;
    } catch (err) {
      set({ error: String(err) });
      return null;
    }
  },

  updateHighlight: async (input) => {
    if (!isTauriRuntime()) return null;
    try {
      const updated = await api.updateHighlight(input);
      set((state) => ({
        highlights: state.highlights.map((h) => (h.id === updated.id ? updated : h)),
      }));
      return updated;
    } catch (err) {
      set({ error: String(err) });
      return null;
    }
  },

  deleteHighlight: async (id) => {
    if (!isTauriRuntime()) return;
    try {
      await api.deleteHighlight(id);
      set((state) => ({
        highlights: state.highlights.filter((h) => h.id !== id),
      }));
    } catch (err) {
      set({ error: String(err) });
    }
  },

  createNote: async (input) => {
    if (!isTauriRuntime()) return null;
    try {
      const created = await api.createNote(input);
      const tags = await api.listTags();
      set((state) => ({ notes: [created, ...state.notes], tags }));
      return created;
    } catch (err) {
      set({ error: String(err) });
      return null;
    }
  },

  updateNote: async (input) => {
    if (!isTauriRuntime()) return null;
    try {
      const updated = await api.updateNote(input);
      const tags = await api.listTags();
      set((state) => ({
        notes: state.notes.map((n) => (n.id === updated.id ? updated : n)),
        tags,
      }));
      return updated;
    } catch (err) {
      set({ error: String(err) });
      return null;
    }
  },

  deleteNote: async (id) => {
    if (!isTauriRuntime()) return;
    try {
      await api.deleteNote(id);
      set((state) => ({
        notes: state.notes.filter((n) => n.id !== id),
      }));
    } catch (err) {
      set({ error: String(err) });
    }
  },

  setItemTags: async (itemId, itemType, nextTags) => {
    if (!isTauriRuntime()) return;
    try {
      const saved = await api.setItemTags(itemId, itemType, nextTags);
      const tags = await api.listTags();
      set((state) => ({
        tags,
        highlights:
          itemType === "highlight"
            ? state.highlights.map((h) => (h.id === itemId ? { ...h, tags: saved } : h))
            : state.highlights,
        notes:
          itemType === "note"
            ? state.notes.map((n) => (n.id === itemId ? { ...n, tags: saved } : n))
            : state.notes,
      }));
    } catch (err) {
      set({ error: String(err) });
    }
  },

  exportNotes: async (bookId, format, defaultName) => {
    if (!isTauriRuntime()) return null;
    try {
      const safeName = defaultName.replace(/[^a-zA-Z0-9\u00C0-\u024F\u1E00-\u1EFF_-]+/g, "_");
      const outputPath = await api.pickExportPath(safeName || "esach-notes", format);
      if (!outputPath) return null;
      return await api.exportNotes(bookId, format, outputPath);
    } catch (err) {
      set({ error: String(err) });
      return null;
    }
  },

  updateColorLabel: async (color, label, hex) => {
    if (!isTauriRuntime()) {
      set((state) => ({
        colorLabels: state.colorLabels.map((c) =>
          c.color === color ? { ...c, label, hex: hex ?? c.hex } : c,
        ),
      }));
      return;
    }
    try {
      const updated = await api.updateColorLabel(color, label, hex);
      set((state) => ({
        colorLabels: state.colorLabels.map((c) => (c.color === color ? updated : c)),
      }));
    } catch (err) {
      set({ error: String(err) });
    }
  },
}));
