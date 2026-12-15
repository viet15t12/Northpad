import { Check, Monitor, Moon, Sun } from "lucide-react";
import { useAppStore, type ThemeMode } from "@/store/useAppStore";

const THEME_OPTIONS: {
  id: ThemeMode;
  label: string;
  description: string;
  icon: typeof Sun;
  previewClass: string;
}[] = [
  {
    id: "light",
    label: "Sáng",
    description: "Nền sáng rõ nét, phù hợp ban ngày",
    icon: Sun,
    previewClass: "bg-white text-zinc-900 border-zinc-200",
  },
  {
    id: "dark",
    label: "Tối",
    description: "Dịu mắt khi làm việc buổi tối",
    icon: Moon,
    previewClass: "bg-zinc-900 text-zinc-100 border-zinc-700",
  },
  {
    id: "system",
    label: "Theo hệ thống",
    description: "Tự động đồng bộ theo giao diện OS",
    icon: Monitor,
    previewClass:
      "bg-gradient-to-br from-white via-zinc-100 to-zinc-900 text-zinc-800 border-zinc-400",
  },
];

export function AppearanceSettingsTab() {
  const theme = useAppStore((s) => s.theme);
  const setTheme = useAppStore((s) => s.setTheme);

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-base font-semibold tracking-tight">Giao diện</h2>
        <p className="text-xs text-muted-foreground">
          Tuỳ chỉnh chủ đề hiển thị của toàn bộ ứng dụng (tự động lưu vào SQLite).
        </p>
      </div>

      <section className="space-y-3 rounded-xl border bg-card p-5">
        <div>
          <h3 className="text-sm font-medium">Chế độ màu</h3>
          <p className="text-xs text-muted-foreground">
            Chọn giao diện Sáng, Tối hoặc tự động theo cài đặt hệ điều hành.
          </p>
        </div>

        <div className="grid gap-3 sm:grid-cols-3">
          {THEME_OPTIONS.map(({ id, label, description, icon: Icon, previewClass }) => {
            const active = theme === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => void setTheme(id)}
                className={`group flex flex-col items-start gap-3 rounded-xl border p-3.5 text-left transition-all ${
                  active
                    ? "border-primary bg-primary/5 ring-1 ring-primary"
                    : "border-border bg-background/50 hover:border-foreground/30 hover:bg-accent/40"
                }`}
              >
                <div
                  className={`flex h-14 w-full items-center justify-between rounded-lg border px-3 ${previewClass}`}
                >
                  <Icon className="h-5 w-5 opacity-85" />
                  <div className="space-y-1">
                    <div className="h-1.5 w-12 rounded-full bg-current opacity-30" />
                    <div className="h-1.5 w-8 rounded-full bg-current opacity-20" />
                  </div>
                </div>
                <div className="flex w-full items-center justify-between gap-2">
                  <div>
                    <p className="text-sm font-medium">{label}</p>
                    <p className="text-[11px] text-muted-foreground">{description}</p>
                  </div>
                  {active && (
                    <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground">
                      <Check className="h-3 w-3" />
                    </span>
                  )}
                </div>
              </button>
            );
          })}
        </div>
      </section>
    </div>
  );
}

