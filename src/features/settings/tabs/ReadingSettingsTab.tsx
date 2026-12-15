import { useState } from "react";
import { BookOpen, FileText, Highlighter, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DEFAULT_READER_SETTINGS,
  useAppStore,
  type ReaderFlow,
  type ReaderFontFamily,
  type ReaderTextAlign,
  type ReaderTheme,
} from "@/store/useAppStore";
import { usePdfStore, type PdfLibraryLayout, type PdfSortKey } from "@/store/usePdfStore";
import type { PdfStorageMode } from "@/lib/pdfApi";

const READER_THEMES: { id: ReaderTheme; label: string }[] = [
  { id: "light", label: "Sáng" },
  { id: "sepia", label: "Sepia" },
  { id: "dark", label: "Tối" },
];

const READER_FLOWS: { id: ReaderFlow; label: string }[] = [
  { id: "paginated", label: "Lật trang" },
  { id: "scrolled", label: "Cuộn dọc" },
];

const READER_FONTS: { id: ReaderFontFamily; label: string }[] = [
  { id: "serif", label: "Serif" },
  { id: "sans", label: "Sans-serif" },
  { id: "mono", label: "Monospace" },
  { id: "system", label: "Hệ thống" },
];

const READER_ALIGNS: { id: ReaderTextAlign; label: string }[] = [
  { id: "left", label: "Căn trái" },
  { id: "justify", label: "Căn đều" },
];

