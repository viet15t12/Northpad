import { useMemo, useState } from "react";
import {
  BookOpen,
  Check,
  ChevronDown,
  ChevronRight,
  Folder,
  FolderOpen,
  Heart,
  Pencil,
  Plus,
  Trash2,
  X,
} from "lucide-react";
import type { Book, Category } from "@/features/library/api";
import {
  encodeDropTarget,
  type BookDropTarget,
} from "@/features/library/hooks/useBookDrag";
import {
  buildCategoryTree,
  getDescendantIds,
  type CategorySelection,
  type CategoryTreeNode,
} from "@/features/library/utils/categoryTree";
import { resolveCoverUrl } from "@/lib/api";

export interface SidebarProps {
  categories: Category[];
  books: Book[];
  selected: CategorySelection;
  isBookDragging?: boolean;
  activeDropTarget?: BookDropTarget | null;
  onSelect: (selection: CategorySelection) => void;
  onCreateCategory: (name: string, parentId: string | null) => Promise<void>;
  onRenameCategory: (id: string, name: string) => Promise<void>;
  onDeleteCategory: (id: string) => Promise<void>;
}

export function Sidebar({
  categories,
  books,
  selected,
  isBookDragging = false,
  activeDropTarget = null,
  onSelect,
  onCreateCategory,
  onRenameCategory,
  onDeleteCategory,
}: SidebarProps) {
  const [shelvesOpen, setShelvesOpen] = useState(true);
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set(categories.map((c) => c.id)));
  const [addingParentId, setAddingParentId] = useState<string | null | undefined>(undefined);
  const [newName, setNewName] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState("");

  const tree = useMemo(() => buildCategoryTree(categories), [categories]);

  const favoriteCount = useMemo(
    () => books.filter((b) => b.isFavorite).length,
    [books],
  );

  const { uncategorizedCount, uncategorizedCover } = useMemo(() => {
    let count = 0;
    let cover: string | null = null;
    for (const b of books) {
      if ((b.categoryIds?.length ?? 0) === 0) {
        count++;
        if (!cover && b.coverPath) {
          cover = resolveCoverUrl(b.coverPath);
        }
      }
    }
    return { uncategorizedCount: count, uncategorizedCover: cover };
  }, [books]);

  const shelfStats = useMemo(() => {
    const map = new Map<string, { count: number; coverUrl: string | null }>();
    for (const c of categories) {
      const ids = getDescendantIds(categories, c.id);
      let count = 0;
      let coverUrl: string | null = null;
      for (const b of books) {
        if ((b.categoryIds ?? []).some((cid) => ids.has(cid))) {
          count++;
          if (!coverUrl && b.coverPath) {
            coverUrl = resolveCoverUrl(b.coverPath);
          }
        }
      }
      map.set(c.id, { count, coverUrl });
    }
    return map;
  }, [categories, books]);

  const toggleExpand = (id: string) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const startAdding = (parentId: string | null) => {
    setShelvesOpen(true);
    setAddingParentId(parentId);
    setNewName("");
    if (parentId) {
      setExpanded((prev) => new Set(prev).add(parentId));
    }
  };

  const submitAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newName.trim();
    if (!trimmed || addingParentId === undefined) return;
    await onCreateCategory(trimmed, addingParentId);
    setAddingParentId(undefined);
    setNewName("");
  };

  const submitRename = async (e: React.FormEvent, id: string) => {
    e.preventDefault();
    const trimmed = editName.trim();
    if (trimmed) {
      await onRenameCategory(id, trimmed);
    }
    setEditingId(null);
  };

  const handleDelete = async (cat: Category) => {
    if (
      !window.confirm(
        `Xoá kệ sách "${cat.name}" và các kệ con bên trong? (Sách vẫn được giữ lại)`,
      )
    ) {
      return;
    }
    if (getDescendantIds(categories, cat.id).has(selected)) onSelect("all");
    await onDeleteCategory(cat.id);
  };

  const pillClass = (active: boolean) =>
    `group flex w-full items-center justify-between rounded-full px-3.5 h-10 text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
      active
        ? "bg-sky-500/15 font-medium text-sky-700 dark:text-sky-300"
        : "text-foreground/85 hover:bg-accent hover:text-foreground"
    }`;

  const renderNodes = (nodes: CategoryTreeNode[], depth: number) =>
    nodes.map(({ category, children }) => {
      const isExpanded = expanded.has(category.id);
      const isActive = selected === category.id;
      const isEditing = editingId === category.id;
      const stats = shelfStats.get(category.id);
      const count = stats?.count ?? 0;
      const coverUrl = stats?.coverUrl ?? null;
      const isDropHover =
        activeDropTarget?.kind === "category" &&
        activeDropTarget.categoryId === category.id;

      return (
        <div key={category.id}>
          <div
            data-drop-target={encodeDropTarget({
              kind: "category",
              categoryId: category.id,
            })}
            style={{ paddingLeft: `${10 + depth * 16}px` }}
            className={`group flex h-10 items-center gap-1.5 rounded-full pr-3 text-sm transition-all ${
              isDropHover
                ? "bg-sky-500/20 font-medium text-sky-700 ring-2 ring-sky-500 dark:text-sky-300"
                : isActive
                  ? "bg-sky-500/15 font-medium text-sky-700 dark:text-sky-300"
                  : isBookDragging
                    ? "text-foreground/85 ring-1 ring-dashed ring-border hover:bg-accent"
                    : "text-foreground/85 hover:bg-accent hover:text-foreground"
            }`}
          >
            <button
              type="button"
              aria-label={isExpanded ? "Thu gọn kệ con" : "Mở rộng kệ con"}
              onClick={() => toggleExpand(category.id)}
              className={`rounded-full p-0.5 ${
                children.length === 0 ? "invisible" : "opacity-65 hover:opacity-100"
              }`}
            >
              {isExpanded ? (
                <ChevronDown className="h-3.5 w-3.5" />
              ) : (
                <ChevronRight className="h-3.5 w-3.5" />
              )}
            </button>

            {isEditing ? (
              <form
                className="flex flex-1 items-center gap-1"
                onSubmit={(e) => void submitRename(e, category.id)}
              >
                <input
                  type="text"
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  autoFocus
                  className="h-7 min-w-0 flex-1 rounded-full border border-input bg-background px-2.5 text-xs text-foreground outline-none focus:ring-2 focus:ring-ring"
                />
                <button type="submit" aria-label="Lưu" className="rounded-full p-1 text-emerald-600">
                  <Check className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  aria-label="Huỷ"
                  onClick={() => setEditingId(null)}
                  className="rounded-full p-1 text-muted-foreground"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </form>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => onSelect(category.id)}
                  className="flex min-w-0 flex-1 items-center gap-2.5 text-left focus-visible:outline-none"
                >
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center overflow-hidden rounded bg-muted ring-1 ring-border/70">
                    {coverUrl ? (
                      <img
                        src={coverUrl}
                        alt=""
                        draggable={false}
                        className="h-full w-full object-cover"
                      />
                    ) : isExpanded && children.length > 0 ? (
                      <FolderOpen className="h-3.5 w-3.5 text-muted-foreground" />
                    ) : (
                      <Folder className="h-3.5 w-3.5 text-muted-foreground" />
                    )}
                  </span>
                  <span className="truncate">{category.name}</span>
                </button>

                <span className="text-xs tabular-nums text-muted-foreground group-hover:hidden">
                  {count}
                </span>

                <div className="hidden items-center gap-0.5 group-hover:flex">
                  <button
                    type="button"
                    title="Thêm kệ con"
                    aria-label="Thêm kệ con"
                    onClick={() => startAdding(category.id)}
                    className="rounded-full p-1 hover:bg-black/10 dark:hover:bg-white/10"
                  >
                    <Plus className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    title="Đổi tên kệ"
                    aria-label="Đổi tên kệ sách"
                    onClick={() => {
                      setEditingId(category.id);
                      setEditName(category.name);
                    }}
                    className="rounded-full p-1 hover:bg-black/10 dark:hover:bg-white/10"
                  >
                    <Pencil className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    title="Xoá kệ sách"
                    aria-label="Xoá kệ sách"
                    onClick={() => void handleDelete(category)}
                    className="rounded-full p-1 text-destructive hover:bg-black/10 dark:hover:bg-white/10"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </>
            )}
          </div>

          {addingParentId === category.id && (
            <form
              onSubmit={(e) => void submitAdd(e)}
              style={{ paddingLeft: `${26 + depth * 16}px` }}
              className="my-1 flex items-center gap-1 pr-2"
            >
              <input
                type="text"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="Tên kệ con..."
                autoFocus
                className="h-8 min-w-0 flex-1 rounded-full border border-input bg-background px-3 text-xs outline-none focus:ring-2 focus:ring-ring"
              />
              <button type="submit" aria-label="Tạo" className="rounded-full p-1 text-emerald-600">
                <Check className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                aria-label="Huỷ"
                onClick={() => setAddingParentId(undefined)}
                className="rounded-full p-1 text-muted-foreground"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </form>
          )}

          {isExpanded && children.length > 0 && renderNodes(children, depth + 1)}
        </div>
      );
    });

  return (
    <aside className="w-full shrink-0 space-y-4 self-start lg:w-64">
      {/* Primary Play Books-style pill navigation */}
      <nav aria-label="Mục thư viện" className="space-y-1">
        <button
          type="button"
          onClick={() => onSelect("all")}
          className={pillClass(selected === "all")}
        >
          <span className="flex items-center gap-3">
            <BookOpen className="h-4 w-4 shrink-0" />
            <span>Sách</span>
          </span>
          <span className="text-xs tabular-nums opacity-80">{books.length}</span>
        </button>

        <button
          type="button"
          data-drop-target={encodeDropTarget({ kind: "favorites" })}
          onClick={() => onSelect("favorites")}
          className={`${pillClass(selected === "favorites")} ${
            activeDropTarget?.kind === "favorites"
              ? "bg-rose-500/15 font-medium text-rose-600 ring-2 ring-rose-500 dark:text-rose-400"
              : isBookDragging
                ? "ring-1 ring-dashed ring-border"
                : ""
          }`}
        >
          <span className="flex items-center gap-3">
            <Heart
              className={`h-4 w-4 shrink-0 ${
                selected === "favorites" ? "fill-current" : ""
              }`}
            />
            <span>Yêu thích</span>
          </span>
          <span className="text-xs tabular-nums opacity-80">{favoriteCount}</span>
        </button>
      </nav>

      {/* Collapsible Shelves section */}
      <div className="border-t pt-3 space-y-1">
        <button
          type="button"
          onClick={() => setShelvesOpen((v) => !v)}
          className="flex w-full items-center justify-between rounded-full px-3.5 py-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground hover:bg-accent/60 hover:text-foreground"
        >
          <span>Kệ sách</span>
          {shelvesOpen ? (
            <ChevronDown className="h-3.5 w-3.5" />
          ) : (
            <ChevronRight className="h-3.5 w-3.5" />
          )}
        </button>

        {shelvesOpen && (
          <div className="space-y-0.5 pt-1">
            {renderNodes(tree, 0)}

            {/* Unshelved */}
            <button
              type="button"
              data-drop-target={encodeDropTarget({ kind: "uncategorized" })}
              onClick={() => onSelect("uncategorized")}
              className={`${pillClass(selected === "uncategorized")} ${
                activeDropTarget?.kind === "uncategorized"
                  ? "bg-amber-500/15 font-medium text-amber-700 ring-2 ring-amber-500 dark:text-amber-300"
                  : isBookDragging
                    ? "ring-1 ring-dashed ring-border"
                    : ""
              }`}
            >
              <span className="flex min-w-0 items-center gap-2.5">
                <span className="flex h-6 w-6 shrink-0 items-center justify-center overflow-hidden rounded bg-muted ring-1 ring-border/70">
                  {uncategorizedCover ? (
                    <img
                      src={uncategorizedCover}
                      alt=""
                      draggable={false}
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <Folder className="h-3.5 w-3.5 text-muted-foreground" />
                  )}
                </span>
                <span className="truncate">Chưa xếp vào kệ</span>
              </span>
              <span className="text-xs tabular-nums opacity-80">{uncategorizedCount}</span>
            </button>

            {/* Inline new shelf form or Create Shelf button */}
            {addingParentId === null ? (
              <form
                onSubmit={(e) => void submitAdd(e)}
                className="flex items-center gap-1 px-2 pt-1.5"
              >
                <input
                  type="text"
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="Tên kệ sách mới..."
                  autoFocus
                  className="h-8 min-w-0 flex-1 rounded-full border border-input bg-background px-3 text-xs outline-none focus:ring-2 focus:ring-ring"
                />
                <button
                  type="submit"
                  aria-label="Tạo kệ"
                  className="rounded-full p-1 text-emerald-600"
                >
                  <Check className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  aria-label="Huỷ"
                  onClick={() => setAddingParentId(undefined)}
                  className="rounded-full p-1 text-muted-foreground"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </form>
            ) : (
              <button
                type="button"
                onClick={() => startAdding(null)}
                className="mt-1 flex h-10 w-full items-center gap-3 rounded-full px-3.5 text-sm font-medium text-sky-600 transition-colors hover:bg-sky-500/10 dark:text-sky-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <Pencil className="h-4 w-4 shrink-0" />
                <span>Tạo kệ sách</span>
              </button>
            )}
          </div>
        )}
      </div>
    </aside>
  );
}
