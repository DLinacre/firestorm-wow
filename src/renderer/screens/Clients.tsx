/**
 * Shared Game Library — registered physical clients that several server
 * profiles can reuse without duplicating game files.
 */
import { useCallback, useEffect, useState } from "react";
import { Layers, RefreshCw, EyeOff, Trash2, FolderOpen, ShieldCheck } from "lucide-react";
import { useStore } from "../lib/store";
import { bridge } from "../lib/bridge";
import { formatBytes, timeAgo } from "../lib/format";
import type { ClientRecord } from "@shared/types";

export function Clients() {
  const { toast, installs, navigate } = useStore();
  const [clients, setClients] = useState<ClientRecord[]>([]);
  const [busy, setBusy] = useState<string | null>(null);

  const reload = useCallback(async () => {
    const res = await bridge.listClients();
    if (res.ok && res.value) setClients(res.value);
    else if (!res.ok) toast(res.error ?? "Could not load the shared library.", "error");
  }, [toast]);

  useEffect(() => {
    // Deferred: initial load starts after the effect commits (react-hooks rule).
    const timer = window.setTimeout(() => void reload(), 0);
    return () => window.clearTimeout(timer);
  }, [reload]);

  const profilesFor = (client: ClientRecord) =>
    installs.filter((i) => i.path === client.path || i.sharedClientId === client.id);

  const verify = async (client: ClientRecord) => {
    setBusy(client.id);
    try {
      // Re-run detection through the register path (refreshes evidence).
      const res = await bridge.registerClient(client.path);
      if (res.ok) {
        toast(`Verified ${client.path}`, "success");
        await reload();
      } else {
        toast(res.error ?? "Verification failed.", "error");
      }
    } finally {
      setBusy(null);
    }
  };

  const setIgnored = async (client: ClientRecord, ignored: boolean) => {
    const res = await bridge.ignoreClient(client.id, ignored);
    if (res.ok) await reload();
    else toast(res.error ?? "Could not update.", "error");
  };

  const remove = async (client: ClientRecord) => {
    const profiles = profilesFor(client);
    if (profiles.length > 0) {
      toast(
        `${profiles.length} server profile(s) still use this client — remove them first.`,
        "error",
      );
      return;
    }
    const confirmed = window.confirm(
      `Remove ${client.path} from the Shared Game Library?\n\nThis only forgets the record — game files are NOT deleted.`,
    );
    if (!confirmed) return;
    const res = await bridge.removeClient(client.id);
    if (res.ok) {
      toast("Record removed (game files untouched).", "success");
      await reload();
    } else {
      toast(res.error ?? "Could not remove.", "error");
    }
  };

  return (
    <>
      <header className="topbar">
        <h2>Shared Game Library</h2>
        <span className="chip muted">
          {clients.length} client{clients.length === 1 ? "" : "s"}
        </span>
        <div className="spacer" />
        <button className="btn btn-sm" onClick={() => void reload()}>
          <RefreshCw size={14} /> Refresh
        </button>
        <button className="btn btn-primary btn-sm" onClick={() => navigate("discover")}>
          <Layers size={14} /> Scan for clients
        </button>
      </header>

      <div className="content">
        {clients.length === 0 ? (
          <div className="empty-state card">
            <Layers size={40} />
            <h3>No shared clients yet</h3>
            <p>
              Register a physical game client once and reuse it across compatible server profiles —
              no unnecessary copies of 20 GB of game files.
            </p>
            <button className="btn btn-primary" onClick={() => navigate("discover")}>
              Scan my PC
            </button>
          </div>
        ) : (
          <div className="stack" style={{ gap: 14 }}>
            {clients.map((client) => {
              const profiles = profilesFor(client);
              const saved =
                profiles.length > 1 && client.approxSizeBytes
                  ? client.approxSizeBytes * (profiles.length - 1)
                  : 0;
              return (
                <article key={client.id} className="card">
                  <div className="row" style={{ gap: 10, alignItems: "flex-start" }}>
                    <Layers size={20} />
                    <div className="grow">
                      <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
                        <strong>
                          {client.expansion ?? "Unknown"} · {client.client ?? "unknown client"}
                        </strong>
                        {client.originalProtected && (
                          <span className="chip gold">
                            <ShieldCheck size={12} /> Protected original
                          </span>
                        )}
                        <span className="chip muted">
                          {profiles.length} profile{profiles.length === 1 ? "" : "s"}
                        </span>
                        {saved > 0 && (
                          <span className="chip green">
                            ≈ {formatBytes(saved)} saved by sharing
                          </span>
                        )}
                      </div>
                      <div className="small faint mt-1" style={{ wordBreak: "break-all" }}>
                        {client.path}
                      </div>
                      <div className="row mt-1" style={{ gap: 8, flexWrap: "wrap" }}>
                        <span className="chip muted">
                          {client.approxSizeBytes
                            ? `≈ ${formatBytes(client.approxSizeBytes)}`
                            : "Size unknown"}
                        </span>
                        <span className="chip muted">Verified {timeAgo(client.verifiedAt)}</span>
                        {client.build && <span className="chip muted">Build {client.build}</span>}
                      </div>
                      {profiles.length > 0 && (
                        <div className="small mt-1 faint">
                          Used by: {profiles.map((p) => p.path).join(", ")}
                        </div>
                      )}
                    </div>
                    <div className="install-actions" style={{ flexDirection: "column" }}>
                      <button
                        className="btn btn-sm"
                        disabled={busy === client.id}
                        onClick={() => void verify(client)}
                      >
                        <RefreshCw size={14} /> Verify
                      </button>
                      <button
                        className="btn btn-sm"
                        onClick={() => void bridge.openPath(client.path)}
                      >
                        <FolderOpen size={14} /> Open
                      </button>
                      <button
                        className="btn btn-ghost btn-sm"
                        onClick={() => void setIgnored(client, true)}
                      >
                        <EyeOff size={14} /> Ignore
                      </button>
                      <button className="btn btn-ghost btn-sm" onClick={() => void remove(client)}>
                        <Trash2 size={14} /> Remove record
                      </button>
                    </div>
                  </div>
                </article>
              );
            })}
            <p className="faint small">
              RealmDeck never uploads, mirrors or redistributes game files. Sharing happens locally:
              several server profiles point at one verified folder, and each profile keeps its own
              connection configuration.
            </p>
          </div>
        )}
      </div>
    </>
  );
}
