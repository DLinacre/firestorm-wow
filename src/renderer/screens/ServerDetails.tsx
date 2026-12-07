import { useEffect, useState, type CSSProperties } from "react";
import { useStore } from "../lib/store";
import { bridge, isDesktop } from "../lib/bridge";
import { Emblem } from "../components/Emblem";
import { StatusPill } from "../components/ServerCard";
import {
  aggregateStatus,
  basisLabel,
  installLabel,
  populationText,
  ratesSummary,
  realmStats,
  rulesSummary,
} from "../lib/serverView";
import { blizzlikeLabel, formatCount, timeAgo } from "../lib/format";
import type { ConnectionConfig, ServerStats } from "@shared/types";

function connectionSummary(config: ConnectionConfig): string {
  switch (config.type) {
    case "realmlist":
      return `Data/<locale>/realmlist.wtf → ${config.value}`;
    case "config-realmlist":
      return `WTF/Config.wtf → SET realmlist "${config.value}"`;
    case "config-portal":
      return `WTF/Config.wtf → SET portal "${config.value}"`;
    case "launcher":
      return "Set automatically by the official launcher";
    case "guide":
      return "Follow the official connection guide";
    default:
      return "Not published";
  }
}

function StatsBadge({ stats }: { stats: ServerStats }) {
  const basis = basisLabel(stats.source.basis);
  return (
    <>
      <span className={`chip ${basis.tone}`}>{basis.text}</span>
      {stats.stale && <span className="chip gold">Cached (source unreachable)</span>}
    </>
  );
}

