/**
 * Domain types shared between the Electron main process, the renderer and
 * the development API plugin.
 */

export type ServerStatus = "active" | "closed";

export type BlizzlikeClass = "blizzlike" | "mostly-blizzlike" | "custom" | "unknown";

export type RealmType = "PvP" | "PvE" | "RP" | "PvE-RP";

export type InstallSupport = "automated" | "guided" | "launcher" | "manual";

export type RealmStatus = "online" | "offline" | "maintenance" | "unknown";

export type StatBasis = "official-reported" | "independent" | "estimate";

export interface ExpansionInfo {
  /** Short label, e.g. "WotLK". */
  name: string;
  /** Full name, e.g. "Wrath of the Lich King". */
  fullName: string;
  /** Required client version, e.g. "3.3.5a". */
  client: string;
  /** Known build number when documented (e.g. 12340 for 3.3.5a). */
  build?: number;
}

export interface BlizzlikeInfo {
  classification: BlizzlikeClass;
  /** Why this classification was given, based on the server's own documentation. */
  rationale: string;
  /** Documented experience rate(s), free text (e.g. "x1", "x7 (adjustable to x1)"). */
  xpRate: string;
  dropRate?: string;
  startingLevel?: number;
  maxLevel?: number;
  customClasses: boolean;
  customContent?: string;
  /** Documented pay-to-win situation, free text. */
  payToWin?: string;
  /** Progression state, free text (e.g. "Progressive – Ulduar open"). */
  progression?: string;
}

/** How the application points a game client at a server. */
export type ConnectionConfig =
  | { type: "realmlist"; value: string; note?: string }
  /** WTF/Config.wtf `SET realmlist "..."` (MoP and similar). */
  | { type: "config-realmlist"; value: string; note?: string }
  /** WTF/Config.wtf `SET portal "..."` (Legion and later). */
  | { type: "config-portal"; value: string; note?: string }
  /** The server's own launcher manages the connection; no file edits. */
  | { type: "launcher"; note?: string }
  /** Connection details must be taken from the official guide. */
  | { type: "guide"; note?: string };

export interface Realm {
  id: string;
  name: string;
  expansion: string;
  client: string;
  /** null when the server does not document the realm ruleset. */
  type: RealmType | null;
  xpRate: string;
  blizzlike: BlizzlikeClass;
  /** Optional per-realm connection override (falls back to the server's). */
  connection?: ConnectionConfig;
  /** false for announced/beta realms that are not fully released. */
  released: boolean;
  note?: string;
}

export interface ClientDownload {
  label: string;
  url: string;
  /**
   * "direct" = the server operator hosts a file the app may download,
   * "guide" = an instructions page, "launcher" = an official launcher,
   * "torrent" = a torrent/magnet the app cannot handle directly.
   */
  kind: "direct" | "guide" | "launcher" | "torrent";
  sha256?: string;
  sizeBytes?: number;
  /** Only for kind === "direct". */
  format?: "zip";
}

export interface StatsConfig {
  /** Whitelisted adapter id implemented in code (never executable catalogue code). */
  adapter: string;
  sourceUrl: string;
  /** Optional second URL some adapters read (e.g. a homepage network total). */
  totalUrl?: string;
  label: string;
  basis: StatBasis;
  /** Maps realm id -> the label the source uses for that realm. */
  realmMap?: Record<string, string>;
}

export interface Server {
  id: string;
  name: string;
  tagline: string;
  website: string;
  /** Accent colour used for this app's original generated emblem art. */
  accent: string;
  description: string;
  features: string[];
  languages: string[];
  expansions: ExpansionInfo[];
  rules: { pvp: boolean; pve: boolean; rp: boolean };
  blizzlike: BlizzlikeInfo;
  installSupport: InstallSupport;
  clientDownloads: ClientDownload[];
  setupGuideUrl?: string;
  connection: ConnectionConfig;
  executableCandidates: string[];
  stats?: StatsConfig;
  realms: Realm[];
  verifiedOn: string;
  status: ServerStatus;
  /** Present only when status === "closed". */
  closedOn?: string;
  closureNote?: string;
}

/** A server that is known to have shut down. Never presented as operational. */
export interface ClosedServer {
  id: string;
  name: string;
  accent: string;
  description: string;
  closedOn: string;
  closureNote: string;
  /** Independent article documenting the closure (the project's own site is usually gone). */
  closureArticle: string;
  verifiedOn: string;
}

export interface Catalogue {
  schemaVersion: number;
  catalogueVersion: string;
  /** Absolute https URL used to look for catalogue updates. */
  remoteUrl: string;
  servers: Server[];
  closedServers: ClosedServer[];
}

/* ------------------------------------------------------------------ */
/* Live statistics                                                     */
/* ------------------------------------------------------------------ */

export interface StatSource {
  label: string;
  url: string;
  basis: StatBasis;
}