export function ReadingSettingsTab() {
  const readerSettings = useAppStore((s) => s.readerSettings);
  const updateReaderSettings = useAppStore((s) => s.updateReaderSettings);
  const colorLabels = useAppStore((s) => s.colorLabels);
  const updateColorLabel = useAppStore((s) => s.updateColorLabel);

  const pdfStorageMode = usePdfStore((s) => s.storageMode);
  const setPdfStorageMode = usePdfStore((s) => s.setStorageMode);
  const pdfLayout = usePdfStore((s) => s.layout);
  const setPdfLayout = usePdfStore((s) => s.setLayout);
  const pdfSortBy = usePdfStore((s) => s.sortBy);
  const setPdfSortBy = usePdfStore((s) => s.setSortBy);

  const [labelDrafts, setLabelDrafts] = useState<Record<string, string>>({});
  const [savedColor, setSavedColor] = useState<string | null>(null);

  const handleSaveLabel = async (color: string, fallback: string) => {
    const next = (labelDrafts[color] ?? fallback).trim();
    if (!next || next === fallback) return;
    await updateColorLabel(color, next);
    setSavedColor(color);
    window.setTimeout(() => setSavedColor((cur) => (cur === color ? null : cur)), 1500);
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-base font-semibold tracking-tight">Đọc sách &amp; PDF</h2>
        <p className="text-xs text-muted-foreground">
          Cấu hình mặc định cho trình đọc EPUB, nhãn màu highlight và thư viện PDF.
        </p>
      </div>

      {/* EPUB Reader Defaults */}
      <section className="space-y-4 rounded-xl border bg-card p-5">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b pb-3">
          <div className="flex items-center gap-2 font-medium text-sm">
            <BookOpen className="h-4 w-4 text-muted-foreground" />
            <span>Trình đọc EPUB mặc định</span>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => void updateReaderSettings(DEFAULT_READER_SETTINGS)}
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>Đặt lại mặc định</span>
          </Button>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <label className="text-xs font-medium text-muted-foreground">Chủ đề trang đọc</label>
            <div className="flex gap-1.5">
              {READER_THEMES.map((item) => (
                <Button
                  key={item.id}
                  type="button"
                  size="sm"
                  variant={readerSettings.theme === item.id ? "default" : "outline"}
                  onClick={() => void updateReaderSettings({ theme: item.id })}
                >
                  {item.label}
                </Button>
              ))}
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-medium text-muted-foreground">Chế độ đọc</label>
            <div className="flex gap-1.5">
              {READER_FLOWS.map((item) => (
                <Button
                  key={item.id}
                  type="button"
                  size="sm"
                  variant={readerSettings.flow === item.id ? "default" : "outline"}
                  onClick={() => void updateReaderSettings({ flow: item.id })}
                >
                  {item.label}
                </Button>
              ))}
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-medium text-muted-foreground">Phông chữ</label>
            <div className="flex flex-wrap gap-1.5">
              {READER_FONTS.map((item) => (
                <Button
                  key={item.id}
                  type="button"
                  size="sm"
                  variant={readerSettings.fontFamily === item.id ? "default" : "outline"}
                  onClick={() => void updateReaderSettings({ fontFamily: item.id })}
                >
                  {item.label}
                </Button>
              ))}
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-medium text-muted-foreground">Căn lề &amp; Số cột</label>
            <div className="flex flex-wrap gap-1.5">
              {READER_ALIGNS.map((item) => (
                <Button
                  key={item.id}
                  type="button"
                  size="sm"
                  variant={readerSettings.textAlign === item.id ? "default" : "outline"}
                  onClick={() => void updateReaderSettings({ textAlign: item.id })}
                >
                  {item.label}
                </Button>
              ))}
              <Button
                type="button"
                size="sm"
                variant={readerSettings.columns === 1 ? "secondary" : "outline"}
                onClick={() => void updateReaderSettings({ columns: 1 })}
              >
                1 cột
              </Button>
              <Button
                type="button"
                size="sm"
                variant={readerSettings.columns === 2 ? "secondary" : "outline"}
                onClick={() => void updateReaderSettings({ columns: 2 })}
              >
                2 cột
              </Button>
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium text-muted-foreground">Cỡ chữ</span>
              <span className="font-mono">{readerSettings.fontSize}px</span>
            </div>
            <input
              type="range"
              min={13}
              max={28}
              step={1}
              value={readerSettings.fontSize}
              onChange={(e) => void updateReaderSettings({ fontSize: Number(e.target.value) })}
              className="w-full accent-orange-500"
            />
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium text-muted-foreground">Giãn dòng</span>
              <span className="font-mono">{readerSettings.lineHeight.toFixed(2)}</span>
            </div>
            <input
              type="range"
              min={1.2}
              max={2.2}
              step={0.05}
              value={readerSettings.lineHeight}
              onChange={(e) => void updateReaderSettings({ lineHeight: Number(e.target.value) })}
              className="w-full accent-orange-500"
            />
          </div>
        </div>
      </section>

      {/* Highlight Color Labels */}
      {colorLabels.length > 0 && (
        <section className="space-y-3 rounded-xl border bg-card p-5">
          <div className="flex items-center gap-2 border-b pb-3 text-sm font-medium">
            <Highlighter className="h-4 w-4 text-muted-foreground" />
            <span>Nhãn màu Highlight</span>
          </div>
          <p className="text-xs text-muted-foreground">
            Đặt ý nghĩa cho từng màu đánh dấu trong sách EPUB. Nhấn Enter hoặc rời ô nhập để lưu.
          </p>
          <div className="grid gap-2.5 sm:grid-cols-2">
            {colorLabels.map((item) => {
              const val = labelDrafts[item.color] ?? item.label;
              return (
                <div
                  key={item.color}
                  className="flex items-center gap-2.5 rounded-lg border bg-background/50 px-3 py-2"
                >
                  <span
                    className="h-4 w-4 shrink-0 rounded-full border border-black/15"
                    style={{ backgroundColor: item.hex }}
                  />
                  <input
                    type="text"
                    value={val}
                    onChange={(e) =>
                      setLabelDrafts((prev) => ({ ...prev, [item.color]: e.target.value }))
                    }
                    onBlur={() => void handleSaveLabel(item.color, item.label)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.currentTarget.blur();
                      }
                    }}
                    className="h-7 min-w-0 flex-1 rounded bg-transparent px-1.5 text-xs outline-none focus:bg-background focus:ring-1 focus:ring-ring"
                  />
                  {savedColor === item.color && (
                    <span className="text-[11px] font-medium text-emerald-600 dark:text-emerald-400">
                      Đã lưu
                    </span>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* PDF Library Defaults */}
      <section className="space-y-4 rounded-xl border bg-card p-5">
        <div className="flex items-center gap-2 border-b pb-3 text-sm font-medium">
          <FileText className="h-4 w-4 text-muted-foreground" />
          <span>Thư viện PDF mặc định</span>
        </div>

        <div className="grid gap-4 sm:grid-cols-3">
          <div className="space-y-1.5">
            <label className="text-xs font-medium text-muted-foreground">Chế độ nhập file</label>
            <div className="flex gap-1.5">
              {(
                [
                  { id: "vault", label: "Kho nội bộ" },
                  { id: "link", label: "Tham chiếu" },
                ] as { id: PdfStorageMode; label: string }[]
              ).map((m) => (
                <Button
                  key={m.id}
                  type="button"
                  size="sm"
                  variant={pdfStorageMode === m.id ? "default" : "outline"}
                  onClick={() => setPdfStorageMode(m.id)}
                >
                  {m.label}
                </Button>
              ))}
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-medium text-muted-foreground">Hiển thị mặc định</label>
            <div className="flex gap-1.5">
              {(
                [
                  { id: "grid", label: "Lưới" },
                  { id: "list", label: "Danh sách" },
                ] as { id: PdfLibraryLayout; label: string }[]
              ).map((l) => (
                <Button
                  key={l.id}
                  type="button"
                  size="sm"
                  variant={pdfLayout === l.id ? "default" : "outline"}
                  onClick={() => setPdfLayout(l.id)}
                >
                  {l.label}
                </Button>
              ))}
            </div>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="pdf-default-sort" className="text-xs font-medium text-muted-foreground">
              Sắp xếp mặc định
            </label>
            <select
              id="pdf-default-sort"
              value={pdfSortBy}
              onChange={(e) => setPdfSortBy(e.target.value as PdfSortKey)}
              className="h-8 w-full rounded-md border border-input bg-background px-2.5 text-xs outline-none focus:ring-1 focus:ring-ring"
            >
              <option value="recent">Mở gần đây</option>
              <option value="title">Tên tài liệu (A–Z)</option>
              <option value="added">Ngày thêm mới nhất</option>
              <option value="size">Dung lượng lớn nhất</option>
            </select>
          </div>
        </div>
      </section>
    </div>
  );
}

