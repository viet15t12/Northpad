import { LayoutGrid, List, Search } from "lucide-react";
import { STATUS_LABELS } from "@/features/library/constants";
import type {
  SortKey,
  StatusFilter,
  ViewMode,
} from "@/features/library/hooks/useLibraryFilters";

interface ToolbarProps {
  query: string;
  onQueryChange: (q: string) => void;
  statusFilter: StatusFilter;
  onStatusFilterChange: (st: StatusFilter) => void;
  statusCounts: Record<StatusFilter, number>;
  sortBy: SortKey;
  onSortByChange: (sort: SortKey) => void;
  viewMode: ViewMode;
  onViewModeChange: (mode: ViewMode) => void;
}

export function Toolbar({
  query,
  onQueryChange,
  statusFilter,
  onStatusFilterChange,
  statusCounts,
  sortBy,
  onSortByChange,
  viewMode,
  onViewModeChange,
}: ToolbarProps) {
  return (
    <div className="flex flex-wrap items-center gap-2.5">
      <div className="relative min-w-[220px] flex-1">
        <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <input
          type="text"
          value={query}
          onChange={(e) => onQueryChange(e.target.value)}
          placeholder="Tìm theo tên sách hoặc tác giả..."
          className="h-9 w-full rounded-lg border border-input bg-card pr-3 pl-9 text-sm outline-none focus:ring-2 focus:ring-ring"
        />
      </div>

      <div className="flex h-9 items-center rounded-lg border border-input bg-card p-1 text-xs">
        {(["all", "unread", "reading", "finished"] as const).map((st) => {
          const count = statusCounts[st];
          const active = statusFilter === st;
          return (
            <button
              key={st}
              type="button"
              onClick={() => onStatusFilterChange(st)}
              className={`flex h-full items-center gap-1.5 rounded-md px-2.5 font-medium transition-colors ${
                active
                  ? "bg-primary text-primary-foreground"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              <span>{st === "all" ? "Tất cả" : STATUS_LABELS[st]}</span>
              <span
                className={`tabular-nums text-[11px] ${
                  active ? "opacity-80" : "opacity-70"
                }`}
              >
                {count}
              </span>
            </button>
          );
        })}
      </div>

      <select
        value={sortBy}
        onChange={(e) => onSortByChange(e.target.value as SortKey)}
        aria-label="Sắp xếp sách"
        className="h-9 rounded-lg border border-input bg-card px-3 text-xs font-medium outline-none focus:ring-2 focus:ring-ring"
      >
        <option value="recent">Gần đọc nhất</option>
        <option value="title">Tên sách (A–Z)</option>
        <option value="author">Tác giả (A–Z)</option>
        <option value="added">Ngày thêm mới nhất</option>
      </select>

      <div className="flex h-9 items-center rounded-lg border border-input bg-card p-1">
        <button
          type="button"
          aria-label="Dạng lưới"
          onClick={() => onViewModeChange("grid")}
          className={`flex h-full items-center rounded-md px-2 transition-colors ${
            viewMode === "grid"
              ? "bg-secondary text-foreground"
              : "text-muted-foreground hover:text-foreground"
          }`}
        >
          <LayoutGrid className="h-4 w-4" />
        </button>
        <button
          type="button"
          aria-label="Dạng danh sách"
          onClick={() => onViewModeChange("list")}
          className={`flex h-full items-center rounded-md px-2 transition-colors ${
            viewMode === "list"
              ? "bg-secondary text-foreground"
              : "text-muted-foreground hover:text-foreground"
          }`}
        >
          <List className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}
