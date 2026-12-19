// Thanh Properties UI (Frontmatter trực quan) ngay trên đầu tài liệu:
// - Đồng bộ 2 chiều với YAML frontmatter qua surgical TextRangePatch (dispatch 1 transaction lên CodeMirror)
// - Giữ nguyên comment, thứ tự khoá và map lồng nhau (khoá `raw` hiển thị chỉ đọc)
// - Sửa `tags` cập nhật tức thì sang Tag Pane qua `patchTabKnowledgeInRam`.

import { useMemo, useState } from "react";
import {
  Calendar,
  CheckSquare,
  ChevronDown,
  ChevronRight,
  Hash,
  List,
  Lock,
  Plus,
  SlidersHorizontal,
  Trash2,
  Type,
  X,
} from "lucide-react";
import {
  buildAddPropertyPatch,
  buildDeletePropertyPatch,
  buildUpdatePropertyPatch,
  parseFrontmatterDocument,
  type FrontmatterEntry,
  type FrontmatterPropKind,
  type TextRangePatch,
} from "../knowledge/frontmatter";

export interface PropertiesBarProps {
  content: string;
  forceOpen?: boolean;
  onApplyPatch: (patch: TextRangePatch) => void;
}

function ChipListEditor({
  items,
  placeholder,
  isTags,
  onChange,
}: {
  items: string[];
  placeholder: string;
  isTags?: boolean;
  onChange: (next: string[]) => void;
}) {
  const [draft, setDraft] = useState("");

  const addDraft = () => {
    const cleaned = draft.trim().replace(/^#/, "");
    if (!cleaned) return;
    if (!items.some((x) => x.toLowerCase() === cleaned.toLowerCase())) {
      onChange([...items, cleaned]);
    }
    setDraft("");
  };

  return (
    <div className="flex flex-wrap items-center gap-1">
      {items.map((item) => (
        <span
          key={item}
          className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] ${
            isTags
              ? "bg-primary/15 text-primary"
              : "bg-muted text-foreground"
          }`}
        >
          {isTags ? `#${item}` : item}
          <button
            type="button"
            onClick={() => onChange(items.filter((x) => x !== item))}
            className="rounded-full hover:bg-black/10 dark:hover:bg-white/10"
            title="Xoá"
          >
            <X className="h-2.5 w-2.5" />
          </button>
        </span>
      ))}
      <input
        type="text"
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === ",") {
            e.preventDefault();
            addDraft();
          } else if (e.key === "Backspace" && !draft && items.length > 0) {
            onChange(items.slice(0, -1));
          }
        }}
        onBlur={addDraft}
        placeholder={placeholder}
        className="w-24 min-w-[72px] flex-1 bg-transparent text-xs outline-none placeholder:text-muted-foreground/70"
      />
    </div>
  );
}

function PropIcon({ kind }: { kind: FrontmatterPropKind }) {
  switch (kind) {
    case "tags":
      return <Hash className="h-3 w-3 shrink-0 text-primary/80" />;
    case "list":
      return <List className="h-3 w-3 shrink-0 text-muted-foreground" />;
    case "boolean":
      return <CheckSquare className="h-3 w-3 shrink-0 text-muted-foreground" />;
    case "date":
      return <Calendar className="h-3 w-3 shrink-0 text-muted-foreground" />;
    case "raw":
      return <Lock className="h-3 w-3 shrink-0 text-amber-500" />;
    default:
      return <Type className="h-3 w-3 shrink-0 text-muted-foreground" />;
  }
}

