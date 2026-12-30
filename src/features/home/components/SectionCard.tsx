import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

interface SectionCardProps {
  title: string;
  icon: LucideIcon;
  trailing?: ReactNode;
  action?: { label: string; onClick: () => void };
  className?: string;
  children: ReactNode;
}

/** Khung thẻ chuẩn của các khối nội dung ở Trang chủ (tiêu đề + hành động + nội dung). */
export function SectionCard({
  title,
  icon: Icon,
  trailing,
  action,
  className = "",
  children,
}: SectionCardProps) {
  return (
    <div className={`rounded-2xl border border-border bg-card p-5 shadow-xs ${className}`}>
      <div className="mb-4 flex items-center justify-between gap-3">
        <h2 className="flex items-center gap-2.5 text-[15px] font-semibold tracking-tight">
          <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-sky-500/12 text-sky-600 dark:text-sky-400">
            <Icon className="h-4 w-4" />
          </span>
          {title}
        </h2>
        <div className="flex items-center gap-3">
          {trailing}
          {action && (
            <button
              type="button"
              onClick={action.onClick}
              className="text-sm font-medium text-sky-600 hover:underline dark:text-sky-400"
            >
              {action.label}
            </button>
          )}
        </div>
      </div>
      {children}
    </div>
  );
}
