/**
 * Game discovery scanner: walks quick-scan locations or user-selected
 * roots, fingerprints candidates and emits progress to the renderer.
 *
 * Safety: never follows reparse points, never executes anything it finds,
 * never auto-registers a questionable installation — results are reports
 * the user confirms. All scanning is local; nothing leaves the machine.
 */
import { EventEmitter } from "node:events";
import path from "node:path";
import { quickScanLocations } from "../shared/scan/locations";
import { walk, nodeWalkFs } from "../shared/scan/walk";
import { buildDetectionReport, type DetectionReport } from "../shared/scan/report";
import type { Catalogue, ScanProgressEvent, ScanRequest } from "../shared/types";
import { isSafeInstallPath } from "../shared/gameconfig/paths";

const GAME_EXES = new Set(["wow.exe", "wow-64.exe", "world of warcraft.exe", "wowclassic.exe"]);

export interface ScannerDeps {
  /** Current catalogue (for compatible-server lists). */
  getCatalogue: () => Promise<Catalogue>;
  /** Previously used folders (library entries + registered clients). */
  getPreviousPaths: () => Promise<string[]>;
  platform: string;
  env: Record<string, string | undefined>;
  /** Attached drive roots, e.g. ["C:\\", "D:\\"] on Windows. */
  listDriveRoots: () => Promise<string[]>;
}

interface ActiveScan {
  abort: AbortController;
}

export class ScanService extends EventEmitter {
  private readonly active = new Map<string, ActiveScan>();
  private seq = 0;

  constructor(private readonly deps: ScannerDeps) {
    super();
  }

  async start(req: ScanRequest): Promise<string> {
    const scanId = `scan-${Date.now().toString(36)}-${++this.seq}`;
    const abort = new AbortController();
    this.active.set(scanId, { abort });
    // Run in the background; progress flows through `hub:scanProgress`.
    void this.run(scanId, req, abort.signal).finally(() => this.active.delete(scanId));
    return scanId;
  }

  cancel(scanId: string): boolean {
    const job = this.active.get(scanId);
    if (!job) return false;
    job.abort.abort();
    return true;
  }

  private push(scanId: string, event: Omit<ScanProgressEvent, "scanId">): void {
    this.emit("progress", { scanId, ...event } satisfies ScanProgressEvent);
  }

  private async rootsFor(req: ScanRequest): Promise<string[]> {
    if (req.roots && req.roots.length > 0) {
      // User-selected roots only — validated and resolved.
      return req.roots.filter((r) => isSafeInstallPath(r)).map((r) => path.resolve(r));
    }
    const previous = await this.deps.getPreviousPaths();
    const drives = await this.deps.listDriveRoots();
    const locations = quickScanLocations({
      platform: this.deps.platform,
      drives,
      env: this.deps.env,
      previous,
    });
    return locations.map((l) => l.path);
  }

  private async run(scanId: string, req: ScanRequest, signal: AbortSignal): Promise<void> {
    try {
      const roots = await this.rootsFor(req);
      this.push(scanId, {
        phase: "listing",
        currentPath: "",
        dirsVisited: 0,
        found: [],
      });
      if (roots.length === 0) {
        this.push(scanId, { phase: "done", currentPath: "", dirsVisited: 0, found: [] });
        return;
      }

      const catalogue = await this.deps.getCatalogue();
      const servers = catalogue.servers;
      const found: DetectionReport[] = [];
      const seen = new Set<string>();
      let dirsVisited = 0;

      const maxDepth = req.mode === "deep" ? 8 : 4;
      const maxDirs = req.mode === "deep" ? 60_000 : 8_000;

      for (const root of roots) {
        if (signal.aborted) break;
        const result = await walk(root, nodeWalkFs(), {
          maxDepth,
          maxDirs,
          signal,
          onDir: async (dir) => {
            dirsVisited += 1;
            if (dirsVisited % 25 === 0) {
              this.push(scanId, {
                phase: "walking",
                currentPath: dir.path,
                dirsVisited,
                found: [...found],
              });
            }
            // Cheap candidate test before fingerprinting: a game exe in
            // this folder (or a direct child, for Battle.net layouts).
            const hit = await looksLikeGameDir(
              dir.path,
              dir.files.map((f) => f.name),
            );
            if (!hit) return;
            const key = process.platform === "win32" ? hit.toLowerCase() : hit;
            if (seen.has(key)) return;
            seen.add(key);
            this.push(scanId, {
              phase: "fingerprinting",
              currentPath: hit,
              dirsVisited,
              found: [...found],
            });
            const report = await buildDetectionReport(hit, { servers });
            // Never report pure noise: require at least a WoW structure.
            if (report.status !== "incomplete-installation" || report.problems.length === 0) {
              found.push(report);
            }
          },
        });
        if (result.cancelled) break;
      }

      if (signal.aborted) {
        this.push(scanId, { phase: "cancelled", currentPath: "", dirsVisited, found });
      } else {
        found.sort((a, b) => (b.approxSizeBytes ?? 0) - (a.approxSizeBytes ?? 0));
        this.push(scanId, { phase: "done", currentPath: "", dirsVisited, found });
      }
    } catch (e) {
      this.push(scanId, {
        phase: "error",
        currentPath: "",
        dirsVisited: 0,
        found: [],
        error: e instanceof Error ? e.message : String(e),
      });
    }
  }
}

/**
 * Does this directory contain a game executable, or does its immediate
 * child? (Battle.net keeps clients in _retail_ / _classic_ subfolders.)
 */
async function looksLikeGameDir(dirPath: string, fileNames: string[]): Promise<string | null> {
  for (const name of fileNames) {
    if (GAME_EXES.has(name.toLowerCase())) return dirPath;
  }
  // One level down for known launcher layouts.
  const fs = await import("node:fs/promises");
  try {
    const entries = await fs.readdir(dirPath, { withFileTypes: true });
    for (const entry of entries) {
      if (!entry.isDirectory() || entry.isSymbolicLink()) continue;
      const lower = entry.name.toLowerCase();
      if (lower.startsWith("_") || lower === "data") {
        const child = path.join(dirPath, entry.name);
        try {
          const childFiles = await fs.readdir(child);
          if (childFiles.some((f) => GAME_EXES.has(f.toLowerCase()))) return child;
        } catch {
          /* skip */
        }
      }
    }
  } catch {
    /* ignore */
  }
  return null;
}
