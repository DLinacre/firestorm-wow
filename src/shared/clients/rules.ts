/**
 * Shared Game Library rules: when may one physical client serve several
 * server profiles, and how is the original installation protected?
 *
 * Pure logic — the store and launcher in src/main consume these functions.
 */
import type { ClientFingerprint } from "../scan/fingerprint";
import type { DetectionReport } from "../scan/report";

/** A registered physical client (one real folder of game files). */
export interface ClientRecord {
  /** Stable id: hash of the executable digest + data layout. */
  id: string;
  path: string;
  expansion: string | null;
  client: string | null;
  build: string | null;
  fingerprint: ClientFingerprint;
  /** Approximate game-data size (estimate from the Data folder). */
  approxSizeBytes: number | null;
  verifiedAt: number;
  /** True when this is an untouched original (e.g. a Battle.net install). */
  originalProtected: boolean;
  /** User asked RealmDeck to ignore this discovery. */
  ignored: boolean;
  /** Optional user label. */
  label?: string;
}

/** How a server profile points at its game files. */
export type ProfileLink =
  /** Profile owns a dedicated folder (legacy behaviour). */
  | { kind: "dedicated"; path: string }
  /** Profile reuses a registered shared client. */
  | { kind: "shared"; clientId: string };

export interface StorageSaving {
  /** Bytes a shared link avoids versus a full independent copy. */
  savedBytes: number;
  /** Bytes that must still be spent (a genuinely new client). */
  requiredBytes: number;
}

/**
 * Decide whether two clients are the same physical build and therefore
 * safely shareable: same client version AND same executable digest when
 * both digests are known. Never compares names alone.
 */
export function areInterchangeable(a: ClientRecord, b: ClientRecord): boolean {
  // Unknown versions are never treated as interchangeable — sharing must be
  // proven, not assumed.
  if (!a.client || !b.client) return false;
  if (normalise(a.client) !== normalise(b.client)) return false;
  if (a.id === b.id) return true;
  // Same declared version — executable digests must agree when both known.
  const da = a.fingerprint.exeSha256;
  const db = b.fingerprint.exeSha256;
  if (da && db) return da === db;
  // One digest missing: same version is suggestive but not proof; we allow
  // linking only when data layouts also agree (mpq vs casc differ).
  return a.fingerprint.dataLayout === b.fingerprint.dataLayout;
}

function normalise(v: string): string {
  return v.toLowerCase().replace(/\s+/g, "").replace(/\+$/, "");
}

/** Can this detected installation be registered as a shared client? */
export function canRegisterAsShared(report: DetectionReport): boolean {
  return (
    report.status !== "incomplete-installation" &&
    report.fingerprint.exeName !== null &&
    report.fingerprint.dataLayout !== "none"
  );
}

/**
 * Storage decision helper shown before an install:
 * reuse an existing compatible client, copy it, or download fresh.
 */
export interface ReuseOption {
  kind: "reuse-shared" | "independent-copy" | "download";
  clientId?: string;
  path?: string;
  bytes: number;
  /** Human explanation of what happens and what it costs. */
  explanation: string;
}

export function planReuse(input: {
  existing: ClientRecord[];
  requiredClient: string;
  requiredBytes: number;
  canShare: boolean;
}): ReuseOption[] {
  const options: ReuseOption[] = [];
  const matches = input.existing.filter(
    (c) => c.client !== null && normalise(c.client) === normalise(input.requiredClient),
  );

  for (const client of matches) {
    if (input.canShare) {
      options.push({
        kind: "reuse-shared",
        clientId: client.id,
        path: client.path,
        bytes: 0,
        explanation: `Use the existing ${input.requiredClient} client at ${client.path} — no new game files are written.`,
      });
      options.push({
        kind: "independent-copy",
        clientId: client.id,
        path: client.path,
        bytes: input.requiredBytes,
        explanation: `Copy the existing client to a new folder (${formatBytes(input.requiredBytes)} extra) so this profile owns its files.`,
      });
    } else {
      options.push({
        kind: "independent-copy",
        clientId: client.id,
        path: client.path,
        bytes: input.requiredBytes,
        explanation: `Copy the existing client — this server manages its own files, so they must stay independent.`,
      });
    }
  }

  options.push({
    kind: "download",
    bytes: input.requiredBytes,
    explanation:
      options.length === 0
        ? `No compatible ${input.requiredClient} client was found on this PC — download it from the official source.`
        : `Download a fresh ${input.requiredClient} client (${formatBytes(input.requiredBytes)}).`,
  });
  return options;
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

/** Stable client id from fingerprint content. */
export function clientIdFromFingerprint(fp: ClientFingerprint): string {
  const base = [
    fp.exeSha256 ?? `${fp.exeName ?? "?"}:${fp.exeSizeBytes ?? "?"}`,
    fp.dataLayout,
    fp.buildInfo ?? "",
  ].join("|");
  // Cheap deterministic FNV-1a — id is for bookkeeping, not security.
  let h = 0x811c9dc5;
  for (let i = 0; i < base.length; i++) {
    h ^= base.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return `client-${h.toString(16).padStart(8, "0")}`;
}
