/**
 * Drive enumeration for the Storage Manager.
 *
 * Windows: probe drive letters and read real volume data via
 * `fs.statfsSync` (Node ≥ 18.15 on Windows) plus an optional PowerShell
 * enrichment for labels/file systems. No admin rights, no dependencies.
 * Falls back gracefully when a query is unavailable.
 */
import fs from "node:fs";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import type { DriveInfo } from "./space";

const execFileAsync = promisify(execFile);

const LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ".split("");

function statfsToDrive(
  letterPath: string,
  kind: DriveInfo["kind"],
  system: boolean,
): DriveInfo | null {
  try {
    const s = fs.statfsSync(letterPath);
    const total = Number(s.blocks) * Number(s.bsize);
    const free = Number(s.bavail) * Number(s.bsize);
    if (total <= 0) return null;
    return {
      path: letterPath,
      letter: letterPath[0] ?? null,
      label: null,
      fileSystem: null,
      totalBytes: total,
      freeBytes: free,
      kind,
      system,
    };
  } catch {
    return null;
  }
}

interface WinVolumeRow {
  DeviceID: string;
  VolumeName?: string;
  FileSystem?: string;
  DriveType?: number;
  Size?: number;
  FreeSpace?: number;
}

/** Enrich drive info with label + file system from Win32_LogicalDisk. */
async function windowsVolumeInfo(): Promise<
  Map<string, { label: string | null; fs: string | null; kind: DriveInfo["kind"] }>
> {
  const out = new Map<
    string,
    { label: string | null; fs: string | null; kind: DriveInfo["kind"] }
  >();
  try {
    const ps =
      "Get-CimInstance Win32_LogicalDisk | Select-Object DeviceID,VolumeName,FileSystem,DriveType,Size,FreeSpace | ConvertTo-Json -Compress";
    const { stdout } = await execFileAsync(
      "powershell.exe",
      ["-NoProfile", "-NonInteractive", "-Command", ps],
      { timeout: 8000, windowsHide: true, maxBuffer: 1 << 20 },
    );
    const parsed: WinVolumeRow[] | WinVolumeRow = JSON.parse(stdout || "[]");
    for (const row of Array.isArray(parsed) ? parsed : [parsed]) {
      if (!row?.DeviceID) continue;
      const letter = row.DeviceID.replace(":", "");
      out.set(letter, {
        label: row.VolumeName || null,
        fs: row.FileSystem || null,
        kind: row.DriveType === 2 ? "removable" : row.DriveType === 3 ? "fixed" : "unknown",
      });
    }
  } catch {
    /* PowerShell unavailable — statfs data still stands alone. */
  }
  return out;
}

export interface ListDrivesOptions {
  platform?: NodeJS.Platform | string;
  /** Injected for tests. */
  probe?: (letterPath: string) => { totalBytes: number; freeBytes: number } | null;
  enrich?: () => Promise<
    Map<string, { label: string | null; fs: string | null; kind: DriveInfo["kind"] }>
  >;
}

/**
 * Enumerate attached drives. Only letters whose root stat succeeds are
 * returned — no phantom drives, no admin requirement.
 */
export async function listDrives(opts: ListDrivesOptions = {}): Promise<DriveInfo[]> {
  const platform = opts.platform ?? process.platform;

  if (opts.probe) {
    // Test path: caller supplies the probe.
    const drives: DriveInfo[] = [];
    for (const letter of LETTERS) {
      const p = opts.probe(`${letter}:\\`);
      if (p) {
        drives.push({
          path: `${letter}:\\`,
          letter,
          label: null,
          fileSystem: null,
          totalBytes: p.totalBytes,
          freeBytes: p.freeBytes,
          kind: "fixed",
          system: letter === "C",
        });
      }
    }
    return drives;
  }

  if (platform !== "win32") {
    // Development / CI: report the root filesystem only.
    try {
      const s = fs.statfsSync("/");
      return [
        {
          path: "/",
          letter: null,
          label: null,
          fileSystem: null,
          totalBytes: Number(s.blocks) * Number(s.bsize),
          freeBytes: Number(s.bavail) * Number(s.bsize),
          kind: "fixed",
          system: true,
        },
      ];
    } catch {
      return [];
    }
  }

  const drives: DriveInfo[] = [];
  for (const letter of LETTERS) {
    const letterPath = `${letter}:\\`;
    const d = statfsToDrive(letterPath, "unknown", letter === "C");
    if (d) drives.push(d);
  }

  const enrich = opts.enrich ?? windowsVolumeInfo;
  const info = await enrich();
  for (const d of drives) {
    const extra = d.letter ? info.get(d.letter) : undefined;
    if (extra) {
      d.label = extra.label;
      d.fileSystem = extra.fs;
      d.kind = extra.kind;
    }
  }
  return drives;
}
