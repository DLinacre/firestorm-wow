/**
 * IPC layer: every renderer call arrives here, is validated, executed
 * against the main-process services, and returned as a BridgeResult.
 */
import { BrowserWindow, dialog, ipcMain, shell } from "electron";
import fs from "node:fs/promises";
import path from "node:path";
import { CatalogueStore } from "./catalogueStore";
import { LibraryStore, launchInstall } from "./library";
import { LogStore, SettingsStore } from "./stores";
import { StatsService } from "../shared/stats/service";
import { downloadFile } from "./downloads";
import { extractZipSafe } from "../shared/fsx/zip";
import { detectClient } from "../shared/gameconfig/detect";
import { defaultLibraryRoot, isSafeInstallPath } from "../shared/gameconfig/paths";
import { isSafeHttpsUrl } from "../shared/util/urls";
import { listDrives } from "../shared/storage/drives";
import { planSpace } from "../shared/storage/space";
import { buildCleanupPlan } from "../shared/storage/cleanup";
import type { CleanupCandidate } from "../shared/storage/cleanup";
import { ScanService } from "./scanner";
import { ClientStore } from "./clientStore";
import { runMaintenance } from "./maintenance";
import { buildDetectionReport } from "../shared/scan/report";
import type { ScanProgressEvent } from "../shared/types";
import type {
  BridgeResult,
  Catalogue,
  DownloadProgress,
  HubBridge,
  InstallEntry,
} from "../shared/types";

export interface IpcDeps {
  catalogue: CatalogueStore;
  stats: StatsService;
  library: LibraryStore;
  settings: SettingsStore;
  logs: LogStore;
  dataDir: string;
  bundledDir: string;
  appVersion: string;
  platform: string;
  emitProgress: (p: DownloadProgress) => void;
  clients: ClientStore;
  scanner: ScanService;
  emitScanProgress: (e: ScanProgressEvent) => void;
}

interface Job {
  abort: AbortController;
}

function ok<T>(value: T): BridgeResult<T> {
  return { ok: true, value };
}

function fail(
  error: unknown,
  fallbackCode: BridgeResult<never>["code"] = "invalid",
  helpUrl?: string,
): BridgeResult<never> {
  const message = error instanceof Error ? error.message : String(error);
  const code = /not found|does not exist|missing/i.test(message)
    ? "not-found"
    : /already|exists/i.test(message)
      ? "exists"
      : /space|storage|disk/i.test(message)
        ? "space"
        : /mismatch|requires|different client/i.test(message)
          ? "mismatch"
          : /unsafe|refus/i.test(message)
            ? "invalid"
            : fallbackCode;
  return { ok: false, code, error: message, helpUrl };
}

