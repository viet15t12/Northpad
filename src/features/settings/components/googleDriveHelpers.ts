import type { DriveQuotaInfo, SnapshotEntry } from "@/lib/gdriveApi";

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  let value = bytes;
  let idx = 0;
  while (value >= 1024 && idx < units.length - 1) {
    value /= 1024;
    idx += 1;
  }
  return idx === 0 ? `${Math.round(value)} B` : `${value.toFixed(1)} ${units[idx]}`;
}

export function formatTimestamp(ms: number): string {
  if (!ms) return "—";
  try {
    return new Date(ms).toLocaleString("vi-VN", {
      hour12: false,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return String(ms);
  }
}

export function isNeedsReauthError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err ?? "");
  return msg.includes("NEEDS_REAUTH:");
}

export function formatGdriveError(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err ?? "");
  return raw
    .replace(/^NEEDS_REAUTH:\s*/i, "")
    .replace(/^QUOTA_EXCEEDED:\s*/i, "")
    .replace(/^DISK_FULL:\s*/i, "")
    .replace(/^INCOMPATIBLE_SCHEMA:\s*/i, "")
    .replace(/^Auth error:\s*/i, "")
    .replace(/^Network error:\s*/i, "")
    .trim();
}

export interface QuotaBanner {
  tone: "warning" | "critical";
  message: string;
}

export function getQuotaBanner(quota: DriveQuotaInfo): QuotaBanner | null {
  if (quota.warningLevel === "critical") {
    const pct = quota.usagePercent !== null ? ` (${quota.usagePercent.toFixed(1)}%)` : "";
    const remaining =
      quota.limitBytes !== null
        ? formatBytes(Math.max(0, quota.limitBytes - quota.usageBytes))
        : "";
    return {
      tone: "critical",
      message: `Google Drive gần hết dung lượng trống${pct}${
        remaining ? `, còn ${remaining}` : ""
      }. Tệp sao lưu trong appDataFolder tính vào dung lượng Drive của bạn — sao lưu mới có thể thất bại nếu không dọn bớt.`,
    };
  }
  if (quota.warningLevel === "warning") {
    const pct = quota.usagePercent !== null ? ` (${quota.usagePercent.toFixed(1)}%)` : "";
    return {
      tone: "warning",
      message: `Google Drive sắp đầy${pct}. Tệp sao lưu trong appDataFolder tính vào dung lượng Drive của bạn — nên dọn bớt trước khi sao lưu tệp nặng.`,
    };
  }
  return null;
}

export function canRestoreSnapshot(
  snapshot: SnapshotEntry,
  appSchemaVersion: number,
): { allowed: boolean; reason?: string } {
  if (snapshot.schemaVersion > appSchemaVersion) {
    return {
      allowed: false,
      reason: `Bản sao lưu yêu cầu schema v${snapshot.schemaVersion} (ứng dụng hiện tại: v${appSchemaVersion}). Vui lòng cập nhật Northpad trước khi khôi phục.`,
    };
  }
  return { allowed: true };
}
