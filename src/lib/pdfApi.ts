// API riêng cho phân hệ PDF — không dùng chung với src/lib/api.ts (EPUB).
import { invoke, convertFileSrc } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";

export type PdfStorageMode = "vault" | "link";
export type PdfViewMode = "continuous" | "single" | "double";
export type PdfAnnotationType =
  | "highlight"
  | "underline"
  | "strikeout"
  | "note"
  | "textbox"
  | "ink"
  | "shape"
  | "image";

export interface PdfAnnotation {
  id: string;
  docId: string;
  page: number;
  type: PdfAnnotationType;
  color: string;
  opacity: number;
  payloadJson: string;
  quote: string | null;
  bodyMd: string;
  createdAt: number;
  updatedAt: number;
}

export interface CreatePdfAnnotationInput {
  docId: string;
  page: number;
  type: PdfAnnotationType;
  color?: string;
  opacity?: number;
  payloadJson: string;
  quote?: string | null;
  bodyMd?: string;
}

export interface UpdatePdfAnnotationInput {
  id: string;
  color?: string;
  opacity?: number;
  payloadJson?: string;
  bodyMd?: string;
}

export interface PdfBookmark {
  id: string;
  docId: string;
  page: number;
  title: string;
  createdAt: number;
  updatedAt: number;
}

export type PdfPageOpSpec =
  | { kind: "page"; sourcePage: number; rotateDelta?: number }
  | { kind: "blank"; width?: number; height?: number };

export interface PdfEditOutput {
  outputPath: string;
  pageCount: number;
  importedDoc: PdfDocument | null;
}

export interface PdfBackupReport {
  folders: number;
  documents: number;
  progress: number;
  annotations: number;
  bookmarks: number;
}

export interface PdfDocument {
  id: string;
  hash: string;
  folderId: string | null;
  title: string;
  author: string | null;
  pageCount: number;
  fileSize: number;
  storageMode: PdfStorageMode;
  filePath: string;
  fileExists: boolean;
  thumbPath: string | null;
  isFavorite: boolean;
  status: "unread" | "reading" | "finished";
  addedAt: number;
  lastOpenedAt: number | null;
  progressPage: number | null;
}

export interface PdfProgress {
  docId: string;
  page: number;
  scrollRatio: number;
  zoom: number;
  viewMode: PdfViewMode;
}

export interface PdfDocumentDetail {
  doc: PdfDocument;
  progress: PdfProgress;
}

export interface PdfFolder {
  id: string;
  name: string;
  parentId: string | null;
  sort: number;
}

export interface ImportReport {
  added: PdfDocument[];
  duplicates: number;
  failed: { path: string; error: string }[];
}

export interface RangeProbe {
  ok: boolean;
  url: string;
  total: number;
  headStatus: number;
  tailStatus: number;
  outOfRangeStatus: number;
  acceptRanges: string | null;
  contentRange: string | null;
  magic: string;
}

/** URL để pdf.js tải file theo byte range qua custom protocol `esach-pdf`. */
export function pdfDocUrl(docId: string): string {
  return convertFileSrc(`doc/${docId}`, "esach-pdf");
}

/** URL ảnh thumbnail trang 1 đã cache trong `pdf_thumbs/`. */
export function pdfThumbUrl(docId: string): string {
  return convertFileSrc(`thumb/${docId}`, "esach-pdf");
}

