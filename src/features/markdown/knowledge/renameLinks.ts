// Lập kế hoạch và viết lại Wikilinks `[[...]]` an toàn khi Rename / Move file:
// - Chụp snapshot `preNotesByKey` / `preKeysByNeedle` / `preBacklinksByTarget` TRƯỚC khi rename
//   (tránh race với File Watcher làm key cũ biến mất)
// - Chỉ sửa các link mà `resolveWikilink` ở trạng thái trước khi rename trỏ ĐÚNG vào `oldNote.key`
//   (tránh sửa nhầm khi hai thư mục có note trùng tên stem)
// - Nếu chỉ move mà tên không đổi và link ngắn vẫn resolve đúng vào note đích -> bỏ qua (không hiện modal nếu 0 link cần sửa)
// - Bỏ qua code fence & inline code, giữ nguyên `#heading`, `|alias`, `\|alias`.

import type { MdIndexedNote } from "@/lib/markdownApi";
import {
  getBacklinksForNote,
  normalizeWikilinkNeedle,
  patchSingleNoteInMaps,
  resolveWikilink,
  type MdBacklinkHit,
} from "./wikilink.ts";

export interface RenameAffectedSource {
  sourceNote: MdIndexedNote;
  linkCount: number;
  /** Số dòng ví dụ (dùng hiển thị xem trước trong modal). */
  sampleLines: number[];
}

export interface RenameLinkPlan {
  oldNote: MdIndexedNote;
  newTitle: string;
  newStem: string;
  newRelPath: string | null;
  /** Snapshot trước khi đổi tên để rewriter kiểm tra `resolveWikilink` chính xác. */
  preNotesByKey: Record<string, MdIndexedNote>;
  preKeysByNeedle: Record<string, string[]>;
  /** Snapshot mô phỏng sau khi đổi tên/di chuyển để kiểm tra link ngắn còn hợp lệ hay không. */
  postNotesByKey: Record<string, MdIndexedNote>;
  postKeysByNeedle: Record<string, string[]>;
  affectedSources: RenameAffectedSource[];
  totalLinks: number;
}

export interface RewriteResult {
  content: string;
  replacedCount: number;
}

