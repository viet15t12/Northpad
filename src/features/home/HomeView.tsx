// Trang chủ mặc định của Northpad:
// Hero chào mừng + tìm kiếm thống nhất xuyên suốt tài liệu (PDF, Markdown, Repo Git, EPUB, Ghi chú, Checklist)
// + tổng quan nhanh, Tiếp tục đọc (có ảnh bìa), hoạt động gần đây, Checklist hôm nay và tài liệu liên kết.

import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  BookOpen,
  CheckCircle2,
  CheckSquare,
  ChevronRight,
  Circle,
  Clock,
  FileCode2,
  FileText,
  Library,
  Link2,
  Search,
  X,
} from "lucide-react";
import { checklistApi } from "@/features/checklist/api";
import type { ChecklistSummary, ChecklistTask } from "@/features/checklist/types";
import { ContinueReadingCard, type ContinueItem } from "@/features/home/components/ContinueReadingCard";
import { HomeHero } from "@/features/home/components/HomeHero";
import { KindIcon, type ContentKind } from "@/features/home/components/KindIcon";
import { SectionCard } from "@/features/home/components/SectionCard";
import { StatCard } from "@/features/home/components/StatCard";
import {
  formatRelativeTime,
  formatTodayVi,
  getGreeting,
} from "@/features/home/utils/homeFormat";
import { isTauriRuntime, resolveCoverUrl } from "@/lib/api";
import { markFirstHomeFrame, markHomeDataDone, measureStartupIpc } from "@/lib/startupProfile";
import { markdownApi, type MdRepoSearchHit } from "@/lib/markdownApi";
import { pdfThumbUrl } from "@/lib/pdfApi";
import { useAppStore } from "@/store/useAppStore";
import { useMarkdownStore } from "@/store/useMarkdownStore";
import { usePdfStore } from "@/store/usePdfStore";

type SearchScope = "all" | ContentKind;

interface UnifiedResult {
  id: string;
  kind: ContentKind;
  title: string;
  subtitle: string;
  badge?: string;
  warning?: boolean;
  onOpen: () => void;
}

