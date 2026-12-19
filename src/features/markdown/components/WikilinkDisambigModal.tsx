// Modal chọn nhanh khi wikilink `[[tên]]` khớp nhiều ghi chú có cùng khoảng cách thư mục.

import { useEffect, useState } from "react";
import { FileText, FolderGit2, X } from "lucide-react";
import type { MdIndexedNote } from "@/lib/markdownApi";

export interface WikilinkDisambigModalProps {
  target: string;
  candidates: MdIndexedNote[];
  onSelect: (note: MdIndexedNote) => void;
  onClose: () => void;
}

export function WikilinkDisambigModal({
  target,
  candidates,
  onSelect,
  onClose,
}: WikilinkDisambigModalProps) {
  const [selectedIdx, setSelectedIdx] = useState(0);

  useEffect(() => {
    setSelectedIdx(0);
  }, [target, candidates]);

  useEffect(() => {
    if (candidates.length === 0) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      } else if (e.key === "ArrowDown") {
        e.preventDefault();
        setSelectedIdx((i) => (i + 1) % candidates.length);
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        setSelectedIdx((i) => (i - 1 + candidates.length) % candidates.length);
      } else if (e.key === "Enter") {
        e.preventDefault();
        const chosen = candidates[selectedIdx];
        if (chosen) onSelect(chosen);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [candidates, selectedIdx, onSelect, onClose]);

  if (candidates.length === 0) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 backdrop-blur-[1px]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-md overflow-hidden rounded-xl border bg-popover text-popover-foreground shadow-2xl">
        <div className="flex items-center justify-between border-b px-3.5 py-2.5">
          <div className="min-w-0">
            <h3 className="truncate text-sm font-semibold">Chọn tài liệu cho [[{target}]]</h3>
            <p className="text-[11px] text-muted-foreground">
              Có {candidates.length} ghi chú trùng tên ở khoảng cách tương đương
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded p-1 text-muted-foreground hover:bg-accent hover:text-foreground"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="max-h-72 overflow-y-auto p-1.5">
          {candidates.map((note, idx) => (
            <button
              key={note.key}
              type="button"
              onMouseEnter={() => setSelectedIdx(idx)}
              onClick={() => onSelect(note)}
              className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left transition-colors ${
                idx === selectedIdx ? "bg-accent text-accent-foreground" : "hover:bg-accent/50"
              }`}
            >
              <div className="flex min-w-0 items-center gap-2">
                {note.sourceKind === "repo" ? (
                  <FolderGit2 className="h-4 w-4 shrink-0 text-sky-500" />
                ) : (
                  <FileText className="h-4 w-4 shrink-0 text-amber-500" />
                )}
                <div className="min-w-0">
                  <div className="truncate text-sm font-medium">{note.title}</div>
                  {note.relPath && (
                    <div className="truncate text-[11px] text-muted-foreground">{note.relPath}</div>
                  )}
                </div>
              </div>
              <span className="shrink-0 rounded bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground">
                {note.sourceLabel}
              </span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
