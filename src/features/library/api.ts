import { invoke } from "@tauri-apps/api/core";
import { open as openDialog } from "@tauri-apps/plugin-dialog";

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
  isFavorite: boolean;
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

export const libraryApi = {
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
  addBooksToCategory: (bookIds: string[], categoryId: string): Promise<void> =>
    invoke<void>("add_books_to_category", { bookIds, categoryId }),
  removeBooksFromAllCategories: (bookIds: string[]): Promise<void> =>
    invoke<void>("remove_books_from_all_categories", { bookIds }),
  getBook: (bookId: string): Promise<Book> => invoke<Book>("get_book", { bookId }),
  importBooks: (paths: string[]): Promise<ImportResult> =>
    invoke<ImportResult>("import_books", { paths }),
  deleteBook: (bookId: string, deleteFile = false): Promise<void> =>
    invoke<void>("delete_book", { bookId, deleteFile }),
  updateBookStatus: (bookId: string, status: BookStatus): Promise<void> =>
    invoke<void>("update_book_status", { bookId, status }),
  setBookFavorite: (bookIds: string[], isFavorite: boolean): Promise<void> =>
    invoke<void>("set_book_favorite", { bookIds, isFavorite }),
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
