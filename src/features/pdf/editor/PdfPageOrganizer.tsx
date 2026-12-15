// Trình Quản lý & Sửa trang PDF (P4): lưới thumbnail toàn màn hình xử lý bằng lopdf phía Rust.
// Hỗ trợ: xoay 90°/180°/270°, xoá trang, kéo thả sắp xếp thứ tự, chèn trang trắng,
// tách khoảng trang (Split/Extract), lưu thành bản mới hoặc lưu đè an toàn.

import { useEffect, useRef, useState } from "react";
import { save } from "@tauri-apps/plugin-dialog";
import type { RenderTask } from "pdfjs-dist";
import {
  ArrowLeft,
  ArrowRight,
  FilePlus2,
  RotateCw,
  Save,
  Scissors,
  Trash2,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { type PdfEngineAdapter } from "@/features/pdf/engine/pdfEngine";
import { pdfApi, type PdfPageOpSpec } from "@/lib/pdfApi";

interface OrganizerItem {
  uid: string;
  kind: "page" | "blank";
  sourcePage?: number; // 1-based
  rotateDelta: number; // 0 | 90 | 180 | 270
}

function OrganizerThumb({
  engine,
  item,
  index,
  selected,
  onToggleSelect,
  onRotate,
  onDelete,
  onMove,
  onDragStart,
  onDragOver,
  onDrop,
}: {
  engine: PdfEngineAdapter;
  item: OrganizerItem;
  index: number;
  selected: boolean;
  onToggleSelect: () => void;
  onRotate: () => void;
  onDelete: () => void;
  onMove: (delta: number) => void;
  onDragStart: () => void;
  onDragOver: (e: React.DragEvent) => void;
  onDrop: () => void;
}) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const el = hostRef.current;
    if (!el) return;
    const io = new IntersectionObserver(
      (entries) => setVisible(entries[0]?.isIntersecting ?? false),
      { rootMargin: "200px 0px" },
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);

  useEffect(() => {
    if (item.kind !== "page" || !item.sourcePage) return;
    const canvas = canvasRef.current;
    if (!visible) {
      if (canvas) {
        canvas.width = 0;
        canvas.height = 0;
      }
      return;
    }
    if (!canvas) return;
    let cancelled = false;
    let renderTask: RenderTask | null = null;

    async function draw() {
      try {
        const page = await engine.getPage(item.sourcePage!);
        if (cancelled) return;
        const rot = (page.rotate + item.rotateDelta) % 360;
        const base = page.getViewport({ scale: 1, rotation: rot });
        const scale = 150 / base.width;
        const viewport = page.getViewport({ scale, rotation: rot });

        const target = canvasRef.current;
        if (!target || cancelled) return;
        target.width = Math.max(1, Math.floor(viewport.width));
        target.height = Math.max(1, Math.floor(viewport.height));

        const ctx = target.getContext("2d", { alpha: false });
        if (!ctx) return;
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, target.width, target.height);

        renderTask = page.render({ canvasContext: ctx, canvas: target, viewport });
        await renderTask.promise;
      } catch {
        // ignore cancellation
      }
    }

    void draw();
    return () => {
      cancelled = true;
      if (renderTask) {
        try {
          renderTask.cancel();
        } catch {
          // ignore
        }
      }
    };
  }, [engine, item.kind, item.sourcePage, item.rotateDelta, visible]);

  return (
    <div
      ref={hostRef}
      draggable
      onDragStart={onDragStart}
      onDragOver={onDragOver}
      onDrop={onDrop}
      onClick={onToggleSelect}
      className={`group flex cursor-pointer flex-col items-center gap-2 rounded-lg border p-2.5 transition-all ${
        selected
          ? "border-primary bg-primary/10 ring-2 ring-primary"
          : "border-border bg-card hover:border-primary/40"
      }`}
    >
      <div className="flex h-44 w-full items-center justify-center overflow-hidden rounded border border-border/60 bg-white shadow-xs">
        {item.kind === "blank" ? (
          <div className="flex flex-col items-center gap-1 text-xs text-neutral-400">
            <FilePlus2 className="h-6 w-6" />
            <span>Trang trắng A4</span>
          </div>
        ) : (
          <canvas ref={canvasRef} className="max-h-full max-w-full object-contain" />
        )}
      </div>

      <div className="flex w-full items-center justify-between text-xs">
        <span className="font-medium">
          #{index + 1}
          {item.kind === "page" && item.sourcePage !== index + 1 && (
            <span className="ml-1 text-[10px] text-muted-foreground">(gốc {item.sourcePage})</span>
          )}
        </span>
        {item.rotateDelta !== 0 && (
          <span className="rounded bg-muted px-1 text-[10px] text-muted-foreground">
            {item.rotateDelta}°
          </span>
        )}
      </div>

      <div
        onClick={(e) => e.stopPropagation()}
        className="flex w-full items-center justify-between border-t border-border/50 pt-1.5"
      >
        <div className="flex items-center gap-0.5">
          <button
            type="button"
            onClick={() => onMove(-1)}
            title="Đưa lên trước"
            className="rounded p-1 text-muted-foreground hover:bg-accent hover:text-foreground"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => onMove(1)}
            title="Đưa ra sau"
            className="rounded p-1 text-muted-foreground hover:bg-accent hover:text-foreground"
          >
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
          {item.kind === "page" && (
            <button
              type="button"
              onClick={onRotate}
              title="Xoay 90°"
              className="rounded p-1 text-muted-foreground hover:bg-accent hover:text-foreground"
            >
              <RotateCw className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
        <button
          type="button"
          onClick={onDelete}
          title="Xoá trang này"
          className="rounded p-1 text-muted-foreground hover:bg-destructive/15 hover:text-destructive"
        >
          <Trash2 className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
}

interface PdfPageOrganizerProps {
  docId: string;
  docTitle: string;
  folderId: string | null;
  engine: PdfEngineAdapter;
  onClose: () => void;
  onOverwritten: () => void;
}

export function PdfPageOrganizer({
  docId,
  docTitle,
  folderId,
  engine,
  onClose,
  onOverwritten,
}: PdfPageOrganizerProps) {
  const [items, setItems] = useState<OrganizerItem[]>(() =>
    Array.from({ length: engine.numPages }, (_, i) => ({
      uid: `p-${i + 1}`,
      kind: "page",
      sourcePage: i + 1,
      rotateDelta: 0,
    })),
  );
  const [selectedUids, setSelectedUids] = useState<Set<string>>(new Set());
  const [dragIdx, setDragIdx] = useState<number | null>(null);
  const [splitRange, setSplitRange] = useState("");
  const [addToLibrary, setAddToLibrary] = useState(true);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  function toggleSelect(uid: string) {
    setSelectedUids((prev) => {
      const next = new Set(prev);
      if (next.has(uid)) next.delete(uid);
      else next.add(uid);
      return next;
    });
  }

  function rotateSelected() {
    if (selectedUids.size === 0) return;
    setItems((prev) =>
      prev.map((it) =>
        selectedUids.has(it.uid) && it.kind === "page"
          ? { ...it, rotateDelta: (it.rotateDelta + 90) % 360 }
          : it,
      ),
    );
  }

  function deleteSelected() {
    if (selectedUids.size === 0) return;
    setItems((prev) => {
      const next = prev.filter((it) => !selectedUids.has(it.uid));
      return next.length > 0 ? next : prev;
    });
    setSelectedUids(new Set());
  }

  function insertBlankPage() {
    const blank: OrganizerItem = {
      uid: `blank-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      kind: "blank",
      rotateDelta: 0,
    };
    setItems((prev) => {
      // Nếu đang chọn trang, chèn ngay sau trang được chọn cuối cùng; ngược lại chèn ở cuối
      let insertAt = prev.length;
      for (let i = prev.length - 1; i >= 0; i--) {
        if (selectedUids.has(prev[i].uid)) {
          insertAt = i + 1;
          break;
        }
      }
      const next = [...prev];
      next.splice(insertAt, 0, blank);
      return next;
    });
  }

  function moveItem(index: number, delta: number) {
    const target = index + delta;
    if (target < 0 || target >= items.length) return;
    setItems((prev) => {
      const next = [...prev];
      const [moved] = next.splice(index, 1);
      next.splice(target, 0, moved);
      return next;
    });
  }

  function reorderDrop(targetIdx: number) {
    if (dragIdx === null || dragIdx === targetIdx) {
      setDragIdx(null);
      return;
    }
    setItems((prev) => {
      const next = [...prev];
      const [moved] = next.splice(dragIdx, 1);
      next.splice(targetIdx, 0, moved);
      return next;
    });
    setDragIdx(null);
  }

  function toOps(): PdfPageOpSpec[] {
    return items.map((it) =>
      it.kind === "blank"
        ? { kind: "blank", width: 595, height: 842 }
        : { kind: "page", sourcePage: it.sourcePage!, rotateDelta: it.rotateDelta },
    );
  }

  async function handleSave(overwrite: boolean) {
    if (items.length === 0) {
      setError("Không thể lưu PDF với 0 trang.");
      return;
    }
    setError(null);
    setMessage(null);

    let outputPath: string | null = null;
    if (!overwrite) {
      const picked = await save({
        defaultPath: `${docTitle}-edited.pdf`,
        filters: [{ name: "PDF", extensions: ["pdf"] }],
      });
      if (!picked) return;
      outputPath = picked;
    }

    setBusy(true);
    try {
      const res = await pdfApi.applyPageOps({
        docId,
        ops: toOps(),
        overwrite,
        outputPath,
        addToFolderId: !overwrite && addToLibrary ? (folderId ?? "") : null,
      });
      setMessage(
        overwrite
          ? `Đã lưu đè (${res.pageCount} trang) và cập nhật lại toạ độ chú thích.`
          : `Đã lưu bản mới (${res.pageCount} trang): ${res.outputPath}`,
      );
      if (overwrite) {
        onOverwritten();
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  async function handleSplit() {
    if (!splitRange.trim()) {
      setError("Nhập khoảng trang cần tách (ví dụ: 1-5, 8, 12-15).");
      return;
    }
    const picked = await save({
      defaultPath: `${docTitle}-split.pdf`,
      filters: [{ name: "PDF", extensions: ["pdf"] }],
    });
    if (!picked) return;

    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const res = await pdfApi.splitDocument({
        docId,
        rangeSpec: splitRange.trim(),
        outputPath: picked,
        addToFolderId: addToLibrary ? (folderId ?? "") : null,
      });
      setMessage(`Đã tách ${res.pageCount} trang ra file: ${res.outputPath}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-background text-foreground">
      {/* Header */}
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-card px-4 py-2.5">
        <div className="flex items-center gap-3">
          <h2 className="text-sm font-semibold">Quản lý & Sửa trang — {docTitle}</h2>
          <span className="rounded bg-muted px-2 py-0.5 text-xs text-muted-foreground">
            {items.length} trang {selectedUids.size > 0 ? `· Đã chọn ${selectedUids.size}` : ""}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <Button
            variant="outline"
            size="sm"
            disabled={selectedUids.size === 0}
            onClick={rotateSelected}
          >
            <RotateCw className="h-3.5 w-3.5" />
            <span>Xoay 90°</span>
          </Button>
          <Button
            variant="outline"
            size="sm"
            disabled={selectedUids.size === 0 || selectedUids.size >= items.length}
            onClick={deleteSelected}
          >
            <Trash2 className="h-3.5 w-3.5" />
            <span>Xoá trang chọn</span>
          </Button>
          <Button variant="outline" size="sm" onClick={insertBlankPage}>
            <FilePlus2 className="h-3.5 w-3.5" />
            <span>+ Trang trắng</span>
          </Button>
          <Button variant="ghost" size="icon" onClick={onClose} title="Đóng">
            <X className="h-4 w-4" />
          </Button>
        </div>
      </header>

      {/* Thanh Tách PDF (Split) */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-muted/30 px-4 py-2 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          <Scissors className="h-3.5 w-3.5 text-muted-foreground" />
          <span className="font-medium">Tách PDF theo khoảng trang:</span>
          <input
            type="text"
            placeholder="Ví dụ: 1-5, 8, 12-15"
            value={splitRange}
            onChange={(e) => setSplitRange(e.target.value)}
            className="w-48 rounded border border-input bg-background px-2 py-1 text-xs outline-none focus:ring-1 focus:ring-ring"
          />
          <Button variant="secondary" size="sm" className="h-7 text-xs" disabled={busy} onClick={() => void handleSplit()}>
            Tách thành file mới…
          </Button>
        </div>

        <label className="flex cursor-pointer items-center gap-1.5 text-muted-foreground">
          <input
            type="checkbox"
            checked={addToLibrary}
            onChange={(e) => setAddToLibrary(e.target.checked)}
          />
          <span>Tự thêm bản mới vào thư mục ảo hiện tại</span>
        </label>
      </div>

      {message && (
        <div className="border-b border-emerald-500/30 bg-emerald-500/10 px-4 py-2 text-xs text-emerald-700 dark:text-emerald-400">
          {message}
        </div>
      )}
      {error && (
        <div className="border-b border-destructive/30 bg-destructive/10 px-4 py-2 text-xs text-destructive">
          {error}
        </div>
      )}

      {/* Lưới Thumbnail có kéo thả */}
      <div className="flex-1 overflow-y-auto p-5">
        <div className="grid grid-cols-[repeat(auto-fill,minmax(170px,1fr))] gap-4">
          {items.map((item, idx) => (
            <OrganizerThumb
              key={item.uid}
              engine={engine}
              item={item}
              index={idx}
              selected={selectedUids.has(item.uid)}
              onToggleSelect={() => toggleSelect(item.uid)}
              onRotate={() =>
                setItems((prev) =>
                  prev.map((it) =>
                    it.uid === item.uid ? { ...it, rotateDelta: (it.rotateDelta + 90) % 360 } : it,
                  ),
                )
              }
              onDelete={() => {
                if (items.length <= 1) return;
                setItems((prev) => prev.filter((it) => it.uid !== item.uid));
              }}
              onMove={(delta) => moveItem(idx, delta)}
              onDragStart={() => setDragIdx(idx)}
              onDragOver={(e) => e.preventDefault()}
              onDrop={() => reorderDrop(idx)}
            />
          ))}
        </div>
      </div>

      {/* Footer Lưu */}
      <footer className="flex items-center justify-between border-t border-border bg-card px-4 py-2.5 text-xs">
        <span className="text-muted-foreground">
          Mẹo: Kéo thả thumbnail để đổi vị trí trang. Bấm vào nhiều trang để xoay/xoá hàng loạt.
        </span>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" disabled={busy} onClick={() => void handleSave(true)}>
            <Save className="h-3.5 w-3.5" />
            <span>Lưu đè file hiện tại</span>
          </Button>
          <Button size="sm" disabled={busy} onClick={() => void handleSave(false)}>
            <Save className="h-3.5 w-3.5" />
            <span>Lưu thành bản mới…</span>
          </Button>
        </div>
      </footer>
    </div>
  );
}

