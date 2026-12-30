// Trình đọc PDF tốc độ cao (P2): Web Worker + Range 206 + Virtualization + LRU Canvas Pool,
// cuộn liên tục 1/2 trang & từng trang đơn, zoom 25–400% + Fit Width/Page + Ctrl+wheel,
// lịch sử Alt+←/→, xoay tạm thời, Outline + Thumbnails, tìm kiếm toàn văn Ctrl+F,
// chế độ màu bảo vệ mắt (Sáng/Sepia/Tối), mở PDF có mật khẩu và tự động lưu tiến độ.

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { save } from "@tauri-apps/plugin-dialog";
import {
  ArrowUpRight,
  ChevronDown,
  ChevronUp,
  Eraser,
  ImagePlus,
  Lock,
  MessageSquarePlus,
  Minus,
  MousePointer2,
  PenTool,
  Redo2,
  Search,
  Square,
  Type,
  Undo2,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  PdfEngineAdapter,
  PdfPasswordError,
  type PdfColorMode,
  type PdfOutlineItem,
  type PdfPageLink,
  type PdfResolvedDest,
  type PdfSearchMatch,
} from "@/features/pdf/engine/pdfEngine";
import {
  pdfApi,
  pdfDocUrl,
  type CreatePdfAnnotationInput,
  type PdfAnnotation,
  type PdfBookmark,
  type PdfDocument,
  type PdfViewMode,
  type UpdatePdfAnnotationInput,
} from "@/lib/pdfApi";
import { usePdfStore } from "@/store/usePdfStore";
import { PDF_ANNOTATION_COLORS, type PdfAnnotationTool } from "./annotationUtils";
import { PdfPageOrganizer } from "../editor/PdfPageOrganizer";
import { PdfLinkPreview, type HoveredPdfLink } from "./PdfLinkPreview";
import { PdfPageCanvas } from "./PdfPageCanvas";
import { PdfSidebar } from "./PdfSidebar";
import { PdfSignatureModal } from "./PdfSignatureModal";
import { PdfToolbar } from "./PdfToolbar";
import "./pdfReader.css";

const EMPTY_ANNOTATIONS: PdfAnnotation[] = [];

function loadColorMode(): PdfColorMode {
  try {
    const v = localStorage.getItem("esach_pdf_color_mode");
    if (v === "light" || v === "sepia" || v === "dark") return v;
  } catch {
    // ignore
  }
  return "light";
}

interface PdfReaderViewProps {
  docId: string;
  onClose: () => void;
}