export const pdfApi = {
  importFiles: (paths: string[], folderId?: string | null, mode?: PdfStorageMode) =>
    invoke<ImportReport>("pdf_import_files", {
      paths,
      folderId: folderId ?? null,
      mode: mode ?? null,
    }),

  listDocuments: (folderId?: string | null, query?: string) =>
    invoke<PdfDocument[]>("pdf_list_documents", {
      folderId: folderId ?? null,
      query: query ?? null,
    }),

  getDocument: (id: string) => invoke<PdfDocumentDetail>("pdf_get_document", { id }),

  saveProgress: (progress: PdfProgress) => invoke<void>("pdf_save_progress", { progress }),

  renameDocument: (id: string, title: string) =>
    invoke<PdfDocument>("pdf_rename_document", { id, title }),

  moveDocument: (id: string, folderId: string | null) =>
    invoke<PdfDocument>("pdf_move_document", { id, folderId }),

  toggleFavorite: (id: string) => invoke<boolean>("pdf_toggle_favorite", { id }),

  deleteDocument: (id: string, deleteFile = false) =>
    invoke<void>("pdf_delete_document", { id, deleteFile }),

  relinkDocument: (id: string, newPath: string) =>
    invoke<PdfDocument>("pdf_relink_document", { id, newPath }),

  saveThumbnail: (id: string, bytes: Uint8Array) =>
    invoke<string>("pdf_save_thumbnail", { id, bytes: Array.from(bytes) }),

  listFolders: () => invoke<PdfFolder[]>("pdf_list_folders"),

  createFolder: (name: string, parentId?: string | null) =>
    invoke<PdfFolder>("pdf_create_folder", { name, parentId: parentId ?? null }),

  renameFolder: (id: string, name: string) =>
    invoke<PdfFolder>("pdf_rename_folder", { id, name }),

  moveFolder: (id: string, parentId: string | null) =>
    invoke<PdfFolder>("pdf_move_folder", { id, parentId }),

  deleteFolder: (id: string, deleteDocuments = false) =>
    invoke<void>("pdf_delete_folder", { id, deleteDocuments }),

  listAnnotations: (docId: string) => invoke<PdfAnnotation[]>("pdf_list_annotations", { docId }),

  createAnnotation: (input: CreatePdfAnnotationInput) =>
    invoke<PdfAnnotation>("pdf_create_annotation", { input }),

  updateAnnotation: (input: UpdatePdfAnnotationInput) =>
    invoke<PdfAnnotation>("pdf_update_annotation", { input }),

  deleteAnnotation: (id: string) => invoke<void>("pdf_delete_annotation", { id }),

  listBookmarks: (docId: string) => invoke<PdfBookmark[]>("pdf_list_bookmarks", { docId }),

  createBookmark: (docId: string, page: number, title?: string) =>
    invoke<PdfBookmark>("pdf_create_bookmark", { docId, page, title: title ?? "" }),

  updateBookmark: (id: string, title: string) =>
    invoke<PdfBookmark>("pdf_update_bookmark", { id, title }),

  deleteBookmark: (id: string) => invoke<void>("pdf_delete_bookmark", { id }),

  applyPageOps: (params: {
    docId: string;
    ops: PdfPageOpSpec[];
    overwrite: boolean;
    outputPath?: string | null;
    addToFolderId?: string | null;
  }) =>
    invoke<PdfEditOutput>("pdf_apply_page_ops", {
      docId: params.docId,
      ops: params.ops,
      overwrite: params.overwrite,
      outputPath: params.outputPath ?? null,
      addToFolderId: params.addToFolderId ?? null,
    }),

  splitDocument: (params: {
    docId: string;
    rangeSpec: string;
    outputPath: string;
    addToFolderId?: string | null;
  }) =>
    invoke<PdfEditOutput>("pdf_split_document", {
      docId: params.docId,
      rangeSpec: params.rangeSpec,
      outputPath: params.outputPath,
      addToFolderId: params.addToFolderId ?? null,
    }),

  writeExportedFile: (outputPath: string, bytes: Uint8Array, addToFolderId?: string | null) =>
    invoke<PdfEditOutput>("pdf_write_exported_file", {
      outputPath,
      bytes: Array.from(bytes),
      addToFolderId: addToFolderId ?? null,
    }),

  readRawFile: async (path: string): Promise<Uint8Array> => {
    const buf = await invoke<ArrayBuffer>("pdf_read_raw_file", { path });
    return new Uint8Array(buf);
  },

  exportBackup: (outputPath: string) =>
    invoke<PdfBackupReport>("pdf_export_backup", { outputPath }),

  importBackup: (inputPath: string) =>
    invoke<PdfBackupReport>("pdf_import_backup", { inputPath }),

  copyFilePath: (id: string) => invoke<string>("pdf_copy_file_path", { id }),

  copyFile: (id: string) => invoke<string>("pdf_copy_file", { id }),

  onImportProgress: (cb: (p: { done: number; total: number }) => void): Promise<UnlistenFn> =>
    listen<{ done: number; total: number }>("pdf://import-progress", (e) => cb(e.payload)),

  /** Kiểm tra protocol Range hoạt động đúng trên nền tảng hiện tại. */
  async probeRange(docId: string): Promise<RangeProbe> {
    const url = pdfDocUrl(docId);
    const head = await fetch(url, { headers: { Range: "bytes=0-1023" } });
    const headBytes = (await head.arrayBuffer()).byteLength;
    const tail = await fetch(url, { headers: { Range: "bytes=-1024" } });
    const tailBytes = (await tail.arrayBuffer()).byteLength;
    const out = await fetch(url, { headers: { Range: "bytes=999999999999-" } });
    const total = Number(/\/(\d+)$/.exec(head.headers.get("Content-Range") ?? "")?.[1] ?? NaN);
    const magic = new TextDecoder().decode(
      new Uint8Array(await (await fetch(url, { headers: { Range: "bytes=0-4" } })).arrayBuffer()),
    );
    const ok =
      head.status === 206 &&
      headBytes === Math.min(1024, total) &&
      tail.status === 206 &&
      tailBytes === Math.min(1024, total) &&
      out.status === 416 &&
      magic === "%PDF-" &&
      head.headers.get("Accept-Ranges") === "bytes";
    return {
      ok,
      url,
      total,
      headStatus: head.status,
      tailStatus: tail.status,
      outOfRangeStatus: out.status,
      acceptRanges: head.headers.get("Accept-Ranges"),
      contentRange: head.headers.get("Content-Range"),
      magic,
    };
  },
};
