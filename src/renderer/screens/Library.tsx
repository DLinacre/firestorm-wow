import { useState } from "react";
import { useStore } from "../lib/store";
import { bridge } from "../lib/bridge";
import { Emblem } from "../components/Emblem";
import { timeAgo } from "../lib/format";
import { playInstall } from "../lib/play";
import type { InstallCheckResult, InstallEntry } from "@shared/types";

export function Library() {
  const { installs, catalogue, reloadInstalls, navigate, toast, serverById } = useStore();
  const [checks, setChecks] = useState<Record<string, InstallCheckResult>>({});
  const [busy, setBusy] = useState<string | null>(null);

  const runCheck = async (entry: InstallEntry) => {
    setBusy(entry.id);
    try {
      const res = await bridge.checkInstall(entry.id);
      if (res.ok && res.value) {
        setChecks((r) => ({ ...r, [entry.id]: res.value! }));
        toast(
          res.value.healthy
            ? `${serverById(entry.serverId)?.name ?? entry.path}: all files present.`
            : `${serverById(entry.serverId)?.name ?? entry.path}: issues found — see details.`,
          res.value.healthy ? "success" : "error",
        );
      } else {
        toast(res.error ?? "Check failed.", "error");
      }
    } finally {
      setBusy(null);
    }
  };

  const runRepair = async (entry: InstallEntry) => {
    setBusy(entry.id);
    try {
      const res = await bridge.repairInstall(entry.id);
      if (res.ok && res.value) {
        toast(
          res.value.messages.length > 0
            ? res.value.messages.join(" ")
            : "Repair finished — no changes were needed.",
          "success",
        );
        await reloadInstalls();
        await runCheck(entry);
      } else {
        toast(res.error ?? "Repair failed.", "error");
      }
    } finally {
      setBusy(null);
    }
  };

  const runPlay = async (entry: InstallEntry) => {
    const ok = await playInstall(entry, serverById(entry.serverId), toast);
    if (ok) await reloadInstalls();
  };

  const changeRealm = async (entry: InstallEntry) => {
    const server = serverById(entry.serverId);
    if (!server) {
      toast("This server is no longer in the catalogue — cannot change realm.", "error");
      return;
    }
    const options = server.realms.map((r, i) => `${i + 1}. ${r.name}`).join("\n");
    const answer = window.prompt(
      `Choose a realm for ${server.name}:\n\n${options}\n\nEnter the number:`,
      String(
        Math.max(
          0,
          server.realms.findIndex((r) => r.id === entry.realmId),
        ) + 1,
      ),
    );
    if (answer === null) return;
    const idx = Number.parseInt(answer, 10) - 1;
    const realm = server.realms[idx];
    if (!realm) {
      toast("That is not a valid realm number.", "error");
      return;
    }
    const res = await bridge.setRealm(entry.id, realm.id);
    if (res.ok) {
      toast(`Realm changed to ${realm.name}. Configuration updated (backup kept).`, "success");
      await reloadInstalls();
    } else {
      toast(res.error ?? "Could not change realm.", "error");
    }
  };

  const restoreOriginal = async (entry: InstallEntry) => {
    const res = await bridge.repairInstall(entry.id);
    if (res.ok && res.value) {
      const changed = res.value.messages.some((m) => /restored/i.test(m));
      toast(
        changed
          ? "Original configuration restored from backup."
          : "No original configuration backup was found for this installation.",
        changed ? "success" : "info",
      );
      await reloadInstalls();
    } else {
      toast(res.error ?? "Restore failed.", "error");
    }
  };

  const removeInstall = async (entry: InstallEntry) => {
    const label = serverById(entry.serverId)?.name ?? entry.path;
    const confirmed = window.prompt(
      `Remove "${label}" from the library?\n\n` +
        `Type DELETE to remove the entry only, or DELETE+FILES to also delete the game files at:\n${entry.path}\n\n` +
        `This cannot be undone.`,
    );
    if (confirmed === null) return;
    const normalized = confirmed.trim().toUpperCase();
    if (normalized !== "DELETE" && normalized !== "DELETE+FILES") {
      toast("Nothing was removed — you must type DELETE (or DELETE+FILES) exactly.", "error");
      return;
    }
    const deleteFiles = normalized === "DELETE+FILES";
    const res = await bridge.removeInstall(entry.id, deleteFiles);
    if (res.ok) {
      toast(
        deleteFiles
          ? "Installation and files removed."
          : "Installation removed from the library (files kept).",
        "success",
      );
      await reloadInstalls();
    } else {
      toast(res.error ?? "Remove failed.", "error");
    }
  };

  const openFolder = async (entry: InstallEntry) => {
    const res = await bridge.openPath(entry.path);
    if (!res.ok) toast(res.error ?? "Could not open folder.", "error");
  };

  return (
    <>
      <header className="topbar">
        <h1>Installed games</h1>
        <span className="chip muted">
          {installs.length} installation{installs.length === 1 ? "" : "s"}
        </span>
        <div className="spacer" />
        <button className="btn btn-primary btn-sm" onClick={() => navigate("wizard", {})}>
          + Add a game
        </button>
      </header>

      <div className="content">
        {installs.length === 0 ? (
          <div className="empty-state card">
            <h3>No games installed yet</h3>
            <p>
              Use the guided installer to set up a server with its own folder and configuration —
              each installation is independent, so you can keep several projects side by side.
            </p>
            <div className="row" style={{ justifyContent: "center" }}>
              <button className="btn btn-primary" onClick={() => navigate("wizard", {})}>
                Start the install wizard
              </button>
              <button className="btn btn-ghost" onClick={() => navigate("dashboard")}>
                Browse servers first
              </button>
            </div>
            {catalogue && catalogue.servers.length === 0 && (
              <p className="faint small mt-2">
                The catalogue is empty — check Help for repair options.
              </p>
            )}
          </div>
        ) : (
          <div className="stack" style={{ gap: 14 }}>
            {installs.map((entry) => {
              const server = serverById(entry.serverId);
              const name = server?.name ?? `Unknown server (${entry.serverId})`;
              const check = checks[entry.id];
              const busyHere = busy === entry.id;
              const usesLauncher = server?.connection.type === "launcher";
              return (
                <article key={entry.id} className="card install-card">
                  <Emblem name={name} accent={server?.accent ?? "#d9b26a"} />
                  <div className="grow">
                    <div className="row" style={{ gap: 8 }}>
                      <strong style={{ fontSize: 15.5 }}>{name}</strong>
                      <span className="chip muted">{entry.expansion}</span>
                      <span className="chip muted">Client {entry.client}</span>
                      <span className={`chip ${entry.configured ? "green" : "muted"}`}>
                        {entry.configured ? "Configured" : "Not configured"}
                      </span>
                      <span className="chip muted">
                        {entry.origin === "copy" ? "Library copy" : "In place"}
                      </span>
                    </div>
                    <div className="small faint mt-1" style={{ wordBreak: "break-all" }}>
                      {entry.path}
                    </div>
                    <div className="small muted mt-1">
                      {entry.lastPlayedAt
                        ? `Played ${timeAgo(entry.lastPlayedAt)}`
                        : "Never played"}
                      {server &&
                        (server.connection.type === "realmlist"
                          ? ` · realmlist: ${server.connection.value}`
                          : server.connection.type === "launcher"
                            ? " · connection managed by official launcher"
                            : server.connection.type === "guide"
                              ? " · connection follows official guide"
                              : " · connection written to WTF/Config.wtf")}
                    </div>
                    {check && (
                      <div className="small mt-1">
                        <span className={`chip ${check.healthy ? "green" : "red"}`}>
                          {check.healthy ? "All files present" : "Issues found"}
                        </span>
                        {!check.healthy && check.messages.length > 0 && (
                          <span className="faint small"> {check.messages.join(" · ")}</span>
                        )}
                      </div>
                    )}
                  </div>
                  <div className="install-actions">
                    <button className="btn btn-primary btn-sm" onClick={() => void runPlay(entry)}>
                      {usesLauncher ? "Open launcher page" : "▶ Play"}
                    </button>
                    <button
                      className="btn btn-sm"
                      disabled={busyHere}
                      onClick={() => void runCheck(entry)}
                    >
                      {busyHere ? "…" : "Check files"}
                    </button>
                    <button
                      className="btn btn-sm"
                      disabled={busyHere}
                      onClick={() => void runRepair(entry)}
                    >
                      Repair
                    </button>
                    <button
                      className="btn btn-ghost btn-sm"
                      onClick={() => void changeRealm(entry)}
                    >
                      Change realm
                    </button>
                    <button className="btn btn-ghost btn-sm" onClick={() => void openFolder(entry)}>
                      Open folder
                    </button>
                    <button
                      className="btn btn-ghost btn-sm"
                      onClick={() => void restoreOriginal(entry)}
                    >
                      Restore original config
                    </button>
                    <button
                      className="btn btn-ghost btn-sm"
                      onClick={() => navigate("server", { serverId: entry.serverId })}
                    >
                      Details
                    </button>
                    <button
                      className="btn btn-danger btn-sm"
                      onClick={() => void removeInstall(entry)}
                    >
                      Remove…
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>
    </>
  );
}
