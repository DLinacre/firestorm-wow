/**
 * Statistics adapters.
 *
 * Each adapter knows how to extract live realm data from ONE official source
 * of a specific server project. Adapters are whitelisted by id in the
 * catalogue validator — a catalogue entry can only *reference* an adapter,
 * it can never ship parsing code, regexes or commands of its own.
 *
 * Rules honoured by every adapter:
 *  - only official sources are used (no invented numbers, no Discord counts);
 *  - a realm's count is only reported when the source actually prints one;
 *  - status is only "online" when the source positively indicates it —
 *    a responding website alone never implies the realm is up.
 */
import type { RealmStatus, StatsConfig } from "../types";
import { htmlToText, parseCount, squash } from "./text";

export interface AdapterContext {
  /** Fetch a URL and return its body as text. */
  fetchText(url: string): Promise<string>;
}

export interface AdapterRealmStat {
  realmId: string;
  online: number | null;
  status: RealmStatus;
  note?: string;
}

export interface AdapterResult {
  networkOnline: number | null;
  realms: AdapterRealmStat[];
}

export type StatsAdapter = (ctx: AdapterContext, config: StatsConfig) => Promise<AdapterResult>;

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function realmEntries(config: StatsConfig): Array<[string, string]> {
  return Object.entries(config.realmMap ?? {});
}

/** Bound a haystack by the next mapped label so realms cannot bleed together. */
function windowAfter(text: string, label: string, labels: string[], size = 260): string {
  const idx = text.indexOf(label);
  if (idx < 0) return "";
  let end = idx + label.length + size;
  for (const other of labels) {
    if (other === label) continue;
    const o = text.indexOf(other, idx + label.length);
    if (o >= 0 && o < end) end = o;
  }
  return text.slice(idx, end);
}

/* ------------------------------------------------------------------ */

const warmaneHome: StatsAdapter = async (ctx, config) => {
  const text = squash(htmlToText(await ctx.fetchText(config.sourceUrl)));
  const realms: AdapterRealmStat[] = realmEntries(config).map(([realmId, label]) => {
    const m = text.match(new RegExp(`${escapeRegExp(label)}\\s+(\\d[\\d,]*)\\s*players`, "i"));
    const online = parseCount(m?.[1]);
    if (online === null) return { realmId, online: null, status: "unknown" as RealmStatus };
    return {
      realmId,
      online,
      status: online > 0 ? ("online" as RealmStatus) : ("unknown" as RealmStatus),
    };
  });
  const total = text.match(/Total players online:\s*([\d,]+)/i);
  return { networkOnline: parseCount(total?.[1]), realms };
};

const firestormRealms: StatsAdapter = async (ctx, config) => {
  const text = squash(htmlToText(await ctx.fetchText(config.sourceUrl)));
  const realms: AdapterRealmStat[] = realmEntries(config).map(([realmId, label]) => {
    // "Silvermoon 3500 connected players"
    const countMatch = text.match(
      new RegExp(`${escapeRegExp(label)}\\s+([\\d,]+)\\s+connected players`, "i"),
    );
    const online = parseCount(countMatch?.[1]);
    if (online !== null) {
      return {
        realmId,
        online,
        status: online > 0 ? ("online" as RealmStatus) : ("unknown" as RealmStatus),
      };
    }
    // Archive realms: "Online PvE x3 Sylvanas" — an explicit status, no count.
    const idx = text.indexOf(label);
    if (idx >= 0) {
      const before = text.slice(Math.max(0, idx - 100), idx);
      if (/\bOnline\b/i.test(before) || /online since/i.test(before)) {
        return { realmId, online: null, status: "online" as RealmStatus };
      }
    }
    return { realmId, online: null, status: "unknown" as RealmStatus };
  });

  let networkOnline: number | null = null;
  if (config.totalUrl) {
    const totalText = squash(htmlToText(await ctx.fetchText(config.totalUrl)));
    const m = totalText.match(/([\d,]+)\s*Players online/i);
    networkOnline = parseCount(m?.[1]);
  }
  return { networkOnline, realms };
};

