// Trang chủ mặc định của Northpad:
// Tìm kiếm thống nhất xuyên suốt tài liệu (PDF, Markdown, Repo Git, EPUB, Ghi chú, Checklist)
// + tổng quan nhanh, mở gần đây, Checklist hôm nay và danh sách tài liệu liên kết.

import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  BookMarked,
  BookOpen,
  CheckCircle2,
  CheckSquare,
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

  // Phím tắt `/` hoặc `Ctrl+K` để focus nhanh ô tìm kiếm trên Trang chủ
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
        return <FileText className="h-4 w-4 shrink-0 text-rose-500" />;
      case "markdown":
        return <FileCode2 className="h-4 w-4 shrink-0 text-sky-500" />;
      case "repo":
        return <FolderGit2 className="h-4 w-4 shrink-0 text-orange-500" />;
      case "epub":
        return <BookOpen className="h-4 w-4 shrink-0 text-emerald-500" />;
      case "notes":
        return <BookMarked className="h-4 w-4 shrink-0 text-violet-500" />;
      case "checklist":
        return <CheckSquare className="h-4 w-4 shrink-0 text-amber-500" />;
    }
  };

  return (
    <section className="mx-auto max-w-5xl space-y-6">
      {/* Header + Hành động nhanh */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Trang chủ</h1>
          <p className="text-sm text-muted-foreground">
            Tìm kiếm nhanh trong toàn bộ tài liệu, tệp liên kết và dự án Git của bạn.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button
            size="sm"
            variant="outline"
            className="gap-1.5"
            onClick={() => {
              setActiveSection("markdown");
              void createMdDoc();
            }}
          >
            <FilePlus2 className="h-4 w-4" />
            Ghi chú Markdown mới
          </Button>
          <Button
            size="sm"
            variant="outline"
            className="gap-1.5"
            onClick={() => setActiveSection("pdf")}
          >
            <FileText className="h-4 w-4" />
            Mở kho PDF
          </Button>
        </div>
      </div>

      {/* Thanh tìm kiếm hợp nhất toàn ứng dụng */}
      <div className="rounded-xl border bg-card p-4 shadow-xs space-y-3">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
          <input
            ref={searchInputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Tìm tài liệu PDF, Markdown, tệp liên kết, nội dung trong Repo Git, sách EPUB… (Ctrl+K)"
            className="h-10 w-full rounded-lg border bg-background pl-9 pr-9 text-sm focus:outline-none focus:ring-2 focus:ring-primary/40"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery("")}
              className="absolute right-2.5 top-2.5 rounded p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground"
              aria-label="Xoá từ khoá"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {scopeTabs.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setScope(t.id)}
              className={`rounded-full px-2.5 py-1 text-xs transition-colors ${
                scope === t.id
                  ? "bg-primary text-primary-foreground font-medium"
                  : "bg-muted/60 text-muted-foreground hover:bg-muted hover:text-foreground"
              }`}
            >
              {t.label}
            </button>
          ))}
          {searchingRepos && (
            <span className="ml-auto text-[11px] text-muted-foreground">
              Đang quét nội dung trong dự án…
            </span>
          )}
        </div>

        {/* Danh sách kết quả tìm kiếm */}
        {query.trim() && (
          <div className="max-h-80 space-y-1 overflow-y-auto border-t pt-3">
            {searchResults.length === 0 && !searchingRepos ? (
              <p className="py-4 text-center text-xs text-muted-foreground">
                Không tìm thấy kết quả nào khớp với &ldquo;{query}&rdquo;.
              </p>
            ) : (
              searchResults.map((r) => (
                <button
                  key={r.id}
                  type="button"
                  onClick={r.onOpen}
                  className="flex w-full items-center gap-3 rounded-lg px-2.5 py-2 text-left transition-colors hover:bg-muted"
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
                    <span className="shrink-0 rounded bg-muted px-2 py-0.5 text-[10px] text-muted-foreground">
                      {r.badge}
                    </span>
                  )}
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
          className="rounded-lg border bg-card p-4 text-left transition-colors hover:border-primary/50"
        >
          <div className="flex items-center justify-between text-muted-foreground">
            <span className="text-xs font-medium">Tài liệu PDF</span>
            <FileText className="h-4 w-4 text-rose-500" />
          </div>
          <p className="mt-2 text-2xl font-semibold">{pdfDocs.length}</p>
          <p className="text-[11px] text-muted-foreground">
            {pdfDocs.filter((d) => d.storageMode === "link").length} tệp liên kết
          </p>
        </button>

        <button
          type="button"
          onClick={() => setActiveSection("markdown")}
          className="rounded-lg border bg-card p-4 text-left transition-colors hover:border-primary/50"
        >
          <div className="flex items-center justify-between text-muted-foreground">
            <span className="text-xs font-medium">Markdown &amp; Git</span>
            <FileCode2 className="h-4 w-4 text-sky-500" />
          </div>
          <p className="mt-2 text-2xl font-semibold">{mdDocs.length}</p>
          <p className="text-[11px] text-muted-foreground">
            {mdRepos.length} dự án / repo đã gắn
          </p>
        </button>

        <button
          type="button"
          onClick={() => setActiveSection("library")}
          className="rounded-lg border bg-card p-4 text-left transition-colors hover:border-primary/50"
        >
          <div className="flex items-center justify-between text-muted-foreground">
            <span className="text-xs font-medium">Thư viện EPUB</span>
            <Library className="h-4 w-4 text-emerald-500" />
          </div>
          <p className="mt-2 text-2xl font-semibold">{books.length}</p>
          <p className="text-[11px] text-muted-foreground">
            {books.filter((b) => b.status === "reading").length} sách đang đọc
          </p>
        </button>

        <button
          type="button"
          onClick={() => setActiveSection("checklist")}
          className="rounded-lg border bg-card p-4 text-left transition-colors hover:border-primary/50"
        >
          <div className="flex items-center justify-between text-muted-foreground">
            <span className="text-xs font-medium">Checklist hôm nay</span>
            <CheckSquare className="h-4 w-4 text-amber-500" />
          </div>
          <p className="mt-2 text-2xl font-semibold">{clSummary?.today.n ?? 0}</p>
          <p className="text-[11px] text-muted-foreground">
            {clSummary && clSummary.overdue_count > 0
              ? `${clSummary.overdue_count} việc quá hạn`
              : `${clSummary?.backlog_count ?? 0} việc tồn đọng`}
          </p>
        </button>
      </div>

      {/* Nội dung chính 2 cột: Mở gần đây + Tài liệu liên kết & Checklist */}
      <div className="grid gap-4 lg:grid-cols-2">
        {/* Cột trái: Mở gần đây */}
        <div className="rounded-xl border bg-card p-4 space-y-3">
          <div className="flex items-center gap-2 text-sm font-semibold">
            <Clock className="h-4 w-4 text-muted-foreground" />
            Mở gần đây
          </div>
          {recentItems.length === 0 ? (
            <p className="py-6 text-center text-xs text-muted-foreground">
              Chưa có tài liệu nào được mở gần đây.
            </p>
          ) : (
            <div className="space-y-1">
              {recentItems.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={item.onOpen}
                  className="flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left transition-colors hover:bg-muted"
                >
                  {renderKindIcon(item.kind)}
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">{item.title}</p>
                    <p className="truncate text-[11px] text-muted-foreground">{item.meta}</p>
                  </div>
                  <span className="shrink-0 rounded bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground">
                    {item.badge}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Cột phải: Tài liệu liên kết / Dự án Git + Checklist hôm nay */}
        <div className="space-y-4">
          <div className="rounded-xl border bg-card p-4 space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-sm font-semibold">
                <Link2 className="h-4 w-4 text-sky-500" />
                Tài liệu liên kết &amp; Dự án ({linkedResources.length})
              </div>
            </div>
            {linkedResources.length === 0 ? (
              <p className="py-3 text-xs text-muted-foreground">
                Chưa có tệp liên kết (Link) hay thư mục Git nào. Bạn có thể gắn dự án ở mục{" "}
                <button
                  type="button"
                  className="text-primary underline"
                  onClick={() => setActiveSection("markdown")}
                >
                  Markdown
                </button>{" "}
                hoặc nhập PDF dạng Link.
              </p>
            ) : (
              <div className="max-h-48 space-y-1 overflow-y-auto">
                {linkedResources.slice(0, 8).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={item.onOpen}
                    className="flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left transition-colors hover:bg-muted"
                  >
                    {renderKindIcon(item.kind)}
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span className="truncate text-sm font-medium">{item.title}</span>
                        {item.missing && (
                          <span className="inline-flex items-center gap-0.5 rounded bg-amber-500/15 px-1 text-[10px] text-amber-600">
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

          <div className="rounded-xl border bg-card p-4 space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-sm font-semibold">
                <CheckSquare className="h-4 w-4 text-amber-500" />
                Việc cần làm hôm nay
              </div>
              <button
                type="button"
                onClick={() => setActiveSection("checklist")}
                className="text-xs text-primary hover:underline"
              >
                Xem tất cả
              </button>
            </div>
            {todayTasks.length === 0 ? (
              <p className="py-2 text-xs text-muted-foreground">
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
                      className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm transition-colors hover:bg-muted"
                    >
                      {done ? (
                        <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-500" />
                      ) : (
                        <Circle className="h-4 w-4 shrink-0 text-muted-foreground" />
                      )}
                      <span className={`truncate ${done ? "line-through text-muted-foreground" : ""}`}>
                        {task.title}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
