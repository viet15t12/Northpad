// Cài đặt viết tắt (Text Expansion / Snippets — mục 3.8):
// Thêm/sửa/xoá/bật tắt mục viết tắt, đổi tiền tố (mặc định `/`), nhập/xuất JSON.

import { useState } from "react";
import { Download, Plus, Trash2, Upload, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useMarkdownStore } from "@/store/useMarkdownStore";

export function SnippetSettings() {
  const {
    snippets,
    settings,
    snippetModalOpen,
    setSnippetModalOpen,
    setSetting,
    upsertSnippet,
    deleteSnippet,
    toggleSnippet,
    importSnippets,
    exportSnippets,
  } = useMarkdownStore();

  const [query, setQuery] = useState("");
  const [keyword, setKeyword] = useState("");
  const [body, setBody] = useState("");
  const [allowInCode, setAllowInCode] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  if (!snippetModalOpen) return null;

  const prefix = settings["snippet.prefix"] || "/";
  const filtered = snippets.filter(
    (s) =>
      s.keyword.toLowerCase().includes(query.trim().toLowerCase()) ||
      s.body.toLowerCase().includes(query.trim().toLowerCase()),
  );

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    setNotice(null);
    const created = await upsertSnippet({
      keyword,
      kind: "text",
      body,
      allowInCode,
      isEnabled: true,
    });
    if (created) {
      setKeyword("");
      setBody("");
      setAllowInCode(false);
      setNotice(`Đã lưu viết tắt ${prefix}${created.keyword}`);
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

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
      <div className="flex max-h-[85vh] w-full max-w-2xl flex-col rounded-lg border bg-card text-card-foreground shadow-2xl">
        <div className="flex items-center justify-between border-b px-4 py-3">
          <div>
            <h2 className="text-sm font-semibold">Cài đặt viết tắt (Text Expansion)</h2>
            <p className="text-[11px] text-muted-foreground">
              Gõ <code>{prefix}từ_khoá</code> rồi nhấn Space hoặc Tab để mở rộng. Biến hỗ trợ:{" "}
              <code>{"{date}"}</code>, <code>{"{time}"}</code>, <code>{"{filename}"}</code>,{" "}
              <code>{"{cursor}"}</code>.
            </p>
          </div>
          <Button
            variant="ghost"
            size="icon"
            className="h-7 w-7"
            onClick={() => setSnippetModalOpen(false)}
          >
            <X className="h-4 w-4" />
          </Button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-b bg-muted/25 px-4 py-2 text-xs">
          <div className="flex items-center gap-2">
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
              placeholder="Tìm từ khoá…"
              className="h-7 w-44 rounded border bg-background px-2 text-xs"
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

        {/* Form thêm viết tắt mới */}
        <form onSubmit={handleAdd} className="grid grid-cols-[120px_1fr_auto] items-start gap-2 border-b p-3 text-xs">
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
          <Button type="submit" size="sm" className="h-8 gap-1 text-xs">
            <Plus className="h-3.5 w-3.5" />
            Thêm
          </Button>
        </form>

        {notice && (
          <div className="border-b bg-primary/10 px-4 py-1.5 text-xs text-primary">{notice}</div>
        )}

        {/* Bảng danh sách */}
        <div className="flex-1 overflow-y-auto p-3">
          <table className="w-full border-collapse text-xs">
            <thead>
              <tr className="border-b text-left text-[11px] text-muted-foreground">
                <th className="py-1.5 pr-2">Từ khoá</th>
                <th className="py-1.5 pr-2">Loại</th>
                <th className="py-1.5 pr-2">Nội dung mở rộng</th>
                <th className="py-1.5 text-center">Bật</th>
                <th className="py-1.5 text-right">Xoá</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {filtered.map((s) => (
                <tr key={s.id} className="hover:bg-muted/30">
                  <td className="py-2 pr-2 font-mono font-medium">
                    {prefix}
                    {s.keyword}
                    {s.isBuiltin && (
                      <span className="ml-1.5 rounded bg-muted px-1 py-0.5 text-[9px] font-sans text-muted-foreground">
                        mặc định
                      </span>
                    )}
                  </td>
                  <td className="py-2 pr-2 text-muted-foreground">
                    {s.kind === "command" ? "Lệnh" : "Văn bản"}
                  </td>
                  <td className="max-w-[260px] truncate py-2 pr-2 font-mono text-[11px] text-muted-foreground">
                    {s.body}
                  </td>
                  <td className="py-2 text-center">
                    <input
                      type="checkbox"
                      checked={s.isEnabled}
                      onChange={(e) => void toggleSnippet(s.id, e.target.checked)}
                    />
                  </td>
                  <td className="py-2 text-right">
                    {!s.isBuiltin && (
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-6 w-6 text-destructive/80 hover:text-destructive"
                        onClick={() => void deleteSnippet(s.id)}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