const INVALID_WIKILINK_TITLE_RE = /[|#[\]]/;

export function hasInvalidWikilinkTitleChars(title: string): boolean {
  return INVALID_WIKILINK_TITLE_RE.test(title);
}

function stripMdExt(relPath: string): string {
  return relPath.replace(/\\/g, "/").replace(/\.(md|mdx)$/i, "");
}

function decideReplacementTarget(
  rawLinkTarget: string,
  sourceNote: MdIndexedNote,
  plan: Pick<
    RenameLinkPlan,
    "oldNote" | "newTitle" | "newRelPath" | "preNotesByKey" | "preKeysByNeedle" | "postNotesByKey" | "postKeysByNeedle"
  >,
): string | null {
  // 1. Chỉ sửa nếu ở trạng thái TRƯỚC rename, link này thực sự trỏ tới `oldNote.key`
  const preRes = resolveWikilink(
    rawLinkTarget,
    sourceNote,
    plan.preNotesByKey,
    plan.preKeysByNeedle,
  );
  if (preRes.status !== "resolved" || preRes.note.key !== plan.oldNote.key) {
    return null;
  }

  const hasSlash = rawLinkTarget.includes("/") || rawLinkTarget.includes("\\");
  const newKey =
    plan.oldNote.sourceKind === "repo" && plan.oldNote.repoId && plan.newRelPath
      ? `repo:${plan.oldNote.repoId}:${plan.newRelPath}`
      : plan.oldNote.key;

  // 2. Nếu link dạng ngắn (không `/`), kiểm tra xem sau rename/move link cũ có còn resolve đúng không
  if (!hasSlash) {
    const postResSame = resolveWikilink(
      rawLinkTarget,
      sourceNote,
      plan.postNotesByKey,
      plan.postKeysByNeedle,
    );
    if (postResSame.status === "resolved" && postResSame.note.key === newKey) {
      return null; // Move không đổi tên và không gây mơ hồ -> không cần sửa
    }

    // Kiểm tra xem `newTitle` ngắn có resolve duy nhất tới note đích không; nếu trùng tên -> dùng đường dẫn đầy đủ
    const postResShort = resolveWikilink(
      plan.newTitle,
      sourceNote,
      plan.postNotesByKey,
      plan.postKeysByNeedle,
    );
    if (postResShort.status === "resolved" && postResShort.note.key === newKey) {
      return plan.newTitle;
    }
    return plan.newRelPath ? stripMdExt(plan.newRelPath) : plan.newTitle;
  }

  // 3. Link dạng đường dẫn (`folder/old`) -> đổi sang đường dẫn mới (bỏ `.md`)
  const nextPath = plan.newRelPath ? stripMdExt(plan.newRelPath) : plan.newTitle;
  if (normalizeWikilinkNeedle(rawLinkTarget) === normalizeWikilinkNeedle(nextPath)) {
    return null;
  }
  return nextPath;
}

/** Chụp snapshot TRƯỚC khi rename/move và tính danh sách file + số link thực sự cần sửa. */
export function buildRenameLinkPlan(args: {
  oldNote: MdIndexedNote;
  newTitle: string;
  newRelPath: string | null;
  preNotesByKey: Record<string, MdIndexedNote>;
  preKeysByNeedle: Record<string, string[]>;
  preBacklinksByTarget: Record<string, MdBacklinkHit[]>;
}): RenameLinkPlan | null {
  const { oldNote, newTitle, newRelPath, preNotesByKey, preKeysByNeedle, preBacklinksByTarget } = args;
  const newStem = normalizeWikilinkNeedle(newTitle);
  const newKey =
    oldNote.sourceKind === "repo" && oldNote.repoId && newRelPath
      ? `repo:${oldNote.repoId}:${newRelPath.replace(/\\/g, "/").replace(/^\/+/, "")}`
      : oldNote.key;

  // Mô phỏng trạng thái index sau khi đổi tên/di chuyển
  const removed = patchSingleNoteInMaps(
    preNotesByKey,
    preKeysByNeedle,
    preBacklinksByTarget,
    null,
    oldNote.key,
  );
  const movedNote: MdIndexedNote = {
    ...oldNote,
    key: newKey,
    title: newTitle,
    stem: newStem,
    relPath: newRelPath,
  };
  const postMaps = patchSingleNoteInMaps(
    removed.notesByKey,
    removed.keysByNeedle,
    removed.backlinksByTarget,
    movedNote,
  );

  // Tìm tất cả note nguồn có backlink tới `oldNote`
  const hits = getBacklinksForNote(oldNote, preBacklinksByTarget);
  const sourceKeys = new Set(hits.map((h) => h.sourceKey));
  // Cũng kiểm tra chính `oldNote` nếu tự link tới mình? Thường không cần, giữ chỉ các note khác

  const planBase = {
    oldNote,
    newTitle,
    newRelPath,
    preNotesByKey,
    preKeysByNeedle,
    postNotesByKey: postMaps.notesByKey,
    postKeysByNeedle: postMaps.keysByNeedle,
  };

  const affectedSources: RenameAffectedSource[] = [];
  let totalLinks = 0;

  for (const sk of sourceKeys) {
    const srcNote = preNotesByKey[sk];
    if (!srcNote) continue;
    let count = 0;
    const sampleLines: number[] = [];
    for (const link of srcNote.links) {
      const replacement = decideReplacementTarget(link.target, srcNote, planBase);
      if (replacement !== null) {
        count++;
        if (sampleLines.length < 3 && !sampleLines.includes(link.lineNumber)) {
          sampleLines.push(link.lineNumber);
        }
      }
    }
    if (count > 0) {
      affectedSources.push({ sourceNote: srcNote, linkCount: count, sampleLines });
      totalLinks += count;
    }
  }

  if (totalLinks === 0) return null;

  affectedSources.sort((a, b) => a.sourceNote.title.localeCompare(b.sourceNote.title));

  return {
    ...planBase,
    newStem,
    affectedSources,
    totalLinks,
  };
}

function parseFenceOpen(trimmed: string): { ch: string; len: number } | null {
  if (trimmed.startsWith("```") || trimmed.startsWith("~~~")) {
    const ch = trimmed[0];
    let len = 0;
    while (len < trimmed.length && trimmed[len] === ch) len++;
    if (len >= 3) return { ch, len };
  }
  return null;
}

function isFenceClose(trimmed: string, fence: { ch: string; len: number }): boolean {
  let len = 0;
  while (len < trimmed.length && trimmed[len] === fence.ch) len++;
  return len >= fence.len && trimmed.slice(len).trim().length === 0;
}

function rewriteSegment(
  segment: string,
  sourceNote: MdIndexedNote,
  plan: RenameLinkPlan,
): { text: string; count: number } {
  let out = "";
  let lastCopied = 0;
  let i = 0;
  let count = 0;
  const len = segment.length;

  while (i + 1 < len) {
    if (segment[i] === "[" && segment[i + 1] === "[") {
      const prev = i > 0 ? segment[i - 1] : null;
      const closeIdx = segment.indexOf("]]", i + 2);
      if (closeIdx === -1) break;

      const inner = segment.slice(i + 2, closeIdx);
      if (prev !== "!" && prev !== "\\" && inner.length > 0 && !inner.includes("[")) {
        const pipeIdx = inner.indexOf("|");
        let leftPart = inner;
        let pipeSuffix = "";
        if (pipeIdx !== -1) {
          const escaped = pipeIdx > 0 && inner[pipeIdx - 1] === "\\";
          leftPart = escaped ? inner.slice(0, pipeIdx - 1) : inner.slice(0, pipeIdx);
          pipeSuffix = escaped ? inner.slice(pipeIdx - 1) : inner.slice(pipeIdx);
        }

        const hashIdx = leftPart.indexOf("#");
        const targetRaw = hashIdx !== -1 ? leftPart.slice(0, hashIdx) : leftPart;
        const headingSuffix = hashIdx !== -1 ? leftPart.slice(hashIdx) : "";
        const targetTrimmed = targetRaw.trim();

        if (targetTrimmed.length > 0) {
          const replacement = decideReplacementTarget(targetTrimmed, sourceNote, plan);
          if (replacement !== null) {
            out += segment.slice(lastCopied, i + 2);
            out += `${replacement}${headingSuffix}${pipeSuffix}`;
            lastCopied = closeIdx;
            count++;
          }
        }
      }
      i = closeIdx + 2;
      continue;
    }
    i++;
  }

  out += segment.slice(lastCopied);
  return { text: out, count };
}

function rewriteLineOutsideInlineCode(
  line: string,
  sourceNote: MdIndexedNote,
  plan: RenameLinkPlan,
): { text: string; count: number } {
  let out = "";
  let segStart = 0;
  let i = 0;
  let count = 0;
  const len = line.length;

  while (i < len) {
    if (line[i] === "`") {
      let tickCount = 0;
      while (i + tickCount < len && line[i + tickCount] === "`") tickCount++;
      let search = i + tickCount;
      let closePos = -1;
      while (search < len) {
        if (line[search] === "`") {
          let run = 0;
          while (search + run < len && line[search + run] === "`") run++;
          if (run === tickCount) {
            closePos = search;
            break;
          }
          search += run;
        } else {
          search++;
        }
      }

      if (closePos !== -1) {
        if (i > segStart) {
          const r = rewriteSegment(line.slice(segStart, i), sourceNote, plan);
          out += r.text;
          count += r.count;
        }
        out += line.slice(i, closePos + tickCount);
        i = closePos + tickCount;
        segStart = i;
        continue;
      } else {
        i += tickCount;
        continue;
      }
    }
    i++;
  }

  if (segStart < len) {
    const r = rewriteSegment(line.slice(segStart), sourceNote, plan);
    out += r.text;
    count += r.count;
  }
  return { text: out, count };
}

/** Viết lại toàn bộ wikilink hợp lệ trong nội dung của 1 file nguồn (bỏ qua code fence & inline code). */
export function rewriteWikilinksInMarkdown(
  sourceContent: string,
  sourceNote: MdIndexedNote,
  plan: RenameLinkPlan,
): RewriteResult {
  const eol = sourceContent.includes("\r\n") ? "\r\n" : "\n";
  const lines = sourceContent.split(/\r?\n/);
  let activeFence: { ch: string; len: number } | null = null;
  let replacedCount = 0;

  const nextLines = lines.map((line) => {
    const trimmed = line.trim();
    if (activeFence) {
      if (isFenceClose(trimmed, activeFence)) activeFence = null;
      return line;
    }
    const opened = parseFenceOpen(trimmed);
    if (opened) {
      activeFence = opened;
      return line;
    }
    if (!line.includes("[[")) return line;
    const r = rewriteLineOutsideInlineCode(line, sourceNote, plan);
    replacedCount += r.count;
    return r.text;
  });

  return {
    content: replacedCount > 0 ? nextLines.join(eol) : sourceContent,
    replacedCount,
  };
}
