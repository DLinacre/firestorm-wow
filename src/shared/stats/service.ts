/**
 * Statistics service: fetches every configured source through its adapter,
 * applies per-source caching and request throttling, and always attaches
 * source attribution and freshness metadata to the result.
 */
import type { Catalogue, Server, ServerStats, StatSource } from "../types";
import { getAdapter, type AdapterContext } from "./adapters";

export interface StatsServiceOptions {
  /** Injectable for tests. Defaults to global fetch with a timeout. */
  fetchText?: (url: string) => Promise<string>;
  now?: () => number;
  /** How long a successful fetch stays fresh. Default 2 minutes. */
  ttlMs?: number;
  /** Minimum gap between requests to the same host. Default 60 seconds. */
  minIntervalMs?: number;
  /** Even a manual refresh may not hit the same host more often than this. */
  forceMinIntervalMs?: number;
  /** Hard cap on response size. Default 2 MB. */
  maxBytes?: number;
}

const DEFAULTS = {
  ttlMs: 2 * 60 * 1000,
  minIntervalMs: 60 * 1000,
  forceMinIntervalMs: 10 * 1000,
  maxBytes: 2 * 1024 * 1024,
};

async function defaultFetchText(url: string, maxBytes: number): Promise<string> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15_000);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      redirect: "follow",
      headers: {
        "user-agent": "WoW-Private-Server-Hub/1.0 (+https://github.com/DLinacre/firestorm-wow)",
      },
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const buf = await res.arrayBuffer();
    if (buf.byteLength > maxBytes) throw new Error("response too large");
    return new TextDecoder("utf-8").decode(buf);
  } finally {
    clearTimeout(timer);
  }
}

function hostOf(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}

interface CacheEntry {
  stats: ServerStats;
  fetchedAt: number;
}

export class StatsService {
  private readonly fetchTextImpl: (url: string) => Promise<string>;
  private readonly now: () => number;
  private readonly ttlMs: number;
  private readonly minIntervalMs: number;
  private readonly forceMinIntervalMs: number;
  private readonly cache = new Map<string, CacheEntry>();
  private readonly lastHitAt = new Map<string, number>();
  private readonly inFlight = new Map<string, Promise<ServerStats>>();

  constructor(opts: StatsServiceOptions = {}) {
    const maxBytes = opts.maxBytes ?? DEFAULTS.maxBytes;
    this.fetchTextImpl = opts.fetchText ?? ((url) => defaultFetchText(url, maxBytes));
    this.now = opts.now ?? Date.now;
    this.ttlMs = opts.ttlMs ?? DEFAULTS.ttlMs;
    this.minIntervalMs = opts.minIntervalMs ?? DEFAULTS.minIntervalMs;
    this.forceMinIntervalMs = opts.forceMinIntervalMs ?? DEFAULTS.forceMinIntervalMs;
  }

  private sourceFor(server: Server): StatSource {
    if (server.stats) {
      return { label: server.stats.label, url: server.stats.sourceUrl, basis: server.stats.basis };
    }
    return {
      label: "No public statistics published by this server",
      url: server.website,
      basis: "official-reported",
    };
  }

  private failure(server: Server, error: string): ServerStats {
    const cached = this.cache.get(server.id);
    if (cached) {
      return {
        ...cached.stats,
        stale: true,
        ok: false,
        error,
        fetchedAt: cached.fetchedAt,
      };
    }
    return {
      serverId: server.id,
      fetchedAt: null,
      stale: false,
      ok: false,
      error,
      source: this.sourceFor(server),
      networkOnline: null,
      realms: (server.realms ?? []).map((r) => ({
        realmId: r.id,
        online: null,
        status: "unknown" as const,
      })),
    };
  }

  private async fetchServer(server: Server, force: boolean): Promise<ServerStats> {
    if (!server.stats) {
      // No public source: report honestly rather than inventing anything.
      return {
        serverId: server.id,
        fetchedAt: null,
        stale: false,
        ok: true,
        source: this.sourceFor(server),
        networkOnline: null,
        realms: server.realms.map((r) => ({
          realmId: r.id,
          online: null,
          status: "unknown" as const,
        })),
      };
    }

    const cfg = server.stats;
    const adapter = getAdapter(cfg.adapter);
    if (!adapter) return this.failure(server, `Unknown statistics adapter "${cfg.adapter}"`);

    const urls = [cfg.sourceUrl, ...(cfg.totalUrl ? [cfg.totalUrl] : [])];
    const now = this.now();

    // Freshness + throttling checks across every URL this server needs.
    const cached = this.cache.get(server.id);
    if (!force && cached && now - cached.fetchedAt < this.ttlMs) {
      return { ...cached.stats, stale: false };
    }
    const interval = force ? this.forceMinIntervalMs : this.minIntervalMs;
    for (const url of urls) {
      const last = this.lastHitAt.get(hostOf(url)) ?? 0;
      if (now - last < interval) {
        if (cached) return { ...cached.stats, stale: now - cached.fetchedAt >= this.ttlMs };
        return this.failure(server, "Rate limit — retry shortly for live statistics");
      }
    }

    const ctx: AdapterContext = {
      fetchText: async (url) => {
        this.lastHitAt.set(hostOf(url), this.now());
        return this.fetchTextImpl(url);
      },
    };

    try {
      const result = await adapter(ctx, cfg);
      const fetchedAt = this.now();
      const stats: ServerStats = {
        serverId: server.id,
        fetchedAt,
        stale: false,
        ok: true,
        source: this.sourceFor(server),
        networkOnline: result.networkOnline,
        realms: server.realms.map((r) => {
          const hit = result.realms.find((x) => x.realmId === r.id);
          return {
            realmId: r.id,
            online: hit?.online ?? null,
            status: hit?.status ?? "unknown",
            note: hit?.note,
          };
        }),
      };
      this.cache.set(server.id, { stats, fetchedAt });
      return stats;
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      return this.failure(server, `Live statistics temporarily unavailable (${message})`);
    }
  }

  /**
   * Refresh one or more servers. Concurrent calls for the same server are
   * coalesced so a shared source is never hit twice at once.
   */
  refresh(
    catalogue: Catalogue,
    serverIds?: string[],
    force = false,
  ): Promise<Record<string, ServerStats>> {
    const wanted = new Set(serverIds ?? catalogue.servers.map((s) => s.id));
    const jobs = catalogue.servers
      .filter((s) => s.status === "active" && wanted.has(s.id))
      .map(async (server) => {
        const key = `${server.id}:${force ? "f" : "s"}`;
        let job = this.inFlight.get(key);
        if (!job) {
          job = this.fetchServer(server, force).finally(() => this.inFlight.delete(key));
          this.inFlight.set(key, job);
        }
        return [server.id, await job] as const;
      });
    return Promise.all(jobs).then((pairs) => Object.fromEntries(pairs));
  }

  /** Read the cached value without hitting the network. */
  peek(serverId: string): ServerStats | null {
    return this.cache.get(serverId)?.stats ?? null;
  }

  /** Age of the cached value in ms, or null. */
  ageMs(serverId: string): number | null {
    const entry = this.cache.get(serverId);
    return entry ? this.now() - entry.fetchedAt : null;
  }
}
