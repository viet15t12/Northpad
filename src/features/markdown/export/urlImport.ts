// Kiểm tra URL an toàn (chống SSRF) và sanitize nội dung Markdown nhập từ URL bên ngoài.

export const MAX_URL_IMPORT_BYTES = 2 * 1024 * 1024;

function isPrivateOrLocalHostname(hostname: string): boolean {
  const host = hostname.trim().toLowerCase().replace(/^\[|\]$/g, "");
  if (!host) return true;
  if (
    host === "localhost" ||
    host === "0.0.0.0" ||
    host === "::" ||
    host === "::1" ||
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host.endsWith(".internal")
  ) {
    return true;
  }

  // IPv4 private / loopback / link-local ranges
  const ipv4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (ipv4) {
    const [a, b] = [Number(ipv4[1]), Number(ipv4[2])];
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
  }

  // IPv6 private (fc00::/7) or link-local (fe80::/10)
  if (host.includes(":")) {
    if (
      host.startsWith("fc") ||
      host.startsWith("fd") ||
      host.startsWith("fe8") ||
      host.startsWith("fe9") ||
      host.startsWith("fea") ||
      host.startsWith("feb") ||
      host.startsWith("::ffff:127.") ||
      host.startsWith("::ffff:10.") ||
      host.startsWith("::ffff:192.168.")
    ) {
      return true;
    }
  }

  return false;
}

export type ValidateImportUrlResult =
  | { ok: true; normalizedUrl: string }
  | { ok: false; error: string };

export function validateImportUrl(raw: string): ValidateImportUrlResult {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { ok: false, error: "Vui lòng nhập đường dẫn URL." };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, error: "Đường dẫn URL không hợp lệ." };
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return { ok: false, error: "Chỉ hỗ trợ đường dẫn http:// hoặc https://." };
  }

  if (isPrivateOrLocalHostname(parsed.hostname)) {
    return {
      ok: false,
      error: "Không cho phép nhập từ địa chỉ nội bộ hoặc localhost.",
    };
  }

  return { ok: true, normalizedUrl: parsed.toString() };
}

/**
 * Sanitize nội dung Markdown tải từ URL bên ngoài trước khi lưu vào editor/vault:
 * - Chuẩn hoá xuống dòng, bỏ ký tự null
 * - Loại bỏ các thẻ HTML nguy hiểm (<script>, <style>, <iframe>, <object>, <embed>, <form>)
 * - Gỡ thuộc tính sự kiện inline (on*=)
 * - Vô hiệu hoá giao thức nguy hiểm (javascript:, vbscript:, data:text/html) trong link Markdown & HTML.
 */
export function sanitizeImportedMarkdown(raw: string): string {
  let text = raw
    .replace(/\r\n/g, "\n")
    .replace(/\r/g, "\n")
    .replace(/\u0000/g, "");

  // Gỡ toàn bộ khối thẻ thực thi/nhúng nguy hiểm
  text = text.replace(
    /<(script|style|iframe|object|form)\b[^>]*>[\s\S]*?<\/\1>/gi,
    "",
  );
  // Gỡ thẻ tự đóng hoặc thẻ mở lẻ nguy hiểm
  text = text.replace(
    /<\/?(script|style|iframe|object|embed|form|base|meta)\b[^>]*>/gi,
    "",
  );

  // Gỡ thuộc tính sự kiện inline như onclick="...", onerror='...'
  text = text.replace(
    /(<[a-zA-Z][^>]*?)\s+on[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi,
    "$1",
  );

  // Vô hiệu hoá href/src chứa javascript:, vbscript:, data:text/html trong HTML thô
  text = text.replace(
    /(\b(?:href|src)\s*=\s*["'])\s*(?:javascript|vbscript|data\s*:\s*text\/html)\s*:[^"']*(["'])/gi,
    "$1#$2",
  );

  // Vô hiệu hoá link Markdown dạng [text](javascript:...)
  text = text.replace(
    /(!?\[[^\]]*\]\(\s*)(?:javascript|vbscript|data\s*:\s*text\/html)\s*:[^)]*(\))/gi,
    "$1#$2",
  );

  return text.trim();
}

export function deriveTitleFromUrl(url: string, content: string): string {
  const heading = /^#\s+(.+)$/m.exec(content);
  if (heading?.[1]) {
    const clean = heading[1].replace(/[#*_`[\]]+/g, "").trim();
    if (clean) return clean.slice(0, 80);
  }
  try {
    const parsed = new URL(url);
    const seg = parsed.pathname.split("/").filter(Boolean).pop() ?? "";
    const decoded = decodeURIComponent(seg).replace(/\.(md|markdown|txt|html?)$/i, "").trim();
    if (decoded) return decoded.slice(0, 80);
    return parsed.hostname;
  } catch {
    return "Tài liệu từ URL";
  }
}
