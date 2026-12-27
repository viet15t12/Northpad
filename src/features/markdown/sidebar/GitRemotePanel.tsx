// Panel cấu hình Git Remote cho dự án Markdown đang chọn (tách khỏi GitPanel.tsx).

import { useState } from "react";
import { Button } from "@/components/ui/button";

export interface GitRemotePanelProps {
  initialUrl: string;
  onSaveOrigin: (url: string) => void;
  onClose: () => void;
}

export function GitRemotePanel({
  initialUrl,
  onSaveOrigin,
  onClose,
}: GitRemotePanelProps) {
  const [url, setUrl] = useState(initialUrl);

  return (
    <form
      className="space-y-1.5"
      onSubmit={(e) => {
        e.preventDefault();
        onSaveOrigin(url);
      }}
    >
      <div className="font-medium">Remote origin URL</div>
      <input
        value={url}
        onChange={(e) => setUrl(e.target.value)}
        placeholder="https://github.com/user/repo.git"
        className="h-7 w-full rounded border bg-background px-2 font-mono text-[11px]"
      />
      <div className="flex justify-end gap-1">
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="h-6 text-[11px]"
          onClick={onClose}
        >
          Huỷ
        </Button>
        <Button type="submit" size="sm" className="h-6 text-[11px]">
          Lưu
        </Button>
      </div>
    </form>
  );
}
