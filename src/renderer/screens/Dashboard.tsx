import { useEffect, useMemo, useState } from "react";
import { Search, Gamepad2, Star, Clock, HardDrive } from "lucide-react";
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
    installs,
    serverById,
  } = useStore();

  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<SortKey>("active");
  const [expansion, setExpansion] = useState<string | null>(null);
  const [ruleset, setRuleset] = useState<string | null>(null);
  const [englishOnly, setEnglishOnly] = useState(false);
  const [blizzlikeOnly, setBlizzlikeOnly] = useState(false);
  const [installOnly, setInstallOnly] = useState(false);
  const [onlineOnly, setOnlineOnly] = useState(false);
  const [favouritesOnly, setFavouritesOnly] = useState(false);
  const [playableOnly, setPlayableOnly] = useState(false);
  const [localClients, setLocalClients] = useState<Set<string>>(new Set());

  // Which client versions exist on this PC (Shared Game Library).
  useEffect(() => {
    const timer = window.setTimeout(() => {
      void bridge.listClients().then((res) => {
        if (res.ok && res.value) {
          setLocalClients(new Set(res.value.map((c) => c.client).filter((c): c is string => !!c)));
        }
      });
    }, 0);
    return () => window.clearTimeout(timer);
  }, []);

  const favouriteIds = useMemo(() => new Set(settings?.favouriteServerIds ?? []), [settings]);
  const recentInstalls = useMemo(
    () =>
      [...installs]
        .filter((i) => i.lastPlayedAt !== null)
        .sort((a, b) => (b.lastPlayedAt ?? 0) - (a.lastPlayedAt ?? 0))
        .slice(0, 3),
    [installs],
  );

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
      if (favouritesOnly && !favouriteIds.has(s.id)) return false;
      if (
        playableOnly &&
        !s.expansions.some((e) => localClients.has(e.client)) &&
        !s.realms.some((r) => localClients.has(r.client))
      )
        return false;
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
    favouritesOnly,
    favouriteIds,
    playableOnly,
    localClients,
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
        <section className="panel dashboard-hero" aria-label="RealmDeck overview">
          <div className="row" style={{ gap: 18, flexWrap: "wrap" }}>
            <div className="grow">
              <div className="row" style={{ gap: 8 }}>
                <strong style={{ fontSize: 18 }}>Welcome to RealmDeck</strong>
                <span className="chip gold">Your World of Warcraft Realm Manager</span>
              </div>
              <p className="small muted mt-1" style={{ maxWidth: 640 }}>
                Discover, install, manage and switch between World of Warcraft private servers from
                one application — game files stay on your PC, always under your control.
              </p>
            </div>
            <div className="row" style={{ gap: 8 }}>
              <button className="btn btn-primary btn-sm" onClick={() => navigate("discover")}>
                <Search size={14} /> Scan my PC
              </button>
              <button className="btn btn-sm" onClick={() => navigate("wizard", {})}>
                <Gamepad2 size={14} /> Quick install
              </button>
            </div>
          </div>
          <div className="row mt-2" style={{ gap: 8, flexWrap: "wrap" }}>
            <span className="chip muted">
              <Gamepad2 size={12} /> {installs.length} installed
            </span>
            <span className="chip muted">
              <Star size={12} /> {favouriteIds.size} favourite{favouriteIds.size === 1 ? "" : "s"}
            </span>
            <button className="chip blue" onClick={() => navigate("storage")}>
              <HardDrive size={12} /> Storage overview
            </button>
            <button className="chip blue" onClick={() => navigate("clients")}>
              Shared clients
            </button>
          </div>
          {recentInstalls.length > 0 && (
            <div className="row mt-2" style={{ gap: 8, flexWrap: "wrap", alignItems: "center" }}>
              <span className="small faint">
                <Clock size={12} /> Recently played:
              </span>
              {recentInstalls.map((i) => (
                <button
                  key={i.id}
                  className="filter-toggle"
                  onClick={() => navigate("library")}
                  title={i.path}
                >
                  {serverById(i.serverId)?.name ?? i.client}
                </button>
              ))}
            </div>
          )}
        </section>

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
          <button
            className={`filter-toggle ${favouritesOnly ? "on" : ""}`}
            onClick={() => setFavouritesOnly(!favouritesOnly)}
            aria-pressed={favouritesOnly}
          >
            Favourites only
          </button>
          {localClients.size > 0 && (
            <button
              className={`filter-toggle ${playableOnly ? "on" : ""}`}
              onClick={() => setPlayableOnly(!playableOnly)}
              aria-pressed={playableOnly}
              title="Servers whose required client already exists on this PC"
            >
              Playable with my files ({localClients.size} client{localClients.size === 1 ? "" : "s"}
              )
            </button>
          )}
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
