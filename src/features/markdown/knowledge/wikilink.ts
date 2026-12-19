// Bộ phân giải Wikilink, map chỉ mục Backlinks O(1), fuzzy search và làm sạch tên file.

import type { MdIndexedNote } from "@/lib/markdownApi";

export interface MdBacklinkHit {
  sourceKey: string;
  sourceTitle: string;
  sourceKind: "standalone" | "repo";
  sourceLabel: string;
  docId: string | null;
  repoId: string | null;
  relPath: string | null;
  lineNumber: number;
  context: string;
  heading: string | null;
}

export type WikilinkResolveResult =
  | { status: "resolved"; note: MdIndexedNote }
  | { status: "ambiguous"; candidates: MdIndexedNote[] }
  | { status: "missing" };

export function normalizeWikilinkNeedle(rawTarget: string): string {
  return rawTarget
    .trim()
    .replace(/\\/g, "/")
    .replace(/\.(md|mdx)$/i, "")
    .toLowerCase();
}

export function noteKeyForTab(tab: {
  sourceKind: "standalone" | "repo";
  docId: string | null;
  repoId: string | null;
  relPath: string | null;
}): string | null {
  if (tab.sourceKind === "standalone" && tab.docId) {
    return `standalone:${tab.docId}`;
  }
  if (tab.sourceKind === "repo" && tab.repoId && tab.relPath) {
    return `repo:${tab.repoId}:${tab.relPath.replace(/\\/g, "/").replace(/^\/+/, "")}`;
  }
  return null;
}

function getNoteNeedles(note: MdIndexedNote): string[] {
  const out = new Set<string>();
  const stem = normalizeWikilinkNeedle(note.stem || note.title);
  if (stem) out.add(stem);
  const titleNeedle = normalizeWikilinkNeedle(note.title);
  if (titleNeedle) out.add(titleNeedle);
  if (note.relPath) {
    const relNoExt = normalizeWikilinkNeedle(note.relPath);
    if (relNoExt) out.add(relNoExt);
  }
  return Array.from(out);
}

/** Xây dựng toàn bộ map `keysByNeedle` và `backlinksByTarget` từ `notesByKey`. */
export function buildKnowledgeMaps(notesByKey: Record<string, MdIndexedNote>): {
  keysByNeedle: Record<string, string[]>;
  backlinksByTarget: Record<string, MdBacklinkHit[]>;
} {
  const keysByNeedle: Record<string, string[]> = {};
  const backlinksByTarget: Record<string, MdBacklinkHit[]> = {};

  for (const note of Object.values(notesByKey)) {
    for (const needle of getNoteNeedles(note)) {
      if (!keysByNeedle[needle]) keysByNeedle[needle] = [];
      if (!keysByNeedle[needle].includes(note.key)) {
        keysByNeedle[needle].push(note.key);
      }
    }

    for (const link of note.links) {
      const targetNeedle = normalizeWikilinkNeedle(link.target);
      if (!targetNeedle) continue;
      if (!backlinksByTarget[targetNeedle]) backlinksByTarget[targetNeedle] = [];
      backlinksByTarget[targetNeedle].push({
        sourceKey: note.key,
        sourceTitle: note.title,
        sourceKind: note.sourceKind,
        sourceLabel: note.sourceLabel,
        docId: note.docId,
        repoId: note.repoId,
        relPath: note.relPath,
        lineNumber: link.lineNumber,
        context: link.context,
        heading: link.heading,
      });
    }
  }

  return { keysByNeedle, backlinksByTarget };
}

