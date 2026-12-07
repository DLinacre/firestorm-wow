/**
 * Known game locations and the rules for choosing scan targets.
 * Pure module — the actual probing happens in the main-process scanner.
 */

export type ScanLocationSource = "known" | "drive" | "user" | "previous";

export interface ScanLocation {
  path: string;
  label: string;
  source: ScanLocationSource;
}

export interface ScanEnv {
  platform: NodeJS.Platform | string;
  /** Drives currently attached, e.g. ["C:\\", "D:\\"] (Windows) or ["/"] elsewhere. */
  drives: string[];
  env: Record<string, string | undefined>;
  /** Previously scanned / imported folders (library entries, client records). */
  previous?: string[];
}

/**
 * Quick-scan locations: well-known install folders only. Never scans every
 * system folder — deep scanning is always an explicit user action.
 */
export function quickScanLocations(env: ScanEnv): ScanLocation[] {
  const out: ScanLocation[] = [];
  const seen = new Set<string>();
  const add = (path: string, label: string, source: ScanLocationSource) => {
    const key = normalise(path);
    if (!path || seen.has(key)) return;
    seen.add(key);
    out.push({ path, label, source });
  };

  if (env.platform === "win32") {
    const programFiles = [
      env.env["ProgramFiles(x86)"] ?? "C:\\Program Files (x86)",
      env.env["ProgramFiles"] ?? "C:\\Program Files",
      env.env["LOCALAPPDATA"] ? `${env.env["LOCALAPPDATA"]}\\World of Warcraft` : "",
    ];
    for (const root of programFiles) {
      if (root) add(`${root}\\World of Warcraft`, "Battle.net / World of Warcraft", "known");
    }
    // Game library conventions: <drive>:\Games plus the app's own default root.
    for (const drive of env.drives) {
      add(`${drive}Games`, `${drive}Games`, "drive");
      add(`${drive}World of Warcraft`, `${drive}World of Warcraft`, "drive");
      add(`${drive}WoW`, `${drive}WoW`, "drive");
    }
    const userGames = env.env["USERPROFILE"] ? `${env.env["USERPROFILE"]}\\Games` : "";
    if (userGames) add(userGames, "Your Games folder", "known");
  } else {
    // Non-Windows (development / CI): still honour conventional locations.
    const home = env.env["HOME"] ?? "";
    if (home) {
      add(`${home}/Games`, "Your Games folder", "known");
      add(
        `${home}/.wine/drive_c/Program Files (x86)/World of Warcraft`,
        "Wine Battle.net",
        "known",
      );
    }
  }

  for (const prev of env.previous ?? []) add(prev, "Previously used folder", "previous");
  return out;
}

function normalise(p: string): string {
  const s = p.replace(/[\\/]+$/, "");
  return process.platform === "win32" ? s.toLowerCase() : s;
}