export interface RealmStat {
  realmId: string;
  /** Concurrent players if the source reports one, otherwise null. */
  online: number | null;
  status: RealmStatus;
  note?: string;
}

export interface ServerStats {
  serverId: string;
  /** Epoch ms of the last successful fetch, or null if never fetched. */
  fetchedAt: number | null;
  /** True when the values come from an older cache after a failed refresh. */
  stale: boolean;
  ok: boolean;
  error?: string;
  source: StatSource;
  /** Network-wide total when the source reports one. */
  networkOnline: number | null;
  realms: RealmStat[];
}

/* ------------------------------------------------------------------ */
/* Library (installed games)                                           */
/* ------------------------------------------------------------------ */

export interface ConfigBackup {
  /** Absolute path of the file inside the installation. */
  path: string;
  /** Absolute path of the timestamped backup copy. */
  backupPath: string;
  createdAt: number;
}

export interface InstallEntry {
  id: string;
  serverId: string;
  realmId: string;
  /** Absolute path of the game folder. */
  path: string;
  client: string;
  expansion: string;
  executablePath: string;
  /** "copy" = managed copy in the default library folder, "in-place" = imported where it was. */
  origin: "copy" | "in-place";
  createdAt: number;
  lastPlayedAt: number | null;
  configBackups: ConfigBackup[];
  /** Whether connection config was applied successfully at install time. */
  configured: boolean;
  /** True when this profile reuses a registered shared client folder. */
  sharedClientId?: string;
  /** Marked as a favourite on the dashboard. */
  favourite?: boolean;
}

export interface DiskSpace {
  path: string;
  freeBytes: number;
  totalBytes: number;
}

/** Result of a file/config check for one installation. */
export interface InstallCheckResult {
  messages: string[];
  healthy: boolean;
}

/* ------------------------------------------------------------------ */
/* Wizard / IPC payloads                                               */
/* ------------------------------------------------------------------ */

export interface DetectedClient {
  /** Expansion guess, e.g. "WotLK". */
  expansion: string | null;
  /** Client version guess, e.g. "3.3.5a". */
  client: string | null;
  confidence: "high" | "medium" | "low";
  evidence: string[];
  /** Fatal structural problems (no Wow.exe, no Data folder, ...). */
  problems: string[];
}

export interface DownloadProgress {
  jobId: string;
  url: string;
  receivedBytes: number;
  totalBytes: number | null;
  bytesPerSecond: number;
  /** 0..1, or null when the total size is unknown. */
  fraction: number | null;
  phase: "downloading" | "verifying" | "extracting" | "copying" | "done" | "error" | "cancelled";
  error?: string;
  /** Final local path (present on the `done` phase of a download). */
  filePath?: string;
}

export interface LogLine {
  time: number;
  level: "info" | "warn" | "error";
  message: string;
}

export interface SettingsValues {
  defaultInstallRoot: string | null;
  statsRefreshSeconds: number;
  showClosedServers: boolean;
  catalogueUpdateCheckedAt?: number | null;
  lastOpenedScreen?: string | null;
  /** Optional lightweight startup scan of known game folders. */
  startupScan?: boolean;
  /** Favourite server ids (dashboard quick access). */
  favouriteServerIds?: string[];
  /** Installations hidden from "recently played" suggestions. */
  hiddenInstallIds?: string[];
  /** Notification level: all = everything, errors = problems only, off = none. */
  notifyLevel?: "all" | "errors" | "off";
  /** Retention for unused download archives (days). */
  archiveRetentionDays?: number;
}

export type BridgeErrorCode =
  | "desktop-only"
  | "not-found"
  | "invalid"
  | "exists"
  | "space"
  | "mismatch"
  | "unsupported"
  | "io"
  | "busy";

export interface BridgeResult<T> {
  ok: boolean;
  value?: T;
  code?: BridgeErrorCode;
  error?: string;
  /** Official URL the user should open to continue manually. */
  helpUrl?: string;
}

/* ------------------------------------------------------------------ */
/* RealmDeck v2: discovery, storage, maintenance                       */
/* ------------------------------------------------------------------ */

export type { DriveInfo, SpacePlan } from "./storage/space";
export type { CleanupPlan, CleanupPlanItem, CleanupKind } from "./storage/cleanup";
export type { ClientRecord } from "./clients/rules";
export type { DetectionReport, DetectionStatus, CompatibleServer } from "./scan/report";
export type { ClientFingerprint } from "./scan/fingerprint";
import type { SpacePlan as _SpacePlan } from "./storage/space";
import type { CleanupPlan as _CleanupPlan } from "./storage/cleanup";
import type { ClientRecord as _ClientRecord } from "./clients/rules";
import type { DetectionReport as _DetectionReport } from "./scan/report";

export interface ScanProgressEvent {
  scanId: string;
  phase: "listing" | "walking" | "fingerprinting" | "done" | "cancelled" | "error";
  currentPath: string;
  dirsVisited: number;
  found: _DetectionReport[];
  error?: string;
}