const whitemaneHome: StatsAdapter = async (ctx, config) => {
  const text = squash(htmlToText(await ctx.fetchText(config.sourceUrl)));
  const labels = realmEntries(config).map(([, label]) => label);
  const realms: AdapterRealmStat[] = realmEntries(config).map(([realmId, label]) => {
    const slice = windowAfter(text, label, labels, 300);
    if (!slice) return { realmId, online: null, status: "unknown" as RealmStatus };
    if (/Coming Soon/i.test(slice)) {
      return { realmId, online: null, status: "unknown" as RealmStatus, note: "Coming soon" };
    }
    if (/Offline/i.test(slice)) {
      return { realmId, online: null, status: "offline" as RealmStatus };
    }
    const isBeta = /Beta Online/i.test(slice);
    const isOnline = /\bOnline\b/i.test(slice);
    if (!isOnline && !isBeta) return { realmId, online: null, status: "unknown" as RealmStatus };
    const countMatch = slice.match(/(\d[\d,]*)\s*Players online now/i);
    const online = parseCount(countMatch?.[1]);
    return {
      realmId,
      // A printed "0" is treated as unavailable (placeholder counters exist);
      // the explicit status word is what the source actually reports.
      online: online !== null && online > 0 ? online : null,
      status: "online",
      note: isBeta ? "Beta" : undefined,
    };
  });

  const totalMatch = text.match(/([\d,]+)\s*players online(?! now)/i);
  return { networkOnline: parseCount(totalMatch?.[1]), realms };
};

const sirusRealmsApi: StatsAdapter = async (ctx, config) => {
  const raw = await ctx.fetchText(config.sourceUrl);
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    throw new Error("Sirus status API did not return JSON");
  }
  if (!Array.isArray(data)) throw new Error("Sirus status API returned an unexpected shape");
  const entries = data.filter(
    (e): e is { name?: unknown; is_live?: unknown } => typeof e === "object" && e !== null,
  );
  const realms: AdapterRealmStat[] = realmEntries(config).map(([realmId, label]) => {
    const hit = entries.find(
      (e) =>
        typeof e.name === "string" &&
        (e.name.toLowerCase() === label.toLowerCase() ||
          e.name.toLowerCase().startsWith(label.toLowerCase() + " ")),
    );
    if (!hit) return { realmId, online: null, status: "unknown" as RealmStatus };
    const live = hit.is_live === true;
    return {
      realmId,
      online: null, // the API publishes availability, not counts
      status: live ? ("online" as RealmStatus) : ("offline" as RealmStatus),
      note: "Availability from official API; player count not published",
    };
  });
  return { networkOnline: null, realms };
};

const wowcircleStat: StatsAdapter = async (ctx, config) => {
  const text = squash(htmlToText(await ctx.fetchText(config.sourceUrl)));
  const realms: AdapterRealmStat[] = realmEntries(config).map(([realmId, label]) => {
    const m = text.match(new RegExp(`${escapeRegExp(label)}\\s+Online:\\s*([\\d,]+)`, "i"));
    const online = parseCount(m?.[1]);
    if (online === null) return { realmId, online: null, status: "unknown" as RealmStatus };
    return {
      realmId,
      online,
      status: online > 0 ? ("online" as RealmStatus) : ("unknown" as RealmStatus),
    };
  });
  return { networkOnline: null, realms };
};

const chromieStatus: StatsAdapter = async (ctx, config) => {
  const text = squash(htmlToText(await ctx.fetchText(config.sourceUrl)));
  const m = text.match(/There are\s+([\d,]+)\s+players online/i);
  const online = parseCount(m?.[1]);
  const realms: AdapterRealmStat[] = realmEntries(config).map(([realmId]) => ({
    realmId,
    online: online !== null && online > 0 ? online : null,
    status: online !== null && online > 0 ? ("online" as RealmStatus) : ("unknown" as RealmStatus),
  }));
  return { networkOnline: online !== null && online > 0 ? online : null, realms };
};

