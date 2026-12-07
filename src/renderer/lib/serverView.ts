/** Derived display values for a server (status, populations, summaries). */
import type { Realm, Server, ServerStats } from "@shared/types";

export function realmStats(stats: ServerStats | undefined, realmId: string) {
  return stats?.realms.find((r) => r.realmId === realmId) ?? null;
}

export function networkOnline(stats: ServerStats | undefined): number | null {
  return stats?.networkOnline ?? null;
}

export type AggregateStatus = "online" | "offline" | "unknown" | "maintenance";

export function aggregateStatus(server: Server, stats?: ServerStats): AggregateStatus {
  const known = server.realms
    .map((r) => realmStats(stats, r.id))
    .filter((s): s is NonNullable<typeof s> => s !== null);
  if (known.length === 0) return "unknown";
  if (known.some((s) => s.status === "maintenance")) return "maintenance";
  if (known.some((s) => s.status === "online")) return "online";
  if (known.every((s) => s.status === "offline")) return "offline";
  return "unknown";
}

export function isServerOperational(server: Server, stats?: ServerStats): boolean {
  return aggregateStatus(server, stats) === "online";
}

export type PopKind = "count" | "unavailable" | "no-source";

/**
 * - `count`: a live figure fetched from the official source
 * - `no-source`: this project does not publish live totals (or never did)
 * - `unavailable`: the source should have a figure but it could not be fetched
 */
export function populationText(
  server: Server,
  stats: ServerStats | undefined,
): {
  kind: PopKind;
  value: number | null;
} {
  if (!server.stats) return { kind: "no-source", value: null };
  if (stats && stats.networkOnline !== null && !stats.stale)
    return { kind: "count", value: stats.networkOnline };
  if (stats && stats.networkOnline !== null && stats.stale)
    return { kind: "count", value: stats.networkOnline };
  if (stats && stats.ok && stats.networkOnline === null) return { kind: "no-source", value: null };
  return { kind: "unavailable", value: null };
}

export function ratesSummary(server: Server): string {
  const rates: string[] = [];
  for (const realm of server.realms) {
    if (realm.xpRate && !rates.includes(realm.xpRate)) rates.push(realm.xpRate);
    if (rates.length >= 2) break;
  }
  if (rates.length > 0) return rates.join(" · ");
  return server.blizzlike.xpRate || "Not published";
}

export function rulesSummary(server: Server): string {
  const parts: string[] = [];
  if (server.rules.pvp) parts.push("PvP");
  if (server.rules.pve) parts.push("PvE");
  if (server.rules.rp) parts.push("RP");
  return parts.length > 0 ? parts.join(" · ") : "Not published";
}

export function realmTypeSummary(realms: Realm[]): string {
  const types = [
    ...new Set(realms.map((r) => r.type).filter((t): t is NonNullable<typeof t> => t !== null)),
  ];
  return types.length > 0 ? types.join(" · ") : "Not published";
}

export function installLabel(server: Server): { text: string; tone: "gold" | "blue" | "muted" } {
  if (server.installSupport === "automated") return { text: "Direct install", tone: "gold" };
  if (server.installSupport === "guided") return { text: "Guided install", tone: "blue" };
  if (server.installSupport === "manual") return { text: "Manual install", tone: "muted" };
  return { text: "Launcher required", tone: "muted" };
}

/** How statistics for this server are classified for display. */
export function basisLabel(basis: string): { text: string; tone: "green" | "blue" | "gold" } {
  if (basis === "official-reported") return { text: "Official source data", tone: "green" };
  if (basis === "independent") return { text: "Independent source", tone: "blue" };
  return { text: "Estimated figure", tone: "gold" };
}
