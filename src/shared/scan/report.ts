/**
 * Detection report: turns a fingerprint + structure check into one of the
 * explicit statuses the product promises:
 *
 *   EXACT MATCH · LIKELY MATCH · POSSIBLE MATCH · INCOMPATIBLE ·
 *   UNKNOWN VERSION · INCOMPLETE INSTALLATION
 *
 * A questionable installation is never registered automatically — the user
 * inspects the report and confirms.
 */
import { detectClient, matchClient, type MatchResult } from "../gameconfig/detect";
import type { DetectedClient, Server } from "../types";
import { fingerprintClient, type ClientFingerprint } from "./fingerprint";

export type DetectionStatus =
  | "exact-match"
  | "likely-match"
  | "possible-match"
  | "incompatible"
  | "unknown-version"
  | "incomplete-installation";

export interface CompatibleServer {
  serverId: string;
  serverName: string;
  /** How many of the server's realms this client can serve. */
  realms: number;
}

export interface DetectionReport {
  path: string;
  status: DetectionStatus;
  /** Human label for the status, e.g. "EXACT MATCH". */
  statusLabel: string;
  expansion: string | null;
  client: string | null;
  /** CASC build / exe file version when readable. */
  build: string | null;
  confidence: "high" | "medium" | "low";
  evidence: string[];
  problems: string[];
  fingerprint: ClientFingerprint;
  /** Approximate size of game data (bytes, estimate from Data folder). */
  approxSizeBytes: number | null;
  /** Servers whose required client genuinely matches this installation. */
  compatibleServers: CompatibleServer[];
  /** Best single match against the target client, when one was requested. */
  targetMatch: MatchResult | null;
}

export const STATUS_LABELS: Record<DetectionStatus, string> = {
  "exact-match": "EXACT MATCH",
  "likely-match": "LIKELY MATCH",
  "possible-match": "POSSIBLE MATCH",
  incompatible: "INCOMPATIBLE",
  "unknown-version": "UNKNOWN VERSION",
  "incomplete-installation": "INCOMPLETE INSTALLATION",
};

interface ClassifyInput {
  detected: DetectedClient;
  fingerprint: ClientFingerprint;
  /** Client the user cares about (server requirement), when known. */
  requiredClient?: string;
}

/**
 * Classify structure/fingerprint evidence into the six statuses.
 * Exported for tests — the wizard and scanner both use this exact logic.
 */
export function classifyDetection(input: ClassifyInput): DetectionStatus {
  const { detected, fingerprint, requiredClient } = input;

  // Incomplete: the folder is missing the essentials of a game install.
  const structuralProblems = detected.problems.filter((p) =>
    /does not exist|No game executable|No Data folder/i.test(p),
  );
  if (structuralProblems.length > 0) return "incomplete-installation";
  if (fingerprint.exeName === null || fingerprint.dataLayout === "none")
    return "incomplete-installation";

  // Unknown: we found a WoW-looking folder but cannot pin the version.
  if (!detected.client || detected.confidence === "low") return "unknown-version";

  if (requiredClient) {
    const match = matchClient(detected, requiredClient);
    if (match === "exact") {
      return detected.confidence === "high" ? "exact-match" : "likely-match";
    }
    if (match === "mismatch") return "incompatible";
    // `unknown` — evidence can neither confirm nor rule the target out
    // (e.g. the MPQ 3.3.5a heuristic may also be Cata/MoP): possible.
    return "possible-match";
  }

  if (detected.confidence === "high") return "exact-match";
  if (detected.confidence === "medium") return "likely-match";
  return "possible-match";
}

/** Which catalogue servers can genuinely use this detected client? */
export function compatibleServersFor(
  detected: DetectedClient,
  servers: Server[],
): CompatibleServer[] {
  if (!detected.client || detected.confidence === "low") return [];
  const out: CompatibleServer[] = [];
  for (const server of servers) {
    if (server.status !== "active") continue;
    const realms = server.realms.filter(
      (r) => r.released && matchClient(detected, r.client) === "exact",
    );
    if (realms.length > 0) {
      out.push({ serverId: server.id, serverName: server.name, realms: realms.length });
    }
  }
  return out.sort((a, b) => b.realms - a.realms || a.serverName.localeCompare(b.serverName));
}

export interface BuildReportOptions {
  /** Server requirement to test against, when the user came from a wizard step. */
  requiredClient?: string;
  /** Catalogue used for the compatible-servers list. */
  servers?: Server[];
}

/** Full detection report for one folder. */
export async function buildDetectionReport(
  folder: string,
  opts: BuildReportOptions = {},
): Promise<DetectionReport> {
  const [detected, fingerprint] = await Promise.all([
    detectClient(folder),
    fingerprintClient(folder),
  ]);

  const status = classifyDetection({
    detected,
    fingerprint,
    requiredClient: opts.requiredClient,
  });

  const build = fingerprint.buildInfo ?? fingerprint.exeFileVersion;

  return {
    path: folder,
    status,
    statusLabel: STATUS_LABELS[status],
    expansion: detected.expansion,
    client: detected.client,
    build,
    confidence: detected.confidence,
    evidence: [...detected.evidence, ...fingerprintEvidence(fingerprint)],
    problems: detected.problems,
    fingerprint,
    approxSizeBytes: fingerprint.dataBytes,
    compatibleServers: opts.servers ? compatibleServersFor(detected, opts.servers) : [],
    targetMatch: opts.requiredClient ? matchClient(detected, opts.requiredClient) : null,
  };
}

function fingerprintEvidence(fp: ClientFingerprint): string[] {
  const out: string[] = [];
  if (fp.exeSha256) out.push(`Executable SHA-256 ${fp.exeSha256.slice(0, 16)}…`);
  if (fp.exeFileVersion) out.push(`Executable version resource ${fp.exeFileVersion}`);
  if (fp.buildInfo) out.push(`.build.info ${fp.buildInfo}`);
  out.push(
    fp.dataLayout === "mpq"
      ? "MPQ data layout"
      : fp.dataLayout === "casc"
        ? "CASC data layout"
        : fp.dataLayout === "unknown"
          ? "Data folder present but layout unrecognised"
          : "No data layout detected",
  );
  if (fp.locales.length > 0) out.push(`Locales: ${fp.locales.join(", ")}`);
  return out;
}
