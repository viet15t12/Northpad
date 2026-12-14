// Cài đặt viết tắt Markdown (Text Expansion / Snippets — mục 3.8):
// Hoạt động cả dạng nhúng trực tiếp trong trang Cài đặt (`embedded`) lẫn dạng hộp thoại nổi từ EditorToolbar.
// Hỗ trợ thêm / sửa / nhân bản / xoá / bật tắt, chuột phải trên từng mục, đổi tiền tố và nhập/xuất JSON.

import { useEffect, useState } from "react";
import { Copy, Download, Pencil, Plus, Sparkles, Trash2, Upload, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { MdSnippet } from "@/lib/markdownApi";
import { useMarkdownStore } from "@/store/useMarkdownStore";
import { MdContextMenu, type MdContextMenuItem } from "../components/MdContextMenu";

export interface SnippetSettingsProps {
  embedded?: boolean;
}

export function SnippetSettings({ embedded = false }: SnippetSettingsProps) {
  const {
    snippets,
    settings,
    initialized,
    snippetModalOpen,
    bootstrap,
    setSnippetModalOpen,
    setSetting,
    upsertSnippet,
    deleteSnippet,
    toggleSnippet,
    importSnippets,
    exportSnippets,
  } = useMarkdownStore();

  const [query, setQuery] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [keyword, setKeyword] = useState("");
  const [body, setBody] = useState("");
  const [allowInCode, setAllowInCode] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [ctxMenu, setCtxMenu] = useState<{
    x: number;
    y: number;
    items: MdContextMenuItem[];
  } | null>(null);

  useEffect(() => {
    if ((embedded || snippetModalOpen) && !initialized) {
      void bootstrap();
    }
  }, [embedded, snippetModalOpen, initialized, bootstrap]);

  if (!embedded && !snippetModalOpen) return null;

  const prefix = settings["snippet.prefix"] || "/";
  const filtered = snippets.filter(
    (s) =>
      s.keyword.toLowerCase().includes(query.trim().toLowerCase()) ||
      s.body.toLowerCase().includes(query.trim().toLowerCase()),
  );

  const resetForm = () => {
    setEditingId(null);
    setKeyword("");
    setBody("");
    setAllowInCode(false);
  };

  const startEdit = (s: MdSnippet) => {
    setEditingId(s.id);
    setKeyword(s.keyword);
    setBody(s.body);
    setAllowInCode(s.allowInCode);
    setNotice(null);
  };

  const handleDuplicate = async (s: MdSnippet) => {
    const copyKw = `${s.keyword}_copy`;
    const created = await upsertSnippet({
      keyword: copyKw,
      kind: s.kind,
      body: s.body,
      allowInCode: s.allowInCode,
      isEnabled: true,
    });
    if (created) {
      setNotice(`Đã nhân bản thành ${prefix}${created.keyword}`);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setNotice(null);
    const saved = await upsertSnippet({
      id: editingId,
      keyword,
      kind: "text",
      body,
      allowInCode,
      isEnabled: true,
    });
    if (saved) {
      setNotice(
        editingId
          ? `Đã cập nhật viết tắt ${prefix}${saved.keyword}`
          : `Đã thêm viết tắt ${prefix}${saved.keyword}`,
      );
      resetForm();
    }
  };

  const handleExport = async () => {
    const json = await exportSnippets();
    await navigator.clipboard.writeText(json);
    setNotice("Đã sao chép JSON viết tắt vào clipboard.");
  };

  const handleImport = async () => {
    try {
      const json = await navigator.clipboard.readText();
      const count = await importSnippets(json);
      setNotice(`Đã nhập ${count} mục viết tắt từ clipboard.`);
    } catch {
      setNotice("Không đọc được JSON hợp lệ từ clipboard.");
    }
  };

  const openRowMenu = (e: React.MouseEvent, s: MdSnippet) => {
    e.preventDefault();
    e.stopPropagation();
    const items: MdContextMenuItem[] = [
      {
        label: s.isEnabled ? "Tắt viết tắt này" : "Bật viết tắt này",
        onClick: () => void toggleSnippet(s.id, !s.isEnabled),
      },
      {
        label: "Sửa nội dung",
        disabled: s.kind === "command",
        onClick: () => startEdit(s),
      },
      {
        label: "Nhân bản",
        disabled: s.kind === "command",
        onClick: () => void handleDuplicate(s),
      },
      {
        label: "Sao chép từ khoá",
        onClick: () => void navigator.clipboard.writeText(`${prefix}${s.keyword}`),
      },
    ];
    if (!s.isBuiltin) {
      items.push(
        { type: "separator" },
        {
          label: "Xoá mục viết tắt",
          danger: true,
          onClick: () => void deleteSnippet(s.id),
        },
      );
    }
    setCtxMenu({ x: e.clientX, y: e.clientY, items });
  };

  const content = (
    <div
      className={
        embedded
          ? "flex flex-col space-y-3"
          : "flex max-h-[85vh] w-full max-w-2xl flex-col rounded-lg border bg-card text-card-foreground shadow-2xl"
      }
    >
      <div
        className={`flex items-center justify-between ${
          embedded ? "" : "border-b px-4 py-3"
        }`}
      >
        <div>
          <h2 className="flex items-center gap-1.5 text-sm font-semibold">
            <Sparkles className="h-4 w-4 text-primary" />
            Markdown · Danh mục viết tắt (Text Expansion)
          </h2>
          <p className="text-xs text-muted-foreground">
            Gõ <code>{prefix}từ_khoá</code> rồi nhấn Space hoặc Tab để mở rộng (ví dụ{" "}
            <code>{prefix}hi</code> → <code>hello Viet</code>). Biến hỗ trợ:{" "}
            <code>{"{date}"}</code>, <code>{"{time}"}</code>, <code>{"{datetime}"}</code>,{" "}
            <code>{"{filename}"}</code>, <code>{"{cursor}"}</code>.
          </p>
        </div>
        {!embedded && (
          <Button
            variant="ghost"
            size="icon"
            className="h-7 w-7"
            onClick={() => setSnippetModalOpen(false)}
          >
            <X className="h-4 w-4" />
          </Button>
        )}
      </div>

      <div
        className={`flex flex-wrap items-center justify-between gap-2 text-xs ${
          embedded ? "rounded-md border bg-muted/25 px-3 py-2" : "border-b bg-muted/25 px-4 py-2"
        }`}
      >
        <div className="flex flex-wrap items-center gap-2">
          <label className="text-muted-foreground">Tiền tố:</label>
          <input
            type="text"
            maxLength={3}
            value={prefix}
            onChange={(e) => void setSetting("snippet.prefix", e.target.value || "/")}
            className="h-7 w-14 rounded border bg-background px-2 text-center font-mono text-xs"
          />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Tìm từ khoá hoặc nội dung…"
            className="h-7 w-48 rounded border bg-background px-2 text-xs"
          />
        </div>
        <div className="flex items-center gap-1.5">
          <Button variant="outline" size="sm" className="h-7 gap-1 text-xs" onClick={handleImport}>
            <Upload className="h-3.5 w-3.5" />
            Nhập JSON
          </Button>
          <Button variant="outline" size="sm" className="h-7 gap-1 text-xs" onClick={handleExport}>
            <Download className="h-3.5 w-3.5" />
            Xuất JSON
          </Button>
        </div>
      </div>

      {/* Form thêm / sửa viết tắt */}
      <form
        onSubmit={handleSave}
        className={`grid grid-cols-[130px_1fr_auto] items-start gap-2 text-xs ${
          embedded ? "rounded-md border bg-background/60 p-3" : "border-b p-3"
        }`}
      >
        <input
          type="text"
          required
          value={keyword}
          onChange={(e) => setKeyword(e.target.value)}
          placeholder="hi"
          className="h-8 rounded border bg-background px-2 font-mono text-xs"
        />
        <div className="space-y-1">
          <textarea
            rows={2}
            required
            value={body}
            onChange={(e) => setBody(e.target.value)}
            placeholder="Nội dung mở rộng (ví dụ: hello Viet)"
            className="w-full rounded border bg-background px-2 py-1.5 text-xs"
          />
          <label className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
            <input
              type="checkbox"
              checked={allowInCode}
              onChange={(e) => setAllowInCode(e.target.checked)}
            />
            Cho phép mở rộng trong code block
          </label>
        </div>
        <div className="flex flex-col gap-1">
          <Button type="submit" size="sm" className="h-8 gap-1 text-xs">
            <Plus className="h-3.5 w-3.5" />
            {editingId ? "Cập nhật" : "Thêm"}
          </Button>
          {editingId && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-7 text-[11px]"
              onClick={resetForm}
            >
              Huỷ sửa
            </Button>
          )}
        </div>
      </form>

      {notice && (
        <div
          className={`text-xs text-primary ${
            embedded ? "rounded bg-primary/10 px-3 py-1.5" : "border-b bg-primary/10 px-4 py-1.5"
          }`}
        >
          {notice}
        </div>
      )}

      {/* Bảng danh mục viết tắt */}
      <div className={embedded ? "max-h-72 overflow-y-auto rounded-md border" : "flex-1 overflow-y-auto p-3"}>
        <table className="w-full border-collapse text-xs">
          <thead>
            <tr className="border-b bg-muted/30 text-left text-[11px] text-muted-foreground">
              <th className="px-3 py-2">Từ khoá</th>
              <th className="px-2 py-2">Loại</th>
              <th className="px-2 py-2">Nội dung mở rộng</th>
              <th className="px-2 py-2 text-center">Bật</th>
              <th className="px-3 py-2 text-right">Thao tác</th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {filtered.map((s) => (
              <tr
                key={s.id}
                onContextMenu={(e) => openRowMenu(e, s)}
                className="hover:bg-muted/30"
              >
                <td className="px-3 py-2 font-mono font-medium">
                  {prefix}
                  {s.keyword}
                  {s.isBuiltin && (
                    <span className="ml-1.5 rounded bg-muted px-1 py-0.5 font-sans text-[9px] text-muted-foreground">
                      mặc định
                    </span>
                  )}
                </td>
                <td className="px-2 py-2 text-muted-foreground">
                  {s.kind === "command" ? "Lệnh" : "Văn bản"}
                </td>
                <td className="max-w-[260px] truncate px-2 py-2 font-mono text-[11px] text-muted-foreground">
                  {s.body}
                </td>
                <td className="px-2 py-2 text-center">
                  <input
                    type="checkbox"
                    checked={s.isEnabled}
                    onChange={(e) => void toggleSnippet(s.id, e.target.checked)}
                  />
                </td>
                <td className="px-3 py-2 text-right">
                  <div className="inline-flex items-center gap-0.5">
                    {s.kind === "text" && (
                      <>
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-6 w-6"
                          title="Sửa"
                          onClick={() => startEdit(s)}
                        >
                          <Pencil className="h-3 w-3" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-6 w-6"
                          title="Nhân bản"
                          onClick={() => void handleDuplicate(s)}
                        >
                          <Copy className="h-3 w-3" />
                        </Button>
                      </>
                    )}
                    {!s.isBuiltin && (
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-6 w-6 text-destructive/80 hover:text-destructive"
                        title="Xoá"
                        onClick={() => void deleteSnippet(s.id)}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    )}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {ctxMenu && (
        <MdContextMenu
          x={ctxMenu.x}
          y={ctxMenu.y}
          items={ctxMenu.items}
          onClose={() => setCtxMenu(null)}
        />
      )}
    </div>
  );

  if (embedded) return content;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
      {content}
    </div>
  );
}
