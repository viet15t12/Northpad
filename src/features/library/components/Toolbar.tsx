import { useEffect, useRef, useState } from "react";
import {
  ArrowUpDown,
  Check,
  ChevronDown,
  FolderPlus,
  Grid3X3,
  LayoutGrid,
  List,
  RefreshCw,
  Search,
  Upload,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { STATUS_LABELS } from "@/features/library/constants";
import type {
  SortKey,
  StatusFilter,
  ViewMode,
} from "@/features/library/hooks/useLibraryFilters";

const SORT_OPTIONS: { value: SortKey; label: string }[] = [
  { value: "recent", label: "Gần đây" },
  { value: "title", label: "Tiêu đề (A–Z)" },
  { value: "author", label: "Tác giả (A–Z)" },
  { value: "added", label: "Mới thêm" },
];

const STATUS_OPTIONS: { value: StatusFilter; label: string }[] = [
  { value: "all", label: "Tất cả" },
  { value: "unread", label: STATUS_LABELS.unread },
  { value: "reading", label: STATUS_LABELS.reading },
  { value: "finished", label: STATUS_LABELS.finished },
];

export interface LibrarySearchHeaderProps {
  query: string;
  onQueryChange: (q: string) => void;
  scopeTitle: string;
  importing: boolean;
  onPickFiles: () => void;
  onPickFolder: () => void;
  onRefresh: () => void;
}

export function LibrarySearchHeader({
  query,
  onQueryChange,
  scopeTitle,
  importing,
  onPickFiles,
  onPickFolder,
  onRefresh,
}: LibrarySearchHeaderProps) {
  return (
    <div className="flex flex-wrap items-center gap-3">
      {/* Single primary pill search bar — filters inside active section */}
      <div className="relative min-w-[220px] flex-1 max-w-2xl">
        <Search className="pointer-events-none absolute top-1/2 left-4 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <input
          type="text"
          value={query}
          onChange={(e) => onQueryChange(e.target.value)}
          placeholder={`Tìm trong ${scopeTitle}...`}
          aria-label={`Tìm sách trong ${scopeTitle}`}
          className="h-11 w-full rounded-full border border-transparent bg-secondary/80 pr-10 pl-11 text-sm text-foreground placeholder:text-muted-foreground outline-none transition-colors focus:border-ring focus:bg-card focus:ring-2 focus:ring-ring/30"
        />
        {query && (
          <button
            type="button"
            aria-label="Xoá từ khoá tìm kiếm"
            onClick={() => onQueryChange("")}
            className="absolute top-1/2 right-3 -translate-y-1/2 rounded-full p-1 text-muted-foreground hover:bg-accent hover:text-foreground"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        )}
      </div>

      <div className="ml-auto flex flex-wrap items-center gap-2">
        <Button
          variant="ghost"
          size="sm"
          className="rounded-full"
          title="Làm mới thư viện"
          onClick={onRefresh}
        >
          <RefreshCw className="h-4 w-4" />
          <span className="hidden sm:inline">Làm mới</span>
        </Button>
        <Button
          variant="outline"
          size="sm"
          className="rounded-full"
          onClick={onPickFolder}
          disabled={importing}
        >
          <FolderPlus className="h-4 w-4" />
          <span className="hidden sm:inline">Thêm thư mục</span>
        </Button>
        <Button
          size="sm"
          className="rounded-full"
          onClick={onPickFiles}
          disabled={importing}
        >
          <Upload className="h-4 w-4" />
          <span>{importing ? "Đang nhập..." : "Tải tệp lên"}</span>
        </Button>
      </div>
    </div>
  );
}

interface ToolbarProps {
  sectionTitle: string;
  shownCount: number;
  statusFilter: StatusFilter;
  onStatusFilterChange: (st: StatusFilter) => void;
  statusCounts: Record<StatusFilter, number>;
  sortBy: SortKey;
  onSortByChange: (sort: SortKey) => void;
  viewMode: ViewMode;
  onViewModeChange: (mode: ViewMode) => void;
}

export function Toolbar({
  sectionTitle,
  shownCount,
  statusFilter,
  onStatusFilterChange,
  statusCounts,
  sortBy,
  onSortByChange,
  viewMode,
  onViewModeChange,
}: ToolbarProps) {
  const [openMenu, setOpenMenu] = useState<"sort" | "status" | null>(null);
  const barRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!openMenu) return;
    const onPointerDown = (e: MouseEvent) => {
      if (barRef.current && !barRef.current.contains(e.target as Node)) {
        setOpenMenu(null);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpenMenu(null);
    };
    window.addEventListener("mousedown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("mousedown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [openMenu]);

  const activeSortLabel =
    SORT_OPTIONS.find((o) => o.value === sortBy)?.label ?? "Gần đây";
  const activeStatusLabel =
    statusFilter === "all" ? "Tiến độ" : STATUS_LABELS[statusFilter];

  return (
    <div ref={barRef} className="space-y-3">
      {/* Row 1: Section title */}
      <div className="flex items-baseline gap-2.5">
        <h1 className="truncate text-2xl font-normal tracking-tight text-foreground">
          {sectionTitle}
        </h1>
        <span className="text-xs tabular-nums text-muted-foreground">
          {shownCount} sách
        </span>
      </div>

      {/* Row 2: Play Books pill filter chips & view switcher */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2">
          {/* Sort dropdown chip */}
          <div className="relative">
            <button
              type="button"
              aria-haspopup="menu"
              aria-expanded={openMenu === "sort"}
              onClick={() => setOpenMenu((m) => (m === "sort" ? null : "sort"))}
              className="flex h-8 items-center gap-1.5 rounded-full border border-sky-500/30 bg-sky-500/12 px-3.5 text-xs font-medium text-sky-700 transition-colors hover:bg-sky-500/20 dark:text-sky-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <ArrowUpDown className="h-3.5 w-3.5" />
              <span>{activeSortLabel}</span>
              <ChevronDown className="h-3.5 w-3.5 opacity-75" />
            </button>

            {openMenu === "sort" && (
              <div
                role="menu"
                className="absolute top-10 left-0 z-40 w-44 rounded-xl border bg-popover p-1 text-popover-foreground shadow-lg"
              >
                {SORT_OPTIONS.map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    role="menuitemradio"
                    aria-checked={sortBy === opt.value}
                    onClick={() => {
                      onSortByChange(opt.value);
                      setOpenMenu(null);
                    }}
                    className="flex w-full items-center justify-between rounded-lg px-3 py-1.5 text-left text-xs hover:bg-accent"
                  >
                    <span>{opt.label}</span>
                    {sortBy === opt.value && (
                      <Check className="h-3.5 w-3.5 text-sky-500" />
                    )}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Progress filter dropdown chip */}
          <div className="relative">
            <button
              type="button"
              aria-haspopup="menu"
              aria-expanded={openMenu === "status"}
              onClick={() => setOpenMenu((m) => (m === "status" ? null : "status"))}
              className={`flex h-8 items-center gap-1.5 rounded-full border px-3.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                statusFilter !== "all"
                  ? "border-sky-500/30 bg-sky-500/12 text-sky-700 hover:bg-sky-500/20 dark:text-sky-300"
                  : "border-border bg-card text-foreground/85 hover:bg-accent"
              }`}
            >
              <span>{activeStatusLabel}</span>
              <ChevronDown className="h-3.5 w-3.5 opacity-75" />
            </button>

            {openMenu === "status" && (
              <div
                role="menu"
                className="absolute top-10 left-0 z-40 w-48 rounded-xl border bg-popover p-1 text-popover-foreground shadow-lg"
              >
                {STATUS_OPTIONS.map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    role="menuitemradio"
                    aria-checked={statusFilter === opt.value}
                    onClick={() => {
                      onStatusFilterChange(opt.value);
                      setOpenMenu(null);
                    }}
                    className="flex w-full items-center justify-between rounded-lg px-3 py-1.5 text-left text-xs hover:bg-accent"
                  >
                    <span className="flex items-center gap-2">
                      <span>{opt.label}</span>
                      <span className="tabular-nums text-[11px] text-muted-foreground">
                        {statusCounts[opt.value]}
                      </span>
                    </span>
                    {statusFilter === opt.value && (
                      <Check className="h-3.5 w-3.5 text-sky-500" />
                    )}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* View density switcher: Compact grid / Expanded grid / List */}
        <div
          role="group"
          aria-label="Chế độ hiển thị"
          className="flex h-8 items-center rounded-full border border-border bg-card p-0.5"
        >
          <button
            type="button"
            title="Lưới dày"
            aria-label="Lưới dày"
            aria-pressed={viewMode === "grid-compact"}
            onClick={() => onViewModeChange("grid-compact")}
            className={`flex h-7 w-8 items-center justify-center rounded-full transition-colors ${
              viewMode === "grid-compact"
                ? "bg-secondary text-foreground"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            <Grid3X3 className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            title="Lưới rộng"
            aria-label="Lưới rộng"
            aria-pressed={viewMode === "grid-expanded"}
            onClick={() => onViewModeChange("grid-expanded")}
            className={`flex h-7 w-8 items-center justify-center rounded-full transition-colors ${
              viewMode === "grid-expanded"
                ? "bg-secondary text-foreground"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            <LayoutGrid className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            title="Danh sách"
            aria-label="Dạng danh sách"
            aria-pressed={viewMode === "list"}
            onClick={() => onViewModeChange("list")}
            className={`flex h-7 w-8 items-center justify-center rounded-full transition-colors ${
              viewMode === "list"
                ? "bg-secondary text-foreground"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            <List className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
}