export function ServerDetails() {
  const {
    params,
    serverById,
    stats,
    refreshStats,
    statsLoading,
    navigate,
    compare,
    toggleCompare,
    toast,
  } = useStore();
  const server = params.serverId ? serverById(params.serverId) : null;
  const serverStats = params.serverId ? stats[params.serverId] : undefined;
  const [headSizes, setHeadSizes] = useState<Record<string, number | null>>({});

  useEffect(() => {
    if (!server || !isDesktop) return;
    let cancelled = false;
    void (async () => {
      for (const dl of server.clientDownloads) {
        if (dl.kind !== "direct") continue;
        const res = await bridge.headSize(dl.url);
        if (!cancelled && res.ok) setHeadSizes((s) => ({ ...s, [dl.url]: res.value ?? null }));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [server]);

  if (!server) {
    return (
      <>
        <header className="topbar">
          <h1>Server details</h1>
        </header>
        <div className="content">
          <div className="empty-state">
            <h3>That server is no longer in the catalogue</h3>
            <button className="btn btn-primary" onClick={() => navigate("dashboard")}>
              Back to servers
            </button>
          </div>
        </div>
      </>
    );
  }

  const pop = populationText(server, serverStats);
  const status = aggregateStatus(server, serverStats);
  void status;
  const install = installLabel(server);
  const inCompare = compare.includes(server.id);

  const openUrl = async (url: string) => {
    const res = await bridge.openExternal(url);
    if (!res.ok) toast(res.error ?? "Could not open the link.", "error");
  };

  const copyLink = async (url: string) => {
    try {
      await navigator.clipboard.writeText(url);
      toast("Link copied to clipboard.", "success");
    } catch {
      toast("Could not copy — clipboard unavailable in this context.", "error");
    }
  };

  return (
    <>
      <header className="topbar">
        <button className="btn btn-ghost btn-sm" onClick={() => navigate("dashboard")}>
          ← All servers
        </button>
        <h1>{server.name}</h1>
        <div className="spacer" />
        <button
          className="btn btn-sm"
          onClick={() => void refreshStats(true)}
          disabled={statsLoading}
        >
          {statsLoading ? "Refreshing…" : "↻ Refresh"}
        </button>
      </header>

      <div className="content stack" style={{ gap: 20 }}>
        <section
          className="card details-hero"
          style={{ "--accent": server.accent } as CSSProperties}
        >
          <Emblem name={server.name} accent={server.accent} size={84} />
          <div style={{ flex: 1, minWidth: 0 }}>
            <div className="row" style={{ justifyContent: "space-between" }}>
              <h1>{server.name}</h1>
              <span className={`chip ${install.tone}`}>{install.text}</span>
            </div>
            <p className="muted" style={{ marginTop: 6 }}>
              {server.tagline}
            </p>
            <div className="row mt-1">
              <StatusPill server={server} stats={serverStats} />
              <span className="small faint">
                {pop.kind === "count"
                  ? `${formatCount(pop.value)} players online network-wide`
                  : pop.kind === "no-source"
                    ? "Player count unavailable — this project does not publish live totals"
                    : "Live statistics temporarily unavailable"}
              </span>
            </div>
            <div className="server-meta mt-1">
              {server.expansions.map((e) => (
                <span key={e.name} className="chip">
                  {e.name} · client {e.client}
                </span>
              ))}
              <span className="chip muted">{rulesSummary(server)}</span>
              <span className="chip muted">{ratesSummary(server)}</span>
              <span className="chip muted">{blizzlikeLabel(server.blizzlike)}</span>
              <span className="chip muted">Languages: {server.languages.join(", ")}</span>
            </div>
            <div className="row mt-2">
              <button
                className="btn btn-primary"
                onClick={() => navigate("wizard", { serverId: server.id })}
              >
                Install {server.name}
              </button>
              <button
                className={`btn ${inCompare ? "" : "btn-ghost"}`}
                onClick={() => toggleCompare(server.id)}
              >
                {inCompare ? "In compare" : "Add to compare"}
              </button>
              <button className="btn btn-ghost" onClick={() => void openUrl(server.website)}>
                Browse website
              </button>
            </div>
          </div>
        </section>

        <section className="panel">
          <div className="row" style={{ justifyContent: "space-between" }}>
            <h3>Live realm statistics</h3>
            <div className="row">
              {serverStats && <StatsBadge stats={serverStats} />}
              <span className="small faint">
                {serverStats?.fetchedAt
                  ? `Updated ${timeAgo(serverStats.fetchedAt)}${serverStats.stale ? " (stale)" : ""}`
                  : "Not fetched yet"}
              </span>
            </div>
          </div>

          {serverStats && serverStats.source.url && (
            <p className="small mt-1">
              <a
                href={serverStats.source.url}
                onClick={(e) => {
                  e.preventDefault();
                  void openUrl(serverStats.source.url);
                }}
              >
                {serverStats.source.label} ↗
              </a>{" "}
              <span className="faint">— the number above comes directly from this source.</span>
            </p>
          )}

          {pop.kind === "count" && (
            <p className="mt-1">
              <span className="pill-number">{formatCount(pop.value)}</span>{" "}
              <span className="muted">players online (network total)</span>
            </p>
          )}
          {pop.kind === "no-source" && (
            <div className="banner info mt-1">
              <span aria-hidden="true">ℹ</span>
              <div>
                <strong>Player count unavailable.</strong> This project does not publish a live
                population figure, and this app does not estimate numbers.
                {serverStats?.source.url && (
                  <>
                    {" "}
                    <a
                      href={serverStats.source.url}
                      onClick={(e) => {
                        e.preventDefault();
                        void openUrl(serverStats.source.url);
                      }}
                    >
                      Check their status page ↗
                    </a>
                  </>
                )}
              </div>
            </div>
          )}
          {pop.kind === "unavailable" && (
            <div className="banner warn mt-1">
              <span aria-hidden="true">⚠</span>
              <div>
                <strong>Live statistics temporarily unavailable.</strong>{" "}
                {serverStats?.error ? serverStats.error : "The source could not be reached."} A
                cached value is shown when one exists — press Refresh to try again.
              </div>
            </div>
          )}

          <table className="data-table mt-2">
            <thead>
              <tr>
                <th>Realm</th>
                <th>Expansion</th>
                <th>Type</th>
                <th>XP rate</th>
                <th>Players</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {server.realms.map((realm) => {
                const rs = serverStats ? realmStats(serverStats, realm.id) : null;
                const count = rs?.online ?? null;
                return (
                  <tr key={realm.id}>
                    <td>
                      <strong>{realm.name}</strong>
                      {!realm.released && (
                        <span className="chip gold" style={{ marginLeft: 6 }}>
                          Not released yet
                        </span>
                      )}
                    </td>
                    <td className="muted">{realm.expansion}</td>
                    <td className="muted">{realm.type ?? "Not published"}</td>
                    <td className="muted">{realm.xpRate}</td>
                    <td>
                      {count !== null ? (
                        <span className="realm-pop">{formatCount(count)}</span>
                      ) : (
                        <span className="realm-pop na">
                          {rs && rs.status === "online"
                            ? "Online — count not published"
                            : "Player count unavailable"}
                        </span>
                      )}
                    </td>
                    <td>
                      <span className="status-line">
                        <span
                          className={`status-dot ${rs ? rs.status : "unknown"}`}
                          aria-hidden="true"
                        />
                        {rs
                          ? rs.status === "online"
                            ? "Online"
                            : rs.status === "offline"
                              ? "Offline"
                              : rs.status === "maintenance"
                                ? "Maintenance"
                                : "Unknown"
                          : "Unknown"}
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <p className="faint small mt-1">
            Figures are shown with their source and fetch time. A source that stops publishing a
            count is shown as unavailable rather than as a misleading zero.
          </p>
        </section>

        <div className="row" style={{ alignItems: "stretch", gap: 20 }}>
          <section className="panel" style={{ flex: 2, minWidth: 280 }}>
            <h3>About this project</h3>
            <p className="muted">{server.description}</p>
            <ul className="feature-list">
              {server.features.map((feature, i) => (
                <li key={i}>{feature}</li>
              ))}
            </ul>
            <div className="divider" />
            <h3>Progression & fairness</h3>
            <dl className="kv">
              <dt>Blizzlike</dt>
              <dd>
                {blizzlikeLabel(server.blizzlike)} — {server.blizzlike.rationale}
              </dd>
              <dt>XP rates</dt>
              <dd>{server.blizzlike.xpRate}</dd>
              {server.blizzlike.progression && (
                <>
                  <dt>Progression</dt>
                  <dd>{server.blizzlike.progression}</dd>
                </>
              )}
              <dt>Pay-to-win</dt>
              <dd>{server.blizzlike.payToWin ?? "Not documented by the project"}</dd>
              {server.blizzlike.customContent && (
                <>
                  <dt>Custom content</dt>
                  <dd>{server.blizzlike.customContent}</dd>
                </>
              )}
            </dl>
            <p className="faint small mt-2">Catalogue verified on {server.verifiedOn}.</p>
          </section>

          <section className="panel" style={{ flex: 1, minWidth: 260 }}>
            <h3>Connection</h3>
            <dl className="kv">
              <dt>Method</dt>
              <dd>{connectionSummary(server.connection)}</dd>
              {server.connection.type === "realmlist" && (
                <>
                  <dt>Realmlist value</dt>
                  <dd>
                    <code>{server.connection.value}</code>
                  </dd>
                </>
              )}
              {server.connection.note && (
                <>
                  <dt>Notes</dt>
                  <dd className="muted">{server.connection.note}</dd>
                </>
              )}
              <dt>Client required</dt>
              <dd>{server.expansions.map((e) => `${e.name} ${e.client}`).join(" · ")}</dd>
            </dl>
            <div className="divider" />
            <h3>Installation options</h3>
            <div className="stack" style={{ gap: 8 }}>
              {server.clientDownloads.map((dl) => {
                const size = headSizes[dl.url];
                return (
                  <div key={dl.url} className="row" style={{ justifyContent: "space-between" }}>
                    <div>
                      <div className="small" style={{ fontWeight: 600 }}>
                        {dl.label}
                      </div>
                      <div className="faint small">
                        {dl.kind === "direct"
                          ? `Direct download${size ? ` · ${(size / 1_048_576).toFixed(1)} MB` : ""}`
                          : dl.kind === "torrent"
                            ? "Torrent / magnet"
                            : dl.kind === "launcher"
                              ? "Official launcher"
                              : "Official page"}
                      </div>
                    </div>
                    <div className="row" style={{ gap: 6 }}>
                      <button
                        className="btn btn-sm"
                        onClick={() => void openUrl(dl.url)}
                        title={dl.url}
                      >
                        {dl.kind === "direct"
                          ? "Download"
                          : dl.kind === "launcher"
                            ? "Open launcher"
                            : dl.kind === "torrent"
                              ? "Open torrent"
                              : "Open"}
                      </button>
                      <button
                        className="btn btn-ghost btn-sm"
                        onClick={() => void copyLink(dl.url)}
                      >
                        Copy link
                      </button>
                    </div>
                  </div>
                );
              })}
              {server.setupGuideUrl &&
                !server.clientDownloads.some((d) => d.url === server.setupGuideUrl) && (
                  <button
                    className="btn btn-ghost btn-sm"
                    onClick={() => void openUrl(server.setupGuideUrl!)}
                  >
                    Open setup guide
                  </button>
                )}
              {server.installSupport === "manual" && (
                <div className="banner warn">
                  <span aria-hidden="true">⚠</span>
                  <div>
                    <strong>Manual Installation Required.</strong> No official automated installer
                    is published for this project — import an existing game folder instead.
                  </div>
                </div>
              )}
              <p className="faint small">
                Links open in your browser. This app never downloads from third-party file hosts and
                never runs an installer for you.
              </p>
            </div>
          </section>
        </div>

        <section className="panel">
          <h3>Realm details</h3>
          <table className="data-table">
            <thead>
              <tr>
                <th>Realm</th>
                <th>Expansion</th>
                <th>Client</th>
                <th>Type</th>
                <th>XP rate</th>
                <th>Blizzlike</th>
                <th>Notes</th>
              </tr>
            </thead>
            <tbody>
              {server.realms.map((realm) => (
                <tr key={realm.id}>
                  <td>
                    <strong>{realm.name}</strong>
                  </td>
                  <td className="muted">{realm.expansion}</td>
                  <td className="muted">{realm.client}</td>
                  <td className="muted">{realm.type ?? "Not published"}</td>
                  <td className="muted">{realm.xpRate}</td>
                  <td className="muted">{blizzlikeLabel(realm.blizzlike)}</td>
                  <td className="muted small">{realm.note ?? "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      </div>
    </>
  );
}
