import { useMemo, useState } from "react";
import {
  Check,
  ChevronDown,
  ChevronRight,
  Folder,
  FolderOpen,
  FolderPlus,
  Library,
  Pencil,
  Plus,
  Trash2,
  X,
} from "lucide-react";
import type { Book, Category } from "@/lib/api";

export interface CategoryTreeNode {
  category: Category;
  children: CategoryTreeNode[];
}

export function buildCategoryTree(categories: Category[]): CategoryTreeNode[] {
  const byParent = new Map<string | null, Category[]>();
  for (const cat of categories) {
    const key = cat.parentId ?? null;
    const list = byParent.get(key) ?? [];
    list.push(cat);
    byParent.set(key, list);
  }

  const build = (parentId: string | null): CategoryTreeNode[] => {
    const list = byParent.get(parentId) ?? [];
    return list.map((category) => ({
      category,
      children: build(category.id),
    }));
  };

  return build(null);
}

export function getDescendantIds(categories: Category[], rootId: string): Set<string> {
  const ids = new Set<string>([rootId]);
  let changed = true;
  while (changed) {
    changed = false;
    for (const c of categories) {
      if (c.parentId && ids.has(c.parentId) && !ids.has(c.id)) {
        ids.add(c.id);
        changed = true;
      }
    }
  }
  return ids;
}

export function getCategoryPathLabel(categories: Category[], categoryId: string): string {
  const byId = new Map(categories.map((c) => [c.id, c]));
  const parts: string[] = [];
  let curr = byId.get(categoryId);
  let guard = 0;
  while (curr && guard < 16) {
    parts.unshift(curr.name);
    curr = curr.parentId ? byId.get(curr.parentId) : undefined;
    guard++;
  }
  return parts.join(" / ");
}

export type CategorySelection = "all" | "uncategorized" | string;

interface CategoryTreeProps {
  categories: Category[];
  books: Book[];
  selected: CategorySelection;
  onSelect: (selection: CategorySelection) => void;
  onCreateCategory: (name: string, parentId: string | null) => Promise<void>;
  onRenameCategory: (id: string, name: string) => Promise<void>;
  onDeleteCategory: (id: string) => Promise<void>;
}

