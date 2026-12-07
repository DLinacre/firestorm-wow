/**
 * Catalogue store: loads the bundled catalogue, optionally upgrades to a
 * newer copy fetched from the project's GitHub repository, and always
 * validates before accepting remote data.
 */
import fs from "node:fs/promises";
import path from "node:path";
import { parseCatalogue } from "../shared/catalogue/validate";
import type { Catalogue } from "../shared/types";
import { assertSafeHttpsUrl } from "../shared/util/urls";

export interface CatalogueStoreOptions {
  /** Directory containing the bundled servers.json. */
  bundledDir: string;
  /** Writable directory for a fetched remote copy. */
  dataDir: string;
  fetchImpl?: typeof fetch;
}

function versionKey(v: string): string {
  // ISO dates sort lexicographically; fall back to the raw string.
  return /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : v;
}

export class CatalogueStore {
  private bundled: Catalogue | null = null;
  private remote: Catalogue | null = null;
  private readonly fetchImpl: typeof fetch;

  constructor(private readonly opts: CatalogueStoreOptions) {
    this.fetchImpl = opts.fetchImpl ?? fetch;
  }

  private get remoteFile(): string {
    return path.join(this.opts.dataDir, "catalogue-remote.json");
  }

  async loadBundled(): Promise<Catalogue> {
    if (this.bundled) return this.bundled;
    const file = path.join(this.opts.bundledDir, "servers.json");
    const text = await fs.readFile(file, "utf8");
    this.bundled = parseCatalogue(text);
    return this.bundled;
  }

  private async loadRemoteFile(): Promise<Catalogue | null> {
    if (this.remote) return this.remote;
    try {
      const text = await fs.readFile(this.remoteFile, "utf8");
      this.remote = parseCatalogue(text);
      return this.remote;
    } catch {
      return null;
    }
  }

  /** The catalogue in use: remote copy when it is valid and newer. */
  async get(): Promise<{ catalogue: Catalogue; source: "bundled" | "remote" }> {
    const bundled = await this.loadBundled();
    const remote = await this.loadRemoteFile();
    if (remote && versionKey(remote.catalogueVersion) > versionKey(bundled.catalogueVersion)) {
      return { catalogue: remote, source: "remote" };
    }
    return { catalogue: bundled, source: "bundled" };
  }

  /**
   * Fetch the catalogue from the project's GitHub repository, validate it,
   * and store it when it is newer than what we have.
   */
  async checkForUpdate(): Promise<{ updateAvailable: boolean; url?: string; error?: string }> {
    const bundled = await this.loadBundled();
    const url = bundled.remoteUrl;
    try {
      assertSafeHttpsUrl(url);
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 15_000);
      let text: string;
      try {
        const res = await this.fetchImpl(url, {
          signal: controller.signal,
          headers: {
            "user-agent": "WoW-Private-Server-Hub/1.0 (+https://github.com/DLinacre/firestorm-wow)",
          },
        });
        if (!res.ok) return { updateAvailable: false, error: `HTTP ${res.status}` };
        text = await res.text();
      } finally {
        clearTimeout(timer);
      }
      const incoming = parseCatalogue(text);
      if (versionKey(incoming.catalogueVersion) > versionKey(bundled.catalogueVersion)) {
        await fs.mkdir(path.dirname(this.remoteFile), { recursive: true });
        const tmp = this.remoteFile + ".tmp";
        await fs.writeFile(tmp, text, "utf8");
        await fs.rename(tmp, this.remoteFile);
        this.remote = incoming;
        return { updateAvailable: true, url };
      }
      return { updateAvailable: false, url };
    } catch (e) {
      return { updateAvailable: false, error: e instanceof Error ? e.message : String(e) };
    }
  }
}
