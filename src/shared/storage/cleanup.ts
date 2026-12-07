/**
 * Download cache inventory and cleanup previews.
 *
 * Cleanup is preview-first: the user always sees exactly which files would
 * be deleted before anything is removed, and protected locations (game
 * installs, originals, documents, the shared client library) can never
 * appear in a cleanup plan.
 */

export type CleanupKind =
  | "failed-partial" // *.part from interrupted downloads
  | "abandoned-temp" // temp extraction folders with no job
  | "duplicate-archive" // same SHA-256 already cached elsewhere
  | "expired-log"
  | "unused-archive"; // no install references it and retention expired

export interface CleanupCandidate {
  path: string;
  bytes: number;
  kind: CleanupKind;
  /** Why this file is considered safe to remove. */
  reason: string;
  /** When the file was last written/used (epoch ms). */
  lastUsedAt: number;
}

export interface CleanupPlanItem extends CleanupCandidate {
  selected: boolean;
}

export interface CleanupPlan {
  items: CleanupPlanItem[];
  totalBytes: number;
  selectedBytes: number;
}

export interface CleanupPolicy {
  /** Partial downloads older than this are candidates (default 24 h). */
  partialMaxAgeMs?: number;
  /** Temp extraction folders older than this are candidates (default 24 h). */
  tempMaxAgeMs?: number;
  /** Unused archives older than this are candidates (default 7 days). */
  archiveMaxAgeMs?: number;
  /** Logs older than this are candidates (default 14 days). */
  logMaxAgeMs?: number;
  /** Archives referenced by an install are never candidates. */
  referencedPaths?: Set<string>;
  /** Paths that must never be deleted regardless of kind. */
  protectedPaths?: string[];
}

const DAY = 24 * 3600_000;

function isProtected(candidatePath: string, protectedPaths: string[]): boolean {
  const p = candidatePath.replace(/[\\/]+$/, "").toLowerCase();
  return protectedPaths.some((prot) => {
    const q = prot.replace(/[\\/]+$/, "").toLowerCase();
    return p === q || p.startsWith(q + "\\") || p.startsWith(q + "/");
  });
}

/**
 * Build the preview plan. Nothing is deleted here — this function only
 * classifies and selects. Defaults select everything eligible.
 */
export function buildCleanupPlan(
  candidates: CleanupCandidate[],
  policy: CleanupPolicy = {},
  now: number = Date.now(),
): CleanupPlan {
  const partialMax = policy.partialMaxAgeMs ?? DAY;
  const tempMax = policy.tempMaxAgeMs ?? DAY;
  const archiveMax = policy.archiveMaxAgeMs ?? 7 * DAY;
  const logMax = policy.logMaxAgeMs ?? 14 * DAY;
  const referenced = policy.referencedPaths ?? new Set<string>();
  const protectedPaths = policy.protectedPaths ?? [];

  const items: CleanupPlanItem[] = [];
  for (const c of candidates) {
    if (isProtected(c.path, protectedPaths)) continue;
    if (referenced.has(c.path)) continue;

    const age = now - c.lastUsedAt;
    let eligible = false;
    switch (c.kind) {
      case "failed-partial":
        eligible = age >= partialMax;
        break;
      case "abandoned-temp":
        eligible = age >= tempMax;
        break;
      case "duplicate-archive":
        eligible = true; // byte-identical copy elsewhere in the cache
        break;
      case "unused-archive":
        eligible = age >= archiveMax;
        break;
      case "expired-log":
        eligible = age >= logMax;
        break;
    }
    if (!eligible) continue;
    items.push({ ...c, selected: true });
  }

  items.sort((a, b) => b.bytes - a.bytes);
  const totalBytes = items.reduce((s, i) => s + i.bytes, 0);
  const selectedBytes = items.filter((i) => i.selected).reduce((s, i) => s + i.bytes, 0);
  return { items, totalBytes, selectedBytes };
}

/** Human summary, e.g. "Potential space recovery: 12.7 GB". */
export function recoverySummary(plan: CleanupPlan): string {
  const units = ["B", "KB", "MB", "GB", "TB"];
  let v = plan.selectedBytes;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i += 1;
  }
  const shown = v >= 100 ? Math.round(v) : v.toFixed(1);
  return `Potential space recovery: ${shown} ${units[i]}`;
}
