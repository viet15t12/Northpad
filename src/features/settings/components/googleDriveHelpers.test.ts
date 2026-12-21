import { describe, expect, it } from "vitest";
import {
  canRestoreSnapshot,
  formatBytes,
  formatGdriveError,
  getQuotaBanner,
  isNeedsReauthError,
} from "./googleDriveHelpers";
import type { DriveQuotaInfo, SnapshotEntry } from "@/lib/gdriveApi";

function makeSnapshot(schemaVersion: number): SnapshotEntry {
  return {
    id: "20261221-130000-abc123",
    createdAt: 1766300000000,
    deviceId: "dev-1",
    appVersion: "1.5.1",
    schemaVersion,
    driveFileId: "f1",
    sizeBytes: 120_000,
    blobHashes: ["h1"],
    stats: {
      epubBooks: 2,
      epubHighlights: 5,
      epubNotes: 3,
      pdfDocuments: 1,
      pdfAnnotations: 4,
      calendarCalendars: 2,
      calendarEvents: 10,
      markdownDocs: 3,
      markdownAssets: 2,
      totalBlobBytes: 5_000_000,
    },
  };
}

describe("googleDriveHelpers", () => {
  it("detects NEEDS_REAUTH errors cleanly", () => {
    expect(isNeedsReauthError("NEEDS_REAUTH: invalid_grant")).toBe(true);
    expect(isNeedsReauthError(new Error("NEEDS_REAUTH: expired"))).toBe(true);
    expect(isNeedsReauthError("Network error: timeout")).toBe(false);
  });

  it("strips internal prefixes when formatting errors for UI", () => {
    expect(formatGdriveError("QUOTA_EXCEEDED: Không đủ dung lượng")).toBe("Không đủ dung lượng");
    expect(formatGdriveError("DISK_FULL: Ổ đĩa đầy")).toBe("Ổ đĩa đầy");
    expect(formatGdriveError("INCOMPATIBLE_SCHEMA: Schema mới hơn")).toBe("Schema mới hơn");
  });

  it("computes Drive quota warning & critical banners accurately", () => {
    const ok: DriveQuotaInfo = {
      limitBytes: 15_000_000_000,
      usageBytes: 5_000_000_000,
      usageInDriveBytes: 4_000_000_000,
      northpadBytes: 50_000_000,
      usagePercent: 33.3,
      warningLevel: "none",
    };
    expect(getQuotaBanner(ok)).toBeNull();

    const warn: DriveQuotaInfo = { ...ok, usageBytes: 13_000_000_000, usagePercent: 86.7, warningLevel: "warning" };
    expect(getQuotaBanner(warn)?.tone).toBe("warning");

    const crit: DriveQuotaInfo = { ...ok, usageBytes: 14_500_000_000, usagePercent: 96.7, warningLevel: "critical" };
    expect(getQuotaBanner(crit)?.tone).toBe("critical");
  });

  it("blocks restore when snapshot schemaVersion is newer than current app schema", () => {
    const ok = canRestoreSnapshot(makeSnapshot(5), 5);
    expect(ok.allowed).toBe(true);

    const newer = canRestoreSnapshot(makeSnapshot(6), 5);
    expect(newer.allowed).toBe(false);
    expect(newer.reason).toContain("v6");
    expect(newer.reason).toContain("v5");
  });

  it("formats byte sizes readably", () => {
    expect(formatBytes(512)).toBe("512 B");
    expect(formatBytes(1024 * 1024 * 12.5)).toBe("12.5 MB");
    expect(formatBytes(1024 * 1024 * 1024 * 15)).toBe("15.0 GB");
  });
});
