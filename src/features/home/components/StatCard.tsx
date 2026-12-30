import { ArrowUpRight, type LucideIcon } from "lucide-react";

interface StatCardProps {
  label: string;
  value: number | string;
  caption: string;
  icon: LucideIcon;
  tone: string;
  alert?: boolean;
  onClick: () => void;
}

export function StatCard({ label, value, caption, icon: Icon, tone, alert, onClick }: StatCardProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="group relative overflow-hidden rounded-2xl border border-border bg-card p-5 text-left shadow-xs transition-all hover:-translate-y-0.5 hover:border-sky-500/40 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <div className="flex items-start justify-between">
        <span className={`flex h-10 w-10 items-center justify-center rounded-xl ${tone}`}>
          <Icon className="h-5 w-5" />
        </span>
        <ArrowUpRight className="h-4 w-4 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100" />
      </div>
      <p className="mt-4 text-3xl font-semibold tracking-tight tabular-nums">{value}</p>
      <p className="mt-1 text-sm font-medium text-foreground/90">{label}</p>
      <p
        className={`mt-0.5 text-xs ${
          alert ? "font-medium text-amber-600 dark:text-amber-400" : "text-muted-foreground"
        }`}
      >
        {caption}
      </p>
    </button>
  );
}
