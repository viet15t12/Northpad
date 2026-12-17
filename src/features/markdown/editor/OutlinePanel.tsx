// Mục lục động H1–H6 (Outline / TOC) của file hiện tại — triển khai đầy đủ ở P1.

import { memo, useMemo } from "react";

export interface OutlinePanelProps {
  content: string;
  onJumpToLine?: (line: number) => void;
}

interface HeadingItem {
  level: number;
  text: string;
  line: number;
}

export const OutlinePanel = memo(function OutlinePanel({ content, onJumpToLine }: OutlinePanelProps) {
  const headings = useMemo<HeadingItem[]>(() => {
    const items: HeadingItem[] = [];
    const lines = content.split("\n");
    let inFence = false;
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (/^\s*```/.test(line)) {
        inFence = !inFence;
        continue;
      }
      if (inFence) continue;
      const match = /^(#{1,6})\s+(.+?)\s*#*$/.exec(line);
      if (match) {
        items.push({ level: match[1].length, text: match[2], line: i + 1 });
      }
    }
    return items;
  }, [content]);

  return (
    <aside className="flex w-56 shrink-0 flex-col border-l bg-card/40 p-2">
      <div className="mb-2 px-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
        Mục lục
      </div>
      {headings.length === 0 ? (
        <p className="px-1 text-[11px] italic text-muted-foreground">
          Chưa có tiêu đề H1–H6.
        </p>
      ) : (
        <ul className="space-y-0.5 overflow-y-auto text-xs">
          {headings.map((h) => (
            <li key={`${h.line}-${h.text}`}>
              <button
                type="button"
                onClick={() => onJumpToLine?.(h.line)}
                style={{ paddingLeft: `${(h.level - 1) * 10 + 4}px` }}
                className="w-full truncate rounded py-1 pr-1 text-left text-muted-foreground hover:bg-muted hover:text-foreground"
              >
                {h.text}
              </button>
            </li>
          ))}
        </ul>
      )}
    </aside>
  );
});

