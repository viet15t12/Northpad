import { describe, expect, it } from "vitest";
import {
  sanitizeRemoteError,
  sanitizeRemoteUrl,
  validateRemoteName,
  validateRemoteUrl,
} from "./gitRemoteValidation";

describe("gitRemoteValidation", () => {
  it("validates remote names and rejects duplicates or invalid git ref chars", () => {
    expect(validateRemoteName("origin", [])).toEqual({ ok: true, value: "origin" });
    expect(validateRemoteName("upstream-1", ["origin"])).toEqual({
      ok: true,
      value: "upstream-1",
    });

    const dup = validateRemoteName("origin", ["origin"]);
    expect(dup.ok).toBe(false);

    for (const bad of ["", "  ", "-bad", ".bad", "a/b", "bad name", "a..b", "a:b"]) {
      expect(validateRemoteName(bad, []).ok).toBe(false);
    }
  });

  it("accepts clean HTTPS and SSH URLs (both SCP and ssh:// forms)", () => {
    expect(validateRemoteUrl("https://github.com/user/repo.git").ok).toBe(true);
    expect(validateRemoteUrl("git@github.com:user/repo.git").ok).toBe(true);
    expect(validateRemoteUrl("ssh://git@github.com/user/repo.git").ok).toBe(true);
    expect(validateRemoteUrl("ssh://git@gitlab.example.com:2222/group/repo.git").ok).toBe(true);
  });

  it("rejects passwords, tokens, masked URLs, and unsupported protocols", () => {
    for (const bad of [
      "",
      "http://github.com/user/repo.git",
      "https://user:mySecretPw99@github.com/user/repo.git",
      "https://ghp_secret123@github.com/user/repo.git",
      "https://github.com/user/repo.git?token=abc",
      "ssh://git:mySecretPw99@github.com/user/repo.git",
      "git:mySecretPw99@github.com:user/repo.git",
      "https://***@github.com/user/repo.git",
      "file:///tmp/repo",
      "not-a-url",
    ]) {
      const res = validateRemoteUrl(bad);
      expect(res.ok).toBe(false);
      if (!res.ok) {
        expect(res.error).not.toContain("ghp_secret123");
        expect(res.error).not.toContain("mySecretPw99");
      }
    }
  });

  it("sanitizes credentials in display URLs and error messages", () => {
    expect(sanitizeRemoteUrl("https://ghp_secret@github.com/u/r.git")).toBe(
      "https://***@github.com/u/r.git",
    );
    expect(sanitizeRemoteUrl("git@github.com:u/r.git")).toBe("git@github.com:u/r.git");

    const sanitizedErr = sanitizeRemoteError(
      "fatal: unable to access https://user:pw@github.com/u/r.git with ghp_secretToken99",
    );
    expect(sanitizedErr).not.toContain("pw@");
    expect(sanitizedErr).not.toContain("ghp_secretToken99");
    expect(sanitizedErr).toContain("https://***@github.com/u/r.git");
  });
});
