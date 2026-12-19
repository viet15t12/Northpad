import { useState } from "react";
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  FileSpreadsheet,
  HelpCircle,
  Menu,
  Printer,
  Redo2,
  Search,
  Settings,
  Undo2,
  Upload,
  X,
} from "lucide-react";
import { useCalendarStore } from "../store/useCalendarStore";
import type { CalendarViewMode } from "../types";
import { formatHeaderRange } from "../utils/dateUtils";

interface CalendarHeaderProps {
  onOpenSettings: () => void;
  onOpenShortcuts: () => void;
  onOpenImport: () => void;
  onOpenCsv: () => void;
}

const VIEW_LABELS: Record<CalendarViewMode, string> = {
  day: "Ngày",
  week: "Tuần",
  ndays: "N ngày",
  month: "Tháng",
  year: "Năm",
  agenda: "Lịch biểu",
};

export function CalendarHeader({
  onOpenSettings,
  onOpenShortcuts,
  onOpenImport,
  onOpenCsv,
}: CalendarHeaderProps) {
  const sidebarOpen = useCalendarStore((s) => s.sidebarOpen);
  const setSidebarOpen = useCalendarStore((s) => s.setSidebarOpen);
  const anchorDate = useCalendarStore((s) => s.anchorDate);
  const viewMode = useCalendarStore((s) => s.viewMode);
  const setViewMode = useCalendarStore((s) => s.setViewMode);
  const goToday = useCalendarStore((s) => s.goToday);
  const navigate = useCalendarStore((s) => s.navigate);
  const setAnchorDate = useCalendarStore((s) => s.setAnchorDate);
  const settings = useCalendarStore((s) => s.settings);
  const searchActive = useCalendarStore((s) => s.searchActive);
  const searchQuery = useCalendarStore((s) => s.searchQuery);
  const setSearchActive = useCalendarStore((s) => s.setSearchActive);
  const runSearch = useCalendarStore((s) => s.runSearch);
  const undoStack = useCalendarStore((s) => s.undoStack);
  const redoStack = useCalendarStore((s) => s.redoStack);
  const undo = useCalendarStore((s) => s.undo);
  const redo = useCalendarStore((s) => s.redo);

  const [viewMenuOpen, setViewMenuOpen] = useState(false);
  const [jumpOpen, setJumpOpen] = useState(false);

  return (
    <header className="flex h-16 shrink-0 items-center justify-between border-b border-border bg-card px-3 select-none">
      <div className="flex items-center gap-1.5">
        <button
          type="button"
          onClick={() => setSidebarOpen(!sidebarOpen)}
          className="rounded-full p-2 text-muted-foreground hover:bg-accent hover:text-foreground transition"
          aria-label="Thu/gập thanh bên lịch"
        >
          <Menu className="h-5 w-5" />
        </button>

        <button
          type="button"
          onClick={goToday}
          className="ml-1 rounded-full border border-border px-4 py-1.5 text-sm font-medium text-foreground hover:bg-accent transition"
          title="Về hôm nay (T)"
        >
          Hôm nay
        </button>

        <div className="ml-1 flex items-center">
          <button
            type="button"
            onClick={() => navigate(-1)}
            className="rounded-full p-1.5 text-muted-foreground hover:bg-accent hover:text-foreground"
            aria-label="Kỳ trước"
            title="Kỳ trước (J / ←)"
          >
            <ChevronLeft className="h-5 w-5" />
          </button>
          <button
            type="button"
            onClick={() => navigate(1)}
            className="rounded-full p-1.5 text-muted-foreground hover:bg-accent hover:text-foreground"
            aria-label="Kỳ sau"
            title="Kỳ sau (K / →)"
          >
            <ChevronRight className="h-5 w-5" />
          </button>
        </div>

        <div className="relative ml-2">
          <button
            type="button"
            onClick={() => setJumpOpen((v) => !v)}
            className="rounded-md px-2 py-1 text-lg font-normal text-foreground hover:bg-accent transition"
            title="Chọn nhanh ngày"
          >
            {formatHeaderRange(anchorDate, viewMode, settings.weekStart)}
          </button>
          {jumpOpen && (
            <div className="absolute left-0 top-full z-40 mt-1 rounded-lg border border-border bg-popover p-3 shadow-lg">
              <label className="mb-1 block text-xs text-muted-foreground">
                Nhảy tới ngày
              </label>
              <input
                type="date"
                value={`${anchorDate.getFullYear()}-${String(anchorDate.getMonth() + 1).padStart(2, "0")}-${String(anchorDate.getDate()).padStart(2, "0")}`}
                onChange={(e) => {
                  if (e.target.value) {
                    const [y, m, d] = e.target.value.split("-").map(Number);
                    setAnchorDate(new Date(y, m - 1, d));
                    setJumpOpen(false);
                  }
                }}
                className="rounded border border-input bg-background px-2 py-1 text-sm text-foreground"
              />
            </div>
          )}
        </div>
      </div>

      <div className="flex items-center gap-1.5">
        {searchActive ? (
          <div className="flex items-center gap-1.5 rounded-full border border-border bg-background px-3 py-1">
            <Search className="h-4 w-4 text-muted-foreground" />
            <input
              type="text"
              autoFocus
              value={searchQuery}
              onChange={(e) => void runSearch(e.target.value)}
              placeholder="Tìm sự kiện, địa điểm..."
              className="w-52 bg-transparent text-sm text-foreground outline-none placeholder:text-muted-foreground"
            />
            <button
              type="button"
              onClick={() => setSearchActive(false)}
              className="rounded-full p-0.5 text-muted-foreground hover:bg-accent hover:text-foreground"
              aria-label="Đóng tìm kiếm"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setSearchActive(true)}
            className="rounded-full p-2 text-muted-foreground hover:bg-accent hover:text-foreground"
            aria-label="Tìm kiếm"
            title="Tìm kiếm (/)"
          >
            <Search className="h-5 w-5" />
          </button>
        )}

        <button
          type="button"
          onClick={() => void undo()}
          disabled={undoStack.length === 0}
          className="rounded-full p-2 text-muted-foreground hover:bg-accent hover:text-foreground disabled:opacity-35"
          title="Hoàn tác (Ctrl+Z)"
          aria-label="Hoàn tác"
        >
          <Undo2 className="h-4 w-4" />
        </button>

        <button
          type="button"
          onClick={() => void redo()}
          disabled={redoStack.length === 0}
          className="rounded-full p-2 text-muted-foreground hover:bg-accent hover:text-foreground disabled:opacity-35"
          title="Làm lại (Ctrl+Shift+Z)"
          aria-label="Làm lại"
        >
          <Redo2 className="h-4 w-4" />
        </button>

        <button
          type="button"
          onClick={onOpenImport}
          className="rounded-full p-2 text-muted-foreground hover:bg-accent hover:text-foreground"
          title="Nhập tệp .ics"
          aria-label="Nhập tệp .ics"
        >
          <Upload className="h-4 w-4" />
        </button>

        <button
          type="button"
          onClick={onOpenCsv}
          className="rounded-full p-2 text-muted-foreground hover:bg-accent hover:text-foreground"
          title="Nhập / Xuất CSV"
          aria-label="Nhập / Xuất CSV"
        >
          <FileSpreadsheet className="h-4 w-4" />
        </button>

        <button
          type="button"
          onClick={() => window.print()}
          className="rounded-full p-2 text-muted-foreground hover:bg-accent hover:text-foreground"
          title="In / Xuất PDF"
          aria-label="In / Xuất PDF"
        >
          <Printer className="h-4 w-4" />
        </button>

        <button
          type="button"
          onClick={onOpenShortcuts}
          className="rounded-full p-2 text-muted-foreground hover:bg-accent hover:text-foreground"
          title="Phím tắt (?)"
          aria-label="Phím tắt"
        >
          <HelpCircle className="h-5 w-5" />
        </button>

        <button
          type="button"
          onClick={onOpenSettings}
          className="rounded-full p-2 text-muted-foreground hover:bg-accent hover:text-foreground"
          title="Cài đặt lịch (S)"
          aria-label="Cài đặt lịch"
        >
          <Settings className="h-5 w-5" />
        </button>

        <div className="relative ml-1">
          <button
            type="button"
            onClick={() => setViewMenuOpen((v) => !v)}
            className="flex items-center gap-1.5 rounded-full border border-border px-3.5 py-1.5 text-sm font-medium text-foreground hover:bg-accent transition"
          >
            <span>{VIEW_LABELS[viewMode]}</span>
            <ChevronDown className="h-4 w-4 text-muted-foreground" />
          </button>
          {viewMenuOpen && (
            <div className="absolute right-0 top-full z-40 mt-1 w-40 rounded-lg border border-border bg-popover py-1 shadow-lg">
              {(
                [
                  { id: "day", label: "Ngày", key: "D" },
                  { id: "week", label: "Tuần", key: "W" },
                  { id: "ndays", label: `${settings.nDaysCount} ngày`, key: "X" },
                  { id: "month", label: "Tháng", key: "M" },
                  { id: "year", label: "Năm", key: "Y" },
                  { id: "agenda", label: "Lịch biểu", key: "A" },
                ] as const
              ).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setViewMode(item.id);
                    setViewMenuOpen(false);
                  }}
                  className={`flex w-full items-center justify-between px-3 py-1.5 text-sm hover:bg-accent ${
                    viewMode === item.id
                      ? "font-semibold text-blue-600 dark:text-blue-400"
                      : "text-popover-foreground"
                  }`}
                >
                  <span>{item.label}</span>
                  <span className="text-xs text-muted-foreground">{item.key}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </header>
  );
}