/** Cập nhật cục bộ map chỉ cho 1 note thay đổi (không duyệt lại toàn bộ index). */
export function patchSingleNoteInMaps(
  prevNotesByKey: Record<string, MdIndexedNote>,
  prevKeysByNeedle: Record<string, string[]>,
  prevBacklinksByTarget: Record<string, MdBacklinkHit[]>,
  nextNote: MdIndexedNote | null,
  removedKey?: string,
): {
  notesByKey: Record<string, MdIndexedNote>;
  keysByNeedle: Record<string, string[]>;
  backlinksByTarget: Record<string, MdBacklinkHit[]>;
} {
  const targetKey = nextNote?.key ?? removedKey;
  if (!targetKey) {
    return {
      notesByKey: prevNotesByKey,
      keysByNeedle: prevKeysByNeedle,
      backlinksByTarget: prevBacklinksByTarget,
    };
  }

  const prevNote = prevNotesByKey[targetKey];
  const notesByKey = { ...prevNotesByKey };
  const keysByNeedle = { ...prevKeysByNeedle };
  const backlinksByTarget = { ...prevBacklinksByTarget };

  // 1. Gỡ các mục cũ của `prevNote`
  if (prevNote) {
    for (const needle of getNoteNeedles(prevNote)) {
      const list = keysByNeedle[needle];
      if (!list) continue;
      const filtered = list.filter((k) => k !== targetKey);
      if (filtered.length > 0) keysByNeedle[needle] = filtered;
      else delete keysByNeedle[needle];
    }

    const oldTargets = new Set(
      prevNote.links.map((l) => normalizeWikilinkNeedle(l.target)).filter(Boolean),
    );
    for (const tNeedle of oldTargets) {
      const hits = backlinksByTarget[tNeedle];
      if (!hits) continue;
      const filtered = hits.filter((h) => h.sourceKey !== targetKey);
      if (filtered.length > 0) backlinksByTarget[tNeedle] = filtered;
      else delete backlinksByTarget[tNeedle];
    }
  }

  // 2. Chèn mục mới (hoặc xoá nếu `nextNote === null`)
  if (nextNote) {
    notesByKey[targetKey] = nextNote;
    for (const needle of getNoteNeedles(nextNote)) {
      const existing = keysByNeedle[needle] ?? [];
      if (!existing.includes(targetKey)) {
        keysByNeedle[needle] = [...existing, targetKey];
      }
    }

    for (const link of nextNote.links) {
      const tNeedle = normalizeWikilinkNeedle(link.target);
      if (!tNeedle) continue;
      const existing = backlinksByTarget[tNeedle] ?? [];
      backlinksByTarget[tNeedle] = [
        ...existing,
        {
          sourceKey: nextNote.key,
          sourceTitle: nextNote.title,
          sourceKind: nextNote.sourceKind,
          sourceLabel: nextNote.sourceLabel,
          docId: nextNote.docId,
          repoId: nextNote.repoId,
          relPath: nextNote.relPath,
          lineNumber: link.lineNumber,
          context: link.context,
          heading: link.heading,
        },
      ];
    }
  } else {
    delete notesByKey[targetKey];
  }

  return { notesByKey, keysByNeedle, backlinksByTarget };
}

/** Lấy danh sách Backlinks trỏ tới một note (dùng map tra cứu sẵn, không duyệt toàn index). */
export function getBacklinksForNote(
  note: MdIndexedNote | null,
  backlinksByTarget: Record<string, MdBacklinkHit[]>,
): MdBacklinkHit[] {
  if (!note) return [];
  const seen = new Set<string>();
  const hits: MdBacklinkHit[] = [];

  for (const needle of getNoteNeedles(note)) {
    const list = backlinksByTarget[needle];
    if (!list) continue;
    for (const h of list) {
      if (h.sourceKey === note.key) continue;
      const dedupKey = `${h.sourceKey}:${h.lineNumber}:${h.context}`;
      if (!seen.has(dedupKey)) {
        seen.add(dedupKey);
        hits.push(h);
      }
    }
  }

  // Cũng kiểm tra trường hợp link dùng hậu tố đường dẫn như `folder/note`
  if (note.relPath) {
    const parts = normalizeWikilinkNeedle(note.relPath).split("/").filter(Boolean);
    for (let i = 1; i < parts.length - 1; i++) {
      const suffix = parts.slice(i).join("/");
      const list = backlinksByTarget[suffix];
      if (!list) continue;
      for (const h of list) {
        if (h.sourceKey === note.key) continue;
        const dedupKey = `${h.sourceKey}:${h.lineNumber}:${h.context}`;
        if (!seen.has(dedupKey)) {
          seen.add(dedupKey);
          hits.push(h);
        }
      }
    }
  }

  return hits;
}

function dirSegments(relPath: string | null): string[] {
  if (!relPath) return [];
  const norm = relPath.replace(/\\/g, "/").replace(/^\/+/, "");
  const idx = norm.lastIndexOf("/");
  if (idx === -1) return [];
  return norm
    .slice(0, idx)
    .split("/")
    .filter(Boolean)
    .map((s) => s.toLowerCase());
}

/** Điểm gần nhau giữa `source` và `candidate` (cao hơn = gần hơn).
 *  Dùng `relPath` (với Repo: đường dẫn đĩa; với Standalone Vault: đường dẫn thư mục ảo). */
