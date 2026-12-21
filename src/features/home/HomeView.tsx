// Trang chủ mặc định của Northpad:
// Tìm kiếm thống nhất xuyên suốt tài liệu (PDF, Markdown, Repo Git, EPUB, Ghi chú, Checklist)
// + Tiếp tục đọc, tổng quan nhanh, mở gần đây, Checklist hôm nay và danh sách tài liệu liên kết.

import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  BookMarked,
  BookOpen,
  CalendarDays,
  CheckCircle2,
  CheckSquare,
  ChevronRight,
  Circle,
  Clock,
  FileCode2,
  FilePlus2,
  FileText,
  FolderGit2,
  Library,
  Link2,
  Search,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { checklistApi } from "@/features/checklist/api";
import type { ChecklistSummary, ChecklistTask } from "@/features/checklist/types";
import { isTauriRuntime } from "@/lib/api";
import { markdownApi, type MdRepoSearchHit } from "@/lib/markdownApi";
import { useAppStore } from "@/store/useAppStore";
import { useMarkdownStore } from "@/store/useMarkdownStore";
import { usePdfStore } from "@/store/usePdfStore";

type SearchScope = "all" | "pdf" | "markdown" | "repo" | "epub" | "notes" | "checklist";

interface UnifiedResult {
  id: string;
  kind: Exclude<SearchScope, "all">;
  title: string;
  subtitle: string;
  badge?: string;
  warning?: boolean;
  onOpen: () => void;
}

function getGreeting(): string {
  const h = new Date().getHours();
  if (h < 12) return "Chào buổi sáng";
  if (h < 18) return "Chào buổi chiều";
  return "Chào buổi tối";
}

function formatTodayVi(): string {
  try {
    const formatted = new Intl.DateTimeFormat("vi-VN", {
      weekday: "long",
      day: "numeric",
      month: "long",
      year: "numeric",
    }).format(new Date());
    return formatted.charAt(0).toUpperCase() + formatted.slice(1);
  } catch {
    return new Date().toLocaleDateString("vi-VN");
  }
}

