// Kiểm tra tên tệp / thư mục an toàn cho cây Dự án Markdown (không export chung với component).

import type { MdRepoEntry } from "@/lib/markdownApi";

const FORBIDDEN_CHARS_RE = /[<>:"|?*\u0000-\u001f]/;
const RESERVED_NAMES = new Set([
  "con",
  "prn",
  "aux",
  "nul",
  "com1",
  "com2",
  "com3",
  "com4",
  "com5",
  "com6",
  "com7",
  "com8",
  "com9",
  "lpt1",
  "lpt2",
  "lpt3",
  "lpt4",
  "lpt5",
  "lpt6",
  "lpt7",
  "lpt8",
  "lpt9",
]);

export type EntryValidationResult =
  | { ok: true; normalizedName: string; relPath: string }
  | { ok: false; error: string };

export function buildRepoEntryRelPath(parentRel: string, entryName: string): string {
  const cleanParent = parentRel.replace(/^\/+|\/+$/g, "");
  return cleanParent ? `${cleanParent}/${entryName}` : entryName;
}

/**
 * Kiểm tra tên tệp hoặc thư mục mới trong một thư mục đích:
 * - Chặn rỗng, `.` / `..`, `/` / `\`, ký tự cấm, tên hệ thống (`.git`, `node_modules`, Windows reserved).
 * - Với `kind === "file"`: tự thêm đuôi `.md` nếu người dùng chưa nhập phần mở rộng.
 * - Chặn trùng tên (không phân biệt hoa/thường) với mục đã có trong cùng thư mục để không ghi đè.
 */
export function validateRepoEntryCreation(args: {
  rawName: string;
  kind: "file" | "dir";
  parentRel: string;
  existingEntries?: readonly MdRepoEntry[];
}): EntryValidationResult {
  const trimmed = args.rawName.trim();
  if (!trimmed) {
    return {
      ok: false,
      error: args.kind === "file" ? "Tên tệp không được để trống." : "Tên thư mục không được để trống.",
    };
  }
  if (trimmed.includes("/") || trimmed.includes("\\")) {
    return {
      ok: false,
      error: "Tên không được chứa dấu '/' hoặc '\\'. Hãy chọn thư mục đích trước khi tạo.",
    };
  }
  if (trimmed === "." || trimmed === ".." || trimmed.includes("..")) {
    return {
      ok: false,
      error: "Tên không được chứa '..' hoặc '.' đơn lẻ.",
    };
  }
  if (trimmed.endsWith(".")) {
    return {
      ok: false,
      error: "Tên không được kết thúc bằng dấu chấm.",
    };
  }
  if (FORBIDDEN_CHARS_RE.test(trimmed)) {
    return {
      ok: false,
      error: 'Tên chứa ký tự không hợp lệ (< > : " | ? *).',
    };
  }

  const normalizedName =
    args.kind === "file" && !/\.[a-z0-9]{1,8}$/i.test(trimmed)
      ? `${trimmed}.md`
      : trimmed;

  const lower = normalizedName.toLowerCase();
  if (lower === ".git" || lower === "node_modules") {
    return {
      ok: false,
      error: `Không được tạo mục trùng tên hệ thống "${normalizedName}".`,
    };
  }
  const stem = lower.split(".")[0] ?? "";
  if (RESERVED_NAMES.has(stem)) {
    return {
      ok: false,
      error: `Tên "${normalizedName}" thuộc danh sách tên hệ thống không hợp lệ.`,
    };
  }

  if (args.existingEntries) {
    const duplicate = args.existingEntries.some(
      (entry) => entry.name.toLowerCase() === lower,
    );
    if (duplicate) {
      return {
        ok: false,
        error:
          args.kind === "file"
            ? `Tệp "${normalizedName}" đã tồn tại trong thư mục này (không ghi đè).`
            : `Thư mục "${normalizedName}" đã tồn tại.`,
      };
    }
  }

  return {
    ok: true,
    normalizedName,
    relPath: buildRepoEntryRelPath(args.parentRel, normalizedName),
  };
}