function proximityScore(source: MdIndexedNote | null, candidate: MdIndexedNote): number {
  if (!source) return 0;
  const sameSource =
    source.sourceKind === candidate.sourceKind &&
    (source.sourceKind === "standalone" || source.repoId === candidate.repoId);
  if (!sameSource) return 0;

  const a = dirSegments(source.relPath);
  const b = dirSegments(candidate.relPath);

  let common = 0;
  while (common < a.length && common < b.length && a[common] === b[common]) {
    common++;
  }
  const steps = a.length - common + (b.length - common);
  // Cùng nguồn có nền +1000; càng ít bước lên/xuống thư mục càng cao điểm
  return 1000 + common * 10 - steps * 25;
}

export function resolveWikilink(
  rawTarget: string,
  sourceNote: MdIndexedNote | null,
  notesByKey: Record<string, MdIndexedNote>,
  keysByNeedle: Record<string, string[]>,
): WikilinkResolveResult {
  const needle = normalizeWikilinkNeedle(rawTarget);
  if (!needle) return { status: "missing" };

  let candidateKeys: string[] = [];

  if (needle.includes("/")) {
    // Khớp chính xác hoặc hậu tố đường dẫn tương đối (`folder/note`)
    for (const note of Object.values(notesByKey)) {
      if (!note.relPath) continue;
      const normRel = normalizeWikilinkNeedle(note.relPath);
      if (normRel === needle || normRel.endsWith(`/${needle}`)) {
        candidateKeys.push(note.key);
      }
    }
  } else {
    candidateKeys = [...(keysByNeedle[needle] ?? [])];
  }

  const candidates = candidateKeys
    .map((k) => notesByKey[k])
    .filter((n): n is MdIndexedNote => Boolean(n));

  if (candidates.length === 0) return { status: "missing" };
  if (candidates.length === 1) return { status: "resolved", note: candidates[0] };

  // Tính khoảng cách thư mục để ưu tiên note gần nhất
  const scored = candidates.map((note) => ({
    note,
    score: proximityScore(sourceNote, note),
  }));
  scored.sort((a, b) => b.score - a.score);

  const bestScore = scored[0].score;
  const topTied = scored.filter((s) => s.score === bestScore).map((s) => s.note);
  if (topTied.length === 1) {
    return { status: "resolved", note: topTied[0] };
  }
  return { status: "ambiguous", candidates: topTied };
}

/** Làm sạch tên file khi tạo note mới từ wikilink chưa tồn tại (tránh ký tự cấm Windows `<>:"/\|?*`). */
export function sanitizeNewNoteTarget(
  rawTarget: string,
  allowSubdirs: boolean,
): { title: string; relFileName: string } | null {
  const stripped = rawTarget
    .trim()
    .replace(/\\/g, "/")
    .replace(/\.(md|mdx)$/i, "");
  if (!stripped) return null;

  const cleanSegment = (seg: string) =>
    seg
      .replace(/[<>:"|?*\x00-\x1f]/g, "-")
      .replace(/\.+$/g, "")
      .trim();

  if (allowSubdirs && stripped.includes("/")) {
    const parts = stripped
      .split("/")
      .map(cleanSegment)
      .filter((p) => p.length > 0 && p !== "." && p !== "..");
    if (parts.length === 0) return null;
    const title = parts[parts.length - 1];
    return {
      title,
      relFileName: `${parts.join("/")}.md`,
    };
  }

  const single = cleanSegment(stripped.replace(/\//g, "-"));
  if (!single || single === "." || single === "..") return null;
  return {
    title: single,
    relFileName: `${single}.md`,
  };
}

/** Fuzzy match nhẹ (hỗ trợ bỏ dấu tiếng Việt cơ bản), trả về điểm > 0 nếu khớp, -1 nếu không khớp. */
export function normalizeForSearch(s: string): string {
  return s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d");
}

export function fuzzyScore(rawQuery: string, rawText: string): number {
  const q = normalizeForSearch(rawQuery.trim());
  if (!q) return 1;
  const text = normalizeForSearch(rawText);
  if (text === q) return 1000;
  if (text.startsWith(q)) return 800 - text.length;
  const idx = text.indexOf(q);
  if (idx !== -1) return 600 - idx * 2 - text.length * 0.2;

  // Subsequence fuzzy match
  let qi = 0;
  let score = 0;
  let streak = 0;
  for (let ti = 0; ti < text.length && qi < q.length; ti++) {
    if (text[ti] === q[qi]) {
      qi++;
      streak++;
      const atBoundary =
        ti === 0 || text[ti - 1] === " " || text[ti - 1] === "/" || text[ti - 1] === "-" || text[ti - 1] === "_";
      score += 10 + streak * 4 + (atBoundary ? 12 : 0);
    } else {
      streak = 0;
    }
  }
  return qi === q.length ? score - text.length * 0.1 : -1;
}
