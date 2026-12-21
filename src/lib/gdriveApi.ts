import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";

export interface GoogleAccountInfo {
  email: string;
  name: string | null;
  picture: string | null;
}

export interface GoogleAuthStatus {
  configured: boolean;
  signedIn: boolean;
  needsReauth: boolean;
  account: GoogleAccountInfo | null;
  configHintPath: string;
  lastError: string | null;
}

export interface DriveQuotaInfo {
  limitBytes: number | null;
  usageBytes: number;
  usageInDriveBytes: number;
  northpadBytes: number;
  usagePercent: number | null;
  warningLevel: "none" | "warning" | "critical";
}

export interface SnapshotStats {
  epubBooks: number;
  epubHighlights: number;
  epubNotes: number;
  pdfDocuments: number;
  pdfAnnotations: number;
  calendarCalendars: number;
  calendarEvents: number;
  markdownDocs: number;
  markdownAssets: number;
  totalBlobBytes: number;
}

export interface SnapshotEntry {
  id: string;
  createdAt: number;
  deviceId: string;
  appVersion: string;
  schemaVersion: number;
  driveFileId: string;
  sizeBytes: number;
  blobHashes: string[];
  stats: SnapshotStats;
}

export interface SnapshotManifest {
  formatVersion: number;
  updatedAt: number;
  snapshots: SnapshotEntry[];
}

export interface RemoteOverview {
  quota: DriveQuotaInfo;
  manifest: SnapshotManifest;
  appSchemaVersion: number;
}

export interface BackupReport {
  snapshot: SnapshotEntry;
  blobsUploaded: number;
  blobsSkipped: number;
  bytesUploaded: number;
  orphanSnapshotsDeleted: number;
  orphanBlobsDeleted: number;
  quota: DriveQuotaInfo;
}

export interface RestoreReport {
  snapshotId: string;
  blobsDownloaded: number;
  blobsReusedLocal: number;
  safetyBackupId: string | null;
  stats: SnapshotStats;
}

export interface LocalSafetyBackupInfo {
  id: string;
  createdAt: number;
  schemaVersion: number;
  sizeBytes: number;
  stats: SnapshotStats;
}

export interface GdriveProgressEvent {
  operation: "backup" | "restore";
  phase: string;
  current: number;
  total: number;
  bytesSent: number;
  bytesTotal: number;
  message: string;
}

export const gdriveApi = {
  getStatus: () => invoke<GoogleAuthStatus>("gdrive_get_status"),
  signIn: () => invoke<GoogleAuthStatus>("gdrive_sign_in"),
  cancelSignIn: () => invoke<void>("gdrive_cancel_sign_in"),
  signOut: () => invoke<GoogleAuthStatus>("gdrive_sign_out"),
  refreshRemote: () => invoke<RemoteOverview>("gdrive_refresh_remote"),
  backupNow: () => invoke<BackupReport>("gdrive_backup_now"),
  restoreSnapshot: (snapshotId: string) =>
    invoke<RestoreReport>("gdrive_restore_snapshot", { snapshotId }),
  listSafetyBackups: () => invoke<LocalSafetyBackupInfo[]>("gdrive_list_safety_backups"),
  restoreSafetyBackup: (backupId: string) =>
    invoke<RestoreReport>("gdrive_restore_safety_backup", { backupId }),
  onProgress: (cb: (ev: GdriveProgressEvent) => void): Promise<UnlistenFn> =>
    listen<GdriveProgressEvent>("gdrive:progress", (event) => cb(event.payload)),
};
