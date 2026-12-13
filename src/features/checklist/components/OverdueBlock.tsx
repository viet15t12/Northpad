import { AlertTriangle } from "lucide-react";
import { Button } from "@/components/ui/button";

interface OverdueBlockProps {
  count: number;
  onOpenRollover: () => void;
}

export function OverdueBlock({ count, onOpenRollover }: OverdueBlockProps) {
  if (count <= 0) return null;

  return (
    <div className="flex items-center justify-between gap-3 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-800 dark:text-amber-200">
      <span className="inline-flex items-center gap-2 font-medium">
        <AlertTriangle className="h-4 w-4 shrink-0" />
        Quá hạn ({count} việc chưa xong từ hôm trước — chưa tính vào giới hạn Hôm nay)
      </span>
      <Button
        type="button"
        size="sm"
        variant="secondary"
        className="h-7 shrink-0 px-2.5 text-xs"
        onClick={onOpenRollover}
      >
        Xử lý…
      </Button>
    </div>
  );
}

