// Helper validate & che credentials cho Git Remote (không export chung với component).

const INVALID_REMOTE_NAME_CHARS_RE = /[\s~^:?*[\\/\u0000-\u001f]/;
const SCP_SSH_RE = /^([a-zA-Z0-9._-]+)@([a-zA-Z0-9.-]+):(.+)$/;

export type RemoteValidationResult =
  | { ok: true; value: string }
  | { ok: false; error: string };

export function validateRemoteName(
  raw: string,
  existingNames: readonly string[] = [],
): RemoteValidationResult {
  const name = raw.trim();
  if (!name) {
    return { ok: false, error: "Tên remote không được để trống." };
  }
  if (
    name.startsWith("-") ||
    name.startsWith(".") ||
    name.endsWith(".") ||
    name.endsWith("/")
  ) {
    return {
      ok: false,
      error: "Tên remote không được bắt đầu bằng '-' hoặc '.', hay kết thúc bằng '.'/'/'.",
    };
  }
  if (name.includes("..") || name.includes("@{") || INVALID_REMOTE_NAME_CHARS_RE.test(name)) {
    return {
      ok: false,
      error: "Tên remote chứa ký tự không hợp lệ (không được chứa khoảng trắng, '/', '..', ':').",
    };
  }
  if (existingNames.includes(name)) {
    return { ok: false, error: `Remote "${name}" đã tồn tại.` };
  }
  return { ok: true, value: name };
}

export function sanitizeRemoteUrl(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.includes("://")) {
    try {
      const u = new URL(trimmed);
      const scheme = u.protocol.toLowerCase();
      if (scheme === "https:" || scheme === "http:") {
        if (u.username || u.password) {
          u.username = "***";
          u.password = "";
        }
        u.search = "";
        return u.toString();
      }
      if (scheme === "ssh:") {
        if (u.password) {
          u.password = "***";
        }
        u.search = "";
        return u.toString();
      }
    } catch {
      // fall through
    }
  }
  const atIdx = trimmed.indexOf("@");
  if (atIdx > 0 && !trimmed.includes("://")) {
    const left = trimmed.slice(0, atIdx);
    if (left.includes(":")) {
      const user = left.split(":")[0] || "git";
      return `${user}:***${trimmed.slice(atIdx)}`;
    }
  }
  return trimmed;
}

export function sanitizeRemoteError(msg: string): string {
  return msg
    .replace(/\b(https?|ssh):\/\/[^\s'"`]+@[^\s'"`]+/gi, (m) => sanitizeRemoteUrl(m))
    .replace(/\b(ghp_|github_pat_|glpat-)[A-Za-z0-9_-]+/g, "***");
}

export function validateRemoteUrl(raw: string): RemoteValidationResult {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { ok: false, error: "URL remote không được để trống." };
  }
  if (/[\s\u0000-\u001f]/.test(trimmed)) {
    return { ok: false, error: "URL remote không được chứa khoảng trắng." };
  }
  if (trimmed.includes("***@") || trimmed.includes(":***@")) {
    return {
      ok: false,
      error: "Không được lưu URL đã che thông tin đăng nhập (***@). Hãy nhập URL sạch.",
    };
  }

  if (trimmed.includes("://")) {
    let parsed: URL;
    try {
      parsed = new URL(trimmed);
    } catch {
      return {
        ok: false,
        error: "URL remote không đúng định dạng HTTPS hoặc SSH.",
      };
    }

    const scheme = parsed.protocol.toLowerCase();
    const path = parsed.pathname.replace(/^\/+|\/+$/g, "");
    if (!parsed.hostname) {
      return { ok: false, error: "URL remote thiếu tên máy chủ (host)." };
    }
    if (!path) {
      return {
        ok: false,
        error: "URL remote thiếu đường dẫn kho lưu trữ (ví dụ /user/repo.git).",
      };
    }

    if (scheme === "https:") {
      if (parsed.username || parsed.password) {
        return {
          ok: false,
          error:
            "Không cho phép nhúng tên đăng nhập, mật khẩu hoặc token vào URL HTTPS. Hãy dùng Credential Manager hoặc SSH key.",
        };
      }
      if (parsed.search && /(token|password|secret|key=)/i.test(parsed.search)) {
        return {
          ok: false,
          error: "Không cho phép truyền token hoặc mật khẩu trong query string của URL.",
        };
      }
      return { ok: true, value: trimmed };
    }

    if (scheme === "ssh:") {
      if (parsed.password) {
        return {
          ok: false,
          error: "Không cho phép nhúng mật khẩu vào URL SSH. Hãy dùng SSH key.",
        };
      }
      if (parsed.search) {
        return { ok: false, error: "URL SSH không được chứa query string." };
      }
      return { ok: true, value: trimmed };
    }

    return {
      ok: false,
      error: "Chỉ hỗ trợ URL HTTPS (https://...) hoặc SSH (git@host:path, ssh://...).",
    };
  }

  // SCP-like SSH: git@host:owner/repo.git
  const atIdx = trimmed.indexOf("@");
  if (atIdx !== -1) {
    const left = trimmed.slice(0, atIdx);
    if (left.includes(":")) {
      return {
        ok: false,
        error: "Không cho phép nhúng mật khẩu trong URL SSH (dạng user:pass@host:path).",
      };
    }
    const m = SCP_SSH_RE.exec(trimmed);
    if (!m) {
      return {
        ok: false,
        error: "URL SSH phải có dạng git@host:owner/repo.git.",
      };
    }
    const repoPath = m[3].replace(/^\/+|\/+$/g, "");
    if (!repoPath || repoPath.includes("..")) {
      return { ok: false, error: "Đường dẫn kho lưu trữ trong URL SSH không hợp lệ." };
    }
    return { ok: true, value: trimmed };
  }

  return {
    ok: false,
    error: "URL remote không hợp lệ. Chỉ hỗ trợ HTTPS (https://...) hoặc SSH (git@host:path, ssh://...).",
  };
}