export interface ScanRequest {
  /** Explicit roots (user-selected folders/drives). Empty → quick scan. */
  roots?: string[];
  /** "quick" = known locations only; "deep" = recurse further. */
  mode: "quick" | "deep";
}

export interface MaintenanceIssue {
  installId: string;
  serverName: string;
  severity: "healthy" | "attention" | "repair" | "manual" | "unsupported";
  messages: string[];
  helpUrl?: string;
}

export interface MaintenanceReport {
  generatedAt: number;
  issues: MaintenanceIssue[];
  /** Counts by severity for the summary chips. */
  summary: Record<MaintenanceIssue["severity"], number>;
}

export interface CleanupRequest {
  paths: string[];
}

/** API surface exposed to the renderer (Electron preload or dev fallback). */
export interface HubBridge {
  getCatalogue(): Promise<BridgeResult<Catalogue>>;
  checkCatalogueUpdate(): Promise<BridgeResult<{ updateAvailable: boolean; url?: string }>>;
  refreshStats(serverIds?: string[]): Promise<BridgeResult<Record<string, ServerStats>>>;
  listInstalls(): Promise<BridgeResult<InstallEntry[]>>;
  chooseFolder(title: string): Promise<BridgeResult<string | null>>;
  detectClient(folder: string): Promise<BridgeResult<DetectedClient>>;
  checkDiskSpace(folder: string): Promise<BridgeResult<DiskSpace>>;
  startDownload(
    url: string,
    destDir: string,
    expectedSha256?: string,
  ): Promise<BridgeResult<{ jobId: string }>>;
  cancelDownload(jobId: string): Promise<BridgeResult<null>>;
  /** Content-Length of an allowlisted download URL, when the server reports it. */
  headSize(url: string): Promise<BridgeResult<number | null>>;
  /** Safely extract a downloaded zip into a destination folder. */
  extractZip(
    zipPath: string,
    destDir: string,
  ): Promise<BridgeResult<{ entries: number; bytes: number }>>;
  /** Suggested default library root for new installations. */
  defaultInstallRoot(): Promise<BridgeResult<string>>;
  getAppInfo(): Promise<BridgeResult<{ version: string; platform: string; dataDir: string }>>;
  addInstall(params: {
    serverId: string;
    realmId: string;
    sourcePath: string;
    copy: boolean;
    client: string;
    expansion: string;
    detected?: DetectedClient;
  }): Promise<BridgeResult<{ entry: InstallEntry; messages: string[] }>>;
  removeInstall(id: string, deleteFiles: boolean): Promise<BridgeResult<null>>;
  repairInstall(id: string): Promise<BridgeResult<{ messages: string[] }>>;
  checkInstall(id: string): Promise<BridgeResult<InstallCheckResult>>;
  setRealm(id: string, realmId: string): Promise<BridgeResult<InstallEntry>>;
  launchInstall(id: string): Promise<BridgeResult<null>>;
  openPath(p: string): Promise<BridgeResult<null>>;
  openExternal(url: string): Promise<BridgeResult<null>>;
  getSettings(): Promise<BridgeResult<SettingsValues>>;
  setSettings(patch: Partial<SettingsValues>): Promise<BridgeResult<SettingsValues>>;
  getLogs(): Promise<BridgeResult<LogLine[]>>;
  /* RealmDeck v2 */
  listDrives(): Promise<BridgeResult<import("./storage/space").DriveInfo[]>>;
  startScan(req: ScanRequest): Promise<BridgeResult<{ scanId: string }>>;
  cancelScan(scanId: string): Promise<BridgeResult<null>>;
  onScanProgress(cb: (e: ScanProgressEvent) => void): () => void;
  detectReport(folder: string, requiredClient?: string): Promise<BridgeResult<_DetectionReport>>;
  registerClient(folder: string): Promise<BridgeResult<_ClientRecord>>;
  listClients(): Promise<BridgeResult<_ClientRecord[]>>;
  ignoreClient(id: string, ignored: boolean): Promise<BridgeResult<null>>;
  removeClient(id: string): Promise<BridgeResult<null>>;
  planSpace(req: {
    downloadBytes: number | null;
    extractedBytes: number | null;
    destPath: string;
    copyBytes?: number;
  }): Promise<BridgeResult<_SpacePlan>>;
  maintenanceReport(): Promise<BridgeResult<MaintenanceReport>>;
  /** Lightweight startup check: warnings for missing folders etc. */
  startupHealth(): Promise<BridgeResult<string[]>>;
  cleanupPreview(): Promise<BridgeResult<_CleanupPlan>>;
  runCleanup(paths: string[]): Promise<BridgeResult<{ removed: number; bytes: number }>>;
  onDownloadProgress(cb: (p: DownloadProgress) => void): () => void;
  /** Subscribe to background stats updates pushed by the main process. */
  onStats(cb: (stats: Record<string, ServerStats>) => void): () => void;
}