export function CategoryTree({
  categories,
  books,
  selected,
  onSelect,
  onCreateCategory,
  onRenameCategory,
  onDeleteCategory,
}: CategoryTreeProps) {
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set(categories.map((c) => c.id)));
  const [addingParentId, setAddingParentId] = useState<string | null | undefined>(undefined);
  const [newName, setNewName] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState("");

  const tree = useMemo(() => buildCategoryTree(categories), [categories]);

  const uncategorizedCount = useMemo(
    () => books.filter((b) => (b.categoryIds?.length ?? 0) === 0).length,
    [books],
  );

  const countForCategory = useMemo(() => {
    const map = new Map<string, number>();
    for (const c of categories) {
      const ids = getDescendantIds(categories, c.id);
      const count = books.filter((b) =>
        (b.categoryIds ?? []).some((cid) => ids.has(cid)),
      ).length;
      map.set(c.id, count);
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
    if (!window.confirm(`Xoá danh mục "${cat.name}" và các mục con bên trong? (Sách vẫn được giữ lại)`)) {
      return;
    }
    if (selected === cat.id) onSelect("all");
    await onDeleteCategory(cat.id);
  };

  const renderNodes = (nodes: CategoryTreeNode[], depth: number) =>
    nodes.map(({ category, children }) => {
      const isExpanded = expanded.has(category.id);
      const isActive = selected === category.id;
      const isEditing = editingId === category.id;
      const count = countForCategory.get(category.id) ?? 0;

      return (
        <div key={category.id}>
          <div
            style={{ paddingLeft: `${8 + depth * 14}px` }}
            className={`group flex items-center gap-1.5 rounded-md border-l-2 py-1.5 pr-2 text-[13px] transition-colors ${
              isActive
                ? "border-sky-500 bg-sky-500/15 font-medium text-sky-600 dark:text-sky-400"
                : "border-transparent text-foreground/90 hover:border-sky-400/70 hover:bg-accent hover:text-foreground"
            }`}
          >
            <button
              type="button"
              aria-label={isExpanded ? "Thu gọn" : "Mở rộng"}
              onClick={() => toggleExpand(category.id)}
              className={`rounded p-0.5 ${children.length === 0 ? "invisible" : "opacity-70 hover:opacity-100"}`}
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
                  className="h-6 min-w-0 flex-1 rounded border border-input bg-background px-1.5 text-xs text-foreground outline-none focus:ring-1 focus:ring-ring"
                />
                <button type="submit" aria-label="Lưu" className="p-0.5 text-emerald-600">
                  <Check className="h-3 w-3" />
                </button>
                <button
                  type="button"
                  aria-label="Huỷ"
                  onClick={() => setEditingId(null)}
                  className="p-0.5 text-muted-foreground"
                >
                  <X className="h-3 w-3" />
                </button>
              </form>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => onSelect(category.id)}
                  className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
                >
                  {isExpanded && children.length > 0 ? (
                    <FolderOpen className="h-3.5 w-3.5 shrink-0 opacity-75" />
                  ) : (
                    <Folder className="h-3.5 w-3.5 shrink-0 opacity-75" />
                  )}
                  <span className="truncate">{category.name}</span>
                </button>

                <span className="text-xs tabular-nums text-muted-foreground group-hover:hidden">
                  {count}
                </span>

                <div className="hidden items-center gap-0.5 group-hover:flex">
                  <button
                    type="button"
                    title="Thêm mục con"
                    aria-label="Thêm mục con"
                    onClick={() => startAdding(category.id)}
                    className="rounded p-0.5 hover:bg-black/10 dark:hover:bg-white/10"
                  >
                    <Plus className="h-3 w-3" />
                  </button>
                  <button
                    type="button"
                    title="Đổi tên"
                    aria-label="Đổi tên danh mục"
                    onClick={() => {
                      setEditingId(category.id);
                      setEditName(category.name);
                    }}
                    className="rounded p-0.5 hover:bg-black/10 dark:hover:bg-white/10"
                  >
                    <Pencil className="h-3 w-3" />
                  </button>
                  <button
                    type="button"
                    title="Xoá danh mục"
                    aria-label="Xoá danh mục"
                    onClick={() => void handleDelete(category)}
                    className="rounded p-0.5 text-destructive hover:bg-black/10 dark:hover:bg-white/10"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </div>
              </>
            )}
          </div>

          {addingParentId === category.id && (
            <form
              onSubmit={(e) => void submitAdd(e)}
              style={{ paddingLeft: `${22 + depth * 14}px` }}
              className="my-1 flex items-center gap-1 pr-1"
            >
              <input
                type="text"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="Tên mục con..."
                autoFocus
                className="h-7 min-w-0 flex-1 rounded border border-input bg-background px-2 text-xs outline-none focus:ring-1 focus:ring-ring"
              />
              <button type="submit" aria-label="Tạo" className="rounded p-1 text-emerald-600">
                <Check className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                aria-label="Huỷ"
                onClick={() => setAddingParentId(undefined)}
                className="rounded p-1 text-muted-foreground"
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
    <aside className="w-60 shrink-0 rounded-lg border bg-card p-3 space-y-2.5 self-start">
      <div className="flex items-center justify-between px-1">
        <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
          Danh mục sách
        </span>
        <button
          type="button"
          title="Thêm danh mục gốc"
          aria-label="Thêm danh mục gốc"
          onClick={() => startAdding(null)}
          className="rounded p-1 text-muted-foreground hover:bg-accent hover:text-foreground"
        >
          <FolderPlus className="h-4 w-4" />
        </button>
      </div>

      <div className="space-y-1">
        <button
          type="button"
          onClick={() => onSelect("all")}
          className={`flex w-full items-center justify-between rounded-md border-l-2 px-2.5 py-1.5 text-[13px] transition-colors ${
            selected === "all"
              ? "border-sky-500 bg-sky-500/15 font-medium text-sky-600 dark:text-sky-400"
              : "border-transparent text-foreground/90 hover:bg-accent"
          }`}
        >
          <span className="flex items-center gap-2">
            <Library className="h-4 w-4 opacity-80" />
            <span>Tất cả sách</span>
          </span>
          <span className="text-xs tabular-nums opacity-80">{books.length}</span>
        </button>

        {categories.length > 0 && (
          <button
            type="button"
            onClick={() => onSelect("uncategorized")}
            className={`flex w-full items-center justify-between rounded-md border-l-2 px-2.5 py-1.5 text-[13px] transition-colors ${
              selected === "uncategorized"
                ? "border-sky-500 bg-sky-500/15 font-medium text-sky-600 dark:text-sky-400"
                : "border-transparent text-foreground/90 hover:bg-accent"
            }`}
          >
            <span className="flex items-center gap-2">
              <Folder className="h-4 w-4 opacity-70" />
              <span>Chưa phân loại</span>
            </span>
            <span className="text-xs tabular-nums opacity-80">{uncategorizedCount}</span>
          </button>
        )}
      </div>

      <div className="border-t pt-2.5 space-y-0.5">
        {addingParentId === null && (
          <form onSubmit={(e) => void submitAdd(e)} className="mb-1.5 flex items-center gap-1">
            <input
              type="text"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="Tên danh mục mới..."
              autoFocus
              className="h-8 min-w-0 flex-1 rounded-md border border-input bg-background px-2 text-xs outline-none focus:ring-1 focus:ring-ring"
            />
            <button type="submit" aria-label="Tạo" className="rounded p-1 text-emerald-600">
              <Check className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              aria-label="Huỷ"
              onClick={() => setAddingParentId(undefined)}
              className="rounded p-1 text-muted-foreground"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </form>
        )}

        {tree.length === 0 && addingParentId === undefined ? (
          <p className="px-2 py-1.5 text-xs leading-relaxed text-muted-foreground">
            Chưa có danh mục. Bấm biểu tượng thư mục phía trên để tạo phân loại nhiều cấp.
          </p>
        ) : (
          renderNodes(tree, 0)
        )}
      </div>
    </aside>
  );
}

