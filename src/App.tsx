import { Suspense, lazy, useEffect, useState } from "react";
import {
  BookMarked,
  CheckSquare,
  FileCode2,
  FileText,
  Home,
  Library,
  Monitor,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Settings,
  Sun,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { ChecklistPage } from "@/features/checklist/ChecklistPage";
import { checklistApi } from "@/features/checklist/api";
import { HomeView } from "@/features/home/HomeView";
import { LibraryView } from "@/features/library/LibraryView";
import { NotesView } from "@/features/notes/NotesView";
import PdfWorkspace from "@/features/pdf/PdfWorkspace";
import { ReaderView } from "@/features/reader/ReaderView";
import { SettingsView } from "@/features/settings/SettingsView";
import {
  applyThemeClass,
  useAppStore,
  type NavSection,
  type ThemeMode,
} from "@/store/useAppStore";

const MarkdownWorkspace = lazy(
  () => import("@/features/markdown/MarkdownWorkspace"),
);

const NAV_ITEMS: { id: NavSection; label: string; icon: typeof Library }[] = [
  { id: "home", label: "Trang chủ", icon: Home },
  { id: "library", label: "Thư viện", icon: Library },
  { id: "pdf", label: "Tài liệu PDF", icon: FileText },
  { id: "markdown", label: "Markdown", icon: FileCode2 },
  { id: "notes", label: "Ghi chú", icon: BookMarked },
  { id: "checklist", label: "Checklist", icon: CheckSquare },
  { id: "settings", label: "Cài đặt", icon: Settings },
];

const SIDEBAR_STORAGE_KEY = "northpad.sidebarCollapsed";

export default function App() {
  const activeSection = useAppStore((s) => s.activeSection);
  const activeBookId = useAppStore((s) => s.activeBookId);
  const setActiveSection = useAppStore((s) => s.setActiveSection);
  const theme = useAppStore((s) => s.theme);
  const setTheme = useAppStore((s) => s.setTheme);
  const bootstrap = useAppStore((s) => s.bootstrap);
  const error = useAppStore((s) => s.error);
  const clearError = useAppStore((s) => s.clearError);
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem(SIDEBAR_STORAGE_KEY) === "1";
    } catch {
      return false;
    }
  });

  const toggleSidebar = () => {
    setSidebarCollapsed((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(SIDEBAR_STORAGE_KEY, next ? "1" : "0");
      } catch {
        // ignore storage errors
      }
      return next;
    });
  };

  useEffect(() => {
    void bootstrap();
    void checklistApi.takeLaunchIntent().then((intent) => {
      if (intent?.open_checklist) {
        setActiveSection("checklist");
      }
    });
  }, [bootstrap, setActiveSection]);

  // Ẩn menu chuột phải mặc định của WebKit (Reload / Inspect Element) và chặn phím F5 / Ctrl+R
  useEffect(() => {
    const onContextMenu = (e: MouseEvent) => {
      e.preventDefault();
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        e.key === "F5" ||
        ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "r")
      ) {
        e.preventDefault();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "b") {
        const target = e.target as HTMLElement | null;
        const tag = target?.tagName?.toLowerCase();
        if (tag !== "input" && tag !== "textarea" && !target?.isContentEditable) {
          e.preventDefault();
          toggleSidebar();
        }
      }
    };
    window.addEventListener("contextmenu", onContextMenu);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("contextmenu", onContextMenu);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, []);

  useEffect(() => {
    if (theme !== "system" || typeof window === "undefined") return;
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const listener = () => applyThemeClass("system");
    mq.addEventListener("change", listener);
    return () => mq.removeEventListener("change", listener);
  }, [theme]);

  const cycleTheme = () => {
    const order: ThemeMode[] = ["light", "dark", "system"];
    const next = order[(order.indexOf(theme) + 1) % order.length];
    void setTheme(next);
  };

  if (activeBookId) {
    return <ReaderView bookId={activeBookId} />;
  }

  return (
    <div className="flex h-screen w-screen overflow-hidden bg-background text-foreground">
      <aside
        className={`flex shrink-0 flex-col border-r bg-card transition-[width] duration-200 ${
          sidebarCollapsed ? "w-16 items-center px-2 py-3" : "w-56 p-3"
        }`}
      >
        <div
          className={`mb-5 flex w-full items-center pt-1 ${
            sidebarCollapsed ? "justify-center" : "justify-between px-2"
          }`}
        >
          <div className="flex items-center gap-2 overflow-hidden">
            <img
              src="/logo.svg"
              alt="Northpad"
              title="Northpad"
              className="h-7 w-7 shrink-0 rounded-md"
            />
            {!sidebarCollapsed && (
              <span className="truncate text-lg font-semibold tracking-tight">Northpad</span>
            )}
          </div>
          {!sidebarCollapsed && (
            <div className="flex items-center gap-0.5">
              <Button
                variant="ghost"
                size="icon"
                className="h-8 w-8"
                title={`Giao diện: ${theme === "light" ? "Sáng" : theme === "dark" ? "Tối" : "Theo hệ thống"}`}
                aria-label="Đổi giao diện sáng/tối/hệ thống"
                onClick={cycleTheme}
              >
                {theme === "dark" ? (
                  <Moon className="h-4 w-4" />
                ) : theme === "light" ? (
                  <Sun className="h-4 w-4" />
                ) : (
                  <Monitor className="h-4 w-4" />
                )}
              </Button>
              <Button
                variant="ghost"
                size="icon"
                className="h-8 w-8"
                title="Thu gọn thanh điều hướng (Ctrl+B)"
                aria-label="Thu gọn thanh điều hướng"
                onClick={toggleSidebar}
              >
                <PanelLeftClose className="h-4 w-4" />
              </Button>
            </div>
          )}
        </div>

        <nav className="flex w-full flex-1 flex-col gap-1">
          {NAV_ITEMS.map(({ id, label, icon: Icon }) => (
            <Button
              key={id}
              variant={activeSection === id ? "secondary" : "ghost"}
              size={sidebarCollapsed ? "icon" : "default"}
              title={sidebarCollapsed ? label : undefined}
              aria-label={label}
              className={sidebarCollapsed ? "mx-auto h-10 w-10" : "justify-start"}
              onClick={() => setActiveSection(id)}
            >
              <Icon className="h-4 w-4 shrink-0" />
              {!sidebarCollapsed && <span className="truncate">{label}</span>}
            </Button>
          ))}
        </nav>

        <div
          className={`w-full border-t pt-3 ${
            sidebarCollapsed
              ? "flex flex-col items-center gap-1"
              : "px-2 text-xs text-muted-foreground"
          }`}
        >
          {sidebarCollapsed ? (
            <>
              <Button
                variant="ghost"
                size="icon"
                className="h-8 w-8"
                title={`Giao diện: ${theme === "light" ? "Sáng" : theme === "dark" ? "Tối" : "Theo hệ thống"}`}
                aria-label="Đổi giao diện sáng/tối/hệ thống"
                onClick={cycleTheme}
              >
                {theme === "dark" ? (
                  <Moon className="h-4 w-4" />
                ) : theme === "light" ? (
                  <Sun className="h-4 w-4" />
                ) : (
                  <Monitor className="h-4 w-4" />
                )}
              </Button>
              <Button
                variant="ghost"
                size="icon"
                className="h-8 w-8"
                title="Mở rộng thanh điều hướng (Ctrl+B)"
                aria-label="Mở rộng thanh điều hướng"
                onClick={toggleSidebar}
              >
                <PanelLeftOpen className="h-4 w-4" />
              </Button>
            </>
          ) : (
            "Northpad · v1.2.2"
          )}
        </div>
      </aside>

      <main className="flex-1 overflow-y-auto p-6">
        {error && (
          <div className="mb-4 flex items-center justify-between rounded-md border border-destructive/40 bg-destructive/10 px-4 py-2 text-sm text-destructive">
            <span>{error}</span>
            <button type="button" className="text-xs underline" onClick={clearError}>
              Đóng
            </button>
          </div>
        )}
        {activeSection === "home" && <HomeView />}
        {activeSection === "library" && <LibraryView />}
        {activeSection === "pdf" && <PdfWorkspace />}
        {activeSection === "markdown" && (
          <Suspense
            fallback={
              <div className="flex h-full items-center justify-center text-sm text-muted-foreground">
                Đang mở không gian Markdown…
              </div>
            }
          >
            <MarkdownWorkspace />
          </Suspense>
        )}
        {activeSection === "notes" && <NotesView />}
        {activeSection === "checklist" && <ChecklistPage />}
        {activeSection === "settings" && <SettingsView />}
      </main>
    </div>
  );
}
