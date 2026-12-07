/**
 * Installation library: tracks every game installation the app manages,
 * applies/repairs connection configuration and launches games.
 *
 * Each installation is an independent folder with its own configuration and
 * its own backups — switching servers never rewrites another install.
 */
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import type { Catalogue, DetectedClient, InstallEntry, Server } from "../shared/types";
import { applyConnection, readConnection, restoreBackups } from "../shared/gameconfig/connection";
import { detectClient, matchClient } from "../shared/gameconfig/detect";
import { isSafeInstallPath } from "../shared/gameconfig/paths";
import { copyDirWithProgress } from "../shared/fsx/copy";
import { libraryTargetPath } from "../shared/util/paths";
import type { DownloadProgress } from "../shared/types";

export interface LibraryStoreOptions {
  /** Directory that holds library.json. */
  dataDir: string;
}

interface LibraryFile {
  version: 1;
  installs: InstallEntry[];
}

function uid(): string {
  return `i${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
}

async function exists(p: string): Promise<boolean> {
  try {
    await fs.access(p);
    return true;
  } catch {
    return false;
  }
}

export class LibraryStore {
  private readonly file: string;
  private installs: InstallEntry[] | null = null;
  private writeQueue: Promise<void> = Promise.resolve();

  constructor(opts: LibraryStoreOptions) {
    this.file = path.join(opts.dataDir, "library.json");
  }

  private async load(): Promise<InstallEntry[]> {
    if (this.installs) return this.installs;
    try {
      const raw = await fs.readFile(this.file, "utf8");
      const parsed = JSON.parse(raw) as LibraryFile;
      this.installs = Array.isArray(parsed.installs) ? parsed.installs : [];
    } catch {
      this.installs = [];
    }
    return this.installs;
  }

  private async persist(): Promise<void> {
    const data: LibraryFile = { version: 1, installs: this.installs ?? [] };
    const tmp = this.file + ".tmp";
    await fs.mkdir(path.dirname(this.file), { recursive: true });
    this.writeQueue = this.writeQueue.then(async () => {
      await fs.writeFile(tmp, JSON.stringify(data, null, 2), "utf8");
      await fs.rename(tmp, this.file);
    });
    await this.writeQueue;
  }

  async list(): Promise<InstallEntry[]> {
    return [...(await this.load())];
  }

  async get(id: string): Promise<InstallEntry | null> {
    return (await this.load()).find((i) => i.id === id) ?? null;
  }

  /** True when the folder is already registered (any server). */
  async findByPath(folder: string): Promise<InstallEntry | null> {
    const resolved = path.resolve(folder);
    return (await this.load()).find((i) => path.resolve(i.path) === resolved) ?? null;
  }

  async add(params: {
    server: Server;
    realmId: string;
    sourcePath: string;
    copy: boolean;
    libraryRoot: string;
    client: string;
    expansion: string;
    detected?: DetectedClient | null;
    onProgress?: (p: DownloadProgress) => void;
  }): Promise<{ entry: InstallEntry; messages: string[] }> {
    const { server, realmId, sourcePath, copy, libraryRoot, client, expansion } = params;
    const messages: string[] = [];

    // Validate the raw path first (the renderer may pass a relative string),
    // then the resolved path we are actually going to touch.
    if (!isSafeInstallPath(sourcePath)) {
      throw new Error("The selected installation path is not safe to use.");
    }
    const source = path.resolve(sourcePath);
    if (!isSafeInstallPath(source))
      throw new Error("The selected installation path is not safe to use.");
    if (!(await exists(source))) throw new Error("The selected folder does not exist.");
    if (await this.findByPath(source)) {
      throw new Error("This folder is already registered in the library.");
    }

    const realm = server.realms.find((r) => r.id === realmId);
    if (!realm) throw new Error("Unknown realm.");

    // Locate the executable before copying so we never import a non-game folder.
    const exeName = await this.findExecutable(source);
    if (!exeName) throw new Error("No game executable found in the selected folder.");

    // Client-version check against the server requirement.
    const detected = params.detected ?? (await detectClient(source));
    const match = matchClient(detected, realm.client);
    if (match === "mismatch") {
      throw new Error(
        `This folder looks like a ${detected.client ?? "different"} client, but ${server.name} requires ${realm.client}.`,
      );
    }
    if (match === "unknown") {
      messages.push(
        `Could not automatically confirm the client version — please make sure this is a ${realm.client} client.`,
      );
    }

    let finalPath = source;
    if (copy) {
      const target = libraryTargetPath(libraryRoot, server.name, realm.name);
      if (path.resolve(target) === source) {
        messages.push("The selected folder is already inside the library — registered in place.");
      } else if (await exists(target)) {
        throw new Error(`The destination folder already exists: ${target}`);
      } else {
        await fs.mkdir(path.dirname(target), { recursive: true });
        messages.push(
          "Copying game files into the library (this can take a while for large clients)…",
        );
        const jobId = `copy-${Date.now().toString(36)}`;
        const result = await copyDirWithProgress(source, target, jobId, params.onProgress);
        messages.push(
          `Copied ${result.files} files (${Math.round(result.bytes / 1_048_576)} MB) to ${target}`,
        );
        finalPath = target;
      }
    }

    const conn = realm.connection ?? server.connection;
    const applied = await applyConnection(finalPath, conn, []);
    if (applied.applied) {
      messages.push(`Connection configured: ${applied.note}`);
    } else {
      messages.push(`Manual step required: ${applied.note}`);
    }

    const entry: InstallEntry = {
      id: uid(),
      serverId: server.id,
      realmId,
      path: finalPath,
      client,
      expansion,
      executablePath: path.join(finalPath, exeName),
      origin: copy && finalPath !== source ? "copy" : "in-place",
      createdAt: Date.now(),
      lastPlayedAt: null,
      configBackups: applied.backups,
      configured: applied.applied,
    };

    (await this.load()).push(entry);
    await this.persist();
    return { entry, messages };
  }

  async setRealm(id: string, realmId: string, catalogue: Catalogue): Promise<InstallEntry> {
    const list = await this.load();
    const entry = list.find((i) => i.id === id);
    if (!entry) throw new Error("Installation not found.");
    const server = catalogue.servers.find((s) => s.id === entry.serverId);
    if (!server) throw new Error("Server not found in catalogue.");
    const realm = server.realms.find((r) => r.id === realmId);
    if (!realm) throw new Error("Unknown realm.");

    const prev = server.realms.find((r) => r.id === entry.realmId);
    const prevConn = prev?.connection ?? server.connection;
    const newConn = realm.connection ?? server.connection;
    const connChanged = JSON.stringify(prevConn) !== JSON.stringify(newConn);

    entry.realmId = realmId;
    if (connChanged && newConn.type !== "launcher" && newConn.type !== "guide") {
      const applied = await applyConnection(entry.path, newConn, entry.configBackups);
      entry.configBackups = applied.backups;
      entry.configured = applied.applied;
    }
    await this.persist();
    return entry;
  }

  async repair(id: string, catalogue: Catalogue): Promise<{ messages: string[] }> {
    const entry = (await this.load()).find((i) => i.id === id);
    if (!entry) throw new Error("Installation not found.");
    const messages: string[] = [];

    if (!(await exists(entry.path))) {
      throw new Error(`The installation folder is missing: ${entry.path}`);
    }
    const exeName = await this.findExecutable(entry.path);
    if (!exeName)
      throw new Error(
        "The game executable is missing. Use 'Open folder' to inspect the installation.",
      );
    entry.executablePath = path.join(entry.path, exeName);
    messages.push(`Game executable found: ${exeName}`);

    if (!(await exists(path.join(entry.path, "Data")))) {
      throw new Error("The Data folder is missing — game files are incomplete.");
    }
    messages.push("Data folder present.");

    const server = catalogue.servers.find((s) => s.id === entry.serverId);
    const realm = server?.realms.find((r) => r.id === entry.realmId);
    if (server && realm) {
      const conn = realm.connection ?? server.connection;
      const applied = await applyConnection(entry.path, conn, entry.configBackups);
      entry.configBackups = applied.backups;
      entry.configured = applied.applied;
      messages.push(`Connection re-applied: ${applied.note}`);
    }
    await this.persist();
    return { messages };
  }

  async check(id: string): Promise<{ messages: string[]; healthy: boolean }> {
    const entry = (await this.load()).find((i) => i.id === id);
    if (!entry) throw new Error("Installation not found.");
    const messages: string[] = [];
    let healthy = true;

    if (await exists(entry.path)) messages.push(`Folder present: ${entry.path}`);
    else {
      messages.push(`Folder missing: ${entry.path}`);
      healthy = false;
    }

    if (await exists(entry.executablePath)) messages.push("Game executable present.");
    else {
      messages.push("Game executable missing.");
      healthy = false;
    }

    if (await exists(path.join(entry.path, "Data"))) messages.push("Data folder present.");
    else {
      messages.push("Data folder missing.");
      healthy = false;
    }

    const current = await readConnection(entry.path);
    const parts = [
      current.realmlist ? `realmlist = ${current.realmlist}` : null,
      current.portal ? `portal = ${current.portal}` : null,
    ].filter(Boolean);
    messages.push(
      parts.length
        ? `Connection: ${parts.join(", ")}`
        : "No connection file found (launcher-managed).",
    );

    if (entry.configBackups.length > 0) {
      messages.push(`${entry.configBackups.length} original configuration backup(s) kept.`);
    }
    return { messages, healthy };
  }

  async restoreOriginalConfig(id: string): Promise<string[]> {
    const entry = (await this.load()).find((i) => i.id === id);
    if (!entry) throw new Error("Installation not found.");
    const restored = await restoreBackups(entry.configBackups);
    await this.persist();
    return restored;
  }

  async remove(id: string, deleteFiles: boolean, allowedRoots: string[]): Promise<void> {
    const list = await this.load();
    const idx = list.findIndex((i) => i.id === id);
    if (idx < 0) throw new Error("Installation not found.");
    const entry = list[idx]!;

    if (deleteFiles) {
      const resolved = path.resolve(entry.path);
      if (!isSafeInstallPath(resolved)) throw new Error("Refusing to delete an unsafe path.");
      const permitted = allowedRoots.some((root) => {
        const rel = path.relative(path.resolve(root), resolved);
        return rel !== "" && !rel.startsWith("..") && !path.isAbsolute(rel);
      });
      if (!permitted) {
        throw new Error(
          "Refusing to delete files outside the WoW Private Servers library folder. Remove that folder manually if you are sure.",
        );
      }
      // Restore original configuration first so nothing of ours lingers, then delete.
      await restoreBackups(entry.configBackups).catch(() => undefined);
      await fs.rm(resolved, { recursive: true, force: true });
    } else if (entry.origin === "copy") {
      // Deregistering a managed copy without deleting would lose track of the
      // files; keep them but tell the user where they are.
      await restoreBackups(entry.configBackups).catch(() => undefined);
    } else {
      await restoreBackups(entry.configBackups).catch(() => undefined);
    }

    list.splice(idx, 1);
    await this.persist();
  }

  async markPlayed(id: string): Promise<void> {
    const entry = (await this.load()).find((i) => i.id === id);
    if (!entry) return;
    entry.lastPlayedAt = Date.now();
    await this.persist();
  }

  private async findExecutable(dir: string): Promise<string | null> {
    const preferred = ["Wow.exe", "World of Warcraft.exe", "Wow-64.exe"];
    for (const name of preferred) {
      if (await exists(path.join(dir, name))) return name;
    }
    try {
      const entries = await fs.readdir(dir);
      const exe = entries.find((f) => f.toLowerCase().endsWith(".exe"));
      return exe ?? null;
    } catch {
      return null;
    }
  }
}

export interface LaunchResult {
  ok: boolean;
  error?: string;
}

/** Launch the game executable of an installation (safe process spawn). */
export function launchInstall(entry: InstallEntry): LaunchResult {
  const exe = entry.executablePath;
  if (!exe.toLowerCase().endsWith(".exe")) {
    return { ok: false, error: "The recorded executable is not a Windows program." };
  }
  if (!existsSync(exe)) {
    return { ok: false, error: `The game executable was not found: ${exe}` };
  }
  if (!existsSync(entry.path)) {
    return { ok: false, error: `The installation folder was not found: ${entry.path}` };
  }
  try {
    const child = spawn(exe, [], {
      cwd: entry.path,
      detached: true,
      stdio: "ignore",
      windowsHide: false,
    });
    child.on("error", (err) => {
      void err;
    });
    child.unref();
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}
