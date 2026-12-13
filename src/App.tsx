import { useEffect } from "react";
import { BookMarked, CheckSquare, FileText, Library, Monitor, Moon, Settings, Sun } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ChecklistPage } from "@/features/checklist/ChecklistPage";
import { checklistApi } from "@/features/checklist/api";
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

const NAV_ITEMS: { id: NavSection; label: string; icon: typeof Library }[] = [
  { id: "library", label: "Thư viện", icon: Library },
  { id: "pdf", label: "Tài liệu PDF", icon: FileText },
  { id: "notes", label: "Ghi chú", icon: BookMarked },
  { id: "checklist", label: "Checklist", icon: CheckSquare },
  { id: "settings", label: "Cài đặt", icon: Settings },
];

export default function App() {
  const activeSection = useAppStore((s) => s.activeSection);
  const activeBookId = useAppStore((s) => s.activeBookId);
  const setActiveSection = useAppStore((s) => s.setActiveSection);
  const theme = useAppStore((s) => s.theme);
  const setTheme = useAppStore((s) => s.setTheme);
  const bootstrap = useAppStore((s) => s.bootstrap);
  const error = useAppStore((s) => s.error);
  const clearError = useAppStore((s) => s.clearError);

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
      <aside className="flex w-56 shrink-0 flex-col border-r bg-card p-3">
        <div className="mb-6 flex items-center justify-between px-2 pt-1">
          <div className="flex items-center gap-2">
            <img src="/logo.svg" alt="Northpad" className="h-7 w-7 rounded-md" />
            <span className="text-lg font-semibold tracking-tight">Northpad</span>
          </div>
          <Button
            variant="ghost"
            size="icon"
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
        </div>

        <nav className="flex flex-1 flex-col gap-1">
          {NAV_ITEMS.map(({ id, label, icon: Icon }) => (
            <Button
              key={id}
              variant={activeSection === id ? "secondary" : "ghost"}
              className="justify-start"
              onClick={() => setActiveSection(id)}
            >
              <Icon className="h-4 w-4" />
              <span>{label}</span>
            </Button>
          ))}
        </nav>

        <div className="border-t px-2 pt-3 text-xs text-muted-foreground">
          Northpad · v1.2.0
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
        {activeSection === "library" && <LibraryView />}
        {activeSection === "pdf" && <PdfWorkspace />}
        {activeSection === "notes" && <NotesView />}
        {activeSection === "checklist" && <ChecklistPage />}
        {activeSection === "settings" && <SettingsView />}
      </main>
    </div>
  );
}
