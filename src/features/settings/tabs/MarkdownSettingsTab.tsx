import { HardDrive, Link2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PreviewAppearanceSettings } from "@/features/markdown/settings/PreviewAppearanceSettings";
import { SnippetSettings as MarkdownSnippetSettingsSection } from "@/features/markdown/settings/SnippetSettings";
import type { MdStorageMode } from "@/lib/markdownApi";
import { useMarkdownStore } from "@/store/useMarkdownStore";

export function MarkdownSettingsTab() {
  const importMode = useMarkdownStore((s) => s.importMode);
  const setImportMode = useMarkdownStore((s) => s.setImportMode);

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-base font-semibold tracking-tight">Markdown &amp; Viết tắt</h2>
        <p className="text-xs text-muted-foreground">
          Cấu hình chế độ nhập tài liệu Markdown và quản lý các từ viết tắt (snippets).
        </p>
      </div>

      <section className="space-y-3 rounded-xl border bg-card p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-medium">Chế độ nhập file Markdown mặc định</h3>
            <p className="text-xs text-muted-foreground">
              Chọn sao chép vào kho nội bộ (Vault) hoặc liên kết trực tiếp tới file gốc (Link).
            </p>
          </div>
          <div className="flex items-center gap-1.5">
            {(
              [
                { id: "vault", label: "Kho nội bộ", icon: HardDrive },
                { id: "link", label: "Tham chiếu", icon: Link2 },
              ] as { id: MdStorageMode; label: string; icon: typeof HardDrive }[]
            ).map(({ id, label, icon: Icon }) => (
              <Button
                key={id}
                type="button"
                size="sm"
                variant={importMode === id ? "default" : "outline"}
                onClick={() => setImportMode(id)}
              >
                <Icon className="h-3.5 w-3.5" />
                <span>{label}</span>
              </Button>
            ))}
          </div>
        </div>
      </section>

      <PreviewAppearanceSettings />

      <div className="rounded-xl border bg-card p-5">
        <MarkdownSnippetSettingsSection embedded />
      </div>
    </div>
  );
}

