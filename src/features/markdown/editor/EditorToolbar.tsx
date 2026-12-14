// Thanh công cụ định dạng nhanh (Compact Toolbar) + nút nâng cao (Màu chữ/nền, Lưới bảng, Công thức Σ, Viết tắt) + View Mode.

import { useEffect, useRef, useState } from "react";
import {
  Bold,
  CheckSquare,
  Code,
  Columns2,
  Eye,
  FileCode,
  Globe,
  Heading1,
  Heading2,
  Heading3,
  Highlighter,
  Italic,
  Link2,
  Link2Off,
  List,
  ListOrdered,
  Minus,
  Palette,
  PenLine,
  Quote,
  Save,
  Search,
  Sigma,
  Sparkles,
  Strikethrough,
  Table2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { useMarkdownStore, type MdTabState } from "@/store/useMarkdownStore";
import { ColorPicker } from "./ColorPicker";
import type { MarkdownInlineAction } from "./markdownActions";
import { TableGridPicker } from "./TableGridPicker";

export interface EditorToolbarProps {
  tab: MdTabState;
  tablePickerOpen: boolean;
  browserPreviewActive: boolean;
  onSetTablePickerOpen: (open: boolean) => void;
  onAction: (action: MarkdownInlineAction) => void;
  onApplyColor: (mode: "text" | "highlight", color: string | null) => void;
  onInsertTable: (rows: number, cols: number) => void;
  onOpenMathPopup: () => void;
  onOpenSearch: () => void;
  onToggleBrowserPreview: () => void;
  onSave: () => void;
}

export function EditorToolbar({
  tab,
  tablePickerOpen,
  browserPreviewActive,
  onSetTablePickerOpen,
  onAction,
  onApplyColor,
  onInsertTable,
  onOpenMathPopup,
  onOpenSearch,
  onToggleBrowserPreview,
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
  const toolbarRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!colorPopup && !tablePickerOpen) return;
    const onMouseDown = (e: MouseEvent) => {
      if (toolbarRef.current && !toolbarRef.current.contains(e.target as Node)) {
        setColorPopup(null);
        onSetTablePickerOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setColorPopup(null);
        onSetTablePickerOpen(false);
      }
    };
    window.addEventListener("mousedown", onMouseDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("mousedown", onMouseDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [colorPopup, tablePickerOpen, onSetTablePickerOpen]);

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

  return (
    <div
      ref={toolbarRef}
      className="relative flex min-h-9 shrink-0 flex-wrap items-center justify-between gap-1 border-b bg-card/40 px-2 py-1"
    >
      {/* Nhóm định dạng nhanh */}
      <div className="flex flex-wrap items-center gap-0.5">
        <Button
          variant="ghost"
          size="icon"
          className="h-7 w-7"
          title="Lưu (Ctrl+S)"
          onClick={onSave}
        >
          <Save className={`h-3.5 w-3.5 ${tab.isDirty ? "text-amber-500" : ""}`} />
        </Button>
        <Button
          variant="ghost"
          size="icon"
          className="h-7 w-7"
          title="Tìm & Thay thế trong file (Ctrl+F)"
          onClick={onOpenSearch}
        >
          <Search className="h-3.5 w-3.5" />
        </Button>

        <div className="mx-1 h-4 w-px bg-border" />

        <Button
          variant="ghost"
          size="icon"
          className="h-7 w-7"
          title="Tiêu đề 1"
          onClick={() => onAction("h1")}
        >
          <Heading1 className="h-3.5 w-3.5" />
        </Button>
        <Button
          variant="ghost"
          size="icon"
          className="h-7 w-7"
          title="Tiêu đề 2"
          onClick={() => onAction("h2")}
        >
          <Heading2 className="h-3.5 w-3.5" />
        </Button>
        <Button
          variant="ghost"
          size="icon"
          className="h-7 w-7"
          title="Tiêu đề 3"
          onClick={() => onAction("h3")}
        >
          <Heading3 className="h-3.5 w-3.5" />
        </Button>

        <div className="mx-1 h-4 w-px bg-border" />

        <Button
          variant="ghost"
          size="icon"
          className="h-7 w-7"
          title="Đậm (Ctrl+B)"
          onClick={() => onAction("bold")}
        >
          <Bold className="h-3.5 w-3.5" />
        </Button>
        <Button
          variant="ghost"
          size="icon"
          className="h-7 w-7"
          title="Nghiêng (Ctrl+I)"
          onClick={() => onAction("italic")}
        >
          <Italic className="h-3.5 w-3.5" />
        </Button>
        <Button
          variant="ghost"
          size="icon"
          className="h-7 w-7"
          title="Gạch ngang (Ctrl+Shift+X)"
          onClick={() => onAction("strikethrough")}
        >
          <Strikethrough className="h-3.5 w-3.5" />
        </Button>
        <Button
          variant="ghost"
          size="icon"
          className="h-7 w-7"
          title="Inline Code (Ctrl+E)"
          onClick={() => onAction("inlineCode")}
        >
          <Code className="h-3.5 w-3.5" />
        </Button>

        {/* Đổi màu chữ & tô nền (mục 3.7.1) */}
        <div className="relative">
          <Button
            variant={colorPopup === "text" ? "secondary" : "ghost"}
            size="icon"
            className="h-7 w-7"
            title="Màu chữ"
            onClick={() => {
              onSetTablePickerOpen(false);
              setColorPopup((p) => (p === "text" ? null : "text"));
            }}
          >
            <Palette className="h-3.5 w-3.5" />
          </Button>
          {colorPopup === "text" && (
            <div className="absolute left-0 top-8 z-50">
              <ColorPicker
                mode="text"
                recentColors={recentColors}
                onSelect={(c) => handleSelectColor("text", c)}
                onClose={() => setColorPopup(null)}
              />
            </div>
          )}
        </div>

        <div className="relative">
          <Button
            variant={colorPopup === "highlight" ? "secondary" : "ghost"}
            size="icon"
            className="h-7 w-7"
            title="Tô màu nền (Highlight)"
            onClick={() => {
              onSetTablePickerOpen(false);
              setColorPopup((p) => (p === "highlight" ? null : "highlight"));
            }}
          >
            <Highlighter className="h-3.5 w-3.5" />
          </Button>
          {colorPopup === "highlight" && (
            <div className="absolute left-0 top-8 z-50">
              <ColorPicker
                mode="highlight"
                recentColors={recentColors}
                onSelect={(c) => handleSelectColor("highlight", c)}
                onClose={() => setColorPopup(null)}
              />
            </div>
          )}
        </div>

        <div className="mx-1 h-4 w-px bg-border" />

        <Button
          variant="ghost"
          size="icon"
          className="h-7 w-7"
          title="Danh sách dấu chấm"
          onClick={() => onAction("bulletList")}
        >
          <List className="h-3.5 w-3.5" />
        </Button>
        <Button
          variant="ghost"
          size="icon"
          className="h-7 w-7"
          title="Danh sách đánh số"
          onClick={() => onAction("numberedList")}
        >
          <ListOrdered className="h-3.5 w-3.5" />
        </Button>
        <Button
          variant="ghost"
          size="icon"
          className="h-7 w-7"
          title="Task List"
          onClick={() => onAction("taskList")}
        >
          <CheckSquare className="h-3.5 w-3.5" />
        </Button>
        <Button
          variant="ghost"
          size="icon"
          className="h-7 w-7"
          title="Trích dẫn"
          onClick={() => onAction("quote")}
        >
          <Quote className="h-3.5 w-3.5" />
        </Button>
        <Button
          variant="ghost"
          size="icon"
          className="h-7 w-7"
          title="Khối mã nguồn"
          onClick={() => onAction("codeBlock")}
        >
          <FileCode className="h-3.5 w-3.5" />
        </Button>
        <Button
          variant="ghost"
          size="icon"
          className="h-7 w-7"
          title="Chèn liên kết (Ctrl+K)"
          onClick={() => onAction("link")}
        >
          <Link2 className="h-3.5 w-3.5" />
        </Button>
        <Button
          variant="ghost"
          size="icon"
          className="h-7 w-7"
          title="Đường kẻ ngang"
          onClick={() => onAction("horizontalRule")}
        >
          <Minus className="h-3.5 w-3.5" />
        </Button>

        <div className="mx-1 h-4 w-px bg-border" />

        {/* Lưới chèn bảng kiểu MS Word (mục 3.7.2) */}
        <div className="relative">
          <Button
            variant={tablePickerOpen ? "secondary" : "ghost"}
            size="icon"
            className="h-7 w-7"
            title="Chèn bảng (Alt+T)"
            onClick={() => {
              setColorPopup(null);
              onSetTablePickerOpen(!tablePickerOpen);
            }}
          >
            <Table2 className="h-3.5 w-3.5" />
          </Button>
          {tablePickerOpen && (
            <div className="absolute left-0 top-8 z-50">
              <TableGridPicker
                onInsert={({ rows, cols }) => onInsertTable(rows, cols)}
                onClose={() => onSetTablePickerOpen(false)}
              />
            </div>
          )}
        </div>

        {/* Giao diện nổi nhập công thức Σ (mục 3.7.3) */}
        <Button
          variant="ghost"
          size="icon"
          className="h-7 w-7"
          title="Chèn / sửa công thức toán (Ctrl+M)"
          onClick={onOpenMathPopup}
        >
          <Sigma className="h-3.5 w-3.5" />
        </Button>

        {/* Cài đặt viết tắt (mục 3.8) */}
        <Button
          variant="ghost"
          size="icon"
          className="h-7 w-7"
          title="Cài đặt viết tắt (Snippets)"
          onClick={() => setSnippetModalOpen(true)}
        >
          <Sparkles className="h-3.5 w-3.5" />
        </Button>
      </div>

      {/* Nhóm chế độ xem */}
      <div className="flex items-center gap-1">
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
        <Button
          variant={tab.viewMode === "editor" ? "secondary" : "ghost"}
          size="sm"
          className="h-7 gap-1 px-2 text-xs"
          onClick={() => setTabViewMode(tab.id, "editor")}
          title="Chỉ soạn thảo"
        >
          <PenLine className="h-3.5 w-3.5" />
          Soạn
        </Button>
        <Button
          variant={tab.viewMode === "split" ? "secondary" : "ghost"}
          size="sm"
          className="h-7 gap-1 px-2 text-xs"
          onClick={() => setTabViewMode(tab.id, "split")}
          title="Song song (Ctrl+\\)"
        >
          <Columns2 className="h-3.5 w-3.5" />
          Song song
        </Button>
        <Button
          variant={tab.viewMode === "preview" ? "secondary" : "ghost"}
          size="sm"
          className="h-7 gap-1 px-2 text-xs"
          onClick={() => setTabViewMode(tab.id, "preview")}
          title="Xem trước (Ctrl+Shift+V)"
        >
          <Eye className="h-3.5 w-3.5" />
          Xem trước
        </Button>
        <Button
          variant={browserPreviewActive ? "secondary" : "ghost"}
          size="sm"
          className={`h-7 gap-1 px-2 text-xs ${browserPreviewActive ? "text-emerald-600 dark:text-emerald-400" : ""}`}
          title={
            browserPreviewActive
              ? "Đang phát trên trình duyệt — bấm để dừng (Ctrl+Shift+B)"
              : "Mở trên trình duyệt ngoài (Ctrl+Shift+B)"
          }
          onClick={onToggleBrowserPreview}
        >
          <Globe className="h-3.5 w-3.5" />
          {browserPreviewActive ? "Dừng phát" : "Trình duyệt"}
        </Button>
      </div>
    </div>
  );
}
