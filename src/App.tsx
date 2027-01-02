import { Suspense, lazy, useEffect, useRef, useState } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import {
  BookMarked,
  Calendar,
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
import pkg from "../package.json";
import { Button } from "@/components/ui/button";
import { checklistApi } from "@/features/checklist/api";
import { HomeView } from "@/features/home/HomeView";
import {
  createAppCloseHandler,
  flushActiveMarkdownEditor,
} from "@/features/markdown/editor/appCloseGuard";
import { isTauriRuntime } from "@/lib/api";
import { measureStartupIpc } from "@/lib/startupProfile";
import {
  applyThemeClass,
  useAppStore,
  type NavSection,
  type ThemeMode,
} from "@/store/useAppStore";
import { useMarkdownStore } from "@/store/useMarkdownStore";

const LibraryView = lazy(() =>
  import("@/features/library/LibraryView").then((m) => ({ default: m.LibraryView })),
);
const PdfWorkspace = lazy(() => import("@/features/pdf/PdfWorkspace"));
const ReaderView = lazy(() =>
  import("@/features/reader/ReaderView").then((m) => ({ default: m.ReaderView })),
);
const NotesView = lazy(() =>
  import("@/features/notes/NotesView").then((m) => ({ default: m.NotesView })),
);
const ChecklistPage = lazy(() =>
  import("@/features/checklist/ChecklistPage").then((m) => ({ default: m.ChecklistPage })),
);
const SettingsView = lazy(() =>
  import("@/features/settings/SettingsView").then((m) => ({ default: m.SettingsView })),
);
const MarkdownWorkspace = lazy(
  () => import("@/features/markdown/MarkdownWorkspace"),
);
const CalendarWorkspace = lazy(
  () => import("@/features/calendar/CalendarWorkspace"),
);

function SectionLoading({ label }: { label: string }) {
  return (
    <div className="flex h-full w-full items-center justify-center text-sm text-muted-foreground">
      {label}
    </div>
  );
}

const NAV_ITEMS: { id: NavSection; label: string; icon: typeof Library }[] = [
  { id: "home", label: "Trang chủ", icon: Home },
  { id: "library", label: "Thư viện", icon: Library },
  { id: "pdf", label: "Tài liệu PDF", icon: FileText },
  { id: "markdown", label: "Markdown", icon: FileCode2 },
  { id: "notes", label: "Ghi chú", icon: BookMarked },
  { id: "checklist", label: "Checklist", icon: CheckSquare },
  { id: "calendar", label: "Lịch", icon: Calendar },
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
  const appVersion = useAppStore((s) => s.appInfo?.version) ?? pkg.version;
  const error = useAppStore((s) => s.error);
  const clearError = useAppStore((s) => s.clearError);
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem(SIDEBAR_STORAGE_KEY) === "1";
    } catch {
      return false;
    }
  });
  const [wheelHudSection, setWheelHudSection] = useState<NavSection | null>(null);
  const wheelHudTimerRef = useRef<number | null>(null);
  const lastWheelSwitchRef = useRef<number>(0);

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
    void measureStartupIpc("take_launch_intent", () => checklistApi.takeLaunchIntent()).then((intent) => {
      if (intent?.open_checklist) {
        setActiveSection("checklist");
      } else if ((intent as { open_calendar?: boolean } | null)?.open_calendar) {
        setActiveSection("calendar");
      }
    });
    // Preload chunk của MarkdownWorkspace và CalendarWorkspace sau khi app khởi động xong
    const preloadTimer = window.setTimeout(() => {
      void import("@/features/markdown/MarkdownWorkspace");
      void import("@/features/calendar/CalendarWorkspace");
    }, 1200);
    return () => window.clearTimeout(preloadTimer);
  }, [bootstrap, setActiveSection]);

  // Bảo vệ đóng cửa sổ khi còn tab Markdown chưa lưu (chờ lưu xong mới đóng; lưu lỗi thì chặn đóng)
  useEffect(() => {
    if (!isTauriRuntime()) return;
    let unlisten: (() => void) | undefined;
    const win = getCurrentWindow();
    const onClose = createAppCloseHandler({
      flushActiveEditor: flushActiveMarkdownEditor,
      getTabs: () => useMarkdownStore.getState().tabs,
      saveTab: (tabId) => useMarkdownStore.getState().saveTab(tabId),
      onSaveError: (msg) => {
        useMarkdownStore.setState({ error: msg });
        useAppStore.getState().setActiveSection("markdown");
      },
      closeWindow: () => win.destroy(),
    });
    void win
      .onCloseRequested((event) => {
        void onClose(event);
      })
      .then((fn) => {
        unlisten = fn;
      });
    return () => {
      unlisten?.();
    };
  }, []);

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
      if (e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey && e.key.toLowerCase() === "b") {
        e.preventDefault();
        toggleSidebar();
      }
    };
    const onWheel = (e: WheelEvent) => {
      if (!e.altKey || e.ctrlKey || e.metaKey) return;
      const state = useAppStore.getState();
      if (state.activeBookId) return;

      const delta = Math.abs(e.deltaY) >= Math.abs(e.deltaX) ? e.deltaY : e.deltaX;
      if (delta === 0) return;

      e.preventDefault();
      e.stopPropagation();

      const now = Date.now();
      if (now - lastWheelSwitchRef.current < 180) return;
      lastWheelSwitchRef.current = now;

      const currentIdx = NAV_ITEMS.findIndex((item) => item.id === state.activeSection);
      const baseIdx = currentIdx === -1 ? 0 : currentIdx;
      const step = delta > 0 ? 1 : -1;
      const nextIdx = (baseIdx + step + NAV_ITEMS.length) % NAV_ITEMS.length;
      const nextSection = NAV_ITEMS[nextIdx].id;

      state.setActiveSection(nextSection);
      setWheelHudSection(nextSection);
      if (wheelHudTimerRef.current !== null) {
        window.clearTimeout(wheelHudTimerRef.current);
      }
      wheelHudTimerRef.current = window.setTimeout(() => {
        setWheelHudSection(null);
        wheelHudTimerRef.current = null;
      }, 950);
    };
    window.addEventListener("contextmenu", onContextMenu);
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("wheel", onWheel, { passive: false, capture: true });
    return () => {
      window.removeEventListener("contextmenu", onContextMenu);
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("wheel", onWheel, { capture: true });
      if (wheelHudTimerRef.current !== null) {
        window.clearTimeout(wheelHudTimerRef.current);
      }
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
    return (
      <div className="h-screen w-screen bg-background text-foreground">
        <Suspense fallback={<SectionLoading label="Đang mở trình đọc sách…" />}>
          <ReaderView bookId={activeBookId} />
        </Suspense>
      </div>
    );
  }

  return (
    <div className="flex h-screen w-screen overflow-hidden bg-background text-foreground">
      <aside
        className={`flex shrink-0 flex-col border-r bg-card transition-[width] duration-200 ${sidebarCollapsed ? "w-16 items-center px-2 py-3" : "w-56 p-3"
          }`}
      >
        <div
          className={`mb-5 flex w-full items-center pt-1 ${sidebarCollapsed ? "justify-center" : "justify-between px-2"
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
                title="Thu gọn thanh điều hướng (Alt+B)"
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
          className={`w-full border-t pt-3 ${sidebarCollapsed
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
                title="Mở rộng thanh điều hướng (Alt+B)"
                aria-label="Mở rộng thanh điều hướng"
                onClick={toggleSidebar}
              >
                <PanelLeftOpen className="h-4 w-4" />
              </Button>
            </>
          ) : (
            `Northpad · v${appVersion}`
          )}
        </div>
      </aside>

      <main className={activeSection === "calendar" ? "flex-1 overflow-hidden" : "flex-1 overflow-y-auto p-6"}>
        {error && (
          <div className="mb-4 flex items-center justify-between rounded-md border border-destructive/40 bg-destructive/10 px-4 py-2 text-sm text-destructive">
            <span>{error}</span>
            <button type="button" className="text-xs underline" onClick={clearError}>
              Đóng
            </button>
          </div>
        )}
        {activeSection === "home" && <HomeView />}
        {activeSection === "library" && (
          <Suspense fallback={<SectionLoading label="Đang mở Thư viện…" />}>
            <LibraryView />
          </Suspense>
        )}
        {activeSection === "pdf" && (
          <Suspense fallback={<SectionLoading label="Đang mở Tài liệu PDF…" />}>
            <PdfWorkspace />
          </Suspense>
        )}
        {activeSection === "markdown" && (
          <Suspense fallback={<SectionLoading label="Đang mở không gian Markdown…" />}>
            <MarkdownWorkspace />
          </Suspense>
        )}
        {activeSection === "notes" && (
          <Suspense fallback={<SectionLoading label="Đang mở Ghi chú…" />}>
            <NotesView />
          </Suspense>
        )}
        {activeSection === "checklist" && (
          <Suspense fallback={<SectionLoading label="Đang mở Checklist…" />}>
            <ChecklistPage />
          </Suspense>
        )}
        {activeSection === "calendar" && (
          <Suspense fallback={<SectionLoading label="Đang mở Lịch…" />}>
            <CalendarWorkspace />
          </Suspense>
        )}
        {activeSection === "settings" && (
          <Suspense fallback={<SectionLoading label="Đang mở Cài đặt…" />}>
            <SettingsView />
          </Suspense>
        )}
      </main>

      {wheelHudSection && (() => {
        const activeItem = NAV_ITEMS.find((item) => item.id === wheelHudSection);
        if (!activeItem) return null;
        const HudIcon = activeItem.icon;
        return (
          <div className="pointer-events-none fixed bottom-6 left-1/2 z-[100] -translate-x-1/2 rounded-full border bg-popover/95 px-4 py-2 text-popover-foreground shadow-xl backdrop-blur-md">
            <div className="flex items-center gap-2.5">
              <HudIcon className="h-4 w-4 text-primary" />
              <span className="text-xs font-semibold">{activeItem.label}</span>
              <div className="ml-1 flex items-center gap-1">
                {NAV_ITEMS.map((item) => (
                  <span
                    key={item.id}
                    className={`h-1.5 rounded-full transition-all ${item.id === wheelHudSection
                        ? "w-3.5 bg-primary"
                        : "w-1.5 bg-muted-foreground/35"
                      }`}
                  />
                ))}
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
}
