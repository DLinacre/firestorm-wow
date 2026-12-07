/**
 * Drive enumeration and installation space planning.
 *
 * Real filesystem information only — sizes come from statfs (or the
 * Windows volume query the main process performs), never assumptions.
 * All arithmetic here is pure so the storage calculator is fully tested.
 */

export interface DriveInfo {
  /** Root path with trailing separator, e.g. "D:\\" or "/". */
  path: string;
  /** Drive letter on Windows ("D"), null elsewhere. */
  letter: string | null;
  /** Volume label when readable. */
  label: string | null;
  fileSystem: string | null;
  totalBytes: number;
  freeBytes: number;
  /** Windows drive type when known. */
  kind: "fixed" | "removable" | "unknown";
  /** True when the drive is a system drive (usually C:). */
  system: boolean;
}

export function usedBytes(drive: DriveInfo): number {
  return Math.max(0, drive.totalBytes - drive.freeBytes);
}

export function usedPercent(drive: DriveInfo): number {
  if (drive.totalBytes <= 0) return 0;
  return Math.min(100, Math.round((usedBytes(drive) / drive.totalBytes) * 100));
}

/* ------------------------------------------------------------------ */
/* Space calculator                                                    */
/* ------------------------------------------------------------------ */

export interface SpaceRequest {
  /** Download archive size (null when unknown — HEAD failed). */
  downloadBytes: number | null;
  /** Extracted client size (null → treated as unknown, flagged). */
  extractedBytes: number | null;
  /** Temp workspace (defaults to the archive size when null). */
  tempBytes?: number | null;
  /** Extra copy when duplicating an existing client to this drive. */
  copyBytes?: number | null;
  /** Free space on the drive that will receive the install. */
  destFreeBytes: number;
  /** Free space on the drive holding the download/temp files (may equal dest). */
  downloadDriveFreeBytes: number;
  /** Free space after the download completes (same drive scenario) — computed. */
}

export interface SpacePlan {
  ok: boolean;
  downloadBytes: number | null;
  extractedBytes: number | null;
  tempBytes: number | null;
  copyBytes: number;
  destFreeBytes: number;
  /** Free space expected after install completes. */
  remainingBytes: number | null;
  /** Bytes still needed on the destination drive (0 when sufficient). */
  shortfallBytes: number;
  /** Download/temp drive shortfall (different-drive scenario). */
  downloadShortfallBytes: number;
  warnings: string[];
}

const GiB = 1024 ** 3;

/**
 * Plan the space for an install. Downloads and extraction may live on
 * different drives: the temp/archive need is charged to the download
 * drive, the extracted client (+ optional copy) to the destination.
 */
export function planSpace(req: SpaceRequest): SpacePlan {
  const tempBytes = req.tempBytes ?? req.downloadBytes;
  const copyBytes = req.copyBytes ?? 0;
  const warnings: string[] = [];

  if (req.extractedBytes === null) {
    warnings.push("Extracted size is unknown — free space will be checked again after download.");
  }
  if (req.downloadBytes === null) {
    warnings.push("Download size is unknown — the server did not report a file size.");
  }

  const destNeed = (req.extractedBytes ?? 0) + copyBytes;
  const destShortfall = Math.max(0, destNeed - req.destFreeBytes);
  const downloadShortfall = Math.max(0, (tempBytes ?? 0) - req.downloadDriveFreeBytes);

  const sameDrive = req.destFreeBytes === req.downloadDriveFreeBytes;
  const remaining = sameDrive
    ? req.destFreeBytes - destNeed - (tempBytes ?? 0)
    : req.destFreeBytes - destNeed;

  if (destShortfall > 0) {
    warnings.push(
      `Destination drive needs ${formatBytes(destShortfall)} more free space than it has.`,
    );
  }
  if (downloadShortfall > 0) {
    warnings.push(`Download/temp drive needs ${formatBytes(downloadShortfall)} more free space.`);
  }

  return {
    ok: destShortfall === 0 && downloadShortfall === 0,
    downloadBytes: req.downloadBytes,
    extractedBytes: req.extractedBytes,
    tempBytes,
    copyBytes,
    destFreeBytes: req.destFreeBytes,
    remainingBytes: remaining >= 0 ? remaining : null,
    shortfallBytes: destShortfall,
    downloadShortfallBytes: downloadShortfall,
    warnings,
  };
}

/** Pick the best destination drive for a requirement (most free space wins). */
export function recommendDrive(drives: DriveInfo[], requiredBytes: number): DriveInfo | null {
  const candidates = drives
    .filter((d) => d.kind !== "unknown" && d.freeBytes >= requiredBytes)
    .sort((a, b) => b.freeBytes - a.freeBytes);
  return candidates[0] ?? null;
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return "unknown";
  if (bytes < 1024) return `${bytes} B`;
  const units = ["KB", "MB", "GB", "TB"];
  let v = bytes / 1024;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i += 1;
  }
  return `${v >= 100 ? Math.round(v) : v.toFixed(1)} ${units[i]}`;
}

export { GiB };