export function PropertiesBar({ content, forceOpen = false, onApplyPatch }: PropertiesBarProps) {
  const parsed = useMemo(() => parseFrontmatterDocument(content), [content]);
  const [expanded, setExpanded] = useState(false);
  const [adding, setAdding] = useState(false);
  const [newKey, setNewKey] = useState("");
  const [newKind, setNewKind] = useState<Exclude<FrontmatterPropKind, "raw">>("text");

  const isVisible = parsed.hasFrontmatter || forceOpen;
  if (!isVisible) return null;

  const isOpen = expanded || forceOpen;

  const tagEntry = parsed.entries.find((e) => e.kind === "tags");
  const summaryTags = tagEntry && Array.isArray(tagEntry.value) ? tagEntry.value : [];

  const handleUpdate = (entry: FrontmatterEntry, nextVal: string | boolean | string[]) => {
    const patch = buildUpdatePropertyPatch(content, entry.key, nextVal);
    if (patch) onApplyPatch(patch);
  };

  const handleDelete = (key: string) => {
    const patch = buildDeletePropertyPatch(content, key);
    if (patch) onApplyPatch(patch);
  };

  const handleAdd = () => {
    const trimmed = newKey.trim().replace(/[^A-Za-z0-9_-]/g, "");
    if (!trimmed) return;
    const defaultVal: string | boolean | string[] =
      newKind === "boolean"
        ? false
        : newKind === "date"
          ? new Date().toISOString().slice(0, 10)
          : newKind === "tags" || newKind === "list"
            ? []
            : "";
    const patch = buildAddPropertyPatch(content, trimmed, newKind, defaultVal);
    if (patch) onApplyPatch(patch);
    setNewKey("");
    setAdding(false);
    setExpanded(true);
  };

  return (
    <div className="border-b bg-muted/20 px-3 py-1.5 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          className="inline-flex items-center gap-1.5 font-medium text-muted-foreground hover:text-foreground"
        >
          {isOpen ? (
            <ChevronDown className="h-3.5 w-3.5" />
          ) : (
            <ChevronRight className="h-3.5 w-3.5" />
          )}
          <SlidersHorizontal className="h-3 w-3" />
          <span>Thuộc tính ({parsed.entries.length})</span>
        </button>

        {!isOpen && summaryTags.length > 0 && (
          <div className="flex flex-wrap items-center gap-1">
            {summaryTags.slice(0, 6).map((t) => (
              <span
                key={t}
                className="rounded-full bg-primary/12 px-1.5 py-0.5 text-[10px] text-primary"
              >
                #{t}
              </span>
            ))}
            {summaryTags.length > 6 && (
              <span className="text-[10px] text-muted-foreground">+{summaryTags.length - 6}</span>
            )}
          </div>
        )}

        {isOpen && (
          <button
            type="button"
            onClick={() => setAdding((v) => !v)}
            className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] text-muted-foreground hover:bg-accent hover:text-foreground"
          >
            <Plus className="h-3 w-3" />
            Thêm thuộc tính
          </button>
        )}
      </div>

      {isOpen && (
        <div className="mt-2 space-y-1.5">
          {parsed.entries.map((entry) => (
            <div
              key={entry.key}
              className="group grid grid-cols-[130px_1fr_auto] items-center gap-2 rounded px-1.5 py-1 hover:bg-muted/50"
            >
              <div className="flex min-w-0 items-center gap-1.5 font-mono text-[11px] text-muted-foreground">
                <PropIcon kind={entry.kind} />
                <span className="truncate" title={entry.key}>
                  {entry.key}
                </span>
              </div>

              <div className="min-w-0">
                {entry.kind === "tags" || entry.kind === "list" ? (
                  <ChipListEditor
                    items={Array.isArray(entry.value) ? entry.value : []}
                    placeholder={entry.kind === "tags" ? "Thêm tag..." : "Thêm mục..."}
                    isTags={entry.kind === "tags"}
                    onChange={(next) => handleUpdate(entry, next)}
                  />
                ) : entry.kind === "boolean" ? (
                  <label className="inline-flex cursor-pointer items-center gap-1.5 text-[11px]">
                    <input
                      type="checkbox"
                      checked={Boolean(entry.value)}
                      onChange={(e) => handleUpdate(entry, e.target.checked)}
                      className="h-3.5 w-3.5 accent-primary"
                    />
                    <span className="text-muted-foreground">
                      {entry.value ? "true" : "false"}
                    </span>
                  </label>
                ) : entry.kind === "date" ? (
                  <input
                    type="date"
                    value={String(entry.value)}
                    onChange={(e) => handleUpdate(entry, e.target.value)}
                    className="rounded border bg-background px-1.5 py-0.5 text-[11px] outline-none focus:border-primary"
                  />
                ) : entry.kind === "raw" ? (
                  <span
                    className="inline-block max-w-full truncate rounded bg-muted px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground"
                    title="Thuộc tính YAML phức tạp (chỉ đọc để bảo toàn nguyên vẹn định dạng)"
                  >
                    Chỉ đọc (YAML phức tạp)
                  </span>
                ) : (
                  <input
                    type="text"
                    value={String(entry.value)}
                    onChange={(e) => handleUpdate(entry, e.target.value)}
                    className="w-full rounded border border-transparent bg-transparent px-1 py-0.5 text-xs outline-none hover:border-border focus:border-primary focus:bg-background"
                  />
                )}
              </div>

              <div className="w-5 text-right">
                {entry.kind !== "raw" && (
                  <button
                    type="button"
                    onClick={() => handleDelete(entry.key)}
                    className="rounded p-0.5 text-muted-foreground opacity-0 transition-opacity hover:text-destructive group-hover:opacity-100"
                    title={`Xoá thuộc tính "${entry.key}"`}
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                )}
              </div>
            </div>
          ))}

          {adding && (
            <div className="flex flex-wrap items-center gap-1.5 rounded-md border bg-background p-1.5">
              <input
                type="text"
                value={newKey}
                onChange={(e) => setNewKey(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") handleAdd();
                  if (e.key === "Escape") setAdding(false);
                }}
                placeholder="Tên khoá (vd: tags, status, date)"
                autoFocus
                className="min-w-[140px] flex-1 rounded border px-2 py-1 text-xs outline-none focus:border-primary"
              />
              <select
                value={newKind}
                onChange={(e) =>
                  setNewKind(e.target.value as Exclude<FrontmatterPropKind, "raw">)
                }
                className="rounded border bg-background px-1.5 py-1 text-xs outline-none"
              >
                <option value="text">Văn bản</option>
                <option value="tags">Thẻ (tags)</option>
                <option value="list">Danh sách</option>
                <option value="date">Ngày</option>
                <option value="boolean">Checkbox</option>
              </select>
              <button
                type="button"
                onClick={handleAdd}
                className="rounded bg-primary px-2 py-1 text-[11px] font-medium text-primary-foreground hover:bg-primary/90"
              >
                Thêm
              </button>
              <button
                type="button"
                onClick={() => setAdding(false)}
                className="rounded px-1.5 py-1 text-[11px] text-muted-foreground hover:bg-accent"
              >
                Huỷ
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
