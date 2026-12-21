import { useEffect, useMemo, useState } from "react";
import {
  Bookmark,
  BookOpen,
  Download,
  Eye,
  EyeOff,
  FileText,
  Highlighter,
  Plus,
  Search,
  StickyNote,
  Trash2,
  X,
} from "lucide-react";
import { MarkdownEditor, MarkdownPreview } from "@/components/MarkdownEditor";
import { TagInput } from "@/components/TagInput";
import type { ColorLabel, Highlight, Note } from "@/lib/api";

export type ReaderPanelTab = "highlights" | "bookmarks" | "notes";

interface HighlightsPanelProps {
  bookId: string;
  bookTitle: string;
  currentCfi: string | null;
  currentChapter: string;
  highlights: Highlight[];
  notes: Note[];
  colorLabels: ColorLabel[];
  allTagNames: string[];
  activeTab: ReaderPanelTab;
  editingHighlightNoteForId: string | null;
  highlightsVisible: boolean;
  onToggleHighlightsVisible: () => void;
  onChangeTab: (tab: ReaderPanelTab) => void;
  onClearEditingHighlightNote: () => void;
  onJump: (cfiRange: string) => void;
  onChangeColor: (id: string, color: string) => void;
  onDeleteHighlight: (id: string) => void;
  onSetHighlightTags: (id: string, tags: string[]) => void;
  onSaveHighlightNote: (highlight: Highlight, existingNote: Note | null, bodyMd: string) => Promise<void>;
  onCreateBookmark: (title: string) => Promise<void>;
  onCreateFreeNote: (type: "book" | "chapter", title: string, bodyMd: string, tags: string[]) => Promise<void>;
  onUpdateNote: (id: string, title: string | null, bodyMd: string, tags: string[]) => Promise<void>;
  onDeleteNote: (id: string) => Promise<void>;
  onExportMarkdown: () => Promise<void>;
  onClose: () => void;
  style?: React.CSSProperties;
  isDark?: boolean;
}

const STYLE_LABELS: Record<string, string> = {
  highlight: "Nền tô",
  underline: "Gạch chân",
  squiggly: "Lượn sóng",
};