export function HomeView() {
  const { books, notes, openBook, setActiveSection } = useAppStore();
  const pdfDocs = usePdfStore((s) => s.documents);
  const refreshPdf = usePdfStore((s) => s.refresh);
  const openPdfDoc = usePdfStore((s) => s.openDocument);

  const mdDocs = useMarkdownStore((s) => s.documents);
  const mdRepos = useMarkdownStore((s) => s.repos);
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

  // Nạp dữ liệu tổng quan từ các phân hệ độc lập mỗi khi vào/quay lại Trang chủ
  useEffect(() => {
    let cancelled = false;
    markFirstHomeFrame();
    const tasks: Promise<unknown>[] = [];
    if (usePdfStore.getState().documents.length === 0) {
      tasks.push(measureStartupIpc("pdf_refresh", () => refreshPdf()));
    }
    if (!useMarkdownStore.getState().initialized) {
      tasks.push(measureStartupIpc("md_bootstrap", () => bootstrapMd()));
    }
    tasks.push(
      measureStartupIpc("checklist_get_summary", () => checklistApi.getSummary())
        .then((summary) => {
          if (!cancelled) setClSummary(summary);
        })
        .catch(() => {}),
    );
    tasks.push(
      measureStartupIpc("checklist_get_tab_today", () => checklistApi.getTab("today", { limit: 8 }))
        .then((res) => {
          if (!cancelled) setTodayTasks([...res.overdue, ...res.tasks].slice(0, 8));
        })
        .catch(() => {}),
    );
    void Promise.allSettled(tasks).then(() => {
      if (!cancelled) markHomeDataDone();
    });
    return () => {
      cancelled = true;
    };
  }, [refreshPdf, bootstrapMd]);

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
    const list: ContinueItem[] = [];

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
          coverUrl: resolveCoverUrl(b.coverPath),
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
          coverUrl: d.thumbPath && isTauriRuntime() ? pdfThumbUrl(d.id) : null,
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
      void checklistApi.getSummary().then(setClSummary).catch(() => { });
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

  const readingCount = books.filter((b) => b.status === "reading").length;
  const linkedPdfCount = pdfDocs.filter((d) => d.storageMode === "link").length;
  const overdueCount = clSummary?.overdue_count ?? 0;

  return (
    <section className="mx-auto max-w-6xl space-y-6 pb-10">
      <HomeHero
        greeting={greeting}
        dateLabel={todayLabel}
        todayCount={clSummary?.today.n ?? 0}
        overdueCount={overdueCount}
        readingCount={readingCount}
        onNewNote={() => {
          setActiveSection("markdown");
          void createMdDoc();
        }}
        onOpenLibrary={() => setActiveSection("library")}
        onOpenPdf={() => setActiveSection("pdf")}
      >
        {/* Thanh tìm kiếm hợp nhất toàn ứng dụng */}
        <div className="space-y-3">
          <div className="relative flex items-center">
            <Search className="pointer-events-none absolute left-4 h-5 w-5 text-muted-foreground" />
            <input
              ref={searchInputRef}
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Tìm tài liệu PDF, Markdown, tệp liên kết, nội dung Repo Git, sách EPUB…"
              aria-label="Tìm kiếm trong toàn bộ Northpad"
              className="h-12 w-full rounded-xl border border-input bg-background/90 pl-12 pr-20 text-[15px] shadow-xs transition-shadow placeholder:text-muted-foreground focus:border-sky-500 focus:outline-none focus:ring-2 focus:ring-sky-500/25"
            />
            {query ? (
              <button
                type="button"
                onClick={() => setQuery("")}
                className="absolute right-3 rounded-md p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground"
                aria-label="Xoá từ khoá"
              >
                <X className="h-4 w-4" />
              </button>
            ) : (
              <kbd className="pointer-events-none absolute right-3.5 hidden rounded-md border border-border bg-muted/60 px-2 py-0.5 font-mono text-xs font-medium text-muted-foreground sm:inline-block">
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
                aria-pressed={scope === t.id}
                className={`rounded-full px-3.5 py-1.5 text-sm transition-colors ${scope === t.id
                  ? "bg-sky-600 font-medium text-white shadow-xs dark:bg-sky-500"
                  : "bg-card/80 text-muted-foreground ring-1 ring-border/70 hover:bg-card hover:text-foreground"
                  }`}
              >
                {t.label}
              </button>
            ))}
            {searchingRepos && (
              <span className="ml-auto text-xs font-medium text-sky-600 dark:text-sky-400">
                Đang quét nội dung trong dự án…
              </span>
            )}
          </div>

          {query.trim() && (
            <div className="max-h-80 space-y-0.5 overflow-y-auto rounded-2xl bg-card p-2 ring-1 ring-border">
              {searchResults.length === 0 && !searchingRepos ? (
                <p className="py-8 text-center text-sm text-muted-foreground">
                  Không tìm thấy kết quả nào khớp với &ldquo;{query}&rdquo;.
                </p>
              ) : (
                searchResults.map((r) => (
                  <button
                    key={r.id}
                    type="button"
                    onClick={r.onOpen}
                    className="group flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left transition-colors hover:bg-muted/80"
                  >
                    <KindIcon kind={r.kind} />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span className="truncate text-sm font-medium">{r.title}</span>
                        {r.warning && (
                          <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-500" />
                        )}
                      </div>
                      <p className="truncate font-mono text-xs text-muted-foreground">
                        {r.subtitle}
                      </p>
                    </div>
                    {r.badge && (
                      <span className="shrink-0 rounded-md bg-muted px-2 py-0.5 text-xs font-medium text-muted-foreground">
                        {r.badge}
                      </span>
                    )}
                    <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100" />
                  </button>
                ))
              )}
            </div>
          )}
        </div>
      </HomeHero>

      {/* 4 thẻ tổng quan nhanh */}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatCard
          label="Tài liệu PDF"
          value={pdfDocs.length}
          caption={`${linkedPdfCount} tệp liên kết`}
          icon={FileText}
          tone="bg-rose-500/12 text-rose-600 dark:text-rose-400"
          onClick={() => setActiveSection("pdf")}
        />
        <StatCard
          label="Markdown & Git"
          value={mdDocs.length}
          caption={`${mdRepos.length} dự án / repo đã gắn`}
          icon={FileCode2}
          tone="bg-sky-500/12 text-sky-600 dark:text-sky-400"
          onClick={() => setActiveSection("markdown")}
        />
        <StatCard
          label="Thư viện EPUB"
          value={books.length}
          caption={`${readingCount} sách đang đọc`}
          icon={Library}
          tone="bg-emerald-500/12 text-emerald-600 dark:text-emerald-400"
          onClick={() => setActiveSection("library")}
        />
        <StatCard
          label="Checklist hôm nay"
          value={clSummary?.today.n ?? 0}
          caption={
            overdueCount > 0
              ? `${overdueCount} việc quá hạn`
              : `${clSummary?.backlog_count ?? 0} việc tồn đọng`
          }
          alert={overdueCount > 0}
          icon={CheckSquare}
          tone="bg-amber-500/12 text-amber-600 dark:text-amber-400"
          onClick={() => setActiveSection("checklist")}
        />
      </div>

      {/* Dải Tiếp tục đọc (khi có sách EPUB / PDF vừa mở) */}
      {continueReading.length > 0 && (
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="flex items-center gap-2.5 text-[15px] font-semibold tracking-tight">
              <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-sky-500/12 text-sky-600 dark:text-sky-400">
                <BookOpen className="h-4 w-4" />
              </span>
              Tiếp tục đọc
            </h2>
            <button
              type="button"
              onClick={() => setActiveSection("library")}
              className="inline-flex items-center gap-1 text-sm font-medium text-sky-600 hover:underline dark:text-sky-400"
            >
              Mở thư viện
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>
          <div className="grid gap-4 md:grid-cols-3">
            {continueReading.map((item) => (
              <ContinueReadingCard key={item.id} item={item} />
            ))}
          </div>
        </div>
      )}

      {/* Nội dung chính 2 cột: Hoạt động gần đây + Việc cần làm hôm nay & Tài liệu liên kết */}
      <div className="grid gap-4 lg:grid-cols-5">
        <SectionCard
          title="Hoạt động gần đây"
          icon={Clock}
          className="lg:col-span-3"
          trailing={
            <span className="text-xs tabular-nums text-muted-foreground">
              {recentItems.length} mục
            </span>
          }
        >
          {recentItems.length === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-border/80 px-4 py-12 text-center">
              <Clock className="mb-3 h-8 w-8 text-muted-foreground/50" />
              <p className="text-sm font-medium">Chưa có hoạt động nào</p>
              <p className="mt-1 text-sm text-muted-foreground">
                Mở một cuốn sách, tài liệu PDF hoặc ghi chú để chúng xuất hiện tại đây.
              </p>
            </div>
          ) : (
            <div className="-mx-2 space-y-0.5">
              {recentItems.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={item.onOpen}
                  className="group flex w-full items-center gap-3 rounded-xl px-2 py-2.5 text-left transition-colors hover:bg-muted/70"
                >
                  <KindIcon kind={item.kind} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium group-hover:text-sky-600 dark:group-hover:text-sky-400">
                      {item.title}
                    </p>
                    <p className="truncate text-xs text-muted-foreground">{item.meta}</p>
                  </div>
                  <div className="flex shrink-0 flex-col items-end gap-1">
                    <span className="rounded-md bg-muted px-2 py-0.5 text-xs font-medium text-muted-foreground">
                      {item.badge}
                    </span>
                    <span className="text-xs tabular-nums text-muted-foreground">
                      {formatRelativeTime(item.ts)}
                    </span>
                  </div>
                </button>
              ))}
            </div>
          )}
        </SectionCard>

        <div className="space-y-4 lg:col-span-2">
          <SectionCard
            title="Việc cần làm hôm nay"
            icon={CheckSquare}
            action={{ label: "Xem tất cả", onClick: () => setActiveSection("checklist") }}
          >
            {todayTasks.length > 0 && (
              <div className="mb-3 space-y-1.5">
                <div className="flex items-center justify-between text-xs tabular-nums text-muted-foreground">
                  <span>Tiến độ trong ngày</span>
                  <span className="font-medium text-foreground/80">
                    {todayDoneCount}/{todayTasks.length}
                  </span>
                </div>
                <div className="h-2 w-full overflow-hidden rounded-full bg-muted">
                  <div
                    className="h-full rounded-full bg-emerald-500 transition-all"
                    style={{
                      width: `${Math.round((todayDoneCount / todayTasks.length) * 100)}%`,
                    }}
                  />
                </div>
              </div>
            )}

            {todayTasks.length === 0 ? (
              <p className="rounded-xl border border-dashed border-border/80 px-4 py-8 text-center text-sm text-muted-foreground">
                Hôm nay chưa có công việc nào.
              </p>
            ) : (
              <div className="-mx-2 space-y-0.5">
                {todayTasks.slice(0, 5).map((task) => {
                  const done = task.status === "done";
                  return (
                    <button
                      key={task.id}
                      type="button"
                      onClick={() => void toggleTodayTask(task)}
                      className="flex w-full items-center gap-3 rounded-xl px-2 py-2 text-left text-sm transition-colors hover:bg-muted/70"
                    >
                      {done ? (
                        <CheckCircle2 className="h-[18px] w-[18px] shrink-0 text-emerald-500" />
                      ) : (
                        <Circle className="h-[18px] w-[18px] shrink-0 text-muted-foreground" />
                      )}
                      <span
                        className={`truncate ${done ? "text-muted-foreground line-through" : "font-medium"
                          }`}
                      >
                        {task.title}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </SectionCard>

          <SectionCard
            title="Tài liệu liên kết & Dự án"
            icon={Link2}
            trailing={
              <span className="rounded-full bg-muted px-2.5 py-0.5 text-xs font-medium tabular-nums text-muted-foreground">
                {linkedResources.length}
              </span>
            }
          >
            {linkedResources.length === 0 ? (
              <p className="rounded-xl border border-dashed border-border/80 p-4 text-sm leading-relaxed text-muted-foreground">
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
              <div className="-mx-2 max-h-56 space-y-0.5 overflow-y-auto">
                {linkedResources.slice(0, 8).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={item.onOpen}
                    className="flex w-full items-center gap-3 rounded-xl px-2 py-2 text-left transition-colors hover:bg-muted/70"
                  >
                    <KindIcon kind={item.kind} />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span className="truncate text-sm font-medium">{item.title}</span>
                        {item.missing && (
                          <span className="inline-flex shrink-0 items-center gap-0.5 rounded bg-amber-500/15 px-1.5 py-0.5 text-xs font-medium text-amber-700 dark:text-amber-300">
                            <AlertTriangle className="h-3 w-3" />
                            Mất liên kết
                          </span>
                        )}
                      </div>
                      <p className="truncate font-mono text-xs text-muted-foreground">
                        {item.path}
                      </p>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </SectionCard>
        </div>
      </div>
    </section>
  );
}
