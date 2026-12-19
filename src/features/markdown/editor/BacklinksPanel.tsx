// Panel Liên kết (Backlinks & Outgoing Links) hiển thị ở panel phải cạnh Mục lục (Outline).
// Dùng map tra cứu sẵn `backlinksByTarget` và `knowledgeKeysByNeedle` trong store nên cập nhật tức thì khi gõ.

import { useMemo, useState } from "react";
import {
  ArrowDownLeft,
  ArrowUpRight,
  ChevronDown,
  ChevronRight,
  FilePlus2,
  FileText,
  FolderGit2,
} from "lucide-react";
import { useMarkdownStore, type MdTabState } from "@/store/useMarkdownStore";
import {
  getBacklinksForNote,
  noteKeyForTab,
  resolveWikilink,
  type MdBacklinkHit,
} from "../knowledge/wikilink";

export interface BacklinksPanelProps {
  tab: MdTabState;
  onOpenBacklink: (hit: MdBacklinkHit) => void;
  onOpenWikilink: (target: string, heading: string | null) => void;
}

export function BacklinksPanel({
  tab,
  onOpenBacklink,
  onOpenWikilink,
}: BacklinksPanelProps) {
  const { knowledgeNotesByKey, knowledgeKeysByNeedle, backlinksByTarget } = useMarkdownStore();
  const [backlinksExpanded, setBacklinksExpanded] = useState(true);
  const [outgoingExpanded, setOutgoingExpanded] = useState(true);

  const currentKey = noteKeyForTab(tab);
  const currentNote = currentKey ? knowledgeNotesByKey[currentKey] ?? null : null;

  const backlinks = useMemo(
    () => getBacklinksForNote(currentNote, backlinksByTarget),
    [currentNote, backlinksByTarget],
  );

  const outgoing = useMemo(() => {
    if (!currentNote) return [];
    const seen = new Set<string>();
    return currentNote.links
      .filter((l) => {
        const k = `${l.target.toLowerCase()}#${(l.heading ?? "").toLowerCase()}`;
        if (seen.has(k)) return false;
        seen.add(k);
        return true;
      })
      .map((l) => {
        const res = resolveWikilink(
          l.target,
          currentNote,
          knowledgeNotesByKey,
          knowledgeKeysByNeedle,
        );
        return {
          link: l,
          resolved: res.status !== "missing",
          resolvedNote: res.status === "resolved" ? res.note : null,
        };
      });
  }, [currentNote, knowledgeNotesByKey, knowledgeKeysByNeedle]);

  return (
    <div className="flex h-full flex-col overflow-y-auto px-2 py-2 text-xs">
      {/* 1. Liên kết đến đây (Backlinks) */}
      <div className="mb-3">
        <button
          type="button"
          onClick={() => setBacklinksExpanded((v) => !v)}
          className="flex w-full items-center justify-between rounded px-1.5 py-1 font-semibold text-muted-foreground hover:bg-accent/50 hover:text-foreground"
        >
          <span className="inline-flex items-center gap-1.5">
            {backlinksExpanded ? (
              <ChevronDown className="h-3.5 w-3.5" />
            ) : (
              <ChevronRight className="h-3.5 w-3.5" />
            )}
            <ArrowDownLeft className="h-3.5 w-3.5 text-emerald-500" />
            Liên kết đến đây
          </span>
          <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] font-medium">
            {backlinks.length}
          </span>
        </button>

        {backlinksExpanded && (
          <div className="mt-1 space-y-1">
            {backlinks.length === 0 ? (
              <p className="px-2 py-2 text-[11px] text-muted-foreground">
                Chưa có ghi chú nào trỏ tới tài liệu này.
              </p>
            ) : (
              backlinks.map((hit, idx) => (
                <button
                  key={`${hit.sourceKey}:${hit.lineNumber}:${idx}`}
                  type="button"
                  onClick={() => onOpenBacklink(hit)}
                  className="block w-full rounded-md border border-transparent bg-muted/30 px-2 py-1.5 text-left transition-colors hover:border-border hover:bg-accent/60"
                >
                  <div className="flex items-center justify-between gap-1.5">
                    <span className="inline-flex min-w-0 items-center gap-1 font-medium text-foreground">
                      {hit.sourceKind === "repo" ? (
                        <FolderGit2 className="h-3 w-3 shrink-0 text-sky-500" />
                      ) : (
                        <FileText className="h-3 w-3 shrink-0 text-amber-500" />
                      )}
                      <span className="truncate">{hit.sourceTitle}</span>
                    </span>
                    <span className="shrink-0 text-[10px] text-muted-foreground">
                      L{hit.lineNumber}
                    </span>
                  </div>
                  <div className="mt-0.5 line-clamp-2 text-[11px] text-muted-foreground">
                    {hit.context}
                  </div>
                </button>
              ))
            )}
          </div>
        )}
      </div>

      {/* 2. Liên kết đi (Outgoing Links) */}
      <div>
        <button
          type="button"
          onClick={() => setOutgoingExpanded((v) => !v)}
          className="flex w-full items-center justify-between rounded px-1.5 py-1 font-semibold text-muted-foreground hover:bg-accent/50 hover:text-foreground"
        >
          <span className="inline-flex items-center gap-1.5">
            {outgoingExpanded ? (
              <ChevronDown className="h-3.5 w-3.5" />
            ) : (
              <ChevronRight className="h-3.5 w-3.5" />
            )}
            <ArrowUpRight className="h-3.5 w-3.5 text-sky-500" />
            Liên kết đi
          </span>
          <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] font-medium">
            {outgoing.length}
          </span>
        </button>

        {outgoingExpanded && (
          <div className="mt-1 space-y-1">
            {outgoing.length === 0 ? (
              <p className="px-2 py-2 text-[11px] text-muted-foreground">
                Tài liệu này chưa có wikilink <code>[[...]]</code>.
              </p>
            ) : (
              outgoing.map(({ link, resolved, resolvedNote }, idx) => (
                <button
                  key={`${link.target}:${link.heading ?? ""}:${idx}`}
                  type="button"
                  onClick={() => onOpenWikilink(link.target, link.heading)}
                  className="flex w-full items-center justify-between gap-1.5 rounded-md px-2 py-1.5 text-left transition-colors hover:bg-accent/60"
                  title={
                    resolved
                      ? `Mở ${link.target}${link.heading ? `#${link.heading}` : ""}`
                      : `Chưa tồn tại — bấm để tạo ghi chú "${link.target}"`
                  }
                >
                  <span
                    className={`inline-flex min-w-0 items-center gap-1.5 ${
                      resolved ? "text-foreground" : "text-muted-foreground"
                    }`}
                  >
                    {resolved ? (
                      resolvedNote?.sourceKind === "repo" ? (
                        <FolderGit2 className="h-3 w-3 shrink-0 text-sky-500" />
                      ) : (
                        <FileText className="h-3 w-3 shrink-0 text-amber-500" />
                      )
                    ) : (
                      <FilePlus2 className="h-3 w-3 shrink-0 text-muted-foreground" />
                    )}
                    <span className="truncate">
                      {link.target}
                      {link.heading ? (
                        <span className="text-muted-foreground">#{link.heading}</span>
                      ) : null}
                    </span>
                  </span>
                  {!resolved && (
                    <span className="shrink-0 rounded border border-dashed px-1 text-[9px] text-muted-foreground">
                      Chưa tạo
                    </span>
                  )}
                </button>
              ))
            )}
          </div>
        )}
      </div>
    </div>
  );
}
