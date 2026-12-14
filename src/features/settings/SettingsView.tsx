import { useState } from "react";
import {
  Archive,
  CloudOff,
  Database,
  Download,
  Monitor,
  Moon,
  Sun,
  Upload,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { SettingsTab as ChecklistSettingsSection } from "@/features/checklist/tabs/SettingsTab";
import { SnippetSettings as MarkdownSnippetSettingsSection } from "@/features/markdown/settings/SnippetSettings";
import { api, isTauriRuntime } from "@/lib/api";
import { useAppStore, type ThemeMode } from "@/store/useAppStore";

const THEME_OPTIONS: { id: ThemeMode; label: string; icon: typeof Sun }[] = [
  { id: "light", label: "Sáng", icon: Sun },
  { id: "dark", label: "Tối", icon: Moon },
  { id: "system", label: "Hệ thống", icon: Monitor },
];

export function SettingsView() {
  const theme = useAppStore((s) => s.theme);
  const setTheme = useAppStore((s) => s.setTheme);
  const appInfo = useAppStore((s) => s.appInfo);
  const bootstrap = useAppStore((s) => s.bootstrap);

  const [includeEpubs, setIncludeEpubs] = useState(false);
  const [busy, setBusy] = useState(false);
  const [backupMessage, setBackupMessage] = useState<string | null>(null);

  const handleExportBackup = async () => {
    if (!isTauriRuntime()) {
      setBackupMessage("Tính năng sao lưu chỉ hoạt động trong ứng dụng desktop Tauri.");
      return;
    }
    const outputPath = await api.pickBackupSavePath();
    if (!outputPath) return;

    setBusy(true);
    setBackupMessage(null);
    try {
      const res = await api.exportBackup(outputPath, includeEpubs);
      setBackupMessage(
        `Đã xuất sao lưu (${res.booksCount} sách, ${res.highlightsCount} highlight, ${res.notesCount} ghi chú${
          res.epubsIncluded > 0 ? `, kèm ${res.epubsIncluded} file EPUB` : ""
        }) tới: ${res.outputPath}`,
      );
    } catch (err) {
      setBackupMessage(`Lỗi xuất sao lưu: ${String(err)}`);
    } finally {
      setBusy(false);
    }
  };

  const handleImportBackup = async () => {
    if (!isTauriRuntime()) {
      setBackupMessage("Tính năng nhập sao lưu chỉ hoạt động trong ứng dụng desktop Tauri.");
      return;
    }
    const inputPath = await api.pickBackupOpenPath();
    if (!inputPath) return;

    setBusy(true);
    setBackupMessage(null);
    try {
      const res = await api.importBackup(inputPath);
      await bootstrap();
      setBackupMessage(
        `Đã gộp sao lưu: nhập ${res.booksImported} sách mới, khớp ${res.booksMatched} sách sẵn có, gộp ${res.categoriesMerged} danh mục, ${res.highlightsMerged} highlight, ${res.notesMerged} ghi chú, ${res.progressMerged} tiến độ.`,
      );
    } catch (err) {
      setBackupMessage(`Lỗi nhập sao lưu: ${String(err)}`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Cài đặt</h1>
        <p className="text-sm text-muted-foreground">
          Cấu hình giao diện, sao lưu cục bộ (.zip) và điểm mở rộng đồng bộ.
        </p>
      </div>

      {/* Theme */}
      <div className="rounded-lg border bg-card p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="font-medium">Giao diện ứng dụng</p>
            <p className="text-sm text-muted-foreground">
              Chọn Sáng, Tối hoặc tự động theo giao diện hệ thống (lưu vào SQLite)
            </p>
          </div>
          <div className="flex items-center gap-1.5">
            {THEME_OPTIONS.map(({ id, label, icon: Icon }) => (
              <Button
                key={id}
                variant={theme === id ? "default" : "outline"}
                size="sm"
                onClick={() => void setTheme(id)}
              >
                <Icon className="h-3.5 w-3.5" />
                <span>{label}</span>
              </Button>
            ))}
          </div>
        </div>
      </div>

      {/* Checklist & Reminder Settings */}
      <div className="rounded-lg border bg-card/50 p-5">
        <ChecklistSettingsSection />
      </div>

      {/* Markdown & Snippets Settings */}
      <div className="rounded-lg border bg-card/50 p-5">
        <MarkdownSnippetSettingsSection embedded />
      </div>

      {/* Local Backup & Restore (.zip) */}
      <div className="rounded-lg border bg-card p-5 space-y-4">
        <div className="flex items-center gap-2 font-medium">
          <Archive className="h-4 w-4 text-muted-foreground" />
          <span>Sao lưu &amp; Khôi phục cục bộ (.zip)</span>
        </div>
        <p className="text-sm text-muted-foreground">
          Xuất toàn bộ highlight, ghi chú, bookmark, tag, danh mục, tiến độ đọc và cài đặt ra một
          file <code className="font-mono text-xs">.zip</code>. Khi nhập ở máy khác, sách được khớp
          theo hash SHA-256 và gộp thông minh theo bản ghi mới hơn (<code className="font-mono text-xs">updated_at</code>).
        </p>

        <label className="flex cursor-pointer items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={includeEpubs}
            onChange={(e) => setIncludeEpubs(e.target.checked)}
            className="h-4 w-4 accent-orange-500"
          />
          <span>Đính kèm các file .epub trong bản sao lưu (file .zip sẽ lớn hơn)</span>
        </label>

        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" disabled={busy} onClick={() => void handleExportBackup()}>
            <Download className="h-4 w-4" />
            <span>{busy ? "Đang xử lý..." : "Xuất sao lưu (.zip)"}</span>
          </Button>
          <Button
            variant="outline"
            size="sm"
            disabled={busy}
            onClick={() => void handleImportBackup()}
          >
            <Upload className="h-4 w-4" />
            <span>Nhập / Gộp sao lưu (.zip)</span>
          </Button>
        </div>

        {backupMessage && (
          <div className="rounded-md border bg-muted/50 px-3 py-2 text-xs leading-relaxed">
            {backupMessage}
          </div>
        )}
      </div>

      {/* Local DB status */}
      <div className="rounded-lg border bg-card p-5 space-y-2">
        <div className="flex items-center gap-2 font-medium">
          <Database className="h-4 w-4 text-muted-foreground" />
          <span>Trạng thái cơ sở dữ liệu cục bộ</span>
        </div>
        {appInfo ? (
          <dl className="grid gap-1 text-sm text-muted-foreground">
            <div>
              <dt className="inline font-medium text-foreground">Phiên bản: </dt>
              <dd className="inline">v{appInfo.version}</dd>
            </div>
            <div>
              <dt className="inline font-medium text-foreground">Schema: </dt>
              <dd className="inline">v{appInfo.schemaVersion}</dd>
            </div>
            <div>
              <dt className="inline font-medium text-foreground">Device ID: </dt>
              <dd className="inline font-mono text-xs">{appInfo.deviceId}</dd>
            </div>
            <div>
              <dt className="inline font-medium text-foreground">Đường dẫn DB: </dt>
              <dd className="inline font-mono text-xs break-all">{appInfo.dbPath}</dd>
            </div>
          </dl>
        ) : (
          <p className="text-sm text-muted-foreground">
            Đang chạy ở chế độ trình duyệt (không có runtime Tauri).
          </p>
        )}
      </div>

      {/* Deferred Google Sync anchor */}
      <div className="rounded-lg border bg-card p-5 space-y-1 opacity-75">
        <div className="flex items-center gap-2 font-medium">
          <CloudOff className="h-4 w-4 text-muted-foreground" />
          <span>Tài khoản &amp; Đồng bộ</span>
          <span className="ml-2 rounded bg-secondary px-2 py-0.5 text-xs text-secondary-foreground">
            Sắp có
          </span>
        </div>
        <p className="text-sm text-muted-foreground">
          Liên kết Google và đồng bộ Google Drive được tạm hoãn cho phiên bản sau (M6+).
        </p>
      </div>
    </section>
  );
}
