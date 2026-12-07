import type { CSSProperties } from "react";
import type { Server, ServerStats } from "@shared/types";
import { bridge } from "../lib/bridge";
import { useStore } from "../lib/store";
import {
  aggregateStatus,
  installLabel,
  populationText,
  ratesSummary,
  rulesSummary,
} from "../lib/serverView";
import { blizzlikeLabel, formatCount, timeAgo } from "../lib/format";
import { Star } from "lucide-react";
import { Emblem } from "./Emblem";

export function StatusPill({ server, stats }: { server: Server; stats?: ServerStats }) {
  const status = aggregateStatus(server, stats);
  const label =
    status === "online"
      ? "Online"
      : status === "offline"
        ? "Offline"
        : status === "maintenance"
          ? "Maintenance"
          : "Status unknown";
  return (
    <span className="status-line" title={`Realm status: ${label}`}>
      <span className={`status-dot ${status}`} aria-hidden="true" />
      {label}
    </span>
  );
}

export function ServerCard({ server }: { server: Server }) {
  const { stats, navigate, compare, toggleCompare, toast, settings, toggleFavourite } = useStore();
  const serverStats = stats[server.id];
  const pop = populationText(server, serverStats);
  const install = installLabel(server);
  const inCompare = compare.includes(server.id);
  const isFav = settings?.favouriteServerIds?.includes(server.id) ?? false;

  const openSource = async () => {
    if (!serverStats?.source.url) return;
    const res = await bridge.openExternal(serverStats.source.url);
    if (!res.ok) toast(res.error ?? "Could not open the source link.", "error");
  };

  return (
    <article className="card server-card" style={{ "--accent": server.accent } as CSSProperties}>
      <div className="server-card-head">
        <Emblem name={server.name} accent={server.accent} />
        <div style={{ minWidth: 0 }}>
          <h3>{server.name}</h3>
          <div className="tagline">{server.tagline}</div>
        </div>
        <button
          className="btn btn-ghost btn-sm"
          aria-label={isFav ? "Remove from favourites" : "Add to favourites"}
          aria-pressed={isFav}
          title={isFav ? "Remove from favourites" : "Add to favourites"}
          onClick={() => void toggleFavourite(server.id)}
        >
          <Star
            size={16}
            fill={isFav ? "currentColor" : "none"}
            color={isFav ? "#d8a94b" : undefined}
          />
        </button>
      </div>

      <div className="row" style={{ justifyContent: "space-between" }}>
        <StatusPill server={server} stats={serverStats} />
        <span className="small faint">
          {serverStats?.fetchedAt ? `Updated ${timeAgo(serverStats.fetchedAt)}` : "Not fetched yet"}
        </span>
      </div>

      <div className="pop-line">
        {pop.kind === "count" ? (
          <>
            <strong>{formatCount(pop.value)}</strong>
            <span>players online</span>
          </>
        ) : (
          <span className="unavailable">
            {pop.kind === "no-source"
              ? "Player count unavailable"
              : "Live statistics temporarily unavailable"}
          </span>
        )}
      </div>

      <div className="server-meta">
        {server.expansions.map((e) => (
          <span key={e.name} className="chip">
            {e.name}
          </span>
        ))}
        <span className="chip muted">
          {server.realms.length} realm{server.realms.length === 1 ? "" : "s"}
        </span>
        <span className="chip muted">{rulesSummary(server)}</span>
        <span className="chip muted">{ratesSummary(server)}</span>
        <span className="chip muted">{blizzlikeLabel(server.blizzlike)}</span>
        <span className={`chip ${install.tone}`}>{install.text}</span>
      </div>

      <div className="server-card-actions">
        <button
          className="btn btn-primary btn-sm"
          onClick={() => navigate("server", { serverId: server.id })}
        >
          View details
        </button>
        <button
          className={`btn btn-sm ${inCompare ? "" : "btn-ghost"}`}
          onClick={() => toggleCompare(server.id)}
          aria-pressed={inCompare}
        >
          {inCompare ? "In compare" : "Compare"}
        </button>
        {serverStats?.source.url && (
          <button
            className="btn btn-ghost btn-sm"
            onClick={openSource}
            title="Open the live statistics source"
          >
            Source
          </button>
        )}
      </div>
    </article>
  );
}