export function HighlightsPanel({
  currentCfi,
  currentChapter,
  highlights,
  notes,
  colorLabels,
  allTagNames,
  activeTab,
  editingHighlightNoteForId,
  highlightsVisible,
  onToggleHighlightsVisible,
  onChangeTab,
  onClearEditingHighlightNote,
  onJump,
  onChangeColor,
  onDeleteHighlight,
  onSetHighlightTags,
  onSaveHighlightNote,
  onCreateBookmark,
  onCreateFreeNote,
  onUpdateNote,
  onDeleteNote,
  onExportMarkdown,
  onClose,
  style,
  isDark = false,
}: HighlightsPanelProps) {
  const hoverBtn = isDark ? "hover:bg-white/10" : "hover:bg-black/5";
  const hoverRow = isDark ? "hover:bg-white/5" : "hover:bg-black/5";
  const subtleTint = isDark ? "bg-white/5" : "bg-black/5";
  const tagBg = isDark ? "bg-white/15" : "bg-black/10";
  const [query, setQuery] = useState("");
  const [colorFilter, setColorFilter] = useState<string>("all");
  const [chapterFilter, setChapterFilter] = useState<string>("all");

  // Highlight note inline editor state
  const [openHlNoteId, setOpenHlNoteId] = useState<string | null>(editingHighlightNoteForId);
  const [hlNoteDraft, setHlNoteDraft] = useState("");

  // Bookmark form state
  const [bookmarkTitle, setBookmarkTitle] = useState("");

  // Free note (book / chapter) form state
  const [showNewNoteForm, setShowNewNoteForm] = useState(false);
  const [newNoteType, setNewNoteType] = useState<"chapter" | "book">("chapter");
  const [newNoteTitle, setNewNoteTitle] = useState("");
  const [newNoteBody, setNewNoteBody] = useState("");
  const [newNoteTags, setNewNoteTags] = useState<string[]>([]);

  // Edit existing free note state
  const [editingNoteId, setEditingNoteId] = useState<string | null>(null);
  const [editNoteTitle, setEditNoteTitle] = useState("");
  const [editNoteBody, setEditNoteBody] = useState("");
  const [editNoteTags, setEditNoteTags] = useState<string[]>([]);

  const colorMap = useMemo(
    () => new Map(colorLabels.map((c) => [c.color, c])),
    [colorLabels],
  );

  const highlightNotesByHlId = useMemo(() => {
    const map = new Map<string, Note>();
    for (const n of notes) {
      if (n.type === "highlight_note" && n.highlightId) {
        map.set(n.highlightId, n);
      }
    }
    return map;
  }, [notes]);

  const bookmarks = useMemo(
    () => notes.filter((n) => n.type === "bookmark"),
    [notes],
  );

  const freeNotes = useMemo(
    () => notes.filter((n) => n.type === "book" || n.type === "chapter"),
    [notes],
  );

  useEffect(() => {
    if (editingHighlightNoteForId) {
      setOpenHlNoteId(editingHighlightNoteForId);
      const existing = highlightNotesByHlId.get(editingHighlightNoteForId);
      setHlNoteDraft(existing?.bodyMd ?? "");
    }
  }, [editingHighlightNoteForId, highlightNotesByHlId]);

  const chapters = useMemo(() => {
    const set = new Set<string>();
    for (const h of highlights) {
      if (h.chapter) set.add(h.chapter);
    }
    return Array.from(set);
  }, [highlights]);

  const filteredHighlights = useMemo(() => {
    const q = query.trim().toLowerCase();
    return highlights.filter((h) => {
      if (colorFilter !== "all" && h.color !== colorFilter) return false;
      if (chapterFilter !== "all" && (h.chapter ?? "") !== chapterFilter) return false;
      if (!q) return true;
      const attachedNote = highlightNotesByHlId.get(h.id);
      return (
        (h.quote ?? "").toLowerCase().includes(q) ||
        (h.chapter ?? "").toLowerCase().includes(q) ||
        h.tags.some((t) => t.toLowerCase().includes(q)) ||
        (attachedNote?.bodyMd ?? "").toLowerCase().includes(q)
      );
    });
  }, [highlights, query, colorFilter, chapterFilter, highlightNotesByHlId]);

  const openHighlightNoteEditor = (h: Highlight) => {
    const existing = highlightNotesByHlId.get(h.id) ?? null;
    setOpenHlNoteId(h.id);
    setHlNoteDraft(existing?.bodyMd ?? "");
  };

  const handleSaveHlNote = async (h: Highlight) => {
    const existing = highlightNotesByHlId.get(h.id) ?? null;
    await onSaveHighlightNote(h, existing, hlNoteDraft);
    setOpenHlNoteId(null);
    onClearEditingHighlightNote();
  };

  const handleSubmitBookmark = async (e: React.FormEvent) => {
    e.preventDefault();
    const label = bookmarkTitle.trim() || currentChapter || "Trang đánh dấu";
    await onCreateBookmark(label);
    setBookmarkTitle("");
  };

  const handleSubmitNewFreeNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newNoteBody.trim() && !newNoteTitle.trim()) return;
    await onCreateFreeNote(
      newNoteType,
      newNoteTitle.trim() || (newNoteType === "chapter" ? currentChapter || "Ghi chú chương" : "Ghi chú sách"),
      newNoteBody,
      newNoteTags,
    );
    setNewNoteTitle("");
    setNewNoteBody("");
    setNewNoteTags([]);
    setShowNewNoteForm(false);
  };

  const startEditFreeNote = (n: Note) => {
    setEditingNoteId(n.id);
    setEditNoteTitle(n.title ?? "");
    setEditNoteBody(n.bodyMd);
    setEditNoteTags(n.tags);
  };

  const saveEditFreeNote = async (id: string) => {
    await onUpdateNote(id, editNoteTitle.trim() || null, editNoteBody, editNoteTags);
    setEditingNoteId(null);
  };

  return (
    <aside
      style={style}
      className="flex h-full w-88 shrink-0 flex-col border-l"
    >
      {/* Header */}
      <div className="flex items-center justify-between border-b px-3 py-2.5">
        <span className="text-sm font-semibold">Highlight &amp; Ghi chú</span>
        <div className="flex items-center gap-1">
          <button
            type="button"
            title={highlightsVisible ? "Ẩn highlight trên trang" : "Hiện highlight trên trang"}
            aria-label="Hiển thị highlight trên trang"
            aria-pressed={highlightsVisible}
            onClick={onToggleHighlightsVisible}
            className={`rounded p-1.5 ${hoverBtn} ${
              highlightsVisible ? "opacity-75 hover:opacity-100" : "text-amber-500 opacity-100"
            }`}
          >
            {highlightsVisible ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
          </button>
          <button
            type="button"
            title="Xuất Markdown cho sách này"
            aria-label="Xuất Markdown"
            onClick={() => void onExportMarkdown()}
            className={`rounded p-1.5 opacity-75 ${hoverBtn} hover:opacity-100`}
          >
            <Download className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            aria-label="Đóng panel"
            onClick={onClose}
            className="rounded p-1 opacity-70 hover:opacity-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Tabs */}
      <div className="grid grid-cols-3 border-b text-xs font-medium">
        <button
          type="button"
          onClick={() => onChangeTab("highlights")}
          className={`flex items-center justify-center gap-1 py-2 border-b-2 transition-colors ${
            activeTab === "highlights"
              ? "border-orange-500 opacity-100"
              : "border-transparent opacity-65 hover:opacity-100"
          }`}
        >
          <Highlighter className="h-3.5 w-3.5" />
          <span>Highlight ({highlights.length})</span>
        </button>
        <button
          type="button"
          onClick={() => onChangeTab("bookmarks")}
          className={`flex items-center justify-center gap-1 py-2 border-b-2 transition-colors ${
            activeTab === "bookmarks"
              ? "border-orange-500 opacity-100"
              : "border-transparent opacity-65 hover:opacity-100"
          }`}
        >
          <Bookmark className="h-3.5 w-3.5" />
          <span>Bookmark ({bookmarks.length})</span>
        </button>
        <button
          type="button"
          onClick={() => onChangeTab("notes")}
          className={`flex items-center justify-center gap-1 py-2 border-b-2 transition-colors ${
            activeTab === "notes"
              ? "border-orange-500 opacity-100"
              : "border-transparent opacity-65 hover:opacity-100"
          }`}
        >
          <FileText className="h-3.5 w-3.5" />
          <span>Ghi chú ({freeNotes.length})</span>
        </button>
      </div>

      {/* TAB 1: HIGHLIGHTS */}
      {activeTab === "highlights" && (
        <>
          <div className="space-y-2 border-b p-3">
            <div className="relative">
              <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 opacity-55" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Tìm trích dẫn, ghi chú, tag..."
                className="h-8 w-full rounded-md border border-current/15 bg-transparent pr-2.5 pl-8 text-xs outline-none focus:border-orange-500"
              />
            </div>

            <div className="flex flex-wrap items-center gap-1">
              <button
                type="button"
                onClick={() => setColorFilter("all")}
                className={`rounded-full border px-2 py-0.5 text-[11px] font-medium ${
                  colorFilter === "all"
                    ? "border-orange-500 bg-orange-500/15"
                    : "border-current/15 opacity-75"
                }`}
              >
                Tất cả
              </button>
              {colorLabels.map((c) => (
                <button
                  key={c.color}
                  type="button"
                  title={c.label}
                  onClick={() => setColorFilter(colorFilter === c.color ? "all" : c.color)}
                  className={`flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] ${
                    colorFilter === c.color
                      ? "border-orange-500 bg-orange-500/15 font-medium"
                      : "border-current/15 opacity-80"
                  }`}
                >
                  <span
                    className="h-2.5 w-2.5 rounded-full border border-black/15"
                    style={{ backgroundColor: c.hex }}
                  />
                  <span className="max-w-[64px] truncate">{c.label}</span>
                </button>
              ))}
            </div>

            {chapters.length > 0 && (
              <select
                value={chapterFilter}
                onChange={(e) => setChapterFilter(e.target.value)}
                aria-label="Lọc theo chương"
                className="h-8 w-full rounded-md border border-current/15 bg-transparent px-2 text-xs outline-none"
              >
                <option value="all">Tất cả các chương</option>
                {chapters.map((ch) => (
                  <option key={ch} value={ch}>
                    {ch}
                  </option>
                ))}
              </select>
            )}
          </div>

          <div className="flex-1 overflow-y-auto p-3 space-y-2.5">
            {filteredHighlights.length === 0 ? (
              <p className="py-8 text-center text-xs opacity-65">
                {highlights.length === 0
                  ? "Bôi đen đoạn văn bản trong sách để tạo highlight."
                  : "Không có highlight nào khớp bộ lọc."}
              </p>
            ) : (
              filteredHighlights.map((h) => {
                const c = colorMap.get(h.color);
                const attachedNote = highlightNotesByHlId.get(h.id) ?? null;
                const isEditingNote = openHlNoteId === h.id;

                return (
                  <div
                    key={h.id}
                    className={`group rounded-lg border border-current/15 p-3 space-y-2 transition-colors ${hoverRow}`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => onJump(h.cfiRange)}
                        className="flex items-center gap-1.5 min-w-0 text-left"
                      >
                        <span
                          className="h-2.5 w-2.5 shrink-0 rounded-full border border-black/15"
                          style={{ backgroundColor: c?.hex ?? "#FDE047" }}
                        />
                        <span className="truncate text-[11px] font-medium opacity-85">
                          {c?.label ?? h.color}
                        </span>
                        <span className="text-[10px] opacity-50">
                          · {STYLE_LABELS[h.style] ?? h.style}
                        </span>
                      </button>

                      <div className="flex items-center gap-0.5">
                        <button
                          type="button"
                          title={attachedNote ? "Sửa ghi chú" : "Thêm ghi chú"}
                          onClick={() => openHighlightNoteEditor(h)}
                          className="rounded p-1 opacity-70 hover:opacity-100"
                        >
                          <StickyNote className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          aria-label="Xoá highlight"
                          onClick={() => onDeleteHighlight(h.id)}
                          className="rounded p-1 text-red-500 opacity-0 transition-opacity group-hover:opacity-100"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>

                    <blockquote
                      onClick={() => onJump(h.cfiRange)}
                      style={{ borderLeftColor: c?.hex ?? "#FDE047" }}
                      className="cursor-pointer line-clamp-4 border-l-2 pl-2.5 text-xs leading-relaxed"
                    >
                      {h.quote || "(Đoạn đánh dấu)"}
                    </blockquote>

                    {/* Attached Highlight Note */}
                    {isEditingNote ? (
                      <div className="space-y-2 pt-1">
                        <MarkdownEditor
                          value={hlNoteDraft}
                          onChange={setHlNoteDraft}
                          rows={3}
                          placeholder="Ghi chú cho đoạn highlight này..."
                        />
                        <div className="flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              setOpenHlNoteId(null);
                              onClearEditingHighlightNote();
                            }}
                            className="rounded border border-current/20 px-2.5 py-1 text-[11px]"
                          >
                            Huỷ
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleSaveHlNote(h)}
                            className="rounded bg-orange-600 px-2.5 py-1 text-[11px] font-medium text-white"
                          >
                            Lưu ghi chú
                          </button>
                        </div>
                      </div>
                    ) : attachedNote && attachedNote.bodyMd.trim() ? (
                      <div
                        onClick={() => openHighlightNoteEditor(h)}
                        className={`cursor-pointer rounded-md ${subtleTint} p-2`}
                      >
                        <MarkdownPreview content={attachedNote.bodyMd} />
                      </div>
                    ) : null}

                    {/* Tags */}
                    <TagInput
                      tags={h.tags}
                      suggestions={allTagNames}
                      onChange={(next) => onSetHighlightTags(h.id, next)}
                      compact
                    />

                    <div className="flex items-center justify-between gap-2 pt-0.5">
                      <span className="truncate text-[11px] opacity-60">
                        {h.chapter || "Không rõ chương"}
                      </span>

                      <div className="flex items-center gap-1 opacity-0 transition-opacity group-hover:opacity-100">
                        {colorLabels.map((opt) => (
                          <button
                            key={opt.color}
                            type="button"
                            title={`Đổi sang ${opt.label}`}
                            onClick={() => onChangeColor(h.id, opt.color)}
                            style={{ backgroundColor: opt.hex }}
                            className={`h-3 w-3 rounded-full border border-black/15 ${
                              h.color === opt.color ? "ring-1 ring-orange-500" : ""
                            }`}
                          />
                        ))}
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </>
      )}

      {/* TAB 2: BOOKMARKS */}
      {activeTab === "bookmarks" && (
        <div className="flex flex-1 flex-col overflow-hidden">
          <form onSubmit={(e) => void handleSubmitBookmark(e)} className="border-b p-3 space-y-2">
            <input
              type="text"
              value={bookmarkTitle}
              onChange={(e) => setBookmarkTitle(e.target.value)}
              placeholder={currentChapter ? `Tên bookmark (${currentChapter})...` : "Tên bookmark (tuỳ chọn)..."}
              className="h-8 w-full rounded-md border border-current/20 bg-transparent px-2.5 text-xs outline-none focus:border-orange-500"
            />
            <button
              type="submit"
              disabled={!currentCfi}
              className={`flex w-full items-center justify-center gap-1.5 rounded-md border border-current/20 py-1.5 text-xs font-medium ${hoverBtn} disabled:opacity-50`}
            >
              <Bookmark className="h-3.5 w-3.5" />
              <span>Đánh dấu vị trí hiện tại</span>
            </button>
          </form>

          <div className="flex-1 overflow-y-auto p-3 space-y-2">
            {bookmarks.length === 0 ? (
              <p className="py-8 text-center text-xs opacity-65">
                Chưa có bookmark nào cho cuốn sách này.
              </p>
            ) : (
              bookmarks.map((bm) => (
                <div
                  key={bm.id}
                  className={`group flex items-start justify-between gap-2 rounded-lg border border-current/15 p-3 ${hoverRow}`}
                >
                  <button
                    type="button"
                    onClick={() => bm.cfi && onJump(bm.cfi)}
                    className="min-w-0 flex-1 text-left"
                  >
                    <p className="truncate text-xs font-medium">
                      {bm.title || "Trang đánh dấu"}
                    </p>
                    {bm.chapter && (
                      <p className="mt-0.5 truncate text-[11px] opacity-60">{bm.chapter}</p>
                    )}
                  </button>
                  <button
                    type="button"
                    aria-label="Xoá bookmark"
                    onClick={() => void onDeleteNote(bm.id)}
                    className="rounded p-1 text-red-500 opacity-0 transition-opacity group-hover:opacity-100"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* TAB 3: FREE BOOK / CHAPTER NOTES */}
      {activeTab === "notes" && (
        <div className="flex flex-1 flex-col overflow-hidden">
          <div className="border-b p-3">
            {!showNewNoteForm ? (
              <button
                type="button"
                onClick={() => setShowNewNoteForm(true)}
                className={`flex w-full items-center justify-center gap-1.5 rounded-md border border-current/20 py-1.5 text-xs font-medium ${hoverBtn}`}
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Tạo ghi chú mới</span>
              </button>
            ) : (
              <form onSubmit={(e) => void handleSubmitNewFreeNote(e)} className="space-y-2">
                <div className="grid grid-cols-2 gap-1.5 text-xs">
                  <button
                    type="button"
                    onClick={() => setNewNoteType("chapter")}
                    className={`rounded border py-1 ${
                      newNoteType === "chapter" ? "border-orange-500 bg-orange-500/15 font-medium" : "border-current/20 opacity-75"
                    }`}
                  >
                    Theo chương
                  </button>
                  <button
                    type="button"
                    onClick={() => setNewNoteType("book")}
                    className={`rounded border py-1 ${
                      newNoteType === "book" ? "border-orange-500 bg-orange-500/15 font-medium" : "border-current/20 opacity-75"
                    }`}
                  >
                    Cả cuốn sách
                  </button>
                </div>

                <input
                  type="text"
                  value={newNoteTitle}
                  onChange={(e) => setNewNoteTitle(e.target.value)}
                  placeholder={
                    newNoteType === "chapter"
                      ? `Tiêu đề (${currentChapter || "Chương hiện tại"})...`
                      : "Tiêu đề ghi chú sách..."
                  }
                  className="h-8 w-full rounded-md border border-current/20 bg-transparent px-2.5 text-xs outline-none focus:border-orange-500"
                />

                <MarkdownEditor
                  value={newNoteBody}
                  onChange={setNewNoteBody}
                  rows={4}
                />

                <TagInput
                  tags={newNoteTags}
                  suggestions={allTagNames}
                  onChange={setNewNoteTags}
                  compact
                />

                <div className="flex items-center justify-end gap-1.5">
                  <button
                    type="button"
                    onClick={() => setShowNewNoteForm(false)}
                    className="rounded border border-current/20 px-2.5 py-1 text-[11px]"
                  >
                    Huỷ
                  </button>
                  <button
                    type="submit"
                    className="rounded bg-orange-600 px-2.5 py-1 text-[11px] font-medium text-white"
                  >
                    Lưu
                  </button>
                </div>
              </form>
            )}
          </div>

          <div className="flex-1 overflow-y-auto p-3 space-y-2.5">
            {freeNotes.length === 0 ? (
              <p className="py-8 text-center text-xs opacity-65">
                Chưa có ghi chú tự do hay ghi chú chương nào.
              </p>
            ) : (
              freeNotes.map((n) => {
                const isEditing = editingNoteId === n.id;
                return (
                  <div
                    key={n.id}
                    className="group rounded-lg border border-current/15 p-3 space-y-2"
                  >
                    {isEditing ? (
                      <div className="space-y-2">
                        <input
                          type="text"
                          value={editNoteTitle}
                          onChange={(e) => setEditNoteTitle(e.target.value)}
                          className="h-8 w-full rounded border border-current/20 bg-transparent px-2 text-xs outline-none"
                        />
                        <MarkdownEditor
                          value={editNoteBody}
                          onChange={setEditNoteBody}
                          rows={4}
                        />
                        <TagInput
                          tags={editNoteTags}
                          suggestions={allTagNames}
                          onChange={setEditNoteTags}
                          compact
                        />
                        <div className="flex justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => setEditingNoteId(null)}
                            className="rounded border border-current/20 px-2 py-1 text-[11px]"
                          >
                            Huỷ
                          </button>
                          <button
                            type="button"
                            onClick={() => void saveEditFreeNote(n.id)}
                            className="rounded bg-orange-600 px-2 py-1 text-[11px] font-medium text-white"
                          >
                            Lưu
                          </button>
                        </div>
                      </div>
                    ) : (
                      <>
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <BookOpen className="h-3 w-3 shrink-0 opacity-60" />
                              <span className="truncate text-xs font-semibold">
                                {n.title || (n.type === "chapter" ? "Ghi chú chương" : "Ghi chú sách")}
                              </span>
                            </div>
                            <p className="text-[10px] opacity-55">
                              {n.type === "chapter"
                                ? `Chương · ${n.chapter || "Không rõ"}`
                                : "Ghi chú cả sách"}
                            </p>
                          </div>
                          <div className="flex items-center gap-0.5">
                            <button
                              type="button"
                              onClick={() => startEditFreeNote(n)}
                              className="rounded px-1.5 py-0.5 text-[11px] opacity-70 hover:opacity-100"
                            >
                              Sửa
                            </button>
                            <button
                              type="button"
                              aria-label="Xoá ghi chú"
                              onClick={() => void onDeleteNote(n.id)}
                              className="rounded p-1 text-red-500 opacity-0 group-hover:opacity-100"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>

                        <MarkdownPreview content={n.bodyMd} />

                        {n.tags.length > 0 && (
                          <div className="flex flex-wrap gap-1 pt-0.5">
                            {n.tags.map((t) => (
                              <span
                                key={t}
                                className={`rounded-full ${tagBg} px-2 py-0.5 text-[10px]`}
                              >
                                #{t}
                              </span>
                            ))}
                          </div>
                        )}
                      </>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}
    </aside>
  );
}
