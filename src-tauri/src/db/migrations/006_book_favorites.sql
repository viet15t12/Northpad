-- Migration 006: Add is_favorite flag to books

ALTER TABLE books ADD COLUMN is_favorite INTEGER NOT NULL DEFAULT 0;
