import { useMemo, useState } from "react";
import { useStore } from "../lib/store";
import { ServerCard } from "../components/ServerCard";
import { aggregateStatus, networkOnline } from "../lib/serverView";
import { bridge } from "../lib/bridge";
import { rateNumber, timeAgo } from "../lib/format";
import type { Server } from "@shared/types";

type SortKey = "active" | "xp" | "expansion" | "blizzlike" | "name";

const SORTS: { key: SortKey; label: string }[] = [
  { key: "active", label: "Most active" },
  { key: "xp", label: "Lowest XP rate" },
  { key: "expansion", label: "Expansion" },
  { key: "blizzlike", label: "Blizzlike first" },
  { key: "name", label: "Name A–Z" },
];

const BLIZZLIKE_ORDER: Record<string, number> = {
  blizzlike: 0,
  "mostly-blizzlike": 1,
  custom: 2,
  unknown: 3,
};

function firstRate(server: Server): number | null {
  let best: number | null = null;
  for (const realm of server.realms) {
    const n = rateNumber(realm.xpRate);
    if (n !== null && (best === null || n < best)) best = n;
  }
  return best;
}

export function Dashboard() {
  const {
    catalogue,
    stats,
    statsLoading,
    statsError,
    refreshStats,
    navigate,
    compare,
    settings,
    toast,
  } = useStore();

  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<SortKey>("active");
  const [expansion, setExpansion] = useState<string | null>(null);
  const [ruleset, setRuleset] = useState<string | null>(null);
  const [englishOnly, setEnglishOnly] = useState(false);
  const [blizzlikeOnly, setBlizzlikeOnly] = useState(false);
  const [installOnly, setInstallOnly] = useState(false);
  const [onlineOnly, setOnlineOnly] = useState(false);

  const servers = useMemo(() => catalogue?.servers ?? [], [catalogue]);
  const closed = useMemo(() => catalogue?.closedServers ?? [], [catalogue]);

  const expansions = useMemo(() => {
    const set = new Set<string>();
    for (const s of servers) for (const e of s.expansions) set.add(e.name);
    return [...set].sort();
  }, [servers]);

  const rulesets = useMemo(() => {
    const set = new Set<string>();
    for (const s of servers) for (const r of s.realms) if (r.type) set.add(r.type);
    return [...set].sort();
  }, [servers]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    let list = servers.filter((s) => {
      if (q) {
        const haystack = [
          s.name,
          s.tagline,
          s.description,
          s.website,
          ...s.expansions.map((e) => e.name),
        ]
          .join(" ")
          .toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      if (expansion && !s.expansions.some((e) => e.name === expansion)) return false;
      if (ruleset && !s.realms.some((r) => (r.type ?? "").toLowerCase() === ruleset.toLowerCase()))
        return false;
      if (englishOnly && !s.languages.some((l) => l.toLowerCase().startsWith("en"))) return false;
      if (
        blizzlikeOnly &&
        !(
          s.blizzlike.classification === "blizzlike" ||
          s.blizzlike.classification === "mostly-blizzlike"
        )
      )
        return false;
      if (installOnly && s.installSupport === "manual") return false;
      if (onlineOnly && aggregateStatus(s, stats[s.id]) !== "online") return false;
      return true;
    });

    list = [...list].sort((a, b) => {
      switch (sort) {
        case "active": {
          const av = networkOnline(stats[a.id]);
          const bv = networkOnline(stats[b.id]);
          if (av === null && bv === null) return a.name.localeCompare(b.name);
          if (av === null) return 1;
          if (bv === null) return -1;
          return bv - av;
        }
        case "xp": {
          const av = firstRate(a);
          const bv = firstRate(b);
          if (av === null && bv === null) return a.name.localeCompare(b.name);
          if (av === null) return 1;
          if (bv === null) return -1;
          return av - bv;
        }
        case "expansion":
          return (a.expansions[0]?.name ?? "zzz").localeCompare(b.expansions[0]?.name ?? "zzz");
        case "blizzlike":
          return (
            (BLIZZLIKE_ORDER[a.blizzlike.classification] ?? 3) -
            (BLIZZLIKE_ORDER[b.blizzlike.classification] ?? 3)
          );
        default:
          return a.name.localeCompare(b.name);
      }
    });
    return list;
  }, [
    servers,
    stats,
    query,
    sort,
    expansion,
    ruleset,
    englishOnly,
    blizzlikeOnly,
    installOnly,
    onlineOnly,
  ]);

  const showClosed = settings?.showClosedServers ?? true;
  const anyLive = Object.values(stats).some((s) => s.networkOnline !== null);

  const onRefresh = async () => {
    await refreshStats(true);
    toast("Statistics refresh requested.", "info");
  };

  return (
    <>
      <header className="topbar">
        <h1>Active private servers</h1>
        <span className="chip muted">{servers.length} in catalogue</span>
        <div className="spacer" />
        {compare.length > 0 && (
          <button className="btn btn-ghost btn-sm" onClick={() => navigate("compare")}>
            Compare ({compare.length})
          </button>
        )}
        <button className="btn btn-sm" onClick={() => void onRefresh()} disabled={statsLoading}>
          {statsLoading ? "Refreshing…" : "↻ Refresh statistics"}
        </button>
      </header>

      <div className="content">
        {statsError && !anyLive && (
          <div className="banner warn mb-2">
            <span aria-hidden="true">⚠</span>
            <div>
              <strong>Live statistics temporarily unavailable.</strong> The server list below is
              still accurate; population figures could not be fetched right now.{" "}
              <button className="btn btn-ghost btn-sm" onClick={() => void onRefresh()}>
                Try again
              </button>
            </div>
          </div>
        )}

        <div className="toolbar">
          <input
            className="search-input"
            type="search"
            placeholder="Search servers, expansions, countries…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            aria-label="Search servers"
          />
          <label className="row small faint" style={{ gap: 6 }}>
            Sort
            <select
              className="select"
              value={sort}
              onChange={(e) => setSort(e.target.value as SortKey)}
            >
              {SORTS.map((s) => (
                <option key={s.key} value={s.key}>
                  {s.label}
                </option>
              ))}
            </select>
          </label>
        </div>

        <div className="filter-row">
          <span className="filter-label">Expansion</span>
          {expansions.map((name) => (
            <button
              key={name}
              className={`filter-toggle ${expansion === name ? "on" : ""}`}
              onClick={() => setExpansion(expansion === name ? null : name)}
              aria-pressed={expansion === name}
            >
              {name}
            </button>
          ))}
        </div>

        <div className="filter-row">
          <span className="filter-label">Ruleset</span>
          {rulesets.map((name) => (
            <button
              key={name}
              className={`filter-toggle ${ruleset === name ? "on" : ""}`}
              onClick={() => setRuleset(ruleset === name ? null : name)}
              aria-pressed={ruleset === name}
            >
              {name}
            </button>
          ))}
          <span style={{ width: 12 }} />
          <button
            className={`filter-toggle ${englishOnly ? "on" : ""}`}
            onClick={() => setEnglishOnly(!englishOnly)}
            aria-pressed={englishOnly}
          >
            English only
          </button>
          <button
            className={`filter-toggle ${blizzlikeOnly ? "on" : ""}`}
            onClick={() => setBlizzlikeOnly(!blizzlikeOnly)}
            aria-pressed={blizzlikeOnly}
          >
            Blizzlike only
          </button>
          <button
            className={`filter-toggle ${installOnly ? "on" : ""}`}
            onClick={() => setInstallOnly(!installOnly)}
            aria-pressed={installOnly}
          >
            Install support only
          </button>
          <button
            className={`filter-toggle ${onlineOnly ? "on" : ""}`}
            onClick={() => setOnlineOnly(!onlineOnly)}
            aria-pressed={onlineOnly}
          >
            Online now only
          </button>
        </div>

        {filtered.length === 0 ? (
          <div className="empty-state">
            <h3>No servers match those filters</h3>
            <p>Try clearing the search box or toggling a filter back off.</p>
            <button
              className="btn btn-ghost"
              onClick={() => {
                setQuery("");
                setExpansion(null);
                setRuleset(null);
                setEnglishOnly(false);
                setBlizzlikeOnly(false);
                setInstallOnly(false);
                setOnlineOnly(false);
              }}
            >
              Clear all filters
            </button>
          </div>
        ) : (
          <div className="server-grid">
            {filtered.map((s) => (
              <ServerCard key={s.id} server={s} />
            ))}
          </div>
        )}

        <p className="faint small mt-3">
          Population figures are fetched live from each project's official pages, show their source
          and fetch time, and are never estimated. Last full refresh:{" "}
          {(() => {
            const times = Object.values(stats)
              .map((s) => s.fetchedAt)
              .filter((t): t is number => t !== null);
            return times.length > 0 ? timeAgo(Math.max(...times)) : "not yet";
          })()}
          .
        </p>

        {showClosed && closed.length > 0 && (
          <section className="mt-3">
            <div className="panel">
              <h3>Closed servers — do not install</h3>
              <p className="muted small">
                These projects have shut down. They are listed for reference only and are never
                shown as operational.
              </p>
              <table className="data-table mt-1">
                <thead>
                  <tr>
                    <th>Server</th>
                    <th>Closed</th>
                    <th>Notes</th>
                  </tr>
                </thead>
                <tbody>
                  {closed.map((c) => (
                    <tr key={c.id}>
                      <td>
                        <strong>{c.name}</strong>
                      </td>
                      <td>{c.closedOn}</td>
                      <td className="muted small">
                        {c.closureNote}{" "}
                        {c.closureArticle && (
                          <a
                            href={c.closureArticle}
                            onClick={(e) => {
                              e.preventDefault();
                              void bridge.openExternal(c.closureArticle);
                            }}
                          >
                            Source
                          </a>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        )}
      </div>
    </>
  );
}
