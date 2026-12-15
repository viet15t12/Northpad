import { useState } from "react";
import { Check, Copy, Database } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useAppStore } from "@/store/useAppStore";

export function SystemSettingsTab() {
  const appInfo = useAppStore((s) => s.appInfo);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const copyValue = async (key: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey((cur) => (cur === key ? null : cur)), 1500);
    } catch {
      // ignore clipboard errors
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-base font-semibold tracking-tight">Hệ thống &amp; Dữ liệu</h2>
        <p className="text-xs text-muted-foreground">
          Thông tin phiên bản ứng dụng, mã thiết bị và vị trí cơ sở dữ liệu SQLite cục bộ.
        </p>
      </div>

      <section className="space-y-4 rounded-xl border bg-card p-5">
        <div className="flex items-center gap-2 border-b pb-3 text-sm font-medium">
          <Database className="h-4 w-4 text-muted-foreground" />
          <span>Trạng thái cơ sở dữ liệu cục bộ</span>
        </div>

        {appInfo ? (
          <dl className="divide-y text-sm">
            <div className="flex items-center justify-between gap-4 py-2.5 first:pt-0">
              <dt className="text-xs font-medium text-muted-foreground">Ứng dụng</dt>
              <dd className="text-xs font-medium">{appInfo.appName}</dd>
            </div>
            <div className="flex items-center justify-between gap-4 py-2.5">
              <dt className="text-xs font-medium text-muted-foreground">Phiên bản</dt>
              <dd className="font-mono text-xs">v{appInfo.version}</dd>
            </div>
            <div className="flex items-center justify-between gap-4 py-2.5">
              <dt className="text-xs font-medium text-muted-foreground">Schema SQLite</dt>
              <dd className="font-mono text-xs">v{appInfo.schemaVersion}</dd>
            </div>
            <div className="flex items-center justify-between gap-4 py-2.5">
              <dt className="shrink-0 text-xs font-medium text-muted-foreground">Device ID</dt>
              <dd className="flex min-w-0 items-center gap-2">
                <span className="truncate font-mono text-xs text-muted-foreground">
                  {appInfo.deviceId}
                </span>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="h-7 w-7 shrink-0"
                  title="Sao chép Device ID"
                  onClick={() => void copyValue("device", appInfo.deviceId)}
                >
                  {copiedKey === "device" ? (
                    <Check className="h-3.5 w-3.5 text-emerald-500" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" />
                  )}
                </Button>
              </dd>
            </div>
            <div className="flex items-start justify-between gap-4 pt-2.5">
              <dt className="shrink-0 pt-1 text-xs font-medium text-muted-foreground">
                Đường dẫn DB
              </dt>
              <dd className="flex min-w-0 items-start gap-2">
                <span className="break-all text-right font-mono text-xs text-muted-foreground">
                  {appInfo.dbPath}
                </span>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="h-7 w-7 shrink-0"
                  title="Sao chép đường dẫn DB"
                  onClick={() => void copyValue("db", appInfo.dbPath)}
                >
                  {copiedKey === "db" ? (
                    <Check className="h-3.5 w-3.5 text-emerald-500" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" />
                  )}
                </Button>
              </dd>
            </div>
          </dl>
        ) : (
          <p className="text-xs text-muted-foreground">
            Đang chạy ở chế độ trình duyệt (không có runtime Tauri).
          </p>
        )}
      </section>
    </div>
  );
}

