import { useState } from "react";
import { open, save } from "@tauri-apps/plugin-dialog";
import { Archive, CloudOff, Download, FileText, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { api, isTauriRuntime } from "@/lib/api";
import { pdfApi } from "@/lib/pdfApi";
import { useAppStore } from "@/store/useAppStore";
import { usePdfStore } from "@/store/usePdfStore";

export function BackupSettingsTab() {
  const bootstrap = useAppStore((s) => s.bootstrap);
  const refreshPdf = usePdfStore((s) => s.refresh);

  const [includeEpubs, setIncludeEpubs] = useState(false);
  const [busy, setBusy] = useState(false);
  const [backupMessage, setBackupMessage] = useState<string | null>(null);

  const [pdfBusy, setPdfBusy] = useState(false);
  const [pdfMessage, setPdfMessage] = useState<string | null>(null);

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

  const handleExportPdfBackup = async () => {
    if (!isTauriRuntime()) {
      setPdfMessage("Tính năng sao lưu PDF chỉ hoạt động trong ứng dụng desktop Tauri.");
      return;
    }
    const out = await save({
      defaultPath: "esach-pdf-backup.json",
      filters: [{ name: "JSON Backup", extensions: ["json"] }],
    });
    if (!out) return;

    setPdfBusy(true);
    setPdfMessage(null);
    try {
      const r = await pdfApi.exportBackup(out);
      setPdfMessage(
        `Đã xuất sao lưu PDF (${r.folders} thư mục, ${r.documents} tài liệu, ${r.annotations} chú thích, ${r.bookmarks} bookmark).`,
      );
    } catch (e) {
      setPdfMessage(`Xuất sao lưu PDF lỗi: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setPdfBusy(false);
    }
  };

  const handleImportPdfBackup = async () => {
    if (!isTauriRuntime()) {
      setPdfMessage("Tính năng nhập sao lưu PDF chỉ hoạt động trong ứng dụng desktop Tauri.");
      return;
    }
    const picked = await open({
      multiple: false,
      filters: [{ name: "JSON Backup", extensions: ["json"] }],
    });
    if (!picked || Array.isArray(picked)) return;

    setPdfBusy(true);
    setPdfMessage(null);
    try {
      const r = await pdfApi.importBackup(picked);
      await refreshPdf();
      setPdfMessage(
        `Đã gộp sao lưu PDF (${r.folders} thư mục, ${r.documents} tài liệu, ${r.progress} tiến độ, ${r.annotations} chú thích, ${r.bookmarks} bookmark).`,
      );
    } catch (e) {
      setPdfMessage(`Nhập sao lưu PDF lỗi: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setPdfBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-base font-semibold tracking-tight">Sao lưu &amp; Đồng bộ</h2>
        <p className="text-xs text-muted-foreground">
          Xuất và khôi phục dữ liệu cục bộ cho thư viện sách EPUB, ghi chú và tài liệu PDF.
        </p>
      </div>

      {/* Local Backup & Restore (.zip) */}
      <section className="space-y-4 rounded-xl border bg-card p-5">
        <div className="flex items-center gap-2 text-sm font-medium">
          <Archive className="h-4 w-4 text-muted-foreground" />
          <span>Sao lưu &amp; Khôi phục thư viện EPUB (.zip)</span>
        </div>
        <p className="text-xs leading-relaxed text-muted-foreground">
          Xuất toàn bộ highlight, ghi chú, bookmark, tag, danh mục, tiến độ đọc và cài đặt ra một
          file <code className="font-mono text-[11px]">.zip</code>. Khi nhập ở máy khác, sách được
          khớp theo hash SHA-256 và gộp thông minh theo bản ghi mới hơn (
          <code className="font-mono text-[11px]">updated_at</code>).
        </p>

        <label className="flex cursor-pointer items-center gap-2 text-xs">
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
      </section>

      {/* PDF Backup & Restore (.json) */}
      <section className="space-y-4 rounded-xl border bg-card p-5">
        <div className="flex items-center gap-2 text-sm font-medium">
          <FileText className="h-4 w-4 text-muted-foreground" />
          <span>Sao lưu &amp; Khôi phục tài liệu PDF (.json)</span>
        </div>
        <p className="text-xs leading-relaxed text-muted-foreground">
          Xuất hoặc gộp cấu trúc thư mục ảo, tiến độ đọc trang, chú thích và bookmark của phân hệ
          PDF.
        </p>

        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" disabled={pdfBusy} onClick={() => void handleExportPdfBackup()}>
            <Download className="h-4 w-4" />
            <span>{pdfBusy ? "Đang xử lý..." : "Xuất sao lưu PDF (.json)"}</span>
          </Button>
          <Button
            variant="outline"
            size="sm"
            disabled={pdfBusy}
            onClick={() => void handleImportPdfBackup()}
          >
            <Upload className="h-4 w-4" />
            <span>Nhập / Gộp sao lưu PDF (.json)</span>
          </Button>
        </div>

        {pdfMessage && (
          <div className="rounded-md border bg-muted/50 px-3 py-2 text-xs leading-relaxed">
            {pdfMessage}
          </div>
        )}
      </section>

      {/* Deferred Google Sync anchor */}
      <section className="space-y-1.5 rounded-xl border bg-card p-5 opacity-75">
        <div className="flex items-center gap-2 text-sm font-medium">
          <CloudOff className="h-4 w-4 text-muted-foreground" />
          <span>Tài khoản &amp; Đồng bộ đám mây</span>
          <span className="ml-1 rounded bg-secondary px-2 py-0.5 text-[11px] text-secondary-foreground">
            Sắp có
          </span>
        </div>
        <p className="text-xs text-muted-foreground">
          Liên kết Google và đồng bộ Google Drive được tạm hoãn cho phiên bản sau (M6+).
        </p>
      </section>
    </div>
  );
}