export function registerIpc(deps: IpcDeps): void {
  const jobs = new Map<string, Job>();
  let activeCatalogue: Catalogue | null = null;

  const getCatalogue = async (): Promise<Catalogue> => {
    if (!activeCatalogue) {
      const { catalogue } = await deps.catalogue.get();
      activeCatalogue = catalogue;
    }
    return activeCatalogue;
  };

  const allowDownloadUrls = async (): Promise<Set<string>> => {
    const cat = await getCatalogue();
    const set = new Set<string>();
    for (const server of cat.servers) {
      for (const dl of server.clientDownloads) {
        if (dl.kind === "direct") set.add(dl.url);
      }
    }
    return set;
  };

  ipcMain.handle("hub:getCatalogue", async (): Promise<BridgeResult<Catalogue>> => {
    try {
      return ok(await getCatalogue());
    } catch (e) {
      return fail(e, "io");
    }
  });

  ipcMain.handle("hub:checkCatalogueUpdate", async () => {
    try {
      const result = await deps.catalogue.checkForUpdate();
      if (result.updateAvailable) {
        activeCatalogue = null; // force reload with the new copy
      }
      deps.settings.patch({ catalogueUpdateCheckedAt: Date.now() }).catch(() => undefined);
      if (result.error) return { ok: true, value: { updateAvailable: false }, error: result.error };
      return ok({ updateAvailable: result.updateAvailable, url: result.url });
    } catch (e) {
      return fail(e, "io");
    }
  });

  ipcMain.handle("hub:refreshStats", async (_e, serverIds?: string[]) => {
    try {
      const cat = await getCatalogue();
      const stats = await deps.stats.refresh(cat, serverIds, true);
      return ok(stats);
    } catch (e) {
      return fail(e, "io");
    }
  });

  ipcMain.handle("hub:listInstalls", async (): Promise<BridgeResult<InstallEntry[]>> => {
    try {
      return ok(await deps.library.list());
    } catch (e) {
      return fail(e, "io");
    }
  });

  ipcMain.handle("hub:chooseFolder", async (e, title: string) => {
    const win = BrowserWindow.fromWebContents(e.sender);
    if (!win) return ok(null);
    const result = await dialog.showOpenDialog(win, {
      title: typeof title === "string" && title.length < 200 ? title : "Choose a folder",
      properties: ["openDirectory", "createDirectory"],
    });
    return ok(result.canceled ? null : (result.filePaths[0] ?? null));
  });

  ipcMain.handle("hub:detectClient", async (_e, folder: string) => {
    try {
      if (typeof folder !== "string" || !isSafeInstallPath(folder)) {
        return fail(new Error("Invalid folder."));
      }
      return ok(await detectClient(folder));
    } catch (e) {
      return fail(e, "io");
    }
  });

  ipcMain.handle("hub:checkDiskSpace", async (_e, folder: string) => {
    try {
      if (typeof folder !== "string" || !isSafeInstallPath(folder)) {
        return fail(new Error("Invalid folder."));
      }
      await fs.mkdir(folder, { recursive: true });
      const stat = await fs.statfs(folder);
      const freeBytes = Number(stat.bavail) * Number(stat.bsize);
      const totalBytes = Number(stat.blocks) * Number(stat.bsize);
      return ok({ path: folder, freeBytes, totalBytes });
    } catch (e) {
      return fail(e, "io");
    }
  });

  ipcMain.handle(
    "hub:startDownload",
    async (_e, url: string, destDir: string, expectedSha256?: string) => {
      try {
        if (typeof url !== "string" || !isSafeHttpsUrl(url)) {
          return fail(new Error("Only https downloads from the catalogue are allowed."));
        }
        if (typeof destDir !== "string" || !isSafeInstallPath(destDir)) {
          return fail(new Error("Invalid destination folder."));
        }
        const allowUrls = await allowDownloadUrls();
        const jobId = `dl-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
        const abort = new AbortController();
        jobs.set(jobId, { abort });

        // Fire and forget; progress/completion is streamed to the renderer.
        void (async () => {
          try {
            const outcome = await downloadFile({
              url,
              destDir,
              jobId,
              expectedSha256: typeof expectedSha256 === "string" ? expectedSha256 : undefined,
              allowUrls,
              signal: abort.signal,
              onProgress: deps.emitProgress,
            });
            deps.logs.info(`Download complete: ${outcome.filePath} (${outcome.bytes} bytes)`);
            deps.emitProgress({
              jobId,
              url,
              receivedBytes: outcome.bytes,
              totalBytes: outcome.bytes,
              bytesPerSecond: 0,
              fraction: 1,
              phase: "done",
              filePath: outcome.filePath,
            });
          } catch (err) {
            const aborted = abort.signal.aborted;
            const message = err instanceof Error ? err.message : String(err);
            if (!aborted) deps.logs.error(`Download failed: ${message}`);
            deps.emitProgress({
              jobId,
              url,
              receivedBytes: 0,
              totalBytes: null,
              bytesPerSecond: 0,
              fraction: null,
              phase: aborted ? "cancelled" : "error",
              error: aborted ? undefined : message,
            });
          } finally {
            jobs.delete(jobId);
          }
        })();

        return ok({ jobId });
      } catch (e) {
        return fail(e, "invalid");
      }
    },
  );

  ipcMain.handle("hub:cancelDownload", async (_e, jobId: string) => {
    const job = jobs.get(jobId);
    if (job) {
      job.abort.abort();
      return ok(null);
    }
    return fail(new Error("Download not found."), "not-found");
  });

  ipcMain.handle("hub:headSize", async (_e, url: string) => {
    try {
      if (typeof url !== "string" || !isSafeHttpsUrl(url)) return fail(new Error("Invalid URL."));
      const allowUrls = await allowDownloadUrls();
      if (!allowUrls.has(url)) return fail(new Error("URL is not part of the catalogue."));
      const res = await fetch(url, { method: "HEAD", redirect: "follow" });
      const len = res.headers.get("content-length");
      const n = len ? Number.parseInt(len, 10) : null;
      return ok(n !== null && Number.isFinite(n) ? n : null);
    } catch (e) {
      return fail(e, "io");
    }
  });

  ipcMain.handle("hub:extractZip", async (_e, zipPath: string, destDir: string) => {
    try {
      if (typeof zipPath !== "string" || typeof destDir !== "string") {
        return fail(new Error("Invalid arguments."));
      }
      if (!isSafeInstallPath(destDir)) return fail(new Error("Invalid destination folder."));
      const zipAbs = path.resolve(zipPath);
      if (!zipAbs.toLowerCase().endsWith(".zip"))
        return fail(new Error("Only .zip archives are supported."));
      const stat = await fs.stat(zipAbs);
      const jobId = `extract-${Date.now().toString(36)}`;
      const result = await extractZipSafe(zipAbs, destDir, (p) => {
        deps.emitProgress({
          jobId,
          url: zipPath,
          receivedBytes: p.extractedBytes,
          totalBytes: stat.size,
          bytesPerSecond: 0,
          fraction: null,
          phase: "extracting",
        });
      });
      deps.emitProgress({
        jobId,
        url: zipPath,
        receivedBytes: result.bytes,
        totalBytes: stat.size,
        bytesPerSecond: 0,
        fraction: 1,
        phase: "done",
      });
      deps.logs.info(`Extracted ${result.entries} entries into ${destDir}`);
      // The archive has served its purpose — remove it so a large client
      // download does not linger on disk. (Kept on failure for retries.)
      await fs.rm(zipAbs, { force: true }).catch(() => undefined);
      return ok(result);
    } catch (e) {
      return fail(e, "io");
    }
  });

  ipcMain.handle("hub:defaultInstallRoot", async () => {
    try {
      const settings = await deps.settings.get();
      const stored = settings.defaultInstallRoot;
      return ok(stored && isSafeInstallPath(stored) ? stored : defaultLibraryRoot(deps.platform));
    } catch (e) {
      return fail(e, "io");
    }
  });

  ipcMain.handle("hub:addInstall", async (_e, params: Record<string, unknown>) => {
    try {
      const cat = await getCatalogue();
      const serverId = String(params.serverId ?? "");
      const realmId = String(params.realmId ?? "");
      const sourcePath = String(params.sourcePath ?? "");
      const copy = params.copy === true;
      const client = String(params.client ?? "");
      const expansion = String(params.expansion ?? "");

      const server = cat.servers.find((s) => s.id === serverId);
      if (!server) return fail(new Error("Server not found in the catalogue."), "not-found");
      if (!isSafeInstallPath(sourcePath)) return fail(new Error("Invalid installation path."));

      const settings = await deps.settings.get();
      const libraryRoot = settings.defaultInstallRoot || defaultLibraryRoot(deps.platform);

      const { entry, messages } = await deps.library.add({
        server,
        realmId,
        sourcePath,
        copy,
        libraryRoot,
        client,
        expansion,
        onProgress: deps.emitProgress,
      });
      deps.logs.info(`Installed ${server.name} (${realmId}) at ${entry.path}`);
      return ok({ entry, messages });
    } catch (e) {
      return fail(e);
    }
  });

  ipcMain.handle("hub:removeInstall", async (_e, id: string, deleteFiles: boolean) => {
    try {
      const settings = await deps.settings.get();
      const root = settings.defaultInstallRoot || defaultLibraryRoot(deps.platform);
      await deps.library.remove(String(id), deleteFiles === true, [root]);
      deps.logs.info(`Removed installation ${String(id)} (deleteFiles=${deleteFiles === true})`);
      return ok(null);
    } catch (e) {
      return fail(e);
    }
  });

  ipcMain.handle("hub:repairInstall", async (_e, id: string) => {
    try {
      const cat = await getCatalogue();
      const result = await deps.library.repair(String(id), cat);
      return ok(result);
    } catch (e) {
      return fail(e);
    }
  });

  ipcMain.handle("hub:checkInstall", async (_e, id: string) => {
    try {
      const result = await deps.library.check(String(id));
      return ok(result);
    } catch (e) {
      return fail(e);
    }
  });

  ipcMain.handle("hub:setRealm", async (_e, id: string, realmId: string) => {
    try {
      const cat = await getCatalogue();
      const entry = await deps.library.setRealm(String(id), String(realmId), cat);
      return ok(entry);
    } catch (e) {
      return fail(e);
    }
  });

  ipcMain.handle("hub:launchInstall", async (_e, id: string) => {
    try {
      const entry = await deps.library.get(String(id));
      if (!entry) return fail(new Error("Installation not found."), "not-found");
      const result = launchInstall(entry);
      if (!result.ok) return fail(new Error(result.error ?? "Could not start the game."), "io");
      await deps.library.markPlayed(entry.id);
      deps.logs.info(`Launched ${entry.executablePath}`);
      return ok(null);
    } catch (e) {
      return fail(e, "io");
    }
  });

  ipcMain.handle("hub:openPath", async (_e, p: string) => {
    try {
      if (typeof p !== "string" || !path.isAbsolute(p)) return fail(new Error("Invalid path."));
      const err = await shell.openPath(p);
      if (err) return fail(new Error(err), "io");
      return ok(null);
    } catch (e) {
      return fail(e, "io");
    }
  });

  ipcMain.handle("hub:openExternal", async (_e, url: string) => {
    try {
      if (typeof url !== "string" || !isSafeHttpsUrl(url)) {
        return fail(new Error("Only https links can be opened."));
      }
      await shell.openExternal(url);
      return ok(null);
    } catch (e) {
      return fail(e, "io");
    }
  });

  ipcMain.handle("hub:getSettings", async () => {
    try {
      return ok(await deps.settings.get());
    } catch (e) {
      return fail(e, "io");
    }
  });

  ipcMain.handle("hub:setSettings", async (_e, patch: Record<string, unknown>) => {
    try {
      const clean: Record<string, unknown> = {};
      if (typeof patch.defaultInstallRoot === "string" || patch.defaultInstallRoot === null) {
        if (
          typeof patch.defaultInstallRoot === "string" &&
          !isSafeInstallPath(patch.defaultInstallRoot)
        ) {
          return fail(new Error("That folder is not a safe install location."));
        }
        clean.defaultInstallRoot = patch.defaultInstallRoot;
      }
      if (typeof patch.statsRefreshSeconds === "number") {
        clean.statsRefreshSeconds = Math.round(patch.statsRefreshSeconds);
      }
      if (typeof patch.showClosedServers === "boolean")
        clean.showClosedServers = patch.showClosedServers;
      if (typeof patch.lastOpenedScreen === "string")
        clean.lastOpenedScreen = patch.lastOpenedScreen;
      if (typeof patch.startupScan === "boolean") clean.startupScan = patch.startupScan;
      if (
        patch.notifyLevel === "all" ||
        patch.notifyLevel === "errors" ||
        patch.notifyLevel === "off"
      )
        clean.notifyLevel = patch.notifyLevel;
      if (typeof patch.archiveRetentionDays === "number" && patch.archiveRetentionDays >= 0)
        clean.archiveRetentionDays = Math.round(patch.archiveRetentionDays);
      if (Array.isArray(patch.favouriteServerIds))
        clean.favouriteServerIds = patch.favouriteServerIds
          .filter((x): x is string => typeof x === "string")
          .slice(0, 100);
      return ok(await deps.settings.patch(clean));
    } catch (e) {
      return fail(e, "io");
    }
  });

  ipcMain.handle("hub:getLogs", async () => {
    try {
      return ok(await deps.logs.recent());
    } catch (e) {
      return fail(e, "io");
    }
  });

  ipcMain.handle("hub:getAppInfo", async () => {
    return ok({ version: deps.appVersion, platform: deps.platform, dataDir: deps.dataDir });
  });

  /* ---------------------------------------------------------------- */
  /* RealmDeck v2: discovery, shared clients, storage, maintenance     */
  /* ---------------------------------------------------------------- */

  ipcMain.handle("hub:listDrives", async () => {
    try {
      return ok(await listDrives());
    } catch (e) {
      return fail(e, "io");
    }
  });

  ipcMain.handle("hub:startScan", async (_e, req: { roots?: string[]; mode?: string }) => {
    try {
      const mode = req?.mode === "deep" ? "deep" : "quick";
      const roots = Array.isArray(req?.roots)
        ? req.roots.filter((r): r is string => typeof r === "string").slice(0, 32)
        : [];
      const scanId = await deps.scanner.start({ mode, roots });
      return ok({ scanId });
    } catch (e) {
      return fail(e, "invalid");
    }
  });

  ipcMain.handle("hub:cancelScan", async (_e, scanId: unknown) => {
    if (typeof scanId !== "string") return fail(new Error("Invalid scan id."));
    deps.scanner.cancel(scanId);
    return ok(null);
  });

  ipcMain.handle("hub:detectReport", async (_e, folder: unknown, requiredClient?: unknown) => {
    try {
      if (typeof folder !== "string" || folder.length < 2) throw new Error("Invalid folder.");
      if (!isSafeInstallPath(folder)) throw new Error("The selected path is not safe to use.");
      const cat = await getCatalogue();
      const report = await buildDetectionReport(folder, {
        servers: cat.servers,
        requiredClient: typeof requiredClient === "string" ? requiredClient : undefined,
      });
      return ok(report);
    } catch (e) {
      return fail(e, "invalid");
    }
  });

  ipcMain.handle("hub:registerClient", async (_e, folder: unknown) => {
    try {
      if (typeof folder !== "string") throw new Error("Invalid folder.");
      if (!isSafeInstallPath(folder)) throw new Error("The selected path is not safe to use.");
      const cat = await getCatalogue();
      const report = await buildDetectionReport(folder, { servers: cat.servers });
      const record = await deps.clients.register(report);
      deps.logs.info(`Shared client registered: ${record.path} (${record.client ?? "unknown"})`);
      return ok(record);
    } catch (e) {
      return fail(e, "invalid");
    }
  });

  ipcMain.handle("hub:listClients", async () => {
    try {
      return ok(await deps.clients.list());
    } catch (e) {
      return fail(e, "io");
    }
  });

  ipcMain.handle("hub:ignoreClient", async (_e, id: unknown, ignored: unknown) => {
    try {
      if (typeof id !== "string") throw new Error("Invalid client id.");
      await deps.clients.setIgnored(id, !!ignored);
      return ok(null);
    } catch (e) {
      return fail(e, "not-found");
    }
  });

  ipcMain.handle("hub:removeClient", async (_e, id: unknown) => {
    try {
      if (typeof id !== "string") throw new Error("Invalid client id.");
      // Record-only removal: game files are never touched here.
      await deps.clients.remove(id);
      return ok(null);
    } catch (e) {
      return fail(e, "not-found");
    }
  });

  ipcMain.handle(
    "hub:planSpace",
    async (
      _e,
      req: {
        downloadBytes?: number | null;
        extractedBytes?: number | null;
        destPath?: string;
        copyBytes?: number;
      },
    ) => {
      try {
        if (typeof req?.destPath !== "string") throw new Error("Destination is required.");
        const drives = await listDrives();
        const destDrive =
          drives.find((d) =>
            req.destPath!.toLowerCase().startsWith(d.path.toLowerCase().replace(/\\$/, "")),
          ) ?? drives.find((d) => req.destPath!.toLowerCase().startsWith(d.path.toLowerCase()));
        const destFree = destDrive?.freeBytes ?? (await statfsFree(req.destPath));
        // Download/temp lives beside the destination unless stated otherwise.
        const plan = planSpace({
          downloadBytes: numOrNull(req.downloadBytes),
          extractedBytes: numOrNull(req.extractedBytes),
          copyBytes: typeof req.copyBytes === "number" && req.copyBytes > 0 ? req.copyBytes : 0,
          destFreeBytes: destFree,
          downloadDriveFreeBytes: destFree,
        });
        return ok(plan);
      } catch (e) {
        return fail(e, "io");
      }
    },
  );

  ipcMain.handle("hub:maintenanceReport", async () => {
    try {
      const installs = await deps.library.list();
      const cat = await getCatalogue();
      const report = await runMaintenance({ installs, catalogue: cat });
      return ok(report);
    } catch (e) {
      return fail(e, "io");
    }
  });

  ipcMain.handle("hub:startupHealth", async () => {
    try {
      const installs = await deps.library.list();
      const warnings: string[] = [];
      for (const i of installs) {
        try {
          await fs.access(i.path);
        } catch {
          warnings.push(`Installation folder missing (drive disconnected or moved): ${i.path}`);
        }
      }
      if (installs.length === 0) {
        warnings.push("No installations registered yet — try Scan My PC to find existing clients.");
      }
      return ok(warnings);
    } catch (e) {
      return fail(e, "io");
    }
  });

  ipcMain.handle("hub:cleanupPreview", async () => {
    try {
      const candidates = await collectCleanupCandidates(deps.dataDir);
      const installs = await deps.library.list();
      const plan = buildCleanupPlan(candidates, {
        // Game installations and their folders are always protected.
        protectedPaths: [
          ...installs.map((i) => i.path),
          path.join(deps.dataDir),
          ...(await deps.clients.listIncludingIgnored()).map((c) => c.path),
        ],
      });
      return ok(plan);
    } catch (e) {
      return fail(e, "io");
    }
  });

  ipcMain.handle("hub:runCleanup", async (_e, paths: unknown) => {
    try {
      if (!Array.isArray(paths)) throw new Error("Invalid cleanup request.");
      const installs = await deps.library.list();
      const protectedPaths = new Set([
        ...installs.map((i) => i.path.toLowerCase()),
        deps.dataDir.toLowerCase(),
      ]);
      let removed = 0;
      let bytes = 0;
      for (const p of paths.slice(0, 500)) {
        if (typeof p !== "string") continue;
        const resolved = path.resolve(p);
        // Guard: only files inside RealmDeck's own data dir may be removed
        // by cleanup (downloads cache, temp, logs) — never game folders.
        if (!resolved.toLowerCase().startsWith(path.resolve(deps.dataDir).toLowerCase())) {
          throw new Error(`Refusing to delete outside the app data folder: ${p}`);
        }
        if (protectedPaths.has(resolved.toLowerCase())) {
          throw new Error(`Refusing to delete a protected path: ${p}`);
        }
        try {
          const st = await fs.stat(resolved);
          if (st.isFile()) {
            bytes += st.size;
            await fs.rm(resolved, { force: true });
            removed += 1;
          }
        } catch {
          /* already gone */
        }
      }
      deps.logs.info(`Cleanup removed ${removed} file(s), ${bytes} bytes`);
      return ok({ removed, bytes });
    } catch (e) {
      return fail(e, "invalid");
    }
  });
}

function numOrNull(v: unknown): number | null {
  return typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : null;
}

async function statfsFree(p: string): Promise<number> {
  try {
    const fsMod = await import("node:fs");
    const s = fsMod.statfsSync(p);
    return Number(s.bavail) * Number(s.bsize);
  } catch {
    return 0;
  }
}

/** Inventory of cleanup candidates inside RealmDeck's data directory. */
async function collectCleanupCandidates(dataDir: string): Promise<CleanupCandidate[]> {
  const out: CleanupCandidate[] = [];
  const now = Date.now();

  const walkDir = async (dir: string, depth: number): Promise<void> => {
    if (depth > 4) return;
    let entries: import("node:fs").Dirent[];
    try {
      entries = await fs.readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        // Abandoned temp extraction folders (job ids with no live job).
        if (/^extract-/.test(entry.name)) {
          try {
            const st = await fs.stat(full);
            out.push({
              path: full,
              bytes: await dirSize(full),
              kind: "abandoned-temp",
              reason: "Temporary extraction folder",
              lastUsedAt: st.mtimeMs,
            });
          } catch {
            /* ignore */
          }
        }
        await walkDir(full, depth + 1);
      } else if (entry.isFile()) {
        const lower = entry.name.toLowerCase();
        let kind: CleanupCandidate["kind"] | null = null;
        let reason = "";
        if (lower.endsWith(".part")) {
          kind = "failed-partial";
          reason = "Incomplete download from an interrupted transfer";
        } else if (lower.endsWith(".log")) {
          kind = "expired-log";
          reason = "Application log";
        } else if (lower.endsWith(".old")) {
          kind = "duplicate-archive";
          reason = "Superseded file";
        }
        if (kind) {
          try {
            const st = await fs.stat(full);
            out.push({ path: full, bytes: st.size, kind, reason, lastUsedAt: st.mtimeMs });
          } catch {
            /* ignore */
          }
        }
      }
    }
  };

  void now;
  await walkDir(dataDir, 0);
  return out;
}

async function dirSize(dir: string): Promise<number> {
  let total = 0;
  const walkD = async (d: string, depth: number): Promise<void> => {
    if (depth > 3) return;
    try {
      const entries = await fs.readdir(d, { withFileTypes: true });
      for (const e of entries) {
        const full = path.join(d, e.name);
        if (e.isDirectory()) await walkD(full, depth + 1);
        else {
          try {
            total += (await fs.stat(full)).size;
          } catch {
            /* ignore */
          }
        }
      }
    } catch {
      /* ignore */
    }
  };
  await walkD(dir, 0);
  return total;
}

/** Register the auto-refresh ticker; returns a disposer. */
export function startStatsTicker(deps: IpcDeps, getWindow: () => BrowserWindow | null): () => void {
  let timer: NodeJS.Timeout | null = null;
  let running = false;

  const tick = async (force: boolean) => {
    if (running) return;
    running = true;
    try {
      const cat = await deps.catalogue.get();
      const stats = await deps.stats.refresh(cat.catalogue, undefined, force);
      const win = getWindow();
      if (win && !win.isDestroyed()) {
        win.webContents.send("hub:stats", stats);
      }
    } catch (e) {
      deps.logs.warn(`Stats refresh failed: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      running = false;
    }
  };

  const schedule = async () => {
    if (timer) clearInterval(timer);
    const settings = await deps.settings.get();
    timer = setInterval(() => void tick(false), settings.statsRefreshSeconds * 1000);
    timer.unref?.();
  };
  void schedule();

  // Also kick off an initial refresh shortly after startup.
  setTimeout(() => void tick(false), 1500).unref?.();

  return () => {
    if (timer) clearInterval(timer);
  };
}

export type RendererBridgeKeys = keyof HubBridge;
