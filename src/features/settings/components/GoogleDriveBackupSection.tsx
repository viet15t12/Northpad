import { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  Cloud,
  CloudUpload,
  HardDrive,
  History,
  LogIn,
  LogOut,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { isTauriRuntime } from "@/lib/api";
import {
  gdriveApi,
  type GdriveProgressEvent,
  type GoogleAuthStatus,
  type LocalSafetyBackupInfo,
  type RemoteOverview,
  type SnapshotEntry,
} from "@/lib/gdriveApi";
import { useAppStore } from "@/store/useAppStore";
import { usePdfStore } from "@/store/usePdfStore";
import { useMarkdownStore } from "@/store/useMarkdownStore";
import { useCalendarStore } from "@/features/calendar/store/useCalendarStore";
import {
  canRestoreSnapshot,
  formatBytes,
  formatGdriveError,
  formatTimestamp,
  getQuotaBanner,
  isNeedsReauthError,
} from "./googleDriveHelpers";

export function GoogleDriveBackupSection() {
  const [status, setStatus] = useState<GoogleAuthStatus | null>(null);
  const [remote, setRemote] = useState<RemoteOverview | null>(null);
  const [safetyBackups, setSafetyBackups] = useState<LocalSafetyBackupInfo[]>([]);

  const [loadingStatus, setLoadingStatus] = useState(false);
  const [signingIn, setSigningIn] = useState(false);
  const [refreshingRemote, setRefreshingRemote] = useState(false);
  const [runningOp, setRunningOp] = useState<"backup" | "restore" | "safety" | null>(null);
  const [progress, setProgress] = useState<GdriveProgressEvent | null>(null);
  const [message, setMessage] = useState<{ tone: "info" | "error"; text: string } | null>(null);

  const [pendingRestore, setPendingRestore] = useState<SnapshotEntry | null>(null);
  const [pendingSafetyRestore, setPendingSafetyRestore] = useState<LocalSafetyBackupInfo | null>(
    null,
  );

  const reloadAllFourModules = useCallback(async () => {
    await Promise.allSettled([
      useAppStore.getState().bootstrap(),
      usePdfStore.getState().refresh(),
      useMarkdownStore.getState().bootstrap(),
      useCalendarStore.getState().bootstrap(),
    ]);
  }, []);

  const refreshSafetyBackups = useCallback(async () => {
    if (!isTauriRuntime()) return;
    try {
      const list = await gdriveApi.listSafetyBackups();
      setSafetyBackups(list);
    } catch {
      // ignore non-fatal safety backup list errors
    }
  }, []);

  const refreshRemote = useCallback(async () => {
    if (!isTauriRuntime()) return;
    setRefreshingRemote(true);
    try {
      const overview = await gdriveApi.refreshRemote();
      setRemote(overview);
    } catch (err) {
      if (isNeedsReauthError(err)) {
        const st = await gdriveApi.getStatus().catch(() => null);
        if (st) setStatus(st);
        setRemote(null);
      }
      setMessage({ tone: "error", text: formatGdriveError(err) });
    } finally {
      setRefreshingRemote(false);
    }
  }, []);

  const loadInitial = useCallback(async () => {
    if (!isTauriRuntime()) return;
    setLoadingStatus(true);
    try {
      const [st, safety] = await Promise.all([
        gdriveApi.getStatus(),
        gdriveApi.listSafetyBackups().catch(() => [] as LocalSafetyBackupInfo[]),
      ]);
      setStatus(st);
      setSafetyBackups(safety);
      if (st.signedIn && !st.needsReauth) {
        await refreshRemote();
      }
    } catch (err) {
      setMessage({ tone: "error", text: formatGdriveError(err) });
    } finally {
      setLoadingStatus(false);
    }
  }, [refreshRemote]);

  useEffect(() => {
    void loadInitial();
  }, [loadInitial]);

  useEffect(() => {
    if (!isTauriRuntime()) return;
    let unlisten: (() => void) | null = null;
    void gdriveApi.onProgress((ev) => setProgress(ev)).then((fn) => {
      unlisten = fn;
    });
    return () => {
      if (unlisten) unlisten();
    };
  }, []);

  const handleSignIn = async () => {
    setSigningIn(true);
    setMessage(null);
    try {
      const st = await gdriveApi.signIn();
      setStatus(st);
      if (st.signedIn) {
        setMessage({
          tone: "info",
          text: `Đã đăng nhập Google (${st.account?.email ?? ""}).`,
        });
        await refreshRemote();
      }
    } catch (err) {
      setMessage({ tone: "error", text: formatGdriveError(err) });
    } finally {
      setSigningIn(false);
    }
  };

  const handleCancelSignIn = async () => {
    await gdriveApi.cancelSignIn().catch(() => {});
    setSigningIn(false);
  };

  const handleSignOut = async () => {
    setMessage(null);
    try {
      const st = await gdriveApi.signOut();
      setStatus(st);
      setRemote(null);
      setMessage({ tone: "info", text: "Đã đăng xuất tài khoản Google và xoá token khỏi Keyring." });
    } catch (err) {
      setMessage({ tone: "error", text: formatGdriveError(err) });
    }
  };

  const handleBackupNow = async () => {
    setRunningOp("backup");
    setProgress(null);
    setMessage(null);
    try {
      const report = await gdriveApi.backupNow();
      setMessage({
        tone: "info",
        text: `Sao lưu thành công! Tải mới ${report.blobsUploaded} tệp (${formatBytes(
          report.bytesUploaded,
        )}), bỏ qua ${report.blobsSkipped} tệp không đổi${
          report.orphanBlobsDeleted > 0 || report.orphanSnapshotsDeleted > 0
            ? `, đã dọn ${report.orphanSnapshotsDeleted} snapshot cũ và ${report.orphanBlobsDeleted} tệp mồ côi`
            : ""
        }.`,
      });
      await refreshRemote();
    } catch (err) {
      if (isNeedsReauthError(err)) {
        const st = await gdriveApi.getStatus().catch(() => null);
        if (st) setStatus(st);
        setRemote(null);
      }
      setMessage({ tone: "error", text: formatGdriveError(err) });
    } finally {
      setRunningOp(null);
      setProgress(null);
    }
  };

  const handleConfirmRestore = async () => {
    if (!pendingRestore) return;
    const target = pendingRestore;
    setPendingRestore(null);
    setRunningOp("restore");
    setProgress(null);
    setMessage(null);
    try {
      const report = await gdriveApi.restoreSnapshot(target.id);
      await reloadAllFourModules();
      await refreshSafetyBackups();
      setMessage({
        tone: "info",
        text: `Đã khôi phục bản sao lưu ${formatTimestamp(
          target.createdAt,
        )} (tải ${report.blobsDownloaded} tệp mới, dùng lại ${report.blobsReusedLocal} tệp sẵn có trên máy). Bản sao lưu an toàn cục bộ đã được tạo tự động.`,
      });
    } catch (err) {
      if (isNeedsReauthError(err)) {
        const st = await gdriveApi.getStatus().catch(() => null);
        if (st) setStatus(st);
        setRemote(null);
      }
      setMessage({ tone: "error", text: formatGdriveError(err) });
    } finally {
      setRunningOp(null);
      setProgress(null);
    }
  };

  const handleConfirmSafetyRestore = async () => {
    if (!pendingSafetyRestore) return;
    const target = pendingSafetyRestore;
    setPendingSafetyRestore(null);
    setRunningOp("safety");
    setMessage(null);
    try {
      await gdriveApi.restoreSafetyBackup(target.id);
      await reloadAllFourModules();
      setMessage({
        tone: "info",
        text: `Đã quay lại bản sao lưu cục bộ an toàn lúc ${formatTimestamp(target.createdAt)}.`,
      });
    } catch (err) {
      setMessage({ tone: "error", text: formatGdriveError(err) });
    } finally {
      setRunningOp(null);
    }
  };

  if (!isTauriRuntime()) {
    return (
      <section className="space-y-2 rounded-xl border bg-card p-5">
        <div className="flex items-center gap-2 text-sm font-medium">
          <Cloud className="h-4 w-4 text-sky-500" />
          <span>Sao lưu Google Drive (appDataFolder)</span>
        </div>
        <p className="text-xs text-muted-foreground">
          Tính năng đăng nhập Google và sao lưu Google Drive chỉ hoạt động trong ứng dụng desktop
          Tauri.
        </p>
      </section>
    );
  }

  const quotaBanner = remote ? getQuotaBanner(remote.quota) : null;
  const busy = runningOp !== null;

  return (
    <section className="space-y-4 rounded-xl border bg-card p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-sm font-medium">
          <Cloud className="h-4 w-4 text-sky-500" />
          <span>Sao lưu Google Drive</span>
          <span className="rounded bg-sky-500/10 px-2 py-0.5 text-[11px] font-medium text-sky-600 dark:text-sky-400">
            appDataFolder
          </span>
        </div>
        {status?.signedIn && !status.needsReauth && (
          <Button
            variant="ghost"
            size="sm"
            disabled={refreshingRemote || busy}
            onClick={() => void refreshRemote()}
          >
            <RefreshCw className={`h-3.5 w-3.5 ${refreshingRemote ? "animate-spin" : ""}`} />
            <span>Làm mới</span>
          </Button>
        )}
      </div>

      <p className="text-xs leading-relaxed text-muted-foreground">
        Sao lưu một chiều (snapshot) cho 4 phân hệ: <strong>EPUB, PDF, Lịch, Markdown</strong> (bao
        gồm tệp <code>.epub</code>, <code>.pdf</code>, ảnh Markdown; bỏ qua Checklist và các Git
        repo gắn ngoài). Tệp nặng chỉ tải lên khi mới hoặc thay đổi theo mã băm SHA-256; giữ tối đa
        3 bản gần nhất.
      </p>

      {/* Missing OAuth config state */}
      {status && !status.configured && (
        <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-xs leading-relaxed text-amber-900 dark:text-amber-200">
          <div className="font-medium">Chưa tìm thấy tệp cấu hình Google OAuth</div>
          <p className="mt-1">
            Đặt tệp <code className="font-mono">google-oauth.json</code> (tải từ Google Cloud
            Console — loại Desktop App) vào:
          </p>
          <code className="mt-1 block break-all rounded bg-background/60 px-2 py-1 font-mono text-[11px]">
            {status.configHintPath}
          </code>
        </div>
      )}

      {/* Needs re-auth banner (invalid_grant) */}
      {status?.needsReauth && (
        <div className="flex flex-col gap-3 rounded-lg border border-destructive/40 bg-destructive/10 p-3.5 text-xs">
          <div className="flex items-start gap-2 text-destructive">
            <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
            <div className="space-y-1">
              <div className="font-semibold">Phiên đăng nhập Google đã hết hạn — Cần đăng nhập lại</div>
              <p className="text-foreground/80">
                Refresh token đã bị thu hồi hoặc hết hạn (ví dụ ứng dụng Google Cloud đang ở chế độ
                Testing 7 ngày)
                {status.account?.email ? ` cho tài khoản ${status.account.email}` : ""}. Vui lòng
                đăng nhập lại để tiếp tục sao lưu hoặc khôi phục.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" disabled={signingIn} onClick={() => void handleSignIn()}>
              <LogIn className="h-4 w-4" />
              <span>{signingIn ? "Đang chờ trình duyệt..." : "Đăng nhập lại"}</span>
            </Button>
            <Button variant="outline" size="sm" disabled={signingIn} onClick={() => void handleSignOut()}>
              <LogOut className="h-4 w-4" />
              <span>Đăng xuất</span>
            </Button>
          </div>
        </div>
      )}

      {/* Signed-out state */}
      {status?.configured && !status.signedIn && !status.needsReauth && (
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" disabled={signingIn || loadingStatus} onClick={() => void handleSignIn()}>
            <LogIn className="h-4 w-4" />
            <span>{signingIn ? "Đang chờ xác nhận trên trình duyệt..." : "Đăng nhập bằng Google"}</span>
          </Button>
          {signingIn && (
            <Button variant="outline" size="sm" onClick={() => void handleCancelSignIn()}>
              <X className="h-4 w-4" />
              <span>Huỷ</span>
            </Button>
          )}
        </div>
      )}

      {/* Signed-in content */}
      {status?.signedIn && !status.needsReauth && (
        <div className="space-y-4">
          {/* Account row */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-muted/30 px-3.5 py-2.5">
            <div className="flex min-w-0 items-center gap-3">
              {status.account?.picture ? (
                <img
                  src={status.account.picture}
                  alt={status.account.name ?? status.account.email}
                  className="h-8 w-8 rounded-full border object-cover"
                  referrerPolicy="no-referrer"
                />
              ) : (
                <div className="flex h-8 w-8 items-center justify-center rounded-full bg-sky-500/20 text-xs font-semibold text-sky-600">
                  {(status.account?.email ?? "G").slice(0, 1).toUpperCase()}
                </div>
              )}
              <div className="min-w-0">
                <div className="truncate text-xs font-medium">
                  {status.account?.name || status.account?.email || "Tài khoản Google"}
                </div>
                {status.account?.email && (
                  <div className="truncate text-[11px] text-muted-foreground">
                    {status.account.email}
                  </div>
                )}
              </div>
            </div>
            <Button variant="outline" size="sm" disabled={busy} onClick={() => void handleSignOut()}>
              <LogOut className="h-3.5 w-3.5" />
              <span>Đăng xuất</span>
            </Button>
          </div>

          {/* Storage quota display */}
          {remote && (
            <div className="space-y-2 rounded-lg border bg-background/60 p-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="flex items-center gap-1.5 font-medium">
                  <HardDrive className="h-3.5 w-3.5 text-muted-foreground" />
                  Dung lượng Google Drive
                </span>
                <span className="text-muted-foreground">
                  {formatBytes(remote.quota.usageBytes)}
                  {remote.quota.limitBytes !== null
                    ? ` / ${formatBytes(remote.quota.limitBytes)} (${
                        remote.quota.usagePercent?.toFixed(1) ?? "0"
                      }%)`
                    : " (Không giới hạn)"}
                </span>
              </div>
              {remote.quota.usagePercent !== null && (
                <div className="h-2 w-full overflow-hidden rounded-full bg-muted">
                  <div
                    className={`h-full transition-all ${
                      remote.quota.warningLevel === "critical"
                        ? "bg-destructive"
                        : remote.quota.warningLevel === "warning"
                          ? "bg-amber-500"
                          : "bg-sky-500"
                    }`}
                    style={{ width: `${Math.min(100, remote.quota.usagePercent)}%` }}
                  />
                </div>
              )}
              <div className="text-[11px] text-muted-foreground">
                Northpad đang dùng trong <code className="font-mono">appDataFolder</code>:{" "}
                <strong className="text-foreground">
                  {formatBytes(remote.quota.northpadBytes)}
                </strong>
              </div>
              {quotaBanner && (
                <div
                  className={`flex items-start gap-2 rounded-md border px-3 py-2 text-xs ${
                    quotaBanner.tone === "critical"
                      ? "border-destructive/40 bg-destructive/10 text-destructive"
                      : "border-amber-500/40 bg-amber-500/10 text-amber-800 dark:text-amber-200"
                  }`}
                >
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  <span>{quotaBanner.message}</span>
                </div>
              )}
            </div>
          )}

          {/* Primary Backup Action + Live Progress */}
          <div className="space-y-2.5">
            <Button size="sm" disabled={busy} onClick={() => void handleBackupNow()}>
              <CloudUpload className="h-4 w-4" />
              <span>{runningOp === "backup" ? "Đang sao lưu lên Drive..." : "Sao lưu ngay"}</span>
            </Button>

            {progress && (
              <div className="space-y-1.5 rounded-lg border bg-muted/40 p-3 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-medium">{progress.message}</span>
                  {progress.bytesTotal > 0 && (
                    <span className="text-[11px] text-muted-foreground">
                      {formatBytes(progress.bytesSent)} / {formatBytes(progress.bytesTotal)}
                    </span>
                  )}
                </div>
                {progress.bytesTotal > 0 && (
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
                    <div
                      className="h-full bg-sky-500 transition-all"
                      style={{
                        width: `${Math.min(
                          100,
                          Math.round((progress.bytesSent / progress.bytesTotal) * 100),
                        )}%`,
                      }}
                    />
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Cloud snapshots list (up to 3) */}
          <div className="space-y-2">
            <div className="flex items-center gap-1.5 text-xs font-medium">
              <History className="h-3.5 w-3.5 text-muted-foreground" />
              <span>Bản sao lưu trên Google Drive (giữ tối đa 3 bản gần nhất)</span>
            </div>

            {!remote || remote.manifest.snapshots.length === 0 ? (
              <div className="rounded-lg border border-dashed px-3.5 py-4 text-center text-xs text-muted-foreground">
                Chưa có bản sao lưu nào trên Google Drive. Bấm <strong>Sao lưu ngay</strong> để tạo
                bản đầu tiên.
              </div>
            ) : (
              <div className="space-y-2">
                {remote.manifest.snapshots.map((snap, idx) => {
                  const compat = canRestoreSnapshot(snap, remote.appSchemaVersion);
                  return (
                    <div
                      key={snap.id}
                      className="flex flex-col justify-between gap-3 rounded-lg border bg-background/60 p-3 sm:flex-row sm:items-center"
                    >
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2 text-xs font-medium">
                          <span>{formatTimestamp(snap.createdAt)}</span>
                          {idx === 0 && (
                            <span className="rounded bg-sky-500/15 px-1.5 py-0.5 text-[10px] text-sky-600 dark:text-sky-400">
                              Mới nhất
                            </span>
                          )}
                          <span className="rounded bg-muted px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
                            schema v{snap.schemaVersion} · v{snap.appVersion}
                          </span>
                        </div>
                        <div className="text-[11px] text-muted-foreground">
                          {snap.stats.epubBooks} EPUB · {snap.stats.pdfDocuments} PDF ·{" "}
                          {snap.stats.calendarEvents} sự kiện Lịch · {snap.stats.markdownDocs}{" "}
                          Markdown ({snap.stats.markdownAssets} ảnh) · Tệp nặng{" "}
                          {formatBytes(snap.stats.totalBlobBytes)}
                        </div>
                        {!compat.allowed && (
                          <div className="text-[11px] text-destructive">{compat.reason}</div>
                        )}
                      </div>
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={busy || !compat.allowed}
                        onClick={() => setPendingRestore(snap)}
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                        <span>Khôi phục</span>
                      </Button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Local pre-restore safety backups */}
      {safetyBackups.length > 0 && (
        <div className="space-y-2 border-t pt-4">
          <div className="text-xs font-medium">
            Bản sao lưu an toàn cục bộ (tự tạo trước mỗi lần khôi phục)
          </div>
          <div className="space-y-1.5">
            {safetyBackups.map((sb) => (
              <div
                key={sb.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-muted/20 px-3 py-2 text-xs"
              >
                <div>
                  <span className="font-medium">{formatTimestamp(sb.createdAt)}</span>
                  <span className="ml-2 text-[11px] text-muted-foreground">
                    ({sb.stats.epubBooks} EPUB, {sb.stats.pdfDocuments} PDF,{" "}
                    {sb.stats.calendarEvents} Lịch, {sb.stats.markdownDocs} Markdown)
                  </span>
                </div>
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={busy}
                  onClick={() => setPendingSafetyRestore(sb)}
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>Quay lại bản này</span>
                </Button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Status / Error message */}
      {(message || status?.lastError) && (
        <div
          className={`rounded-md border px-3 py-2 text-xs leading-relaxed ${
            message?.tone === "error" || (!message && status?.lastError)
              ? "border-destructive/40 bg-destructive/10 text-destructive"
              : "bg-muted/50 text-foreground"
          }`}
        >
          {message ? message.text : status?.lastError}
        </div>
      )}

      {/* Restore Confirmation Modal */}
      {pendingRestore && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
        >
          <div className="w-full max-w-md space-y-4 rounded-xl border bg-card p-5 shadow-xl">
            <div className="flex items-start gap-2.5">
              <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-500" />
              <div className="space-y-1">
                <h3 className="text-sm font-semibold">Xác nhận ghi đè dữ liệu máy?</h3>
                <p className="text-xs leading-relaxed text-muted-foreground">
                  Khôi phục bản sao lưu lúc{" "}
                  <strong className="text-foreground">
                    {formatTimestamp(pendingRestore.createdAt)}
                  </strong>{" "}
                  sẽ <strong>ghi đè toàn bộ dữ liệu hiện tại</strong> của 4 phân hệ:{" "}
                  <strong>EPUB, PDF, Lịch và Markdown</strong>.
                </p>
              </div>
            </div>
            <ul className="list-disc space-y-1 pl-5 text-xs text-muted-foreground">
              <li>
                Dữ liệu <strong>Checklist</strong> và các <strong>Git repo gắn ngoài</strong> được
                giữ nguyên.
              </li>
              <li>
                Ứng dụng sẽ <strong>tự động tạo một bản sao lưu cục bộ an toàn</strong> trước khi
                ghi đè để bạn có thể quay lại nếu cần.
              </li>
              <li>
                Nếu quá trình tải về gặp lỗi mạng hoặc sai mã băm SHA-256, dữ liệu máy sẽ không bị
                thay đổi.
              </li>
            </ul>
            <div className="flex justify-end gap-2 pt-1">
              <Button variant="outline" size="sm" onClick={() => setPendingRestore(null)}>
                Huỷ
              </Button>
              <Button variant="destructive" size="sm" onClick={() => void handleConfirmRestore()}>
                Xác nhận khôi phục
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Local Safety Backup Rollback Confirmation Modal */}
      {pendingSafetyRestore && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
        >
          <div className="w-full max-w-md space-y-4 rounded-xl border bg-card p-5 shadow-xl">
            <div className="flex items-start gap-2.5">
              <RotateCcw className="mt-0.5 h-5 w-5 shrink-0 text-sky-500" />
              <div className="space-y-1">
                <h3 className="text-sm font-semibold">Quay lại bản sao lưu an toàn cục bộ?</h3>
                <p className="text-xs leading-relaxed text-muted-foreground">
                  Dữ liệu 4 phân hệ (EPUB, PDF, Lịch, Markdown) sẽ được đưa về trạng thái lúc{" "}
                  <strong className="text-foreground">
                    {formatTimestamp(pendingSafetyRestore.createdAt)}
                  </strong>
                  . Checklist và các Git repo gắn ngoài vẫn được giữ nguyên.
                </p>
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-1">
              <Button variant="outline" size="sm" onClick={() => setPendingSafetyRestore(null)}>
                Huỷ
              </Button>
              <Button size="sm" onClick={() => void handleConfirmSafetyRestore()}>
                Xác nhận quay lại
              </Button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
