import { useEffect, useMemo, useRef, useState } from "react";
import {
  CheckSquare,
  ChevronDown,
  Folder,
  FolderMinus,
  FolderPlus,
  Heart,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import type { Category } from "@/features/library/api";
import {
  buildCategoryTree,
  type CategoryTreeNode,
} from "@/features/library/utils/categoryTree";

interface SelectionBarProps {
  selectedCount: number;
  allVisibleSelected: boolean;
  favoriteAction: "favorite" | "unfavorite";
  categories: Category[];
  onSelectAll: () => void;
  onClearSelection: () => void;
  onAddToCategory: (categoryId: string) => void;
  onToggleFavoriteBatch: () => void;
  onRemoveFromAllShelves: () => void;
}

export function SelectionBar({
  selectedCount,
  allVisibleSelected,
  favoriteAction,
  categories,
  onSelectAll,
  onClearSelection,
  onAddToCategory,
  onToggleFavoriteBatch,
  onRemoveFromAllShelves,
}: SelectionBarProps) {
  const [shelfMenuOpen, setShelfMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const tree = useMemo(() => buildCategoryTree(categories), [categories]);

  useEffect(() => {
    if (!shelfMenuOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setShelfMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setShelfMenuOpen(false);
    };
    window.addEventListener("mousedown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("mousedown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [shelfMenuOpen]);

  if (selectedCount === 0) return null;

  const renderShelfItems = (nodes: CategoryTreeNode[], depth: number) =>
    nodes.map(({ category, children }) => (
      <div key={category.id}>
        <button
          type="button"
          role="menuitem"
          style={{ paddingLeft: `${10 + depth * 14}px` }}
          onClick={() => {
            onAddToCategory(category.id);
            setShelfMenuOpen(false);
          }}
          className="flex w-full items-center gap-2 rounded-lg py-1.5 pr-3 text-left text-xs hover:bg-accent"
        >
          <Folder className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
          <span className="truncate">{category.name}</span>
        </button>
        {children.length > 0 && renderShelfItems(children, depth + 1)}
      </div>
    ));

  return (
    <div
      role="region"
      aria-label="Thanh thao tác nhiều sách"
      className="sticky top-2 z-30 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-sky-500/30 bg-card/95 px-4 py-2.5 shadow-md backdrop-blur-md"
    >
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm font-semibold text-sky-700 dark:text-sky-300">
          Đã chọn {selectedCount} sách
        </span>

        {!allVisibleSelected && (
          <Button
            variant="ghost"
            size="sm"
            className="h-8 rounded-full text-xs"
            onClick={onSelectAll}
          >
            <CheckSquare className="h-3.5 w-3.5" />
            <span>Chọn tất cả</span>
          </Button>
        )}

        <Button
          variant="ghost"
          size="sm"
          className="h-8 rounded-full text-xs"
          onClick={onClearSelection}
        >
          <X className="h-3.5 w-3.5" />
          <span>Bỏ chọn</span>
        </Button>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {/* Add to shelf dropdown */}
        <div ref={menuRef} className="relative">
          <Button
            variant="outline"
            size="sm"
            className="h-8 rounded-full text-xs"
            aria-haspopup="menu"
            aria-expanded={shelfMenuOpen}
            onClick={() => setShelfMenuOpen((v) => !v)}
          >
            <FolderPlus className="h-3.5 w-3.5" />
            <span>Thêm vào kệ</span>
            <ChevronDown className="h-3.5 w-3.5 opacity-75" />
          </Button>

          {shelfMenuOpen && (
            <div
              role="menu"
              className="absolute top-10 right-0 z-40 max-h-64 w-56 overflow-y-auto rounded-xl border bg-popover p-1.5 text-popover-foreground shadow-xl"
            >
              {tree.length === 0 ? (
                <p className="px-2.5 py-2 text-xs text-muted-foreground">
                  Chưa có kệ sách nào. Hãy tạo kệ ở cột bên trái.
                </p>
              ) : (
                renderShelfItems(tree, 0)
              )}
            </div>
          )}
        </div>

        {/* Favorite / Unfavorite batch */}
        <Button
          variant="outline"
          size="sm"
          className="h-8 rounded-full text-xs"
          onClick={onToggleFavoriteBatch}
        >
          <Heart
            className={`h-3.5 w-3.5 ${
              favoriteAction === "unfavorite" ? "fill-rose-500 text-rose-500" : ""
            }`}
          />
          <span>{favoriteAction === "unfavorite" ? "Bỏ yêu thích" : "Yêu thích"}</span>
        </Button>

        {/* Remove from all shelves */}
        <Button
          variant="outline"
          size="sm"
          className="h-8 rounded-full text-xs text-destructive hover:bg-destructive/10 hover:text-destructive"
          onClick={onRemoveFromAllShelves}
        >
          <FolderMinus className="h-3.5 w-3.5" />
          <span>Gỡ khỏi mọi kệ</span>
        </Button>
      </div>
    </div>
  );
}
