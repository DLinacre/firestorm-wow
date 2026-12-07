import { useStore } from "../lib/store";
import { bridge } from "../lib/bridge";
import { networkOnline, rulesSummary } from "../lib/serverView";
import { blizzlikeLabel, formatCount, timeAgo } from "../lib/format";

export function Compare() {
  const { compare, serverById, stats, toggleCompare, clearCompare, navigate, toast } = useStore();
  const servers = compare
    .map((id) => serverById(id))
    .filter((s): s is NonNullable<typeof s> => s !== null);

  const openSite = async (url: string) => {
    const res = await bridge.openExternal(url);
    if (!res.ok) toast(res.error ?? "Could not open the link.", "error");
  };

  if (servers.length === 0) {
    return (
      <>
        <header className="topbar">
          <h1>Compare servers</h1>
        </header>
        <div className="content">
          <div className="empty-state card">
            <h3>Nothing to compare yet</h3>
            <p>Add up to four servers from the server cards using the “Compare” button.</p>
            <button className="btn btn-primary" onClick={() => navigate("dashboard")}>
              Browse servers
            </button>
          </div>
        </div>
      </>
    );
  }

  const rows: { label: string; value: (index: number) => string }[] = [
    { label: "Expansion(s)", value: (i) => servers[i]!.expansions.map((e) => e.name).join(", ") },
    {
      label: "Client required",
      value: (i) => servers[i]!.expansions.map((e) => `${e.name} ${e.client}`).join(" · "),
    },
    {
      label: "Live players online",
      value: (i) => {
        const s = stats[servers[i]!.id];
        const n = networkOnline(s);
        if (n !== null) {
          return `${formatCount(n)}${s?.fetchedAt ? ` (updated ${timeAgo(s.fetchedAt)})` : ""}${s?.stale ? " — cached" : ""}`;
        }
        if (!servers[i]!.stats) return "Player count unavailable — no official source";
        if (s && s.ok) return "Player count unavailable — source publishes no total";
        return "Live statistics temporarily unavailable";
      },
    },
    {
      label: "Realm status",
      value: (i) => {
        const s = stats[servers[i]!.id];
        return servers[i]!.realms.map((r) => {
          const rs = s?.realms.find((x) => x.realmId === r.id);
          return `${r.name}: ${rs ? rs.status : "unknown"}`;
        }).join(" · ");
      },
    },
    { label: "Rules", value: (i) => rulesSummary(servers[i]!) },
    {
      label: "XP rates",
      value: (i) => {
        const rates = [...new Set(servers[i]!.realms.map((r) => r.xpRate))];
        return rates.slice(0, 3).join(" · ") || servers[i]!.blizzlike.xpRate;
      },
    },
    { label: "Blizzlike", value: (i) => blizzlikeLabel(servers[i]!.blizzlike) },
    { label: "Languages", value: (i) => servers[i]!.languages.join(", ") },
    {
      label: "Installation",
      value: (i) => {
        const s = servers[i]!;
        return s.installSupport === "automated"
          ? "Direct install available"
          : s.installSupport === "guided"
            ? "Guided install"
            : s.installSupport === "manual"
              ? "Manual installation required"
              : "Official launcher required";
      },
    },
    { label: "Pay-to-win notes", value: (i) => servers[i]!.blizzlike.payToWin ?? "Not documented" },
    { label: "Progression", value: (i) => servers[i]!.blizzlike.progression ?? "Not documented" },
    {
      label: "Stats classification",
      value: (i) => {
        const s = stats[servers[i]!.id];
        if (!s) return "Not fetched";
        return s.source.basis === "official-reported"
          ? "Official source data"
          : s.source.basis === "independent"
            ? "Independent source"
            : "Estimated figure";
      },
    },
  ];

  return (
    <>
      <header className="topbar">
        <h1>Compare servers</h1>
        <span className="chip muted">{servers.length} of 4</span>
        <div className="spacer" />
        <button className="btn btn-ghost btn-sm" onClick={clearCompare}>
          Clear all
        </button>
      </header>

      <div className="content">
        <div className="compare-wrap card" style={{ padding: 8 }}>
          <table className="data-table compare-table">
            <thead>
              <tr>
                <th style={{ minWidth: 170 }}>Feature</th>
                {servers.map((s) => (
                  <th key={s.id} style={{ minWidth: 200 }}>
                    <div className="row" style={{ gap: 8 }}>
                      <span>{s.name}</span>
                      <button
                        className="btn btn-ghost btn-sm"
                        onClick={() => toggleCompare(s.id)}
                        title={`Remove ${s.name} from compare`}
                        aria-label={`Remove ${s.name} from compare`}
                      >
                        ✕
                      </button>
                    </div>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.label}>
                  <td className="faint">{row.label}</td>
                  {servers.map((s, idx) => (
                    <td key={s.id}>{row.value(idx)}</td>
                  ))}
                </tr>
              ))}
              <tr>
                <td className="faint">Links</td>
                {servers.map((s) => (
                  <td key={s.id}>
                    <div className="row" style={{ gap: 6 }}>
                      <button
                        className="btn btn-ghost btn-sm"
                        onClick={() => void openSite(s.website)}
                      >
                        Website
                      </button>
                      <button
                        className="btn btn-sm"
                        onClick={() => navigate("server", { serverId: s.id })}
                      >
                        Details
                      </button>
                    </div>
                  </td>
                ))}
              </tr>
            </tbody>
          </table>
        </div>
        <p className="faint small mt-2">
          Population figures come from each project's official sources at the time shown — no
          estimates or substituted metrics are used.
        </p>
      </div>
    </>
  );
}
