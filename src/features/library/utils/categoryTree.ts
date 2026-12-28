import type { Category } from "@/features/library/api";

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

export type CategorySelection = "all" | "favorites" | "uncategorized" | string;
