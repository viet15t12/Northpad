import {
  BookMarked,
  BookOpen,
  CheckSquare,
  FileCode2,
  FileText,
  FolderGit2,
  type LucideIcon,
} from "lucide-react";

export type ContentKind = "pdf" | "markdown" | "repo" | "epub" | "notes" | "checklist";

const KIND_STYLE: Record<ContentKind, { icon: LucideIcon; tone: string }> = {
  pdf: { icon: FileText, tone: "bg-rose-500/12 text-rose-600 dark:text-rose-400" },
  markdown: { icon: FileCode2, tone: "bg-sky-500/12 text-sky-600 dark:text-sky-400" },
  repo: { icon: FolderGit2, tone: "bg-orange-500/12 text-orange-600 dark:text-orange-400" },
  epub: { icon: BookOpen, tone: "bg-emerald-500/12 text-emerald-600 dark:text-emerald-400" },
  notes: { icon: BookMarked, tone: "bg-violet-500/12 text-violet-600 dark:text-violet-400" },
  checklist: { icon: CheckSquare, tone: "bg-amber-500/12 text-amber-600 dark:text-amber-400" },
};

export function KindIcon({ kind, size = "md" }: { kind: ContentKind; size?: "md" | "lg" }) {
  const { icon: Icon, tone } = KIND_STYLE[kind];
  const box = size === "lg" ? "h-10 w-10 rounded-xl" : "h-8 w-8 rounded-lg";
  const glyph = size === "lg" ? "h-5 w-5" : "h-4 w-4";
  return (
    <span className={`flex shrink-0 items-center justify-center ${box} ${tone}`}>
      <Icon className={glyph} />
    </span>
  );
}
