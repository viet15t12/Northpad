import { useState } from "react";
import {
  Archive,
  BookOpen,
  CheckSquare,
  Database,
  FileCode2,
  Palette,
} from "lucide-react";
import { SettingsTab as ChecklistSettingsSection } from "@/features/checklist/tabs/SettingsTab";
import { AppearanceSettingsTab } from "./tabs/AppearanceSettingsTab";
import { BackupSettingsTab } from "./tabs/BackupSettingsTab";
import { MarkdownSettingsTab } from "./tabs/MarkdownSettingsTab";
import { ReadingSettingsTab } from "./tabs/ReadingSettingsTab";
import { SystemSettingsTab } from "./tabs/SystemSettingsTab";

type SettingsSubTab =
  | "appearance"
  | "reading"
  | "markdown"
  | "checklist"
  | "backup"
  | "system";

const SETTINGS_TAB_STORAGE_KEY = "northpad.settingsTab";

const SETTINGS_TABS: {
  id: SettingsSubTab;
  label: string;
  description: string;
  icon: typeof Palette;
}[] = [
  {
    id: "appearance",
    label: "Giao diện",
    description: "Chủ đề sáng, tối, hệ thống",
    icon: Palette,
  },
  {
    id: "reading",
    label: "Đọc sách & PDF",
    description: "Trình đọc EPUB, màu highlight, PDF",
    icon: BookOpen,
  },
  {
    id: "markdown",
    label: "Markdown",
    description: "Chế độ nhập & viết tắt (Snippets)",
    icon: FileCode2,
  },
  {
    id: "checklist",
    label: "Checklist",
    description: "Giới hạn ngày & dịch vụ nhắc nhở",
    icon: CheckSquare,
  },
  {
    id: "backup",
    label: "Sao lưu & Đồng bộ",
    description: "Xuất/nhập .zip, PDF .json",
    icon: Archive,
  },
  {
    id: "system",
    label: "Hệ thống",
    description: "Phiên bản, Device ID, SQLite DB",
    icon: Database,
  },
];

function loadInitialTab(): SettingsSubTab {
  try {
    const saved = window.localStorage.getItem(SETTINGS_TAB_STORAGE_KEY) as SettingsSubTab | null;
    if (saved && SETTINGS_TABS.some((t) => t.id === saved)) {
      return saved;
    }
  } catch {
    // ignore storage errors
  }
  return "appearance";
}

export function SettingsView() {
  const [activeTab, setActiveTab] = useState<SettingsSubTab>(loadInitialTab);

  const selectTab = (tab: SettingsSubTab) => {
    setActiveTab(tab);
    try {
      window.localStorage.setItem(SETTINGS_TAB_STORAGE_KEY, tab);
    } catch {
      // ignore storage errors
    }
  };

  return (
    <section className="mx-auto max-w-5xl space-y-6">
      <div className="border-b pb-4">
        <h1 className="text-2xl font-semibold tracking-tight">Cài đặt</h1>
        <p className="text-sm text-muted-foreground">
          Quản lý giao diện, trình đọc sách, Markdown, Checklist, sao lưu và thông tin hệ thống.
        </p>
      </div>

      <div className="flex flex-col gap-6 lg:flex-row lg:items-start">
        {/* Sub-tab Navigation: horizontal scroll on small screens, vertical sidebar on lg+ */}
        <nav
          aria-label="Danh mục cài đặt"
          className="flex gap-1.5 overflow-x-auto pb-1 lg:w-60 lg:shrink-0 lg:flex-col lg:overflow-visible lg:pb-0"
        >
          {SETTINGS_TABS.map(({ id, label, description, icon: Icon }) => {
            const active = activeTab === id;
            return (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => selectTab(id)}
                className={`flex shrink-0 items-center gap-3 rounded-lg border px-3 py-2.5 text-left transition-colors lg:w-full ${
                  active
                    ? "border-primary/40 bg-primary/10 text-foreground shadow-xs"
                    : "border-transparent text-muted-foreground hover:bg-muted/60 hover:text-foreground"
                }`}
              >
                <Icon
                  className={`h-4 w-4 shrink-0 ${
                    active ? "text-primary" : "text-muted-foreground"
                  }`}
                />
                <div className="min-w-0">
                  <div className={`text-sm leading-tight ${active ? "font-semibold" : "font-medium"}`}>
                    {label}
                  </div>
                  <div className="hidden truncate text-[11px] text-muted-foreground lg:block">
                    {description}
                  </div>
                </div>
              </button>
            );
          })}
        </nav>

        {/* Active Sub-tab Content */}
        <div role="tabpanel" className="min-w-0 flex-1">
          {activeTab === "appearance" && <AppearanceSettingsTab />}
          {activeTab === "reading" && <ReadingSettingsTab />}
          {activeTab === "markdown" && <MarkdownSettingsTab />}
          {activeTab === "checklist" && <ChecklistSettingsSection />}
          {activeTab === "backup" && <BackupSettingsTab />}
          {activeTab === "system" && <SystemSettingsTab />}
        </div>
      </div>
    </section>
  );
}
