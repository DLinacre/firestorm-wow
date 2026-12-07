/**
 * Shared Game Library store: the inventory of physical client folders
 * RealmDeck knows about, persisted as clients.json (atomic writes).
 *
 * Game files themselves are never moved or uploaded — this is a local
 * index only.
 */
import fs from "node:fs/promises";
import path from "node:path";
import { clientIdFromFingerprint, type ClientRecord } from "../shared/clients/rules";
import { buildDetectionReport, type DetectionReport } from "../shared/scan/report";

interface ClientsFile {
  version: 1;
  clients: ClientRecord[];
}

export class ClientStore {
  private readonly file: string;
  private cache: ClientRecord[] | null = null;
  private writeQueue: Promise<void> = Promise.resolve();

  constructor(dataDir: string) {
    this.file = path.join(dataDir, "clients.json");
  }

  private async load(): Promise<ClientRecord[]> {
    if (this.cache) return this.cache;
    try {
      const raw = await fs.readFile(this.file, "utf8");
      const parsed = JSON.parse(raw) as ClientsFile;
      this.cache = Array.isArray(parsed.clients) ? parsed.clients : [];
    } catch {
      this.cache = [];
    }
    return this.cache;
  }

  private async persist(): Promise<void> {
    const data: ClientsFile = { version: 1, clients: this.cache ?? [] };
    const tmp = `${this.file}.${process.pid}.tmp`;
    await fs.mkdir(path.dirname(this.file), { recursive: true });
    this.writeQueue = this.writeQueue.then(async () => {
      await fs.writeFile(tmp, JSON.stringify(data, null, 2), "utf8");
      await fs.rename(tmp, this.file);
    });
    await this.writeQueue;
  }

  async list(): Promise<ClientRecord[]> {
    return [...(await this.load())].filter((c) => !c.ignored);
  }

  async listIncludingIgnored(): Promise<ClientRecord[]> {
    return [...(await this.load())];
  }

  async get(id: string): Promise<ClientRecord | null> {
    return (await this.load()).find((c) => c.id === id) ?? null;
  }

  async findByPath(folder: string): Promise<ClientRecord | null> {
    const resolved = path.resolve(folder);
    const cmp = (p: string) => (process.platform === "win32" ? p.toLowerCase() : p);
    return (await this.load()).find((c) => cmp(path.resolve(c.path)) === cmp(resolved)) ?? null;
  }

  /**
   * Register (or refresh) a client from a detection report.
   * Refuses incomplete installations — questionable folders are never
   * registered automatically.
   */
  async register(
    report: DetectionReport,
    opts: { originalProtected?: boolean } = {},
  ): Promise<ClientRecord> {
    if (report.status === "incomplete-installation") {
      throw new Error("This folder is not a complete game installation and cannot be registered.");
    }
    const existing = await this.findByPath(report.path);
    const record: ClientRecord = {
      id: existing?.id ?? clientIdFromFingerprint(report.fingerprint),
      path: report.path,
      expansion: report.expansion,
      client: report.client,
      build: report.build,
      fingerprint: report.fingerprint,
      approxSizeBytes: report.approxSizeBytes,
      verifiedAt: Date.now(),
      originalProtected: opts.originalProtected ?? existing?.originalProtected ?? false,
      ignored: false,
      label: existing?.label,
    };
    const all = await this.load();
    const idx = all.findIndex((c) => c.path === record.path);
    if (idx >= 0) all[idx] = record;
    else all.push(record);
    await this.persist();
    return record;
  }

  async setIgnored(id: string, ignored: boolean): Promise<void> {
    const all = await this.load();
    const rec = all.find((c) => c.id === id);
    if (!rec) throw new Error("Client not found.");
    rec.ignored = ignored;
    await this.persist();
  }

  /**
   * Remove a client record. Never deletes game files — callers must not
   * pass deleteFiles here; folder deletion belongs to the install flow
   * with its own confirmation.
   */
  async remove(id: string): Promise<void> {
    const all = await this.load();
    const idx = all.findIndex((c) => c.id === id);
    if (idx < 0) throw new Error("Client not found.");
    all.splice(idx, 1);
    await this.persist();
  }

  /** Quick re-verification: does the folder still exist and match? */
  async verify(id: string): Promise<{ ok: boolean; message: string }> {
    const rec = await this.get(id);
    if (!rec) return { ok: false, message: "Client record not found." };
    try {
      await fs.access(rec.path);
    } catch {
      return { ok: false, message: `Folder no longer exists: ${rec.path}` };
    }
    const report = await buildDetectionReport(rec.path);
    if (report.status === "incomplete-installation") {
      return { ok: false, message: `Installation at ${rec.path} is incomplete or damaged.` };
    }
    if (rec.client && report.client && rec.client !== report.client) {
      return {
        ok: false,
        message: `Client changed: expected ${rec.client}, now detected ${report.client}.`,
      };
    }
    // Refresh the record with fresh evidence.
    await this.register(report, { originalProtected: rec.originalProtected });
    return { ok: true, message: `Verified ${rec.path}.` };
  }
}

/** Build a report for a folder (used by IPC before registering). */
export async function reportFor(
  folder: string,
  servers?: import("../shared/types").Server[],
): Promise<DetectionReport> {
  return buildDetectionReport(folder, { servers });
}