const tauriStatus: StatsAdapter = async (ctx, config) => {
  const raw = (await ctx.fetchText(config.sourceUrl)).replace(/\r/g, "");
  const lines = raw
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);

  // Strategy 1: line-oriented records shaped
  // "<id>\n<name>\n<short>\n<ip>\n<port>\n<players>\n<Online|Offline>\n..."
  // The status line anchors the record so numeric fields (ids, ports,
  // counts) can never be mistaken for record boundaries.
  const records: Array<{ name: string; players: number | null; status: RealmStatus }> = [];
  if (lines.length >= 7) {
    lines.forEach((l, i) => {
      if (!/^(Online|Offline)$/i.test(l)) return;
      if (i < 6) return; // not enough preceding fields for a full record
      const name = lines[i - 5];
      if (!name || /^\d+$/.test(name)) return; // must be a real name
      const playersRaw = lines[i - 1] ?? "";
      const players = /^\d+$/.test(playersRaw) ? Number.parseInt(playersRaw, 10) : null;
      records.push({
        name,
        players,
        status: /^Online$/i.test(l) ? "online" : "offline",
      });
    });
  }

  // Strategy 2: flattened single-line text — status only (counts are ambiguous).
  if (records.length === 0) {
    const flat = squash(raw);
    const statuses: Array<{ name: string; status: RealmStatus }> = [];
    for (const [, label] of realmEntries(config)) {
      const slice = windowAfter(
        flat,
        label,
        realmEntries(config).map(([, l]) => l),
        120,
      );
      const m = slice.match(/\b(Online|Offline)\b/i);
      if (m) statuses.push({ name: label, status: /^online$/i.test(m[1]!) ? "online" : "offline" });
    }
    const realms: AdapterRealmStat[] = realmEntries(config).map(([realmId, label]) => {
      const hit = statuses.find((s) => s.name === label);
      return {
        realmId,
        online: null,
        status: hit?.status ?? ("unknown" as RealmStatus),
        note: hit ? "Player count unavailable in this source" : undefined,
      };
    });
    return { networkOnline: null, realms };
  }

  const realms: AdapterRealmStat[] = realmEntries(config).map(([realmId, label]) => {
    const hit = records.find(
      (rec) =>
        rec.name.toLowerCase() === label.toLowerCase() ||
        rec.name.toLowerCase().startsWith(label.toLowerCase()),
    );
    if (!hit) return { realmId, online: null, status: "unknown" as RealmStatus };
    return {
      realmId,
      online: hit.players,
      status:
        hit.status === "online" && hit.players !== null && hit.players === 0
          ? "unknown"
          : hit.status,
    };
  });
  return { networkOnline: null, realms };
};

const ultimowowStatus: StatsAdapter = async (ctx, config) => {
  const text = squash(htmlToText(await ctx.fetchText(config.sourceUrl)));
  const realms: AdapterRealmStat[] = realmEntries(config).map(([realmId, label]) => {
    const m = text.match(
      new RegExp(`${escapeRegExp(label)}[^|]{0,40}\\|\\s*(Online|Offline)`, "i"),
    );
    if (!m) return { realmId, online: null, status: "unknown" as RealmStatus };
    const status: RealmStatus = /^online$/i.test(m[1]!) ? "online" : "offline";
    return { realmId, online: null, status, note: "Player count not published by the server" };
  });
  return { networkOnline: null, realms };
};

export const ADAPTERS: Record<string, StatsAdapter> = {
  "warmane-home": warmaneHome,
  "firestorm-realms": firestormRealms,
  "whitemane-home": whitemaneHome,
  "sirus-realms-api": sirusRealmsApi,
  "wowcircle-stat": wowcircleStat,
  "chromie-status": chromieStatus,
  "tauri-status": tauriStatus,
  "ultimowow-status": ultimowowStatus,
};

export function getAdapter(id: string): StatsAdapter | null {
  return ADAPTERS[id] ?? null;
}