function formatRelativeTime(ts: number): string {
  const ms = ts < 1e12 ? ts * 1000 : ts;
  const diffSec = Math.max(0, Math.floor((Date.now() - ms) / 1000));
  if (diffSec < 60) return "Vừa xong";
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return `${mins} phút trước`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours} giờ trước`;
  const days = Math.floor(hours / 24);
  if (days === 1) return "Hôm qua";
  if (days < 7) return `${days} ngày trước`;
  return new Date(ms).toLocaleDateString("vi-VN", { day: "2-digit", month: "2-digit" });
}

export function HomeView() {
  const { books, notes, openBook, setActiveSection } = useAppStore();
  const pdfDocs = usePdfStore((s) => s.documents);
  const refreshPdf = usePdfStore((s) => s.refresh);
  const openPdfDoc = usePdfStore((s) => s.openDocument);

  const mdDocs = useMarkdownStore((s) => s.documents);
  const mdRepos = useMarkdownStore((s) => s.repos);
  const mdInitialized = useMarkdownStore((s) => s.initialized);
  const bootstrapMd = useMarkdownStore((s) => s.bootstrap);
  const openMdDoc = useMarkdownStore((s) => s.openStandaloneDoc);
  const createMdDoc = useMarkdownStore((s) => s.createStandaloneDoc);
  const openMdRepoFile = useMarkdownStore((s) => s.openRepoFile);

  const [query, setQuery] = useState("");
  const [scope, setScope] = useState<SearchScope>("all");
  const [repoHits, setRepoHits] = useState<MdRepoSearchHit[]>([]);
  const [searchingRepos, setSearchingRepos] = useState(false);

  const [clSummary, setClSummary] = useState<ChecklistSummary | null>(null);
  const [todayTasks, setTodayTasks] = useState<ChecklistTask[]>([]);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  const greeting = useMemo(() => getGreeting(), []);
  const todayLabel = useMemo(() => formatTodayVi(), []);

  // Nạp dữ liệu tổng quan từ các phân hệ độc lập khi vào Trang chủ
  useEffect(() => {
    if (pdfDocs.length === 0) {
      void refreshPdf();
    }
    if (!mdInitialized) {
      void bootstrapMd();
    }
    void checklistApi.getSummary().then(setClSummary).catch(() => {});
    void checklistApi
      .getTab("today", { limit: 8 })
      .then((res) => setTodayTasks([...res.overdue, ...res.tasks].slice(0, 8)))
      .catch(() => {});
  }, [pdfDocs.length, refreshPdf, mdInitialized, bootstrapMd]);

  // Phím tắt `Ctrl+K` để focus nhanh ô tìm kiếm trên Trang chủ
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        searchInputRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  // Tìm kiếm toàn văn trong các Repo Git đã gắn khi gõ >= 2 ký tự
  useEffect(() => {
    const q = query.trim();
    if (q.length < 2 || mdRepos.length === 0 || !isTauriRuntime()) {
      setRepoHits([]);
      setSearchingRepos(false);
      return;
    }
    if (scope !== "all" && scope !== "repo") {
      setRepoHits([]);
      return;
    }
    let cancelled = false;
    setSearchingRepos(true);
    const timer = setTimeout(() => {
      void Promise.all(
        mdRepos.map((r) => markdownApi.searchInRepo(r.id, q, false).catch(() => [])),
      )
        .then((lists) => {
          if (!cancelled) {
            setRepoHits(lists.flat().slice(0, 30));
          }
        })
        .finally(() => {
          if (!cancelled) setSearchingRepos(false);
        });
    }, 220);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [query, scope, mdRepos]);

  const jumpToPdf = (docId: string) => {
    openPdfDoc(docId);
    setActiveSection("pdf");
  };

  const jumpToMdDoc = (docId: string) => {
    setActiveSection("markdown");
    void openMdDoc(docId);
  };

  const jumpToRepoFile = (repoId: string, relPath: string, lineNumber?: number) => {
    setActiveSection("markdown");
    void openMdRepoFile(repoId, relPath, lineNumber ?? null);
  };

  // Kết quả tìm kiếm thống nhất
  const searchResults = useMemo<UnifiedResult[]>(() => {
    const q = query.trim().toLowerCase();
    if (!q) return [];
    const results: UnifiedResult[] = [];

    if (scope === "all" || scope === "pdf") {
      for (const d of pdfDocs) {
        if (
          d.title.toLowerCase().includes(q) ||
          (d.author ?? "").toLowerCase().includes(q) ||
          d.filePath.toLowerCase().includes(q)
        ) {
          results.push({
            id: `pdf-${d.id}`,
            kind: "pdf",
            title: d.title,
            subtitle: d.filePath,
            badge: d.storageMode === "link" ? "PDF · Link" : "PDF · Vault",
            warning: d.storageMode === "link" && !d.fileExists,
            onOpen: () => jumpToPdf(d.id),
          });
        }
      }
    }

    if (scope === "all" || scope === "markdown") {
      for (const d of mdDocs) {
        if (d.title.toLowerCase().includes(q) || d.filePath.toLowerCase().includes(q)) {
          results.push({
            id: `md-${d.id}`,
            kind: "markdown",
            title: d.title,
            subtitle: d.filePath,
            badge: d.storageMode === "link" ? "MD · Link" : "MD · Vault",
            warning: d.storageMode === "link" && d.fileExists === false,
            onOpen: () => jumpToMdDoc(d.id),
          });
        }
      }
    }

    if (scope === "all" || scope === "repo") {
      for (const r of mdRepos) {
        if (r.name.toLowerCase().includes(q) || r.rootPath.toLowerCase().includes(q)) {
          results.push({
            id: `repo-${r.id}`,
            kind: "repo",
            title: r.name,
            subtitle: r.rootPath,
            badge: r.isGit ? "Git Repo" : "Thư mục dự án",
            onOpen: () => setActiveSection("markdown"),
          });
        }
      }
      for (const hit of repoHits) {
        const repoName = mdRepos.find((r) => r.id === hit.repoId)?.name ?? "Repo";
        results.push({
          id: `hit-${hit.repoId}-${hit.relPath}-${hit.lineNumber}`,
          kind: "repo",
          title: `${hit.relPath}:${hit.lineNumber}`,
          subtitle: hit.lineText.trim(),
          badge: repoName,
          onOpen: () => jumpToRepoFile(hit.repoId, hit.relPath, hit.lineNumber),
        });
      }
    }

    if (scope === "all" || scope === "epub") {
      for (const b of books) {
        const title = b.title ?? "Sách chưa đặt tên";
        if (
          title.toLowerCase().includes(q) ||
          (b.author ?? "").toLowerCase().includes(q)
        ) {
          results.push({
            id: `epub-${b.id}`,
            kind: "epub",
            title,
            subtitle: b.author || "Chưa rõ tác giả",
            badge: "EPUB",
            onOpen: () => void openBook(b.id),
          });
        }
      }
    }

    if (scope === "all" || scope === "notes") {
      for (const n of notes) {
        if (
          (n.title ?? "").toLowerCase().includes(q) ||
          n.bodyMd.toLowerCase().includes(q)
        ) {
          results.push({
            id: `note-${n.id}`,
            kind: "notes",
            title: n.title || "Ghi chú không tiêu đề",
            subtitle: n.bodyMd.slice(0, 120),
            badge: "Ghi chú",
            onOpen: () => setActiveSection("notes"),
          });
        }
      }
    }

    if (scope === "all" || scope === "checklist") {
      for (const t of todayTasks) {
        if (t.title.toLowerCase().includes(q)) {
          results.push({
            id: `cl-${t.id}`,
            kind: "checklist",
            title: t.title,
            subtitle: t.status === "done" ? "Đã hoàn thành" : "Cần làm hôm nay",
            badge: "Checklist",
            onOpen: () => setActiveSection("checklist"),
          });
        }
      }
    }

    return results.slice(0, 40);
  }, [query, scope, pdfDocs, mdDocs, mdRepos, repoHits, books, notes, todayTasks]);

  // Tiếp tục đọc (Top 3 sách EPUB / PDF mở gần nhất)
  const continueReading = useMemo(() => {
    const list: {
      id: string;
      kind: "epub" | "pdf";
      title: string;
      subtitle: string;
      progress: number;
      progressLabel: string;
      ts: number;
      onOpen: () => void;
    }[] = [];

    for (const b of books) {
      if (b.lastOpenedAt) {
        const pct = Math.min(100, Math.max(0, Math.round(b.progressPercent * 100)));
        list.push({
          id: `cr-epub-${b.id}`,
          kind: "epub",
          title: b.title ?? "Sách chưa đặt tên",
          subtitle: b.author || "EPUB",
          progress: pct,
          progressLabel: `${pct}%`,
          ts: b.lastOpenedAt,
          onOpen: () => void openBook(b.id),
        });
      }
    }

    for (const d of pdfDocs) {
      if (d.lastOpenedAt) {
        const page = d.progressPage ?? 1;
        const pct =
          d.pageCount > 0 ? Math.min(100, Math.max(0, Math.round((page / d.pageCount) * 100))) : 0;
        list.push({
          id: `cr-pdf-${d.id}`,
          kind: "pdf",
          title: d.title,
          subtitle: d.author || "PDF",
          progress: pct,
          progressLabel: `Trang ${page}/${d.pageCount}`,
          ts: d.lastOpenedAt,
          onOpen: () => jumpToPdf(d.id),
        });
      }
    }

    return list.sort((a, b) => b.ts - a.ts).slice(0, 3);
  }, [books, pdfDocs]);

  // Mở gần đây xuyên phân hệ (PDF + Markdown + EPUB)
  const recentItems = useMemo(() => {
    const items: {
      id: string;
      kind: "pdf" | "markdown" | "epub";
      title: string;
      meta: string;
      badge: string;
      ts: number;
      onOpen: () => void;
    }[] = [];

    for (const d of pdfDocs) {
      if (d.lastOpenedAt) {
        items.push({
          id: `r-pdf-${d.id}`,
          kind: "pdf",
          title: d.title,
          meta:
            d.storageMode === "link"
              ? d.filePath
              : `Trang ${d.progressPage ?? 1}/${d.pageCount}`,
          badge: d.storageMode === "link" ? "PDF · Link" : "PDF",
          ts: d.lastOpenedAt,
          onOpen: () => jumpToPdf(d.id),
        });
      }
    }
    for (const d of mdDocs) {
      const ts = d.lastOpenedAt ?? d.updatedAt;
      items.push({
        id: `r-md-${d.id}`,
        kind: "markdown",
        title: d.title,
        meta: d.storageMode === "link" ? d.filePath : `${d.wordCount} từ`,
        badge: d.storageMode === "link" ? "MD · Link" : "Markdown",
        ts,
        onOpen: () => jumpToMdDoc(d.id),
      });
    }
    for (const b of books) {
      if (b.lastOpenedAt) {
        items.push({
          id: `r-epub-${b.id}`,
          kind: "epub",
          title: b.title ?? "Sách chưa đặt tên",
          meta: `${Math.round(b.progressPercent * 100)}% đã đọc`,
          badge: "EPUB",
          ts: b.lastOpenedAt,
          onOpen: () => void openBook(b.id),
        });
      }
    }
    return items.sort((a, b) => b.ts - a.ts).slice(0, 8);
  }, [pdfDocs, mdDocs, books]);

  // Tài liệu liên kết (Link) & Dự án Git
  const linkedResources = useMemo(() => {
    const list: {
      id: string;
      kind: "pdf" | "markdown" | "repo";
      title: string;
      path: string;
      missing: boolean;
      onOpen: () => void;
    }[] = [];

    for (const r of mdRepos) {
      list.push({
        id: `l-repo-${r.id}`,
        kind: "repo",
        title: r.name,
        path: r.rootPath,
        missing: false,
        onOpen: () => setActiveSection("markdown"),
      });
    }
    for (const d of mdDocs) {
      if (d.storageMode === "link") {
        list.push({
          id: `l-md-${d.id}`,
          kind: "markdown",
          title: d.title,
          path: d.filePath,
          missing: d.fileExists === false,
          onOpen: () => jumpToMdDoc(d.id),
        });
      }
    }
    for (const d of pdfDocs) {
      if (d.storageMode === "link") {
        list.push({
          id: `l-pdf-${d.id}`,
          kind: "pdf",
          title: d.title,
          path: d.filePath,
          missing: !d.fileExists,
          onOpen: () => jumpToPdf(d.id),
        });
      }
    }
    return list;
  }, [mdRepos, mdDocs, pdfDocs]);

  const toggleTodayTask = async (task: ChecklistTask) => {
    const nextDone = task.status !== "done";
    try {
      const updated = await checklistApi.setDone(task.id, nextDone);
      setTodayTasks((prev) => prev.map((t) => (t.id === task.id ? updated : t)));
      void checklistApi.getSummary().then(setClSummary).catch(() => {});
    } catch {
      // ignore
    }
  };

  const todayDoneCount = todayTasks.filter((t) => t.status === "done").length;

  const scopeTabs: { id: SearchScope; label: string }[] = [
    { id: "all", label: "Tất cả" },
    { id: "pdf", label: "PDF" },
    { id: "markdown", label: "Markdown" },
    { id: "repo", label: "Dự án & Git" },
    { id: "epub", label: "EPUB" },
    { id: "notes", label: "Ghi chú" },
    { id: "checklist", label: "Checklist" },
  ];

  const renderKindIcon = (kind: UnifiedResult["kind"]) => {
    switch (kind) {
      case "pdf":
        return (
          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-rose-500/10 text-rose-500">
            <FileText className="h-3.5 w-3.5" />
          </span>
        );
      case "markdown":
        return (
          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-sky-500/10 text-sky-500">
            <FileCode2 className="h-3.5 w-3.5" />
          </span>
        );
      case "repo":
        return (
          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-orange-500/10 text-orange-500">
            <FolderGit2 className="h-3.5 w-3.5" />
          </span>
        );
      case "epub":
        return (
          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-emerald-500/10 text-emerald-500">
            <BookOpen className="h-3.5 w-3.5" />
          </span>
        );
      case "notes":
        return (
          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-violet-500/10 text-violet-500">
            <BookMarked className="h-3.5 w-3.5" />
          </span>
        );
      case "checklist":
        return (
          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-amber-500/10 text-amber-500">
            <CheckSquare className="h-3.5 w-3.5" />
          </span>
        );
    }
  };

  return (
    <section className="mx-auto max-w-6xl space-y-6 pb-8">
      {/* Header thương hiệu + lời chào + hành động nhanh */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-border/70 pb-5">
        <div className="flex items-center gap-3.5">
          <img
            src="/logo.svg"
            alt="Northpad"
            className="h-10 w-10 rounded-xl shadow-sm ring-1 ring-border/60"
          />
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">{greeting}</h1>
            </div>
            <p className="mt-0.5 flex items-center gap-1.5 text-xs text-muted-foreground">
              <CalendarDays className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400" />
              <span>{todayLabel}</span>
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            className="gap-1.5 bg-sky-600 text-white hover:bg-sky-700 dark:bg-sky-500 dark:hover:bg-sky-600"
            onClick={() => {
              setActiveSection("markdown");
              void createMdDoc();
            }}
          >
            <FilePlus2 className="h-4 w-4" />
            Ghi chú mới
          </Button>
          <Button
            size="sm"
            variant="outline"
            className="gap-1.5"
            onClick={() => setActiveSection("library")}
          >
            <BookOpen className="h-4 w-4 text-sky-600 dark:text-sky-400" />
            Thư viện EPUB
          </Button>
          <Button
            size="sm"
            variant="outline"
            className="gap-1.5"
            onClick={() => setActiveSection("pdf")}
          >
            <FileText className="h-4 w-4 text-rose-500" />
            Kho PDF
          </Button>
        </div>
      </div>

      {/* Thanh tìm kiếm hợp nhất toàn ứng dụng */}
      <div className="rounded-2xl border border-border bg-card p-4 shadow-xs space-y-3">
        <div className="relative flex items-center">
          <Search className="pointer-events-none absolute left-3.5 h-4 w-4 text-muted-foreground" />
          <input
            ref={searchInputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Tìm tài liệu PDF, Markdown, tệp liên kết, nội dung Repo Git, sách EPUB…"
            className="h-11 w-full rounded-xl border border-input bg-background pl-10 pr-16 text-sm transition-shadow focus:border-sky-500 focus:outline-none focus:ring-2 focus:ring-sky-500/25"
          />
          {query ? (
            <button
              type="button"
              onClick={() => setQuery("")}
              className="absolute right-3 rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
              aria-label="Xoá từ khoá"
            >
              <X className="h-4 w-4" />
            </button>
          ) : (
            <kbd className="pointer-events-none absolute right-3 hidden rounded-md border border-border bg-muted/60 px-1.5 py-0.5 font-mono text-[10px] font-medium text-muted-foreground sm:inline-block">
              Ctrl K
            </kbd>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {scopeTabs.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setScope(t.id)}
              className={`rounded-full px-3 py-1 text-xs transition-colors ${
                scope === t.id
                  ? "bg-sky-600 font-medium text-white shadow-xs dark:bg-sky-500"
                  : "bg-muted/70 text-muted-foreground hover:bg-muted hover:text-foreground"
              }`}
            >
              {t.label}
            </button>
          ))}
          {searchingRepos && (
            <span className="ml-auto text-[11px] text-sky-600 dark:text-sky-400">
              Đang quét nội dung trong dự án…
            </span>
          )}
        </div>

        {/* Danh sách kết quả tìm kiếm */}
        {query.trim() && (
          <div className="max-h-80 space-y-1 overflow-y-auto border-t border-border/70 pt-3">
            {searchResults.length === 0 && !searchingRepos ? (
              <p className="py-6 text-center text-xs text-muted-foreground">
                Không tìm thấy kết quả nào khớp với &ldquo;{query}&rdquo;.
              </p>
            ) : (
              searchResults.map((r) => (
                <button
                  key={r.id}
                  type="button"
                  onClick={r.onOpen}
                  className="group flex w-full items-center gap-3 rounded-xl px-2.5 py-2 text-left transition-colors hover:bg-muted/80"
                >
                  {renderKindIcon(r.kind)}
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <span className="truncate text-sm font-medium">{r.title}</span>
                      {r.warning && (
                        <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-500" />
                      )}
                    </div>
                    <p className="truncate font-mono text-[11px] text-muted-foreground">
                      {r.subtitle}
                    </p>
                  </div>
                  {r.badge && (
                    <span className="shrink-0 rounded-md bg-muted px-2 py-0.5 text-[10px] font-medium text-muted-foreground">
                      {r.badge}
                    </span>
                  )}
                  <ChevronRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100" />
                </button>
              ))
            )}
          </div>
        )}
      </div>

      {/* 4 thẻ tổng quan nhanh */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <button
          type="button"
          onClick={() => setActiveSection("pdf")}
          className="group rounded-xl border border-border bg-card p-4 text-left transition-all hover:border-sky-500/50 hover:shadow-sm"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-muted-foreground">Tài liệu PDF</span>
            <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-rose-500/10 text-rose-500">
              <FileText className="h-4 w-4" />
            </span>
          </div>
          <p className="mt-2.5 text-2xl font-semibold tracking-tight tabular-nums">
            {pdfDocs.length}
          </p>
          <p className="mt-0.5 text-[11px] text-muted-foreground">
            {pdfDocs.filter((d) => d.storageMode === "link").length} tệp liên kết
          </p>
        </button>

        <button
          type="button"
          onClick={() => setActiveSection("markdown")}
          className="group rounded-xl border border-border bg-card p-4 text-left transition-all hover:border-sky-500/50 hover:shadow-sm"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-muted-foreground">Markdown &amp; Git</span>
            <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-sky-500/10 text-sky-600 dark:text-sky-400">
              <FileCode2 className="h-4 w-4" />
            </span>
          </div>
          <p className="mt-2.5 text-2xl font-semibold tracking-tight tabular-nums">
            {mdDocs.length}
          </p>
          <p className="mt-0.5 text-[11px] text-muted-foreground">
            {mdRepos.length} dự án / repo đã gắn
          </p>
        </button>

        <button
          type="button"
          onClick={() => setActiveSection("library")}
          className="group rounded-xl border border-border bg-card p-4 text-left transition-all hover:border-sky-500/50 hover:shadow-sm"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-muted-foreground">Thư viện EPUB</span>
            <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
              <Library className="h-4 w-4" />
            </span>
          </div>
          <p className="mt-2.5 text-2xl font-semibold tracking-tight tabular-nums">
            {books.length}
          </p>
          <p className="mt-0.5 text-[11px] text-muted-foreground">
            {books.filter((b) => b.status === "reading").length} sách đang đọc
          </p>
        </button>

        <button
          type="button"
          onClick={() => setActiveSection("checklist")}
          className="group rounded-xl border border-border bg-card p-4 text-left transition-all hover:border-sky-500/50 hover:shadow-sm"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-muted-foreground">Checklist hôm nay</span>
            <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-amber-500/10 text-amber-600 dark:text-amber-400">
              <CheckSquare className="h-4 w-4" />
            </span>
          </div>
          <p className="mt-2.5 text-2xl font-semibold tracking-tight tabular-nums">
            {clSummary?.today.n ?? 0}
          </p>
          <p className="mt-0.5 text-[11px] text-muted-foreground">
            {clSummary && clSummary.overdue_count > 0
              ? `${clSummary.overdue_count} việc quá hạn`
              : `${clSummary?.backlog_count ?? 0} việc tồn đọng`}
          </p>
        </button>
      </div>

      {/* Dải Tiếp tục đọc (khi có sách EPUB / PDF vừa mở) */}
      {continueReading.length > 0 && (
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="flex items-center gap-2 text-sm font-semibold">
              <BookOpen className="h-4 w-4 text-sky-600 dark:text-sky-400" />
              Tiếp tục đọc
            </h2>
            <button
              type="button"
              onClick={() => setActiveSection("library")}
              className="inline-flex items-center gap-1 text-xs font-medium text-sky-600 hover:underline dark:text-sky-400"
            >
              Mở thư viện
              <ArrowRight className="h-3 w-3" />
            </button>
          </div>
          <div className="grid gap-3 md:grid-cols-3">
            {continueReading.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={item.onOpen}
                className="group flex flex-col justify-between rounded-xl border border-border bg-card p-4 text-left transition-all hover:border-sky-500/50 hover:shadow-sm"
              >
                <div className="flex items-start gap-2.5">
                  {renderKindIcon(item.kind)}
                  <div className="min-w-0 flex-1">
                    <p className="line-clamp-2 text-sm font-medium leading-snug group-hover:text-sky-600 dark:group-hover:text-sky-400">
                      {item.title}
                    </p>
                    <p className="mt-0.5 truncate text-[11px] text-muted-foreground">
                      {item.subtitle}
                    </p>
                  </div>
                </div>
                <div className="mt-4 space-y-1.5">
                  <div className="flex items-center justify-between text-[11px] text-muted-foreground tabular-nums">
                    <span>{item.progressLabel}</span>
                    <span>{formatRelativeTime(item.ts)}</span>
                  </div>
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
                    <div
                      className="h-full rounded-full bg-sky-500 transition-all"
                      style={{ width: `${Math.max(item.progress, 2)}%` }}
                    />
                  </div>
                </div>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Nội dung chính 2 cột: Mở gần đây + Việc cần làm hôm nay & Tài liệu liên kết */}
      <div className="grid gap-4 lg:grid-cols-5">
        {/* Cột trái (3/5): Mở gần đây */}
        <div className="rounded-xl border border-border bg-card p-4 space-y-3 lg:col-span-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-sm font-semibold">
              <Clock className="h-4 w-4 text-sky-600 dark:text-sky-400" />
              Hoạt động gần đây
            </div>
            <span className="text-[11px] text-muted-foreground tabular-nums">
              {recentItems.length} mục
            </span>
          </div>
          {recentItems.length === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-lg border border-dashed border-border/80 py-10 text-center">
              <Clock className="mb-2 h-6 w-6 text-muted-foreground/50" />
              <p className="text-xs text-muted-foreground">
                Chưa có tài liệu nào được mở gần đây.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-border/50">
              {recentItems.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={item.onOpen}
                  className="group flex w-full items-center gap-3 py-2.5 px-1.5 first:pt-1 last:pb-1 text-left transition-colors hover:bg-muted/60 rounded-lg"
                >
                  {renderKindIcon(item.kind)}
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium group-hover:text-sky-600 dark:group-hover:text-sky-400">
                      {item.title}
                    </p>
                    <p className="truncate text-[11px] text-muted-foreground">{item.meta}</p>
                  </div>
                  <div className="flex shrink-0 flex-col items-end gap-0.5">
                    <span className="rounded-md bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
                      {item.badge}
                    </span>
                    <span className="text-[10px] text-muted-foreground/80 tabular-nums">
                      {formatRelativeTime(item.ts)}
                    </span>
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Cột phải (2/5): Việc cần làm hôm nay + Tài liệu liên kết / Dự án Git */}
        <div className="space-y-4 lg:col-span-2">
          <div className="rounded-xl border border-border bg-card p-4 space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-sm font-semibold">
                <CheckSquare className="h-4 w-4 text-sky-600 dark:text-sky-400" />
                Việc cần làm hôm nay
              </div>
              <button
                type="button"
                onClick={() => setActiveSection("checklist")}
                className="text-xs font-medium text-sky-600 hover:underline dark:text-sky-400"
              >
                Xem tất cả
              </button>
            </div>

            {todayTasks.length > 0 && (
              <div className="space-y-1">
                <div className="flex items-center justify-between text-[11px] text-muted-foreground tabular-nums">
                  <span>Tiến độ trong ngày</span>
                  <span>
                    {todayDoneCount}/{todayTasks.length}
                  </span>
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
                  <div
                    className="h-full rounded-full bg-sky-500 transition-all"
                    style={{
                      width: `${Math.round((todayDoneCount / todayTasks.length) * 100)}%`,
                    }}
                  />
                </div>
              </div>
            )}

            {todayTasks.length === 0 ? (
              <p className="rounded-lg border border-dashed border-border/80 py-5 text-center text-xs text-muted-foreground">
                Hôm nay chưa có công việc nào.
              </p>
            ) : (
              <div className="space-y-1">
                {todayTasks.slice(0, 5).map((task) => {
                  const done = task.status === "done";
                  return (
                    <button
                      key={task.id}
                      type="button"
                      onClick={() => void toggleTodayTask(task)}
                      className="flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left text-sm transition-colors hover:bg-muted/70"
                    >
                      {done ? (
                        <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-500" />
                      ) : (
                        <Circle className="h-4 w-4 shrink-0 text-muted-foreground" />
                      )}
                      <span
                        className={`truncate ${
                          done ? "line-through text-muted-foreground" : ""
                        }`}
                      >
                        {task.title}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          <div className="rounded-xl border border-border bg-card p-4 space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-sm font-semibold">
                <Link2 className="h-4 w-4 text-sky-600 dark:text-sky-400" />
                Tài liệu liên kết &amp; Dự án
              </div>
              <span className="rounded-full bg-muted px-2 py-0.5 text-[10px] font-medium text-muted-foreground tabular-nums">
                {linkedResources.length}
              </span>
            </div>
            {linkedResources.length === 0 ? (
              <p className="rounded-lg border border-dashed border-border/80 p-4 text-xs leading-relaxed text-muted-foreground">
                Chưa có tệp liên kết (Link) hay thư mục Git nào. Bạn có thể gắn dự án ở mục{" "}
                <button
                  type="button"
                  className="font-medium text-sky-600 underline dark:text-sky-400"
                  onClick={() => setActiveSection("markdown")}
                >
                  Markdown
                </button>{" "}
                hoặc nhập PDF dạng Link.
              </p>
            ) : (
              <div className="max-h-52 space-y-1 overflow-y-auto">
                {linkedResources.slice(0, 8).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={item.onOpen}
                    className="flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left transition-colors hover:bg-muted/70"
                  >
                    {renderKindIcon(item.kind)}
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span className="truncate text-sm font-medium">{item.title}</span>
                        {item.missing && (
                          <span className="inline-flex items-center gap-0.5 rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-medium text-amber-600 dark:text-amber-400">
                            <AlertTriangle className="h-3 w-3" />
                            Mất liên kết
                          </span>
                        )}
                      </div>
                      <p className="truncate font-mono text-[11px] text-muted-foreground">
                        {item.path}
                      </p>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
