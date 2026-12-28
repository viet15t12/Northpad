import { useMemo, useState } from "react";
import { Folder, FolderPlus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { Book, Category } from "@/features/library/api";
import {
  buildCategoryTree,
  type CategoryTreeNode,
} from "@/features/library/utils/categoryTree";

interface BookCategoryModalProps {
  book: Book;
  categories: Category[];
  onSave: (categoryIds: string[]) => Promise<void>;
  onCreateCategory: (name: string, parentId: string | null) => Promise<Category | null>;
  onClose: () => void;
}

export function BookCategoryModal({
  book,
  categories,
  onSave,
  onCreateCategory,
  onClose,
}: BookCategoryModalProps) {
  const [selected, setSelected] = useState<Set<string>>(() => new Set(book.categoryIds ?? []));
  const [newName, setNewName] = useState("");
  const [newParentId, setNewParentId] = useState<string>("");
  const [saving, setSaving] = useState(false);

  const tree = useMemo(() => buildCategoryTree(categories), [categories]);

  const toggle = (id: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleQuickCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newName.trim();
    if (!trimmed) return;
    const created = await onCreateCategory(trimmed, newParentId || null);
    if (created) {
      setSelected((prev) => new Set(prev).add(created.id));
      setNewName("");
    }
  };

  const handleSave = async () => {
    setSaving(true);
    await onSave(Array.from(selected));
    setSaving(false);
    onClose();
  };

  const renderNodes = (nodes: CategoryTreeNode[], depth: number) =>
    nodes.map(({ category, children }) => (
      <div key={category.id}>
        <label
          style={{ paddingLeft: `${8 + depth * 18}px` }}
          className="flex cursor-pointer items-center gap-2 rounded-md py-1.5 pr-2 text-sm hover:bg-accent"
        >
          <input
            type="checkbox"
            checked={selected.has(category.id)}
            onChange={() => toggle(category.id)}
            className="h-4 w-4 accent-sky-500"
          />
          <Folder className="h-3.5 w-3.5 text-muted-foreground" />
          <span className="truncate">{category.name}</span>
        </label>
        {children.length > 0 && renderNodes(children, depth + 1)}
      </div>
    ));

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
      onMouseDown={onClose}
    >
      <div
        onMouseDown={(e) => e.stopPropagation()}
        className="w-full max-w-md rounded-xl border bg-card p-5 text-card-foreground shadow-2xl space-y-4"
      >
        <div className="flex items-start justify-between gap-2 border-b pb-3">
          <div className="min-w-0">
            <h2 className="text-sm font-semibold">Phân loại sách</h2>
            <p className="truncate text-xs text-muted-foreground">
              {book.title ?? "Không có tiêu đề"}
            </p>
          </div>
          <button
            type="button"
            aria-label="Đóng"
            onClick={onClose}
            className="rounded p-1 text-muted-foreground hover:text-foreground"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Quick create category */}
        <form onSubmit={(e) => void handleQuickCreate(e)} className="space-y-2">
          <div className="flex gap-2">
            <input
              type="text"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="Tạo danh mục mới..."
              className="h-8 flex-1 rounded-md border border-input bg-background px-2.5 text-xs outline-none focus:ring-1 focus:ring-ring"
            />
            <Button type="submit" size="sm" variant="outline">
              <FolderPlus className="h-3.5 w-3.5" />
              <span>Thêm</span>
            </Button>
          </div>
          {categories.length > 0 && (
            <select
              value={newParentId}
              onChange={(e) => setNewParentId(e.target.value)}
              aria-label="Danh mục cha"
              className="h-8 w-full rounded-md border border-input bg-background px-2 text-xs outline-none"
            >
              <option value="">Đặt làm danh mục gốc (cấp 1)</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  Mục con của: {c.name}
                </option>
              ))}
            </select>
          )}
        </form>

        {/* Hierarchical checklist */}
        <div className="max-h-64 overflow-y-auto rounded-lg border p-2">
          {tree.length === 0 ? (
            <p className="py-6 text-center text-xs text-muted-foreground">
              Chưa có danh mục nào. Hãy tạo danh mục ở trên.
            </p>
          ) : (
            renderNodes(tree, 0)
          )}
        </div>

        <div className="flex items-center justify-end gap-2 pt-1">
          <Button variant="outline" size="sm" onClick={onClose}>
            Huỷ
          </Button>
          <Button size="sm" disabled={saving} onClick={() => void handleSave()}>
            {saving ? "Đang lưu..." : "Lưu phân loại"}
          </Button>
        </div>
      </div>
    </div>
  );
}
