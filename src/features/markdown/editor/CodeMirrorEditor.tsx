// Component CodeMirror 6 + extensions + keymaps (triển khai lõi CM6 ở P1).

import type { MdTabState } from "@/store/useMarkdownStore";

export interface CodeMirrorEditorProps {
  tab: MdTabState;
}

export function CodeMirrorEditor({ tab }: CodeMirrorEditorProps) {
  return (
    <div className="flex h-full w-full flex-col bg-background p-4 font-mono text-xs text-muted-foreground">
      <p>CodeMirror 6 Editor placeholder — {tab.title} (P1)</p>
    </div>
  );
}

