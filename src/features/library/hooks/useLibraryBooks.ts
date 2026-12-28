import { useCallback, useState } from "react";
import { libraryApi, type ImportResult } from "@/features/library/api";
import { isTauriRuntime } from "@/lib/api";
import { useAppStore } from "@/store/useAppStore";

export function useLibraryBooks() {
  const books = useAppStore((s) => s.books);
  const categories = useAppStore((s) => s.categories);
  const importing = useAppStore((s) => s.importing);
  const importPaths = useAppStore((s) => s.importPaths);
  const refreshBooks = useAppStore((s) => s.refreshBooks);
  const deleteBook = useAppStore((s) => s.deleteBook);
  const updateBookStatus = useAppStore((s) => s.updateBookStatus);
  const setBookFavorite = useAppStore((s) => s.setBookFavorite);
  const createCategory = useAppStore((s) => s.createCategory);
  const updateCategory = useAppStore((s) => s.updateCategory);
  const deleteCategory = useAppStore((s) => s.deleteCategory);
  const setBookCategories = useAppStore((s) => s.setBookCategories);
  const addBooksToCategory = useAppStore((s) => s.addBooksToCategory);
  const removeBooksFromAllCategories = useAppStore((s) => s.removeBooksFromAllCategories);
  const openBook = useAppStore((s) => s.openBook);

  const [notice, setNotice] = useState<string | null>(null);

  const showImportNotice = useCallback((res: ImportResult) => {
    const parts: string[] = [];
    if (res.added.length > 0) parts.push(`Đã thêm ${res.added.length} sách`);
    if (res.skipped > 0) parts.push(`bỏ qua ${res.skipped} sách đã có`);
    if (res.errors.length > 0) parts.push(`${res.errors.length} lỗi`);
    if (parts.length === 0) parts.push("Không tìm thấy file .epub hợp lệ");
    setNotice(parts.join(" · "));
  }, []);

  const handlePickFiles = useCallback(async () => {
    if (!isTauriRuntime()) {
      setNotice("Chức năng thêm sách cần chạy trong ứng dụng Tauri desktop.");
      return;
    }
    const paths = await libraryApi.pickEpubFiles();
    if (paths.length === 0) return;
    const res = await importPaths(paths);
    if (res) showImportNotice(res);
  }, [importPaths, showImportNotice]);

  const handlePickFolder = useCallback(async () => {
    if (!isTauriRuntime()) {
      setNotice("Chức năng thêm thư mục cần chạy trong ứng dụng Tauri desktop.");
      return;
    }
    const paths = await libraryApi.pickFolder();
    if (paths.length === 0) return;
    const res = await importPaths(paths);
    if (res) showImportNotice(res);
  }, [importPaths, showImportNotice]);

  return {
    books,
    categories,
    importing,
    importPaths,
    refreshBooks,
    deleteBook,
    updateBookStatus,
    setBookFavorite,
    createCategory,
    updateCategory,
    deleteCategory,
    setBookCategories,
    addBooksToCategory,
    removeBooksFromAllCategories,
    openBook,
    notice,
    setNotice,
    showImportNotice,
    handlePickFiles,
    handlePickFolder,
  };
}
