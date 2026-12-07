/**
 * Client detection: inspects a game folder and reports which expansion /
 * client version it most likely contains, with an explicit confidence level
 * and the evidence used. The wizard always lets the user confirm or correct
 * the guess — detection is an aid, never a silent assumption.
 */
import fs from "node:fs/promises";
import path from "node:path";
import type { DetectedClient } from "../types";

async function exists(p: string): Promise<boolean> {
  try {
    await fs.access(p);
    return true;
  } catch {
    return false;
  }
}

async function readDirSafe(dir: string): Promise<string[]> {
  try {
    return await fs.readdir(dir);
  } catch {
    return [];
  }
}

const EXECUTABLES = ["Wow.exe", "World of Warcraft.exe", "Wow-64.exe"];

async function findExecutable(installDir: string): Promise<string | null> {
  for (const name of EXECUTABLES) {
    if (await exists(path.join(installDir, name))) return name;
  }
  // Any .exe at the root as a last resort (server-specific launchers).
  const root = await readDirSafe(installDir);
  const exes = root.filter((f) => f.toLowerCase().endsWith(".exe"));
  return exes[0] ?? null;
}

/** Try to read a build number from a CASC `.build.info` file. */
async function readBuildInfo(installDir: string): Promise<string | null> {
  const file = path.join(installDir, ".build.info");
  if (!(await exists(file))) return null;
  try {
    const stat = await fs.stat(file);
    if (stat.size > 1_000_000) return null;
    const content = await fs.readFile(file, "utf8");
    const m = content.match(/\b(\d{1,2})\.(\d{1,2})\.(\d{1,2})\.(\d{3,6})\b/);
    return m ? `${m[1]}.${m[2]}.${m[3]}` : null;
  } catch {
    return null;
  }
}

const CLIENT_BY_BUILD: Record<string, { client: string; expansion: string }> = {
  "7.3.5": { client: "7.3.5", expansion: "Legion" },
  "8.3.7": { client: "8.3.7", expansion: "BfA" },
  "9.2.7": { client: "9.2.7", expansion: "Shadowlands" },
  "10.2.7": { client: "10.2.7", expansion: "Dragonflight" },
  "11.0.7": { client: "11.0.7", expansion: "The War Within" },
  "12.0.7": { client: "12.0.7", expansion: "Midnight" },
};

export async function detectClient(installDir: string): Promise<DetectedClient> {
  const evidence: string[] = [];
  const problems: string[] = [];

  if (!(await exists(installDir))) {
    return {
      expansion: null,
      client: null,
      confidence: "low",
      evidence: [],
      problems: ["The selected folder does not exist."],
    };
  }

  const exe = await findExecutable(installDir);
  if (!exe) problems.push("No game executable (Wow.exe) found in the folder root.");
  else evidence.push(`Game executable found: ${exe}`);

  const dataDir = path.join(installDir, "Data");
  const hasData = await exists(dataDir);
  if (!hasData)
    problems.push("No Data folder found — this does not look like a World of Warcraft client.");
  else evidence.push("Data folder found");

  if (problems.length > 0) {
    return { expansion: null, client: null, confidence: "low", evidence, problems };
  }

  // 1) CASC-based clients (Legion and later) carry .build.info.
  const build = await readBuildInfo(installDir);
  if (build && CLIENT_BY_BUILD[build]) {
    const hit = CLIENT_BY_BUILD[build]!;
    evidence.push(`.build.info reports build ${build}`);
    return {
      expansion: hit.expansion,
      client: hit.client,
      confidence: "high",
      evidence,
      problems: [],
    };
  }
  if (build) evidence.push(`.build.info reports build ${build} (not in the known list)`);
  else {
    const dataEntriesEarly = await readDirSafe(dataDir);
    if (dataEntriesEarly.includes("data") || dataEntriesEarly.includes("index")) {
      evidence.push("CASC-style Data folder detected (no readable build number)");
    }
  }

  // 2) MPQ-based clients (Vanilla … MoP).
  const dataEntries = await readDirSafe(dataDir);
  const mpq = dataEntries.filter((f) => f.toLowerCase().endsWith(".mpq"));
  if (mpq.length > 0) {
    evidence.push(`MPQ data files present (${mpq.length} files)`);
    const lower = new Set(mpq.map((f) => f.toLowerCase()));
    if (!lower.has("expansion.mpq") && lower.has("common.mpq")) {
      return {
        expansion: "Vanilla",
        client: "1.12.1",
        confidence: "medium",
        evidence,
        problems: [],
      };
    }
    if (lower.has("expansion.mpq") && !lower.has("lichking.mpq")) {
      return { expansion: "TBC", client: "2.4.3", confidence: "medium", evidence, problems: [] };
    }
    if (lower.has("lichking.mpq")) {
      // WotLK is by far the most common private-server MPQ client; Cata and
      // MoP clients look similar, so the user must confirm this guess.
      return {
        expansion: "WotLK",
        client: "3.3.5a",
        confidence: "medium",
        evidence: [
          ...evidence,
          "lichking.MPQ present (Cata/MoP clients also include it — please confirm)",
        ],
        problems: [],
      };
    }
    return {
      expansion: null,
      client: null,
      confidence: "low",
      evidence,
      problems: [],
    };
  }

  // 3) Modern custom clients without .build.info.
  const wowExe = path.join(installDir, exe!);
  try {
    const stat = await fs.stat(wowExe);
    evidence.push(`Executable size ${stat.size} bytes`);
  } catch {
    /* ignore */
  }

  return {
    expansion: null,
    client: null,
    confidence: "low",
    evidence,
    problems:
      problems.length > 0 ? problems : ["Could not determine the client version automatically."],
  };
}

function normaliseClient(v: string): string {
  return v.toLowerCase().replace(/\s+/g, "").replace(/\+$/, "");
}

export type MatchResult = "exact" | "unknown" | "mismatch";

/**
 * Compare a detected client against the server's requirement.
 * `unknown` means we could not detect enough to judge — the user confirms.
 */
export function matchClient(detected: DetectedClient, requiredClient: string): MatchResult {
  if (!detected.client || detected.confidence === "low") return "unknown";
  if (detected.confidence === "medium" && detected.client === "3.3.5a") {
    // MPQ lichking heuristic — only treat as exact when the server needs it.
    if (normaliseClient(requiredClient) === normaliseClient("3.3.5a")) return "exact";
    return "unknown";
  }
  return normaliseClient(detected.client) === normaliseClient(requiredClient)
    ? "exact"
    : "mismatch";
}

/** Human-readable explanation for a match result. */
export function matchExplanation(
  result: MatchResult,
  detected: string | null,
  required: string,
): string {
  switch (result) {
    case "exact":
      return `Detected client ${detected} matches the server's required ${required}.`;
    case "mismatch":
      return `This folder looks like a ${detected ?? "different"} client, but the server requires ${required}. Choose the correct folder or install the right client first.`;
    case "unknown":
    default:
      return `Could not confirm the client version automatically. This server requires ${required} — please confirm the selected folder is a ${required} client.`;
  }
}
