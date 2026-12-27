// Thanh công cụ định dạng 1 hàng (Compact Single-Row Toolbar):
// - Cụm trái cuộn ngang (min-w-0 flex-1 overflow-x-auto) cho nút định dạng chính
// - Nút tràn `⋯` và cụm phải (Sync Scroll, Chế độ xem & Tỉ lệ chia soạn:xem, Trình duyệt, Chế độ tập trung)
//   nằm ngoài vùng cuộn để popover/dropdown không bao giờ bị cắt.

import { useEffect, useRef, useState } from "react";
import {
  Bold,
  Check,
  CheckSquare,
  ChevronDown,
  Code,
  Columns2,
  Copy,
  Download,
  Eye,
  FileCode,
  FileText,
  Globe,
  Hash,
  Heading1,
  Heading2,
  Heading3,
  Heading4,
  Heading5,
  Heading6,
  Highlighter,
  ImagePlus,
  Italic,
  Keyboard,
  Link2,
  Link2Off,
  List,
  ListOrdered,
  Maximize2,
  Minimize2,
  Minus,
  MoreHorizontal,
  Palette,
  PenLine,
  Printer,
  Quote,
  Redo2,
  Save,
  Search,
  Sigma,
  Sparkles,
  Strikethrough,
  Subscript,
  Superscript,
  Table2,
  Undo2,
  Workflow,
  WrapText,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { useMarkdownStore, type MdTabState } from "@/store/useMarkdownStore";
import { ColorPicker } from "./ColorPicker";
import { findNearestSplitPreset, SPLIT_RATIO_PRESETS } from "./editorLayoutConfig";
import { ACCEPT_IMAGE_ATTR } from "./imageInsert";
import type { MarkdownInlineAction } from "./markdownActions";
import { MERMAID_TEMPLATES } from "./mermaidTemplates";
import { TableGridPicker } from "./TableGridPicker";

export interface EditorToolbarProps {
  tab: MdTabState;
  tablePickerOpen: boolean;
  browserPreviewActive: boolean;
  splitRatio: number;
  wordWrap: boolean;
  showLineNumbers: boolean;
  focusMode: boolean;
  canUndo: boolean;
  canRedo: boolean;
  onSetTablePickerOpen: (open: boolean) => void;
  onAction: (action: MarkdownInlineAction) => void;
  onUndo: () => void;
  onRedo: () => void;
  onInsertMermaid: (code: string) => void;
  onInsertImageFile: (file: File) => void;
  onApplyColor: (mode: "text" | "highlight", color: string | null) => void;
  onInsertTable: (rows: number, cols: number) => void;
  onOpenMathPopup: () => void;
  onOpenSearch: () => void;
  onToggleBrowserPreview: () => void;
  onSelectSplitRatio: (ratio: number) => void;
  onToggleWordWrap: () => void;
  onToggleLineNumbers: () => void;
  onToggleFocusMode: () => void;
  onExportMd: () => void;
  onExportHtml: () => void;
  onPrintPdf: () => void;
  onCopyHtml: () => void;
  onOpenImportUrl: () => void;
  onSave: () => void;
}

export function EditorToolbar({
  tab,
  tablePickerOpen,
  browserPreviewActive,
  splitRatio,
  wordWrap,
  showLineNumbers,
  focusMode,
  canUndo,
  canRedo,
  onSetTablePickerOpen,
  onAction,
  onUndo,
  onRedo,
  onInsertMermaid,
  onInsertImageFile,
  onApplyColor,
  onInsertTable,
  onOpenMathPopup,
  onOpenSearch,
  onToggleBrowserPreview,
  onSelectSplitRatio,
  onToggleWordWrap,
  onToggleLineNumbers,
  onToggleFocusMode,
  onExportMd,
  onExportHtml,
  onPrintPdf,
  onCopyHtml,
  onOpenImportUrl,
  onSave,
}: EditorToolbarProps) {
  const {
    syncScroll,
    settings,
    setTabViewMode,
    toggleSyncScroll,
    setSetting,
    setSnippetModalOpen,
  } = useMarkdownStore();

  const [colorPopup, setColorPopup] = useState<"text" | "highlight" | null>(null);
  const [mermaidOpen, setMermaidOpen] = useState(false);
  const [overflowOpen, setOverflowOpen] = useState(false);
  const [viewMenuOpen, setViewMenuOpen] = useState(false);
  const [exportMenuOpen, setExportMenuOpen] = useState(false);
  const [anchorLeft, setAnchorLeft] = useState<number>(8);

  const toolbarRef = useRef<HTMLDivElement | null>(null);
  const textColorBtnRef = useRef<HTMLButtonElement | null>(null);
  const highlightBtnRef = useRef<HTMLButtonElement | null>(null);
  const tableBtnRef = useRef<HTMLButtonElement | null>(null);
  const mermaidBtnRef = useRef<HTMLButtonElement | null>(null);
  const imageInputRef = useRef<HTMLInputElement | null>(null);

  const anyPopupOpen = Boolean(
    colorPopup || tablePickerOpen || mermaidOpen || overflowOpen || viewMenuOpen || exportMenuOpen,
  );

  const computeAnchorLeft = (btn: HTMLElement | null) => {
    const bar = toolbarRef.current;
    if (!bar || !btn) return 8;
    const barRect = bar.getBoundingClientRect();
    const btnRect = btn.getBoundingClientRect();
    const raw = btnRect.left - barRect.left;
    return Math.max(8, Math.min(raw, Math.max(8, barRect.width - 240)));
  };

  useEffect(() => {
    if (tablePickerOpen) {
      setAnchorLeft(computeAnchorLeft(tableBtnRef.current));
    }
  }, [tablePickerOpen]);

  useEffect(() => {
    if (!anyPopupOpen) return;
    const onMouseDown = (e: MouseEvent) => {
      if (toolbarRef.current && !toolbarRef.current.contains(e.target as Node)) {
        setColorPopup(null);
        setMermaidOpen(false);
        setOverflowOpen(false);
        setViewMenuOpen(false);
        setExportMenuOpen(false);
        onSetTablePickerOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        setColorPopup(null);
        setMermaidOpen(false);
        setOverflowOpen(false);
        setViewMenuOpen(false);
        setExportMenuOpen(false);
        onSetTablePickerOpen(false);
      }
    };
    window.addEventListener("mousedown", onMouseDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("mousedown", onMouseDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [anyPopupOpen, onSetTablePickerOpen]);

  const recentColors: string[] = (() => {
    try {
      const raw = settings["color.recent"];
      return raw ? (JSON.parse(raw) as string[]) : [];
    } catch {
      return [];
    }
  })();

  const handleSelectColor = (mode: "text" | "highlight", color: string | null) => {
    onApplyColor(mode, color);
    if (color) {
      const next = [color, ...recentColors.filter((c) => c !== color)].slice(0, 6);
      void setSetting("color.recent", JSON.stringify(next));
    }
  };

  const closeAllPopups = () => {
    setColorPopup(null);
    setMermaidOpen(false);
    setOverflowOpen(false);
    setViewMenuOpen(false);
    setExportMenuOpen(false);
    onSetTablePickerOpen(false);
  };

  const nearestPreset = findNearestSplitPreset(splitRatio);
  const viewModeLabel =
    tab.viewMode === "editor"
      ? "Soạn"
      : tab.viewMode === "preview"
        ? "Xem trước"
        : `Song song · ${nearestPreset}`;

  return (
    <div
      ref={toolbarRef}
      className="relative flex h-9 shrink-0 flex-nowrap items-center gap-1 border-b bg-card/40 px-2"
    >
      {/* Nhóm định dạng chính bên trái: cuộn ngang gọn trong 1 hàng */}
      <div className="flex min-w-0 flex-1 items-center gap-0.5 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        <Button
          variant="ghost"
          size="icon"
          className="h-7 w-7 shrink-0"
          title="Lưu (Ctrl+S)"
          onClick={onSave}
        >
          <Save className={`h-3.5 w-3.5 ${tab.isDirty ? "text-amber-500" : ""}`} />
        </Button>
        <Button
          variant="ghost"
          size="icon"
          className="h-7 w-7 shrink-0"
          title="Tìm & Thay thế trong file (Ctrl+F)"
          onClick={onOpenSearch}
        >
          <Search className="h-3.5 w-3.5" />
        </Button>

        <Button
          variant="ghost"
          size="icon"
          className="h-7 w-7 shrink-0"
          title="Hoàn tác (Ctrl+Z)"
          disabled={!canUndo}
          onClick={onUndo}
        >
          <Undo2 className="h-3.5 w-3.5" />
        </Button>
        <Button
          variant="ghost"
          size="icon"
          className="h-7 w-7 shrink-0"
          title="Làm lại (Ctrl+Y / Ctrl+Shift+Z)"
          disabled={!canRedo}
          onClick={onRedo}
        >
          <Redo2 className="h-3.5 w-3.5" />
        </Button>

        <div className="mx-1 h-4 w-px shrink-0 bg-border" />

        <Button
          variant="ghost"
          size="icon"
          className="h-7 w-7 shrink-0"
          title="Tiêu đề 1"
          onClick={() => onAction("h1")}
        >
          <Heading1 className="h-3.5 w-3.5" />
        </Button>
        <Button
          variant="ghost"
          size="icon"
          className="h-7 w-7 shrink-0"
          title="Tiêu đề 2"
          onClick={() => onAction("h2")}
        >
          <Heading2 className="h-3.5 w-3.5" />
        </Button>
        <Button
          variant="ghost"
          size="icon"
          className="h-7 w-7 shrink-0"
          title="Tiêu đề 3"
          onClick={() => onAction("h3")}
        >
          <Heading3 className="h-3.5 w-3.5" />
        </Button>

        <div className="mx-1 h-4 w-px shrink-0 bg-border" />

        <Button
          variant="ghost"
          size="icon"
          className="h-7 w-7 shrink-0"
          title="Đậm (Ctrl+B)"
          onClick={() => onAction("bold")}
        >
          <Bold className="h-3.5 w-3.5" />
        </Button>
        <Button
          variant="ghost"
          size="icon"
          className="h-7 w-7 shrink-0"
          title="Nghiêng (Ctrl+I)"
          onClick={() => onAction("italic")}
        >
          <Italic className="h-3.5 w-3.5" />
        </Button>
        <Button
          variant="ghost"
          size="icon"
          className="h-7 w-7 shrink-0"
          title="Gạch ngang (Ctrl+Shift+X)"
          onClick={() => onAction("strikethrough")}
        >
          <Strikethrough className="h-3.5 w-3.5" />
        </Button>
        <Button
          variant="ghost"
          size="icon"
          className="h-7 w-7 shrink-0"
          title="Inline Code (Ctrl+E)"
          onClick={() => onAction("inlineCode")}
        >
          <Code className="h-3.5 w-3.5" />
        </Button>

        <Button
          ref={textColorBtnRef}
          variant={colorPopup === "text" ? "secondary" : "ghost"}
          size="icon"
          className="h-7 w-7 shrink-0"
          title="Màu chữ"
          onClick={() => {
            onSetTablePickerOpen(false);
            setOverflowOpen(false);
            setViewMenuOpen(false);
            setAnchorLeft(computeAnchorLeft(textColorBtnRef.current));
            setColorPopup((p) => (p === "text" ? null : "text"));
          }}
        >
          <Palette className="h-3.5 w-3.5" />
        </Button>

        <Button
          ref={highlightBtnRef}
          variant={colorPopup === "highlight" ? "secondary" : "ghost"}
          size="icon"
          className="h-7 w-7 shrink-0"
          title="Tô màu nền (Highlight)"
          onClick={() => {
            onSetTablePickerOpen(false);
            setOverflowOpen(false);
            setViewMenuOpen(false);
            setAnchorLeft(computeAnchorLeft(highlightBtnRef.current));
            setColorPopup((p) => (p === "highlight" ? null : "highlight"));
          }}
        >
          <Highlighter className="h-3.5 w-3.5" />
        </Button>

        <div className="mx-1 h-4 w-px shrink-0 bg-border" />

        <Button
          variant="ghost"
          size="icon"
          className="h-7 w-7 shrink-0"
          title="Danh sách dấu chấm"
          onClick={() => onAction("bulletList")}
        >
          <List className="h-3.5 w-3.5" />
        </Button>
        <Button
          variant="ghost"
          size="icon"
          className="h-7 w-7 shrink-0"
          title="Danh sách đánh số"
          onClick={() => onAction("numberedList")}
        >
          <ListOrdered className="h-3.5 w-3.5" />
        </Button>
        <Button
          variant="ghost"
          size="icon"
          className="h-7 w-7 shrink-0"
          title="Task List"
          onClick={() => onAction("taskList")}
        >
          <CheckSquare className="h-3.5 w-3.5" />
        </Button>
        <Button
          variant="ghost"
          size="icon"
          className="h-7 w-7 shrink-0"
          title="Chèn liên kết (Ctrl+K)"
          onClick={() => onAction("link")}
        >
          <Link2 className="h-3.5 w-3.5" />
        </Button>
        <Button
          variant="ghost"
          size="icon"
          className="h-7 w-7 shrink-0"
          title="Chèn ảnh từ máy (lưu vào assets/)"
          onClick={() => {
            closeAllPopups();
            imageInputRef.current?.click();
          }}
        >
          <ImagePlus className="h-3.5 w-3.5" />
        </Button>
        <input
          ref={imageInputRef}
          type="file"
          accept={ACCEPT_IMAGE_ATTR}
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = "";
            if (file) onInsertImageFile(file);
          }}
        />
        <Button
          variant="ghost"
          size="icon"
          className="h-7 w-7 shrink-0"
          title="Khối mã nguồn"
          onClick={() => onAction("codeBlock")}
        >
          <FileCode className="h-3.5 w-3.5" />
        </Button>

        <div className="mx-1 h-4 w-px shrink-0 bg-border" />

        <Button
          ref={tableBtnRef}
          variant={tablePickerOpen ? "secondary" : "ghost"}
          size="icon"
          className="h-7 w-7 shrink-0"
          title="Chèn bảng (Alt+T)"
          onClick={() => {
            setColorPopup(null);
            setMermaidOpen(false);
            setOverflowOpen(false);
            setViewMenuOpen(false);
            setAnchorLeft(computeAnchorLeft(tableBtnRef.current));
            onSetTablePickerOpen(!tablePickerOpen);
          }}
        >
          <Table2 className="h-3.5 w-3.5" />
        </Button>

        <Button
          ref={mermaidBtnRef}
          variant={mermaidOpen ? "secondary" : "ghost"}
          size="icon"
          className="h-7 w-7 shrink-0"
          title="Chèn sơ đồ Mermaid mẫu"
          onClick={() => {
            setColorPopup(null);
            onSetTablePickerOpen(false);
            setOverflowOpen(false);
            setViewMenuOpen(false);
            setAnchorLeft(computeAnchorLeft(mermaidBtnRef.current));
            setMermaidOpen((v) => !v);
          }}
        >
          <Workflow className="h-3.5 w-3.5" />
        </Button>

        <Button
          variant="ghost"
          size="icon"
          className="h-7 w-7 shrink-0"
          title="Chèn / sửa công thức toán (Ctrl+M)"
          onClick={onOpenMathPopup}
        >
          <Sigma className="h-3.5 w-3.5" />
        </Button>

        <Button
          variant="ghost"
          size="icon"
          className="h-7 w-7 shrink-0"
          title="Cài đặt viết tắt (Snippets)"
          onClick={() => setSnippetModalOpen(true)}
        >
          <Sparkles className="h-3.5 w-3.5" />
        </Button>
      </div>

      {/* Popover ColorPicker & TableGridPicker nằm NGOÀI vùng overflow-x-auto để không bị cắt */}
      {colorPopup && (
        <div className="absolute top-9 z-50" style={{ left: anchorLeft }}>
          <ColorPicker
            mode={colorPopup}
            recentColors={recentColors}
            onSelect={(c) => handleSelectColor(colorPopup, c)}
            onClose={() => setColorPopup(null)}
          />
        </div>
      )}

      {tablePickerOpen && (
        <div className="absolute top-9 z-50" style={{ left: anchorLeft }}>
          <TableGridPicker
            onInsert={({ rows, cols }) => onInsertTable(rows, cols)}
            onClose={() => onSetTablePickerOpen(false)}
          />
        </div>
      )}

      {mermaidOpen && (
        <div
          className="absolute top-9 z-50 w-56 rounded-lg border bg-popover p-1.5 text-xs text-popover-foreground shadow-lg"
          style={{ left: anchorLeft }}
        >
          <div className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
            Chèn sơ đồ Mermaid
          </div>
          {MERMAID_TEMPLATES.map((tpl) => (
            <button
              key={tpl.id}
              type="button"
              onClick={() => {
                onInsertMermaid(tpl.code);
                setMermaidOpen(false);
              }}
              className="flex w-full items-center justify-between rounded px-2 py-1.5 text-left hover:bg-accent hover:text-accent-foreground"
            >
              <span className="font-medium">{tpl.label}</span>
              <span className="text-[10px] text-muted-foreground">{tpl.description}</span>
            </button>
          ))}
        </div>
      )}

      {/* Nút menu tràn `⋯` (nằm ngoài vùng cuộn) */}
      <div className="relative shrink-0">
        <Button
          variant={overflowOpen ? "secondary" : "ghost"}
          size="icon"
          className="h-7 w-7"
          title="Định dạng mở rộng & Hiển thị"
          onClick={() => {
            setColorPopup(null);
            setViewMenuOpen(false);
            onSetTablePickerOpen(false);
            setOverflowOpen((v) => !v);
          }}
        >
          <MoreHorizontal className="h-3.5 w-3.5" />
        </Button>

        {overflowOpen && (
          <div className="absolute right-0 top-8 z-50 w-56 rounded-lg border bg-popover p-1.5 text-xs text-popover-foreground shadow-lg">
            <div className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
              Định dạng mở rộng
            </div>
            <div className="grid grid-cols-3 gap-0.5 pb-1">
              {(
                [
                  { action: "h4", label: "H4", icon: Heading4 },
                  { action: "h5", label: "H5", icon: Heading5 },
                  { action: "h6", label: "H6", icon: Heading6 },
                ] as const
              ).map(({ action, label, icon: Icon }) => (
                <button
                  key={action}
                  type="button"
                  onClick={() => {
                    onAction(action);
                    setOverflowOpen(false);
                  }}
                  className="flex items-center justify-center gap-1 rounded px-2 py-1.5 hover:bg-accent hover:text-accent-foreground"
                >
                  <Icon className="h-3.5 w-3.5" />
                  <span>{label}</span>
                </button>
              ))}
            </div>

            {(
              [
                { action: "quote", label: "Trích dẫn (>)", icon: Quote },
                { action: "horizontalRule", label: "Đường kẻ ngang (---)", icon: Minus },
                { action: "superscript", label: "Chỉ số trên (sup)", icon: Superscript },
                { action: "subscript", label: "Chỉ số dưới (sub)", icon: Subscript },
                { action: "kbd", label: "Phím tắt (kbd)", icon: Keyboard },
              ] as const
            ).map(({ action, label, icon: Icon }) => (
              <button
                key={action}
                type="button"
                onClick={() => {
                  onAction(action);
                  setOverflowOpen(false);
                }}
                className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left hover:bg-accent hover:text-accent-foreground"
              >
                <Icon className="h-3.5 w-3.5 text-muted-foreground" />
                <span>{label}</span>
              </button>
            ))}

            <div className="my-1 h-px bg-border" />
            <div className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
              Hiển thị trình soạn thảo
            </div>

            <button
              type="button"
              onClick={() => {
                onToggleWordWrap();
                setOverflowOpen(false);
              }}
              className="flex w-full items-center justify-between rounded px-2 py-1.5 text-left hover:bg-accent hover:text-accent-foreground"
            >
              <span className="inline-flex items-center gap-2">
                <WrapText className="h-3.5 w-3.5 text-muted-foreground" />
                <span>Ngắt dòng</span>
              </span>
              <span className="inline-flex items-center gap-1.5 text-[10px] text-muted-foreground">
                <span>Alt+Z</span>
                <Check className={`h-3.5 w-3.5 text-primary ${wordWrap ? "opacity-100" : "opacity-0"}`} />
              </span>
            </button>

            <button
              type="button"
              onClick={() => {
                onToggleLineNumbers();
                setOverflowOpen(false);
              }}
              className="flex w-full items-center justify-between rounded px-2 py-1.5 text-left hover:bg-accent hover:text-accent-foreground"
            >
              <span className="inline-flex items-center gap-2">
                <Hash className="h-3.5 w-3.5 text-muted-foreground" />
                <span>Hiện số dòng</span>
              </span>
              <Check className={`h-3.5 w-3.5 text-primary ${showLineNumbers ? "opacity-100" : "opacity-0"}`} />
            </button>
          </div>
        )}
      </div>

      <div className="mx-0.5 h-4 w-px shrink-0 bg-border" />

      {/* Cụm điều khiển khung nhìn bên phải (nằm ngoài vùng cuộn) */}
      <div className="flex shrink-0 items-center gap-1">
        {tab.viewMode === "split" && (
          <Button
            variant={syncScroll ? "secondary" : "ghost"}
            size="icon"
            className="h-7 w-7"
            title={
              syncScroll
                ? "Đang tự cuộn Xem trước tới vị trí đang soạn (2 bên vẫn kéo độc lập)"
                : "Đã tắt tự cuộn Xem trước khi soạn"
            }
            onClick={toggleSyncScroll}
          >
            {syncScroll ? <Link2 className="h-3.5 w-3.5" /> : <Link2Off className="h-3.5 w-3.5" />}
          </Button>
        )}

        {/* Dropdown Chế độ xem + Tỉ lệ chia soạn:xem */}
        <div className="relative">
          <Button
            variant={viewMenuOpen ? "secondary" : "ghost"}
            size="sm"
            className="h-7 gap-1 px-2 text-xs"
            title="Chế độ xem & Tỉ lệ chia khung (Soạn : Xem)"
            onClick={() => {
              setColorPopup(null);
              setOverflowOpen(false);
              onSetTablePickerOpen(false);
              setViewMenuOpen((v) => !v);
            }}
          >
            {tab.viewMode === "editor" ? (
              <PenLine className="h-3.5 w-3.5" />
            ) : tab.viewMode === "preview" ? (
              <Eye className="h-3.5 w-3.5" />
            ) : (
              <Columns2 className="h-3.5 w-3.5" />
            )}
            <span>{viewModeLabel}</span>
            <ChevronDown className="h-3 w-3 opacity-60" />
          </Button>

          {viewMenuOpen && (
            <div className="absolute right-0 top-8 z-50 w-56 rounded-lg border bg-popover p-1.5 text-xs text-popover-foreground shadow-lg">
              <div className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                Chế độ xem
              </div>
              {(
                [
                  { mode: "editor", label: "Chỉ soạn thảo", shortcut: "", icon: PenLine },
                  { mode: "split", label: "Song song", shortcut: "Ctrl+\\", icon: Columns2 },
                  { mode: "preview", label: "Chỉ xem trước", shortcut: "Ctrl+Shift+V", icon: Eye },
                ] as const
              ).map(({ mode, label, shortcut, icon: Icon }) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => {
                    setTabViewMode(tab.id, mode);
                    setViewMenuOpen(false);
                  }}
                  className={`flex w-full items-center justify-between rounded px-2 py-1.5 text-left hover:bg-accent hover:text-accent-foreground ${
                    tab.viewMode === mode ? "bg-secondary/70 font-medium" : ""
                  }`}
                >
                  <span className="inline-flex items-center gap-2">
                    <Icon className="h-3.5 w-3.5 text-muted-foreground" />
                    <span>{label}</span>
                  </span>
                  {shortcut && (
                    <span className="text-[10px] text-muted-foreground">{shortcut}</span>
                  )}
                </button>
              ))}

              <div className="my-1.5 h-px bg-border" />
              <div className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                Tỉ lệ chia (Soạn : Xem)
              </div>
              <div className="grid grid-cols-3 gap-1 p-1">
                {SPLIT_RATIO_PRESETS.map((preset) => {
                  const isActive =
                    tab.viewMode === "split" && Math.abs(preset.percent - splitRatio) <= 1.5;
                  return (
                    <button
                      key={preset.label}
                      type="button"
                      onClick={() => {
                        onSelectSplitRatio(preset.percent);
                        setViewMenuOpen(false);
                      }}
                      className={`rounded border px-2 py-1 text-center font-mono text-[11px] transition-colors ${
                        isActive
                          ? "border-primary bg-primary/15 font-semibold text-primary"
                          : "border-transparent bg-muted/40 hover:border-border hover:bg-accent"
                      }`}
                    >
                      {preset.label}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Dropdown Xuất / In / Sao chép HTML / Nhập URL */}
        <div className="relative">
          <Button
            variant={exportMenuOpen ? "secondary" : "ghost"}
            size="sm"
            className="h-7 gap-1 px-2 text-xs"
            title="Xuất tệp, In/PDF, Sao chép HTML hoặc Nhập từ URL"
            onClick={() => {
              setColorPopup(null);
              setMermaidOpen(false);
              setOverflowOpen(false);
              setViewMenuOpen(false);
              onSetTablePickerOpen(false);
              setExportMenuOpen((v) => !v);
            }}
          >
            <Download className="h-3.5 w-3.5" />
            <span className="hidden md:inline">Xuất</span>
            <ChevronDown className="h-3 w-3 opacity-60" />
          </Button>

          {exportMenuOpen && (
            <div className="absolute right-0 top-8 z-50 w-52 rounded-lg border bg-popover p-1.5 text-xs text-popover-foreground shadow-lg">
              <div className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                Xuất &amp; In
              </div>
              <button
                type="button"
                onClick={() => {
                  setExportMenuOpen(false);
                  onExportMd();
                }}
                className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left hover:bg-accent hover:text-accent-foreground"
              >
                <FileText className="h-3.5 w-3.5 text-muted-foreground" />
                <span>Xuất Markdown (.md)</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setExportMenuOpen(false);
                  onExportHtml();
                }}
                className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left hover:bg-accent hover:text-accent-foreground"
              >
                <FileCode className="h-3.5 w-3.5 text-muted-foreground" />
                <span>Xuất HTML (.html)</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setExportMenuOpen(false);
                  onPrintPdf();
                }}
                className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left hover:bg-accent hover:text-accent-foreground"
              >
                <Printer className="h-3.5 w-3.5 text-muted-foreground" />
                <span>In / Lưu PDF</span>
              </button>

              <div className="my-1 h-px bg-border" />
              <button
                type="button"
                onClick={() => {
                  setExportMenuOpen(false);
                  onCopyHtml();
                }}
                className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left hover:bg-accent hover:text-accent-foreground"
              >
                <Copy className="h-3.5 w-3.5 text-muted-foreground" />
                <span>Sao chép HTML</span>
              </button>

              <div className="my-1 h-px bg-border" />
              <button
                type="button"
                onClick={() => {
                  setExportMenuOpen(false);
                  onOpenImportUrl();
                }}
                className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left hover:bg-accent hover:text-accent-foreground"
              >
                <Globe className="h-3.5 w-3.5 text-muted-foreground" />
                <span>Nhập từ URL...</span>
              </button>
            </div>
          )}
        </div>

        <Button
          variant={browserPreviewActive ? "secondary" : "ghost"}
          size="sm"
          className={`h-7 gap-1 px-2 text-xs ${browserPreviewActive ? "text-emerald-600 dark:text-emerald-400" : ""}`}
          title={
            browserPreviewActive
              ? "Đang phát trên trình duyệt — bấm để dừng (Ctrl+Shift+B)"
              : "Mở trên trình duyệt ngoài (Ctrl+Shift+B)"
          }
          onClick={() => {
            closeAllPopups();
            onToggleBrowserPreview();
          }}
        >
          <Globe className="h-3.5 w-3.5" />
          <span className="hidden sm:inline">
            {browserPreviewActive ? "Dừng phát" : "Trình duyệt"}
          </span>
        </Button>

        <Button
          variant={focusMode ? "secondary" : "ghost"}
          size="icon"
          className="h-7 w-7"
          title="Chế độ tập trung (Ctrl+Shift+Enter)"
          onClick={() => {
            closeAllPopups();
            onToggleFocusMode();
          }}
        >
          {focusMode ? (
            <Minimize2 className="h-3.5 w-3.5" />
          ) : (
            <Maximize2 className="h-3.5 w-3.5" />
          )}
        </Button>
      </div>
    </div>
  );
}
