-- Migration 005: Independent Markdown Workspace (Vault/Link + Git Repos + Multi-tab)
-- Toàn bộ dùng tiền tố md_ và idempotent (IF NOT EXISTS), độc lập hoàn toàn với EPUB / PDF / Checklist.

-- 1. Cây thư mục ảo cho tài liệu Markdown độc lập (Loại 1)
CREATE TABLE IF NOT EXISTS md_folders (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  parent_id TEXT,
  sort INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  deleted_at INTEGER,
  FOREIGN KEY (parent_id) REFERENCES md_folders(id) ON DELETE CASCADE
);

-- 2. Tài liệu Markdown độc lập (Loại 1: Vault cố định hoặc Link file lẻ)
CREATE TABLE IF NOT EXISTS md_documents (
  id TEXT PRIMARY KEY,
  folder_id TEXT,
  title TEXT NOT NULL,
  storage_mode TEXT NOT NULL DEFAULT 'vault' CHECK (storage_mode IN ('vault', 'link')),
  file_path TEXT NOT NULL,
  is_favorite INTEGER NOT NULL DEFAULT 0,
  word_count INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  last_opened_at INTEGER,
  updated_at INTEGER NOT NULL,
  deleted_at INTEGER,
  FOREIGN KEY (folder_id) REFERENCES md_folders(id) ON DELETE SET NULL
);

-- 3. Danh sách Repo / Thư mục dự án đã gắn (Loại 2)
CREATE TABLE IF NOT EXISTS md_repos (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  root_path TEXT UNIQUE NOT NULL,
  is_git INTEGER NOT NULL DEFAULT 0,
  sort INTEGER NOT NULL DEFAULT 0,
  expanded INTEGER NOT NULL DEFAULT 1,
  show_all_files INTEGER NOT NULL DEFAULT 0,
  added_at INTEGER NOT NULL,
  last_opened_at INTEGER,
  updated_at INTEGER NOT NULL,
  deleted_at INTEGER
);

-- 4. Khôi phục phiên làm việc Multi-tab & vị trí con trỏ/cuộn
CREATE TABLE IF NOT EXISTS md_open_tabs (
  id TEXT PRIMARY KEY,
  source_kind TEXT NOT NULL CHECK (source_kind IN ('standalone', 'repo')),
  doc_id TEXT,
  repo_id TEXT,
  rel_path TEXT,
  view_mode TEXT NOT NULL DEFAULT 'split' CHECK (view_mode IN ('editor', 'split', 'preview')),
  cursor_line INTEGER NOT NULL DEFAULT 1,
  cursor_col INTEGER NOT NULL DEFAULT 1,
  scroll_top REAL NOT NULL DEFAULT 0,
  sort INTEGER NOT NULL DEFAULT 0,
  is_active INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL
);

-- 5. Cài đặt riêng cho phân hệ Markdown (key-value)
CREATE TABLE IF NOT EXISTS md_settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);

-- 6. Tuỳ chọn theo từng file trong Repo (Auto-save riêng từng file)
CREATE TABLE IF NOT EXISTS md_file_prefs (
  repo_id TEXT NOT NULL,
  rel_path TEXT NOT NULL,
  autosave INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (repo_id, rel_path),
  FOREIGN KEY (repo_id) REFERENCES md_repos(id) ON DELETE CASCADE
);

-- 7. Từ khoá viết tắt (Text Expansion)
CREATE TABLE IF NOT EXISTS md_snippets (
  id TEXT PRIMARY KEY,
  keyword TEXT NOT NULL UNIQUE,
  kind TEXT NOT NULL DEFAULT 'text' CHECK (kind IN ('text', 'command')),
  body TEXT NOT NULL,
  allow_in_code INTEGER NOT NULL DEFAULT 0,
  is_enabled INTEGER NOT NULL DEFAULT 1,
  is_builtin INTEGER NOT NULL DEFAULT 0,
  use_count INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_md_folders_parent ON md_folders(parent_id);
CREATE INDEX IF NOT EXISTS idx_md_documents_folder ON md_documents(folder_id);
CREATE INDEX IF NOT EXISTS idx_md_documents_last_opened ON md_documents(last_opened_at);
CREATE INDEX IF NOT EXISTS idx_md_open_tabs_sort ON md_open_tabs(sort);