export function PdfReaderView({ docId, onClose }: PdfReaderViewProps) {
  const [docMeta, setDocMeta] = useState<PdfDocument | null>(null);
  const [engine, setEngine] = useState<PdfEngineAdapter | null>(null);
  const [outline, setOutline] = useState<PdfOutlineItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Hỗ trợ PDF có mật khẩu (spec mục 1)
  const [passwordNeeded, setPasswordNeeded] = useState<"NEED_PASSWORD" | "INCORRECT_PASSWORD" | null>(
    null,
  );
  const [passwordInput, setPasswordInput] = useState("");

  // Trạng thái đọc
  const [currentPage, setCurrentPage] = useState(1);
  const [zoom, setZoom] = useState(1.0);
  const [viewMode, setViewMode] = useState<PdfViewMode>("continuous");
  const [rotation, setRotation] = useState(0);
  const [colorMode, setColorMode] = useState<PdfColorMode>(loadColorMode);
  const [sidebarOpen, setSidebarOpen] = useState(false);

  // P3: Chú thích không phá huỷ & Bookmark trang
  const [annotations, setAnnotations] = useState<PdfAnnotation[]>([]);
  const [bookmarks, setBookmarks] = useState<PdfBookmark[]>([]);
  const [annotateBarOpen, setAnnotateBarOpen] = useState(false);
  const [activeTool, setActiveTool] = useState<PdfAnnotationTool>("select");
  const [activeColor, setActiveColor] = useState<string>(PDF_ANNOTATION_COLORS[0].hex);
  const [signatureModalOpen, setSignatureModalOpen] = useState(false);
  const [pendingImageDataUrl, setPendingImageDataUrl] = useState<string | null>(null);

  // Undo / Redo (Ctrl+Z / Ctrl+Y) cho các thao tác chú thích (tối đa 50 bước)
  type AnnHistoryEntry =
    | { op: "create"; ann: PdfAnnotation }
    | { op: "delete"; ann: PdfAnnotation }
    | { op: "update"; before: PdfAnnotation; after: PdfAnnotation };
  const [undoStack, setUndoStack] = useState<AnnHistoryEntry[]>([]);
  const [redoStack, setRedoStack] = useState<AnnHistoryEntry[]>([]);
  const annotationsRef = useRef<PdfAnnotation[]>([]);
  annotationsRef.current = annotations;

  // P4: Quản lý trang (lopdf) & Xuất PDF nhúng chú thích (pdf-lib)
  const [organizerOpen, setOrganizerOpen] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [exportNotice, setExportNotice] = useState<string | null>(null);

  // Lịch sử nhảy trang & vị trí cuộn chính xác (Alt+← / Alt+→)
  const [history, setHistory] = useState<Array<{ page: number; scrollTop: number | null }>>([
    { page: 1, scrollTop: null },
  ]);
  const [historyIdx, setHistoryIdx] = useState(0);
  const [hoveredLink, setHoveredLink] = useState<HoveredPdfLink | null>(null);
  const hoveredLinkRef = useRef<HoveredPdfLink | null>(null);
  hoveredLinkRef.current = hoveredLink;

  // Tìm kiếm toàn văn (Ctrl+F)
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchMatches, setSearchMatches] = useState<PdfSearchMatch[]>([]);
  const [activeMatchIdx, setActiveMatchIdx] = useState(0);
  const [searchScanning, setSearchScanning] = useState(false);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  const viewportRef = useRef<HTMLDivElement | null>(null);
  const initialRestoredRef = useRef(false);
  const initialProgressRef = useRef<{
    page: number;
    scrollTop: number | null;
    scrollRatio: number;
  }>({
    page: 1,
    scrollTop: null,
    scrollRatio: 0,
  });

  // Tham chiếu mới nhất (cập nhật liên tục khi cuộn) để không bao giờ đọc DOM lúc đã unmount
  const latestProgressRef = useRef({
    page: 1,
    scrollTop: 0,
    scrollRatio: 0,
    zoom: 1.0,
    viewMode: "continuous" as PdfViewMode,
    rotation: 0,
  });
  latestProgressRef.current.page = currentPage;
  latestProgressRef.current.zoom = zoom;
  latestProgressRef.current.viewMode = viewMode;
  latestProgressRef.current.rotation = rotation;

  const persistProgressNow = useCallback(() => {
    // Chỉ lưu sau khi tài liệu đã mở và khôi phục xong vị trí (tránh StrictMode ghi đè trang 1 lúc mount)
    if (!initialRestoredRef.current) return;
    const p = latestProgressRef.current;
    // Lưu ngay bản chụp đồng bộ vào store để chuyển tab qua lại giữ chính xác từng pixel
    usePdfStore.getState().saveTabSnapshot(docId, {
      page: p.page,
      scrollTop: p.scrollTop,
      scrollRatio: p.scrollRatio,
      zoom: p.zoom,
      viewMode: p.viewMode,
      rotation: p.rotation,
    });
    void pdfApi
      .saveProgress({
        docId,
        page: p.page,
        scrollRatio: p.scrollRatio,
        zoom: p.zoom,
        viewMode: p.viewMode,
      })
      .catch(() => {});
  }, [docId]);

  const openReqIdRef = useRef(0);
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      openReqIdRef.current += 1;
    };
  }, []);

  // Mở tài liệu PDF (metadata + tiến độ + PdfEngineAdapter)
  const openWithPassword = useCallback(
    async (password?: string) => {
      const reqId = ++openReqIdRef.current;
      setLoading(true);
      setError(null);
      try {
        const detail = await pdfApi.getDocument(docId);
        if (!mountedRef.current || reqId !== openReqIdRef.current) return;
        setDocMeta(detail.doc);
        const snap = usePdfStore.getState().tabSnapshots[docId];
        const savedPage = Math.max(1, snap?.page ?? detail.progress.page ?? 1);
        const savedZoom = Math.min(4, Math.max(0.25, snap?.zoom ?? detail.progress.zoom ?? 1.0));
        const rawMode = snap?.viewMode ?? detail.progress.viewMode;
        const savedMode: PdfViewMode =
          rawMode === "single" || rawMode === "double" ? rawMode : "continuous";
        const savedRotation = snap?.rotation ?? 0;
        const savedScrollTop = snap ? snap.scrollTop : null;
        const savedScrollRatio = snap?.scrollRatio ?? detail.progress.scrollRatio ?? 0;

        initialProgressRef.current = {
          page: savedPage,
          scrollTop: savedScrollTop,
          scrollRatio: savedScrollRatio,
        };
        latestProgressRef.current = {
          page: savedPage,
          scrollTop: savedScrollTop ?? 0,
          scrollRatio: savedScrollRatio,
          zoom: savedZoom,
          viewMode: savedMode,
          rotation: savedRotation,
        };
        setCurrentPage(savedPage);
        setZoom(savedZoom);
        setViewMode(savedMode);
        setRotation(savedRotation);
        setHistory([{ page: savedPage, scrollTop: savedScrollTop }]);
        setHistoryIdx(0);

        const adapter = await PdfEngineAdapter.open(pdfDocUrl(docId), password);
        if (!mountedRef.current || reqId !== openReqIdRef.current) {
          void adapter.destroy();
          return;
        }
        setPasswordNeeded(null);
        setEngine(adapter);
        setLoading(false);

        // Nạp mục lục, chú thích & bookmark ở nền không chặn hiển thị trang đầu
        void adapter.getOutline().then((out) => {
          if (mountedRef.current && reqId === openReqIdRef.current) setOutline(out);
        }).catch(() => {});
        void Promise.all([pdfApi.listAnnotations(docId), pdfApi.listBookmarks(docId)])
          .then(([anns, bms]) => {
            if (!mountedRef.current || reqId !== openReqIdRef.current) return;
            setAnnotations(anns);
            setBookmarks(bms);
          })
          .catch(() => {});
      } catch (err: unknown) {
        if (!mountedRef.current || reqId !== openReqIdRef.current) return;
        setLoading(false);
        if (err instanceof PdfPasswordError) {
          setPasswordNeeded(err.code);
          return;
        }
        setError(err instanceof Error ? err.message : String(err));
      }
    },
    [docId],
  );

  useEffect(() => {
    initialRestoredRef.current = false;
    void openWithPassword();
  }, [openWithPassword]);

  // Huỷ engine và lưu tiến độ khi đóng (chỉ chạy khi engine đã thực sự được nạp)
  useEffect(() => {
    if (!engine) return;
    return () => {
      persistProgressNow();
      void engine.destroy();
    };
  }, [engine, persistProgressNow]);

  // Khôi phục chính xác vị trí neo (scrollTop / scrollRatio / trang) ngay sau khi khung trang mount
  useEffect(() => {
    if (!engine || initialRestoredRef.current) return;
    const { page, scrollTop, scrollRatio } = initialProgressRef.current;
    const targetPage = Math.min(engine.numPages, Math.max(1, page));
    setCurrentPage(targetPage);

    if (viewMode === "single") {
      initialRestoredRef.current = true;
      return;
    }

    // Chờ 2 animation frame để toàn bộ skeleton trang dựng xong chiều cao chính xác
    let raf1 = 0;
    let raf2 = 0;
    raf1 = requestAnimationFrame(() => {
      raf2 = requestAnimationFrame(() => {
        const el = viewportRef.current;
        if (el) {
          const maxScroll = Math.max(0, el.scrollHeight - el.clientHeight);
          if (scrollTop !== null && scrollTop > 0) {
            el.scrollTop = Math.min(maxScroll, scrollTop);
          } else if (scrollRatio > 0 && maxScroll > 0) {
            el.scrollTop = Math.round(scrollRatio * maxScroll);
          } else if (targetPage > 1) {
            const pageEl = el.querySelector<HTMLElement>(`[data-pdf-page="${targetPage}"]`);
            pageEl?.scrollIntoView({ block: "start" });
          }
          latestProgressRef.current.scrollTop = el.scrollTop;
          latestProgressRef.current.scrollRatio = maxScroll > 0 ? el.scrollTop / maxScroll : 0;
        }
        initialRestoredRef.current = true;
      });
    });

    return () => {
      cancelAnimationFrame(raf1);
      cancelAnimationFrame(raf2);
    };
  }, [engine, viewMode]);

  // Theo dõi vị trí cuộn liên tục để luôn giữ chính xác vị trí neo kể cả khi chuyển tab đột ngột
  useEffect(() => {
    const el = viewportRef.current;
    if (!el || !engine) return;
    let saveTimer: number | null = null;
    const onScroll = () => {
      if (!initialRestoredRef.current) return;
      const maxScroll = el.scrollHeight - el.clientHeight;
      const ratio = maxScroll > 0 ? Math.min(1, Math.max(0, el.scrollTop / maxScroll)) : 0;
      latestProgressRef.current.scrollTop = el.scrollTop;
      latestProgressRef.current.scrollRatio = ratio;
      if (hoveredLinkRef.current !== null) {
        setHoveredLink(null);
      }

      if (saveTimer !== null) window.clearTimeout(saveTimer);
      saveTimer = window.setTimeout(() => {
        persistProgressNow();
      }, 400);
    };
    el.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      el.removeEventListener("scroll", onScroll);
      if (saveTimer !== null) window.clearTimeout(saveTimer);
    };
  }, [engine, persistProgressNow]);

  // Tự động lưu tiến độ (debounce 500ms)
  useEffect(() => {
    if (!engine) return;
    const timer = window.setTimeout(() => {
      persistProgressNow();
    }, 500);
    return () => window.clearTimeout(timer);
  }, [engine, currentPage, zoom, viewMode, persistProgressNow]);

  // Cuộn đến 1 trang cụ thể (có thể kèm vị trí scrollTop hoặc toạ độ đích PDF)
  const scrollToPage = useCallback(
    (page: number, targetScrollTop: number | null = null) => {
      if (!engine) return;
      const clamped = Math.min(engine.numPages, Math.max(1, page));
      setCurrentPage(clamped);
      if (viewMode !== "single") {
        requestAnimationFrame(() => {
          const vp = viewportRef.current;
          if (!vp) return;
          if (targetScrollTop !== null) {
            const maxScroll = Math.max(0, vp.scrollHeight - vp.clientHeight);
            vp.scrollTop = Math.min(maxScroll, Math.max(0, targetScrollTop));
            return;
          }
          const el = vp.querySelector<HTMLElement>(`[data-pdf-page="${clamped}"]`);
          el?.scrollIntoView({ block: "start" });
        });
      }
    },
    [engine, viewMode],
  );

  // Cuộn chính xác tới điểm đích (x, y) của link nội bộ sao cho điểm đích nằm sát đầu vùng nhìn
  const scrollToResolvedDest = useCallback(
    async (dest: PdfResolvedDest) => {
      if (!engine) return;
      const clamped = Math.min(engine.numPages, Math.max(1, dest.pageNumber));
      setCurrentPage(clamped);
      if (viewMode === "single") return;

      let yOffsetCss = 0;
      if (dest.y !== null) {
        try {
          const page = await engine.getPage(clamped);
          const totalRotation = (page.rotate + rotation) % 360;
          const vp = page.getViewport({ scale: zoom, rotation: totalRotation });
          const [, py] = vp.convertToViewportPoint(dest.x ?? 0, dest.y);
          yOffsetCss = Math.max(0, py - 24);
        } catch {
          yOffsetCss = 0;
        }
      }

      requestAnimationFrame(() => {
        const vp = viewportRef.current;
        if (!vp) return;
        const pageEl = vp.querySelector<HTMLElement>(`[data-pdf-page="${clamped}"]`);
        if (!pageEl) return;
        const vpRect = vp.getBoundingClientRect();
        const pageRect = pageEl.getBoundingClientRect();
        const pageTopInScroll = vp.scrollTop + (pageRect.top - vpRect.top);
        const maxScroll = Math.max(0, vp.scrollHeight - vp.clientHeight);
        vp.scrollTop = Math.min(maxScroll, Math.max(0, pageTopInScroll + yOffsetCss));
      });
    },
    [engine, viewMode, zoom, rotation],
  );

  // Nhảy trang có ghi lịch sử Alt+← / Alt+→
  const navigateToPage = useCallback(
    (page: number, recordHistory = true) => {
      if (!engine) return;
      const clamped = Math.min(engine.numPages, Math.max(1, page));
      if (recordHistory && clamped !== currentPage) {
        const prevScroll = viewportRef.current?.scrollTop ?? null;
        setHistory((prev) => {
          const next = prev.slice(0, historyIdx + 1);
          if (next.length > 0) {
            next[next.length - 1] = { page: currentPage, scrollTop: prevScroll };
          }
          next.push({ page: clamped, scrollTop: null });
          return next.slice(-50);
        });
        setHistoryIdx((idx) => Math.min(idx + 1, 49));
      }
      scrollToPage(clamped);
    },
    [engine, currentPage, historyIdx, scrollToPage],
  );

  const handleLinkClick = useCallback(
    (link: PdfPageLink) => {
      setHoveredLink(null);
      if (link.kind === "external") {
        if (link.url && /^(https?:|mailto:)/i.test(link.url)) {
          window.open(link.url, "_blank", "noopener,noreferrer");
        }
        return;
      }
      if (!engine || !link.dest) return;
      void engine.resolveDestination(link.dest).then((dest) => {
        if (!dest) return;
        const prevScroll = viewportRef.current?.scrollTop ?? null;
        setHistory((prev) => {
          const next = prev.slice(0, historyIdx + 1);
          if (next.length > 0) {
            next[next.length - 1] = { page: currentPage, scrollTop: prevScroll };
          }
          next.push({ page: dest.pageNumber, scrollTop: null });
          return next.slice(-50);
        });
        setHistoryIdx((idx) => Math.min(idx + 1, 49));
        void scrollToResolvedDest(dest);
      });
    },
    [engine, currentPage, historyIdx, scrollToResolvedDest],
  );

  const goBackHistory = useCallback(() => {
    if (historyIdx <= 0) return;
    const nextIdx = historyIdx - 1;
    const entry = history[nextIdx];
    setHistoryIdx(nextIdx);
    scrollToPage(entry.page, entry.scrollTop);
  }, [history, historyIdx, scrollToPage]);

  const goForwardHistory = useCallback(() => {
    if (historyIdx >= history.length - 1) return;
    const nextIdx = historyIdx + 1;
    const entry = history[nextIdx];
    setHistoryIdx(nextIdx);
    scrollToPage(entry.page, entry.scrollTop);
  }, [history, historyIdx, scrollToPage]);

  // Fit Width & Fit Page
  const handleFitWidth = useCallback(() => {
    if (!engine || !viewportRef.current) return;
    const base = engine.getDefaultPageSize();
    const rotated = rotation % 180 !== 0;
    const pageW = rotated ? base.height : base.width;
    const availW = Math.max(240, viewportRef.current.clientWidth - 48);
    const divisor = viewMode === "double" ? 2 : 1;
    const nextZoom = Math.min(4.0, Math.max(0.25, (availW / divisor - (divisor > 1 ? 16 : 0)) / pageW));
    setZoom(Math.round(nextZoom * 100) / 100);
  }, [engine, rotation, viewMode]);

  const handleFitPage = useCallback(() => {
    if (!engine || !viewportRef.current) return;
    const base = engine.getDefaultPageSize();
    const rotated = rotation % 180 !== 0;
    const pageW = rotated ? base.height : base.width;
    const pageH = rotated ? base.width : base.height;
    const availW = Math.max(240, viewportRef.current.clientWidth - 48);
    const availH = Math.max(240, viewportRef.current.clientHeight - 40);
    const divisor = viewMode === "double" ? 2 : 1;
    const scaleW = (availW / divisor - (divisor > 1 ? 16 : 0)) / pageW;
    const scaleH = availH / pageH;
    const nextZoom = Math.min(4.0, Math.max(0.25, Math.min(scaleW, scaleH)));
    setZoom(Math.round(nextZoom * 100) / 100);
  }, [engine, rotation, viewMode]);

  const handleColorModeChange = useCallback((mode: PdfColorMode) => {
    setColorMode(mode);
    try {
      localStorage.setItem("esach_pdf_color_mode", mode);
    } catch {
      // ignore
    }
  }, []);

  // Theo dõi trang đang xem khi cuộn ở chế độ continuous / double
  useEffect(() => {
    if (!engine || viewMode === "single") return;
    const root = viewportRef.current;
    if (!root) return;

    const io = new IntersectionObserver(
      (entries) => {
        if (!initialRestoredRef.current) return;
        let bestPage: number | null = null;
        let bestRatio = 0;
        for (const entry of entries) {
          if (entry.isIntersecting && entry.intersectionRatio > bestRatio) {
            const p = Number((entry.target as HTMLElement).dataset.pdfPage);
            if (!Number.isNaN(p)) {
              bestRatio = entry.intersectionRatio;
              bestPage = p;
            }
          }
        }
        if (bestPage !== null) {
          setCurrentPage(bestPage);
        }
      },
      { root, threshold: [0.15, 0.4, 0.7] },
    );

    const nodes = root.querySelectorAll<HTMLElement>("[data-pdf-page]");
    nodes.forEach((n) => io.observe(n));
    return () => io.disconnect();
  }, [engine, viewMode]);

  // Ctrl + lăn chuột để zoom mượt
  useEffect(() => {
    const el = viewportRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      const delta = e.deltaY < 0 ? 0.1 : -0.1;
      setZoom((z) => Math.min(4.0, Math.max(0.25, Math.round((z + delta) * 100) / 100)));
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, []);

  // Phím tắt toàn trình đọc: Ctrl+F, Alt+←/→, Ctrl+/- /0, mũi tên lật trang
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isInput =
        target?.tagName === "INPUT" || target?.tagName === "TEXTAREA" || target?.isContentEditable;

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "f") {
        e.preventDefault();
        setSearchOpen(true);
        requestAnimationFrame(() => searchInputRef.current?.focus());
        return;
      }

      if (e.key === "Escape" && searchOpen) {
        setSearchOpen(false);
        setSearchQuery("");
        setSearchMatches([]);
        return;
      }

      if (e.altKey && e.key === "ArrowLeft") {
        e.preventDefault();
        goBackHistory();
        return;
      }
      if (e.altKey && e.key === "ArrowRight") {
        e.preventDefault();
        goForwardHistory();
        return;
      }

      if ((e.ctrlKey || e.metaKey) && (e.key === "=" || e.key === "+")) {
        e.preventDefault();
        setZoom((z) => Math.min(4.0, Math.round((z + 0.15) * 100) / 100));
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key === "-") {
        e.preventDefault();
        setZoom((z) => Math.max(0.25, Math.round((z - 0.15) * 100) / 100));
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key === "0") {
        e.preventDefault();
        setZoom(1.0);
        return;
      }

      if (isInput || !engine) return;

      if (viewMode === "single") {
        if (e.key === "ArrowRight" || e.key === "PageDown" || e.key === " ") {
          e.preventDefault();
          navigateToPage(currentPage + 1, false);
        } else if (e.key === "ArrowLeft" || e.key === "PageUp") {
          e.preventDefault();
          navigateToPage(currentPage - 1, false);
        }
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [engine, viewMode, currentPage, searchOpen, goBackHistory, goForwardHistory, navigateToPage]);

  const navigateToPageRef = useRef(navigateToPage);
  navigateToPageRef.current = navigateToPage;

  // Tìm kiếm toàn văn chạy nền có thể huỷ
  useEffect(() => {
    if (!engine || !searchOpen) return;
    const q = searchQuery.trim();
    if (!q) {
      setSearchMatches([]);
      setActiveMatchIdx(0);
      setSearchScanning(false);
      return;
    }

    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      setSearchScanning(true);
      void engine
        .searchText(
          q,
          (matches) => {
            if (!controller.signal.aborted) {
              setSearchMatches(matches);
            }
          },
          controller.signal,
        )
        .then((finalMatches) => {
          if (!controller.signal.aborted) {
            setSearchScanning(false);
            setActiveMatchIdx(0);
            if (finalMatches.length > 0) {
              navigateToPageRef.current(finalMatches[0].page);
            }
          }
        });
    }, 220);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [engine, searchOpen, searchQuery]);

  const jumpSearchMatch = useCallback(
    (delta: number) => {
      if (searchMatches.length === 0) return;
      const next = (activeMatchIdx + delta + searchMatches.length) % searchMatches.length;
      setActiveMatchIdx(next);
      navigateToPage(searchMatches[next].page);
    },
    [searchMatches, activeMatchIdx, navigateToPage],
  );

  const activeMatch = searchMatches[activeMatchIdx] ?? null;

  // P3: CRUD chú thích & bookmark (có ghi lịch sử Undo/Redo)
  const pushUndo = useCallback((entry: AnnHistoryEntry) => {
    setUndoStack((prev) => [...prev.slice(-49), entry]);
    setRedoStack([]);
  }, []);

  const handleCreateAnnotation = useCallback(
    async (input: CreatePdfAnnotationInput) => {
      try {
        const created = await pdfApi.createAnnotation(input);
        setAnnotations((prev) => [...prev, created]);
        pushUndo({ op: "create", ann: created });
        return created;
      } catch {
        return null;
      }
    },
    [pushUndo],
  );

  const handleUpdateAnnotation = useCallback(
    async (input: UpdatePdfAnnotationInput) => {
      const before = annotationsRef.current.find((a) => a.id === input.id);
      try {
        const updated = await pdfApi.updateAnnotation(input);
        setAnnotations((prev) => prev.map((a) => (a.id === updated.id ? updated : a)));
        if (before) {
          pushUndo({ op: "update", before, after: updated });
        }
      } catch {
        // ignore
      }
    },
    [pushUndo],
  );

  const handleDeleteAnnotation = useCallback(
    async (id: string) => {
      const target = annotationsRef.current.find((a) => a.id === id);
      try {
        await pdfApi.deleteAnnotation(id);
        setAnnotations((prev) => prev.filter((a) => a.id !== id));
        if (target) {
          pushUndo({ op: "delete", ann: target });
        }
      } catch {
        // ignore
      }
    },
    [pushUndo],
  );

  const handleUndo = useCallback(async () => {
    if (undoStack.length === 0) return;
    const entry = undoStack[undoStack.length - 1];
    setUndoStack((prev) => prev.slice(0, -1));

    try {
      if (entry.op === "create") {
        await pdfApi.deleteAnnotation(entry.ann.id);
        setAnnotations((prev) => prev.filter((a) => a.id !== entry.ann.id));
        setRedoStack((prev) => [...prev, entry]);
      } else if (entry.op === "delete") {
        const recreated = await pdfApi.createAnnotation({
          docId: entry.ann.docId,
          page: entry.ann.page,
          type: entry.ann.type,
          color: entry.ann.color,
          opacity: entry.ann.opacity,
          payloadJson: entry.ann.payloadJson,
          quote: entry.ann.quote,
          bodyMd: entry.ann.bodyMd,
        });
        setAnnotations((prev) => [...prev, recreated]);
        setRedoStack((prev) => [...prev, { op: "delete", ann: recreated }]);
      } else if (entry.op === "update") {
        const restored = await pdfApi.updateAnnotation({
          id: entry.before.id,
          color: entry.before.color,
          opacity: entry.before.opacity,
          payloadJson: entry.before.payloadJson,
          bodyMd: entry.before.bodyMd,
        });
        setAnnotations((prev) => prev.map((a) => (a.id === restored.id ? restored : a)));
        setRedoStack((prev) => [...prev, entry]);
      }
    } catch {
      // ignore
    }
  }, [undoStack]);

  const handleRedo = useCallback(async () => {
    if (redoStack.length === 0) return;
    const entry = redoStack[redoStack.length - 1];
    setRedoStack((prev) => prev.slice(0, -1));

    try {
      if (entry.op === "create") {
        const recreated = await pdfApi.createAnnotation({
          docId: entry.ann.docId,
          page: entry.ann.page,
          type: entry.ann.type,
          color: entry.ann.color,
          opacity: entry.ann.opacity,
          payloadJson: entry.ann.payloadJson,
          quote: entry.ann.quote,
          bodyMd: entry.ann.bodyMd,
        });
        setAnnotations((prev) => [...prev, recreated]);
        setUndoStack((prev) => [...prev, { op: "create", ann: recreated }]);
      } else if (entry.op === "delete") {
        await pdfApi.deleteAnnotation(entry.ann.id);
        setAnnotations((prev) => prev.filter((a) => a.id !== entry.ann.id));
        setUndoStack((prev) => [...prev, entry]);
      } else if (entry.op === "update") {
        const reapplied = await pdfApi.updateAnnotation({
          id: entry.after.id,
          color: entry.after.color,
          opacity: entry.after.opacity,
          payloadJson: entry.after.payloadJson,
          bodyMd: entry.after.bodyMd,
        });
        setAnnotations((prev) => prev.map((a) => (a.id === reapplied.id ? reapplied : a)));
        setUndoStack((prev) => [...prev, entry]);
      }
    } catch {
      // ignore
    }
  }, [redoStack]);

  // Phím tắt Ctrl+Z (Hoàn tác) và Ctrl+Y / Ctrl+Shift+Z (Làm lại)
  useEffect(() => {
    const onUndoRedoKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isInput =
        target?.tagName === "INPUT" || target?.tagName === "TEXTAREA" || target?.isContentEditable;
      if (isInput) return;

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z" && !e.shiftKey) {
        e.preventDefault();
        void handleUndo();
      } else if (
        (e.ctrlKey || e.metaKey) &&
        (e.key.toLowerCase() === "y" || (e.key.toLowerCase() === "z" && e.shiftKey))
      ) {
        e.preventDefault();
        void handleRedo();
      }
    };
    window.addEventListener("keydown", onUndoRedoKey);
    return () => window.removeEventListener("keydown", onUndoRedoKey);
  }, [handleUndo, handleRedo]);

  const currentPageBookmark = useMemo(
    () => bookmarks.find((b) => b.page === currentPage) ?? null,
    [bookmarks, currentPage],
  );

  const handleToggleBookmark = useCallback(async () => {
    if (currentPageBookmark) {
      await pdfApi.deleteBookmark(currentPageBookmark.id).catch(() => {});
      setBookmarks((prev) => prev.filter((b) => b.id !== currentPageBookmark.id));
    } else {
      try {
        const created = await pdfApi.createBookmark(docId, currentPage, `Trang ${currentPage}`);
        setBookmarks((prev) => [...prev, created].sort((a, b) => a.page - b.page));
      } catch {
        // ignore
      }
    }
  }, [currentPageBookmark, docId, currentPage]);

  const handleDeleteBookmark = useCallback(async (id: string) => {
    await pdfApi.deleteBookmark(id).catch(() => {});
    setBookmarks((prev) => prev.filter((b) => b.id !== id));
  }, []);

  // P4: Xuất PDF mới có nhúng vĩnh viễn chú thích (lazy-load pdf-lib + fontkit)
  const handleExportFlattened = useCallback(async () => {
    const picked = await save({
      defaultPath: `${docMeta?.title ?? "document"}-annotated.pdf`,
      filters: [{ name: "PDF", extensions: ["pdf"] }],
    });
    if (!picked) return;
    setExporting(true);
    setExportNotice("Đang xuất PDF kèm chú thích (font Unicode tiếng Việt)…");
    try {
      const mod = await import("../editor/pdfExportFlatten");
      const bytes = await mod.exportFlattenedPdf(docId, annotations);
      await pdfApi.writeExportedFile(picked, bytes, null);
      setExportNotice(`Đã xuất PDF kèm ${annotations.length} chú thích → ${picked}`);
    } catch (e) {
      setExportNotice(`Lỗi xuất PDF: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setExporting(false);
    }
  }, [docId, docMeta?.title, annotations]);

  // Nhóm chú thích theo số trang để render O(1) mỗi trang
  const annotationsByPage = useMemo(() => {
    const map = new Map<number, PdfAnnotation[]>();
    for (const a of annotations) {
      const list = map.get(a.page);
      if (list) list.push(a);
      else map.set(a.page, [a]);
    }
    return map;
  }, [annotations]);

  // Danh sách trang cần render (virtualization: chỉ ±2 trang quanh trang hiện tại)
  const pageNumbers = useMemo(
    () => (engine ? Array.from({ length: engine.numPages }, (_, i) => i + 1) : []),
    [engine],
  );

  const handleConsumePendingImage = useCallback(() => {
    setPendingImageDataUrl(null);
    setActiveTool("select");
  }, []);

  const handleRotatePage = useCallback(() => {
    setRotation((r) => (r + 90) % 360);
  }, []);

  const handleToggleBookmarkSync = useCallback(() => {
    void handleToggleBookmark();
  }, [handleToggleBookmark]);

  const bookmarkedPages = useMemo(() => new Set(bookmarks.map((b) => b.page)), [bookmarks]);

  const renderRadius = viewMode === "double" ? 3 : 2;
  const themeClass =
    colorMode === "sepia"
      ? "esach-pdf-theme-sepia bg-[#efe7d6]"
      : colorMode === "dark"
        ? "esach-pdf-theme-dark bg-[#18181b]"
        : "bg-muted/60";

  return (
    <div className="flex h-full w-full flex-col overflow-hidden bg-background text-foreground">
      <PdfToolbar
        title={docMeta?.title ?? "Đang mở PDF…"}
        currentPage={currentPage}
        numPages={engine?.numPages ?? docMeta?.pageCount ?? 0}
        zoom={zoom}
        viewMode={viewMode}
        colorMode={colorMode}
        sidebarOpen={sidebarOpen}
        searchOpen={searchOpen}
        annotateBarOpen={annotateBarOpen}
        isPageBookmarked={currentPageBookmark !== null}
        canGoBack={historyIdx > 0}
        canGoForward={historyIdx < history.length - 1}
        onClose={() => {
          persistProgressNow();
          onClose();
        }}
        onToggleSidebar={() => setSidebarOpen((v) => !v)}
        onToggleSearch={() => {
          setSearchOpen((v) => {
            const next = !v;
            if (next) requestAnimationFrame(() => searchInputRef.current?.focus());
            return next;
          });
        }}
        onToggleAnnotateBar={() => {
          setAnnotateBarOpen((v) => {
            if (v) setActiveTool("select");
            return !v;
          });
        }}
        onToggleBookmark={() => void handleToggleBookmark()}
        onOpenOrganizer={() => setOrganizerOpen(true)}
        onExportFlattened={() => void handleExportFlattened()}
        exporting={exporting}
        onGoBack={goBackHistory}
        onGoForward={goForwardHistory}
        onGoToPage={(p) => navigateToPage(p)}
        onZoomChange={setZoom}
        onFitWidth={handleFitWidth}
        onFitPage={handleFitPage}
        onViewModeChange={setViewMode}
        onRotate={() => setRotation((r) => (r + 90) % 360)}
        onColorModeChange={handleColorModeChange}
      />

      {/* Thanh công cụ chú thích P3 (Highlight, Ghi chú, Text Box, Vẽ tay, Hình khối, Chữ ký) */}
      {annotateBarOpen && (
        <div className="flex flex-wrap items-center justify-center gap-1.5 border-b border-border bg-card/95 px-3 py-1.5 text-xs">
          {(
            [
              { id: "select", label: "Chọn / Highlight", icon: MousePointer2 },
              { id: "note", label: "Ghi chú", icon: MessageSquarePlus },
              { id: "textbox", label: "Text Box", icon: Type },
              { id: "ink", label: "Vẽ tay", icon: PenTool },
              { id: "eraser", label: "Tẩy nét", icon: Eraser },
              { id: "rect", label: "Khung", icon: Square },
              { id: "arrow", label: "Mũi tên", icon: ArrowUpRight },
              { id: "line", label: "Đường thẳng", icon: Minus },
            ] as { id: PdfAnnotationTool; label: string; icon: typeof MousePointer2 }[]
          ).map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              onClick={() => setActiveTool(id)}
              className={`flex items-center gap-1 rounded-md px-2 py-1 transition-colors ${
                activeTool === id
                  ? "bg-secondary font-medium text-secondary-foreground shadow-xs"
                  : "text-muted-foreground hover:bg-accent hover:text-foreground"
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              <span>{label}</span>
            </button>
          ))}

          <button
            type="button"
            onClick={() => setSignatureModalOpen(true)}
            className={`flex items-center gap-1 rounded-md px-2 py-1 transition-colors ${
              activeTool === "image"
                ? "bg-secondary font-medium text-secondary-foreground shadow-xs"
                : "text-muted-foreground hover:bg-accent hover:text-foreground"
            }`}
          >
            <ImagePlus className="h-3.5 w-3.5" />
            <span>{pendingImageDataUrl ? "Bấm lên trang để dán…" : "Chữ ký / Ảnh"}</span>
          </button>

          <div className="mx-1 h-4 w-px bg-border" />

          {/* Hoàn tác (Ctrl+Z) & Làm lại (Ctrl+Y) */}
          <div className="flex items-center gap-0.5">
            <button
              type="button"
              disabled={undoStack.length === 0}
              onClick={() => void handleUndo()}
              title="Hoàn tác (Ctrl+Z)"
              className="rounded-md p-1.5 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground disabled:opacity-35"
            >
              <Undo2 className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              disabled={redoStack.length === 0}
              onClick={() => void handleRedo()}
              title="Làm lại (Ctrl+Y)"
              className="rounded-md p-1.5 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground disabled:opacity-35"
            >
              <Redo2 className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="mx-1 h-4 w-px bg-border" />

          <div className="flex items-center gap-1">
            {PDF_ANNOTATION_COLORS.map((c) => (
              <button
                key={c.hex}
                type="button"
                title={c.label}
                onClick={() => setActiveColor(c.hex)}
                style={{ backgroundColor: c.hex }}
                className={`h-4 w-4 rounded-full border transition-transform ${
                  activeColor === c.hex
                    ? "scale-125 border-foreground ring-1 ring-ring"
                    : "border-black/25 hover:scale-110"
                }`}
              />
            ))}
          </div>
        </div>
      )}

      {/* Thông báo xuất PDF P4 */}
      {exportNotice && (
        <div className="flex items-center justify-between border-b border-border bg-muted/40 px-4 py-1.5 text-xs text-muted-foreground">
          <span>{exportNotice}</span>
          <button
            type="button"
            onClick={() => setExportNotice(null)}
            className="rounded p-0.5 hover:bg-accent"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Thanh tìm kiếm Ctrl+F */}
      {searchOpen && (
        <div className="flex items-center justify-end gap-2 border-b border-border bg-card/95 px-4 py-1.5 text-xs">
          <div className="relative flex items-center">
            <Search className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-muted-foreground" />
            <input
              ref={searchInputRef}
              type="text"
              placeholder="Tìm trong tài liệu…"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  jumpSearchMatch(e.shiftKey ? -1 : 1);
                }
              }}
              className="w-64 rounded-md border border-input bg-background py-1 pl-8 pr-2.5 text-xs outline-none focus:ring-1 focus:ring-ring"
            />
          </div>

          <span className="min-w-20 text-center text-muted-foreground">
            {searchScanning
              ? `Đang quét (${searchMatches.length})…`
              : searchQuery.trim()
                ? searchMatches.length > 0
                  ? `${activeMatchIdx + 1} / ${searchMatches.length}`
                  : "Không khớp"
                : ""}
          </span>

          <Button
            variant="ghost"
            size="icon"
            className="h-7 w-7"
            disabled={searchMatches.length === 0}
            onClick={() => jumpSearchMatch(-1)}
            title="Kết quả trước (Shift+Enter)"
          >
            <ChevronUp className="h-4 w-4" />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            className="h-7 w-7"
            disabled={searchMatches.length === 0}
            onClick={() => jumpSearchMatch(1)}
            title="Kết quả tiếp theo (Enter)"
          >
            <ChevronDown className="h-4 w-4" />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            className="h-7 w-7"
            onClick={() => {
              setSearchOpen(false);
              setSearchQuery("");
              setSearchMatches([]);
            }}
            title="Đóng tìm kiếm (Esc)"
          >
            <X className="h-4 w-4" />
          </Button>
        </div>
      )}

      {/* Phần thân: Sidebar + Viewport cuộn ảo hoá */}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        {sidebarOpen && engine && (
          <PdfSidebar
            engine={engine}
            outline={outline}
            annotations={annotations}
            bookmarks={bookmarks}
            currentPage={currentPage}
            rotation={rotation}
            onJumpToPage={(p) => navigateToPage(p)}
            onDeleteAnnotation={handleDeleteAnnotation}
            onDeleteBookmark={handleDeleteBookmark}
          />
        )}

        <div
          ref={viewportRef}
          className={`relative flex-1 overflow-auto p-6 transition-colors ${themeClass}`}
        >
          {/* Hộp nhập mật khẩu cho PDF được bảo vệ */}
          {passwordNeeded && (
            <div className="mx-auto mt-20 max-w-sm rounded-lg border border-border bg-card p-5 shadow-md">
              <div className="mb-3 flex items-center gap-2 text-sm font-semibold">
                <Lock className="h-4 w-4 text-amber-500" />
                <span>PDF được bảo vệ bằng mật khẩu</span>
              </div>
              {passwordNeeded === "INCORRECT_PASSWORD" && (
                <p className="mb-2 text-xs text-destructive">Mật khẩu không đúng, vui lòng thử lại.</p>
              )}
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void openWithPassword(passwordInput);
                }}
                className="flex flex-col gap-2.5"
              >
                <input
                  autoFocus
                  type="password"
                  placeholder="Nhập mật khẩu mở file…"
                  value={passwordInput}
                  onChange={(e) => setPasswordInput(e.target.value)}
                  className="rounded-md border border-input bg-background px-3 py-1.5 text-sm outline-none focus:ring-1 focus:ring-ring"
                />
                <div className="flex justify-end gap-2">
                  <Button type="button" variant="ghost" size="sm" onClick={onClose}>
                    Đóng
                  </Button>
                  <Button type="submit" size="sm">
                    Mở tài liệu
                  </Button>
                </div>
              </form>
            </div>
          )}

          {loading && !passwordNeeded && (
            <div className="flex h-full items-center justify-center text-sm text-muted-foreground">
              Đang tải tài liệu PDF…
            </div>
          )}

          {error && !passwordNeeded && (
            <div className="mx-auto mt-16 max-w-md rounded-lg border border-destructive/40 bg-destructive/10 p-4 text-sm text-destructive">
              <p className="font-semibold">Không thể mở tài liệu PDF</p>
              <p className="mt-1 text-xs">{error}</p>
            </div>
          )}

          {engine && !loading && !error && (
            viewMode === "single" ? (
              <div className="flex min-h-full items-start justify-center">
                <PdfPageCanvas
                  key={currentPage}
                  docId={docId}
                  engine={engine}
                  pageNumber={currentPage}
                  scale={zoom}
                  rotation={rotation}
                  shouldRender={true}
                  searchQuery={searchOpen ? searchQuery : ""}
                  activeMatchIndexInPage={
                    activeMatch?.page === currentPage ? activeMatch.matchIndexInPage : null
                  }
                  annotations={annotationsByPage.get(currentPage) ?? EMPTY_ANNOTATIONS}
                  activeTool={activeTool}
                  activeColor={activeColor}
                  pendingImageDataUrl={pendingImageDataUrl}
                  onCreateAnnotation={handleCreateAnnotation}
                  onUpdateAnnotation={handleUpdateAnnotation}
                  onDeleteAnnotation={handleDeleteAnnotation}
                  onConsumePendingImage={handleConsumePendingImage}
                  isPageBookmarked={bookmarkedPages.has(currentPage)}
                  onToggleBookmark={handleToggleBookmarkSync}
                  onFitWidth={handleFitWidth}
                  onFitPage={handleFitPage}
                  onRotate={handleRotatePage}
                  onLinkHover={setHoveredLink}
                  onLinkClick={handleLinkClick}
                />
              </div>
            ) : viewMode === "double" ? (
              <div className="mx-auto flex flex-col items-center gap-4">
                {Array.from({ length: Math.ceil(engine.numPages / 2) }, (_, pairIdx) => {
                  const leftPage = pairIdx * 2 + 1;
                  const rightPage = leftPage + 1 <= engine.numPages ? leftPage + 1 : null;
                  return (
                    <div key={leftPage} className="flex items-start justify-center gap-4">
                      <PdfPageCanvas
                        docId={docId}
                        engine={engine}
                        pageNumber={leftPage}
                        scale={zoom}
                        rotation={rotation}
                        shouldRender={Math.abs(leftPage - currentPage) <= renderRadius}
                        searchQuery={searchOpen ? searchQuery : ""}
                        activeMatchIndexInPage={
                          activeMatch?.page === leftPage ? activeMatch.matchIndexInPage : null
                        }
                        annotations={annotationsByPage.get(leftPage) ?? EMPTY_ANNOTATIONS}
                        activeTool={activeTool}
                        activeColor={activeColor}
                        pendingImageDataUrl={pendingImageDataUrl}
                        onCreateAnnotation={handleCreateAnnotation}
                        onUpdateAnnotation={handleUpdateAnnotation}
                        onDeleteAnnotation={handleDeleteAnnotation}
                        onConsumePendingImage={handleConsumePendingImage}
                        isPageBookmarked={bookmarkedPages.has(leftPage)}
                        onToggleBookmark={handleToggleBookmarkSync}
                        onFitWidth={handleFitWidth}
                        onFitPage={handleFitPage}
                        onRotate={handleRotatePage}
                        onLinkHover={setHoveredLink}
                        onLinkClick={handleLinkClick}
                      />
                      {rightPage !== null && (
                        <PdfPageCanvas
                          docId={docId}
                          engine={engine}
                          pageNumber={rightPage}
                          scale={zoom}
                          rotation={rotation}
                          shouldRender={Math.abs(rightPage - currentPage) <= renderRadius}
                          searchQuery={searchOpen ? searchQuery : ""}
                          activeMatchIndexInPage={
                            activeMatch?.page === rightPage ? activeMatch.matchIndexInPage : null
                          }
                          annotations={annotationsByPage.get(rightPage) ?? EMPTY_ANNOTATIONS}
                          activeTool={activeTool}
                          activeColor={activeColor}
                          pendingImageDataUrl={pendingImageDataUrl}
                          onCreateAnnotation={handleCreateAnnotation}
                          onUpdateAnnotation={handleUpdateAnnotation}
                          onDeleteAnnotation={handleDeleteAnnotation}
                          onConsumePendingImage={handleConsumePendingImage}
                          isPageBookmarked={bookmarkedPages.has(rightPage)}
                          onToggleBookmark={handleToggleBookmarkSync}
                          onFitWidth={handleFitWidth}
                          onFitPage={handleFitPage}
                          onRotate={handleRotatePage}
                          onLinkHover={setHoveredLink}
                          onLinkClick={handleLinkClick}
                        />
                      )}
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="mx-auto flex flex-col items-center gap-4">
                {pageNumbers.map((p) => (
                  <PdfPageCanvas
                    key={p}
                    docId={docId}
                    engine={engine}
                    pageNumber={p}
                    scale={zoom}
                    rotation={rotation}
                    shouldRender={Math.abs(p - currentPage) <= renderRadius}
                    searchQuery={searchOpen ? searchQuery : ""}
                    activeMatchIndexInPage={
                      activeMatch?.page === p ? activeMatch.matchIndexInPage : null
                    }
                    annotations={annotationsByPage.get(p) ?? EMPTY_ANNOTATIONS}
                    activeTool={activeTool}
                    activeColor={activeColor}
                    pendingImageDataUrl={pendingImageDataUrl}
                    onCreateAnnotation={handleCreateAnnotation}
                    onUpdateAnnotation={handleUpdateAnnotation}
                    onDeleteAnnotation={handleDeleteAnnotation}
                    onConsumePendingImage={handleConsumePendingImage}
                    isPageBookmarked={bookmarkedPages.has(p)}
                    onToggleBookmark={handleToggleBookmarkSync}
                    onFitWidth={handleFitWidth}
                    onFitPage={handleFitPage}
                    onRotate={handleRotatePage}
                    onLinkHover={setHoveredLink}
                    onLinkClick={handleLinkClick}
                  />
                ))}
              </div>
            )
          )}
        </div>
      </div>

      {engine && (
        <PdfLinkPreview engine={engine} hovered={hoveredLink} viewportRef={viewportRef} />
      )}

      {signatureModalOpen && (
        <PdfSignatureModal
          onSelectDataUrl={(url) => {
            setPendingImageDataUrl(url);
            setActiveTool("image");
            setSignatureModalOpen(false);
          }}
          onClose={() => setSignatureModalOpen(false)}
        />
      )}

      {organizerOpen && engine && (
        <PdfPageOrganizer
          docId={docId}
          docTitle={docMeta?.title ?? "Tài liệu PDF"}
          folderId={docMeta?.folderId ?? null}
          engine={engine}
          onClose={() => setOrganizerOpen(false)}
          onOverwritten={() => {
            setOrganizerOpen(false);
            initialRestoredRef.current = false;
            void openWithPassword();
          }}
        />
      )}
    </div>
  );
}

