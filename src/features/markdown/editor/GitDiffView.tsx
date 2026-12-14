// Xem Diff trực quan bằng `@codemirror/merge` (mục 3.2 & 3.2b):
// So sánh HEAD (trái, chỉ đọc) và bản đang sửa (phải, sửa được và lưu Ctrl+S),
// có nút chuyển chế độ 2 cột (Split) / 1 cột (Unified) và thông báo riêng cho file nhị phân/ảnh.

import { useEffect, useRef, useState } from "react";
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { MergeView, unifiedMergeView } from "@codemirror/merge";
import { EditorState } from "@codemirror/state";
import { EditorView, lineNumbers } from "@codemirror/view";
import { Columns2, Rows2, Save, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { markdownApi } from "@/lib/markdownApi";
import { useMarkdownStore, type MdActiveDiff } from "@/store/useMarkdownStore";

export interface GitDiffViewProps {
  diff: MdActiveDiff;
  onClose: () => void;
}

const diffTheme = EditorView.theme({
  "&": {
    height: "100%",
    fontSize: "13px",
    backgroundColor: "var(--background)",
    color: "var(--foreground)",
  },
  ".cm-scroller": {
    overflow: "auto",
    fontFamily: "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace",
    lineHeight: "1.6",
  },
  ".cm-gutters": {
    backgroundColor: "var(--background)",
    color: "var(--muted-foreground)",
    borderRight: "1px solid var(--border)",
  },
});

export function GitDiffView({ diff, onClose }: GitDiffViewProps) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const modifiedTextRef = useRef(diff.modified);
  const [unified, setUnified] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);

  const editable = !diff.staged && !diff.isBinary && !diff.title;

  useEffect(() => {
    modifiedTextRef.current = diff.modified;
    setDirty(false);
  }, [diff]);

  useEffect(() => {
    const host = hostRef.current;
    if (!host || diff.isBinary) return;

    const baseExts = [
      lineNumbers(),
      EditorView.lineWrapping,
      markdown({ base: markdownLanguage }),
      diffTheme,
    ];

    if (unified) {
      const view = new EditorView({
        parent: host,
        state: EditorState.create({
          doc: modifiedTextRef.current,
          extensions: [
            ...baseExts,
            EditorState.readOnly.of(!editable),
            unifiedMergeView({
              original: diff.original,
              highlightChanges: true,
              gutter: true,
              mergeControls: false,
            }),
            EditorView.updateListener.of((u) => {
              if (u.docChanged) {
                modifiedTextRef.current = u.state.doc.toString();
                setDirty(true);
              }
            }),
          ],
        }),
      });
      return () => view.destroy();
    }

    const mv = new MergeView({
      parent: host,
      a: {
        doc: diff.original,
        extensions: [...baseExts, EditorState.readOnly.of(true)],
      },
      b: {
        doc: modifiedTextRef.current,
        extensions: [
          ...baseExts,
          EditorState.readOnly.of(!editable),
          EditorView.updateListener.of((u) => {
            if (u.docChanged) {
              modifiedTextRef.current = u.state.doc.toString();
              setDirty(true);
            }
          }),
        ],
      },
      highlightChanges: true,
      gutter: true,
    });

    return () => mv.destroy();
  }, [diff.repoId, diff.relPath, diff.original, diff.modified, diff.isBinary, unified, editable]);

  const handleSave = async () => {
    if (!editable || saving) return;
    setSaving(true);
    try {
      await markdownApi.writeFile({
        sourceKind: "repo",
        repoId: diff.repoId,
        relPath: diff.relPath,
        content: modifiedTextRef.current,
      });
      setDirty(false);
      setSavedNotice("Đã lưu thay đổi");
      setTimeout(() => setSavedNotice(null), 1600);
      await useMarkdownStore.getState().refreshGitInfo(diff.repoId);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col bg-background">
      <div className="flex h-9 shrink-0 items-center justify-between border-b bg-card/60 px-3 text-xs">
        <div className="flex items-center gap-2">
          <span className="rounded bg-primary/15 px-1.5 py-0.5 text-[10px] font-semibold text-primary">
            DIFF
          </span>
          <span className="font-mono font-medium">
            {diff.title ?? `${diff.relPath} (${diff.staged ? "HEAD ↔ Staged" : "HEAD ↔ Working Tree"})`}
          </span>
          {savedNotice && <span className="text-[11px] text-emerald-600">{savedNotice}</span>}
        </div>

        <div className="flex items-center gap-1">
          {!diff.isBinary && (
            <Button
              variant="outline"
              size="sm"
              className="h-7 gap-1 text-[11px]"
              onClick={() => setUnified((v) => !v)}
              title="Chuyển dạng 2 cột / gộp 1 cột"
            >
              {unified ? <Columns2 className="h-3.5 w-3.5" /> : <Rows2 className="h-3.5 w-3.5" />}
              {unified ? "2 cột" : "1 cột"}
            </Button>
          )}
          {editable && (
            <Button
              size="sm"
              className="h-7 gap-1 text-[11px]"
              disabled={!dirty || saving}
              onClick={() => void handleSave()}
            >
              <Save className="h-3.5 w-3.5" />
              Lưu bản sửa
            </Button>
          )}
          <Button variant="ghost" size="icon" className="h-7 w-7" onClick={onClose} title="Đóng Diff">
            <X className="h-4 w-4" />
          </Button>
        </div>
      </div>

      {diff.isBinary ? (
        <div className="flex flex-1 items-center justify-center p-8 text-xs text-muted-foreground">
          Tệp nhị phân / hình ảnh ({diff.relPath}) — không hỗ trợ so sánh diff dạng văn bản.
        </div>
      ) : (
        <div ref={hostRef} className="min-h-0 flex-1 overflow-auto" />
      )}
    </div>
  );
}
