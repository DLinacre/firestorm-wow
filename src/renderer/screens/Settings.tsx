import { useEffect, useState } from "react";
import { useStore } from "../lib/store";
import { bridge } from "../lib/bridge";
import { timeAgo } from "../lib/format";
import { isSafeInstallPath } from "@shared/util/paths";
import type { SettingsValues } from "@shared/types";

export function Settings() {
  const { settings, reloadSettings, toast } = useStore();
  const [appInfo, setAppInfo] = useState<{
    version: string;
    platform: string;
    dataDir: string;
  } | null>(null);
  const [checking, setChecking] = useState(false);
  const [updateResult, setUpdateResult] = useState<string | null>(null);

  useEffect(() => {
    void bridge.getAppInfo().then((r) => {
      if (r.ok && r.value) setAppInfo(r.value);
    });
  }, []);

  const save = async (patch: Partial<SettingsValues>) => {
    if (
      typeof patch.defaultInstallRoot === "string" &&
      patch.defaultInstallRoot !== "" &&
      !isSafeInstallPath(patch.defaultInstallRoot)
    ) {
      toast(
        "That folder is not a safe install location — use an absolute path without “..”.",
        "error",
      );
      await reloadSettings();
      return;
    }
    const res = await bridge.setSettings(patch);
    if (res.ok) {
      await reloadSettings();
      toast("Settings saved.", "success");
    } else {
      toast(res.error ?? "Could not save settings.", "error");
    }
  };

  const browseRoot = async () => {
    const picked = await bridge.chooseFolder("Choose the default library folder");
    if (picked.ok && picked.value) await save({ defaultInstallRoot: picked.value });
  };

  const resetRoot = async () => {
    const res = await bridge.setSettings({ defaultInstallRoot: null });
    if (res.ok) {
      await reloadSettings();
      toast("Default library folder restored.", "success");
    } else {
      toast(res.error ?? "Could not reset the folder.", "error");
    }
  };

  const checkCatalogue = async () => {
    setChecking(true);
    setUpdateResult(null);
    try {
      const res = await bridge.checkCatalogueUpdate();
      if (res.ok && res.value?.updateAvailable)
        setUpdateResult("A newer catalogue was found and downloaded — restart the app to use it.");
      else if (res.ok) setUpdateResult("Your catalogue is already the latest published version.");
      else setUpdateResult(`Update check failed: ${res.error ?? "unknown error"}`);
    } finally {
      setChecking(false);
    }
  };

  return (
    <>
      <header className="topbar">
        <h1>Settings</h1>
      </header>
      <div className="content stack" style={{ gap: 18, maxWidth: 860 }}>
        <section className="panel">
          <h3>Library</h3>
          <div className="row mt-1">
            <input
              key={`root-${settings?.defaultInstallRoot ?? "default"}`}
              className="search-input"
              style={{ flex: 1 }}
              defaultValue={settings?.defaultInstallRoot ?? ""}
              placeholder="Default install folder (e.g. C:\Games\WoW Private Servers)"
              aria-label="Default install folder"
              onBlur={(e) => {
                const value = e.currentTarget.value.trim();
                if (value !== (settings?.defaultInstallRoot ?? "")) {
                  void save({ defaultInstallRoot: value === "" ? null : value });
                }
              }}
            />
            <button className="btn" onClick={() => void browseRoot()}>
              Browse…
            </button>
            <button className="btn btn-ghost" onClick={() => void resetRoot()}>
              Reset to default
            </button>
          </div>
          <p className="faint small mt-1">
            New installations are created under this folder. Existing installations are never moved.
          </p>
        </section>

        <section className="panel">
          <h3>Live statistics</h3>
          <div className="row mt-1">
            <label className="small muted" htmlFor="refresh-interval">
              Auto-refresh every
            </label>
            <select
              id="refresh-interval"
              key={`interval-${settings?.statsRefreshSeconds ?? 120}`}
              className="select"
              defaultValue={settings?.statsRefreshSeconds ?? 120}
              onChange={(e) => void save({ statsRefreshSeconds: Number(e.target.value) })}
            >
              <option value={60}>1 minute</option>
              <option value={120}>2 minutes</option>
              <option value={300}>5 minutes</option>
              <option value={900}>15 minutes</option>
              <option value={3600}>1 hour</option>
            </select>
          </div>
          <p className="faint small mt-1">
            Each source is requested at most once per minute regardless of this interval, and
            successful responses are cached for two minutes. There is always a manual refresh button
            on every screen that shows statistics.
          </p>
          <div className="row mt-1">
            <label className="small muted" htmlFor="show-closed">
              Show the “closed servers” reference table
            </label>
            <input
              id="show-closed"
              type="checkbox"
              key={`closed-${settings?.showClosedServers ?? true}`}
              defaultChecked={settings?.showClosedServers ?? true}
              onChange={(e) => void save({ showClosedServers: e.target.checked })}
            />
          </div>
          <p className="faint small">
            Closed projects are never shown as operational or installable.
          </p>
        </section>

        <section className="panel">
          <h3>Behaviour</h3>
          <div className="row mt-1">
            <label className="small muted" htmlFor="startup-scan">
              Quick-scan known game folders at startup (optional)
            </label>
            <input
              id="startup-scan"
              type="checkbox"
              key={`scan-${settings?.startupScan ?? false}`}
              defaultChecked={settings?.startupScan ?? false}
              onChange={(e) => void save({ startupScan: e.target.checked })}
            />
          </div>
          <p className="faint small">
            When enabled, RealmDeck checks the well-known install locations in the background and
            warns you if a registered folder has gone missing. Full scans always stay manual.
          </p>
          <div className="row mt-1">
            <label className="small muted" htmlFor="notify-level">
              Notifications
            </label>
            <select
              id="notify-level"
              key={`notify-${settings?.notifyLevel ?? "all"}`}
              className="select"
              defaultValue={settings?.notifyLevel ?? "all"}
              onChange={(e) =>
                void save({ notifyLevel: e.target.value as "all" | "errors" | "off" })
              }
            >
              <option value="all">All updates</option>
              <option value="errors">Errors only</option>
              <option value="off">Off</option>
            </select>
          </div>
          <div className="row mt-1">
            <label className="small muted" htmlFor="retention">
              Keep unused download archives for
            </label>
            <select
              id="retention"
              key={`retention-${settings?.archiveRetentionDays ?? 7}`}
              className="select"
              defaultValue={settings?.archiveRetentionDays ?? 7}
              onChange={(e) => void save({ archiveRetentionDays: Number(e.target.value) })}
            >
              <option value={0}>Delete when unused</option>
              <option value={7}>7 days</option>
              <option value={30}>30 days</option>
              <option value={90}>90 days</option>
            </select>
          </div>
          <p className="faint small">
            Archives referenced by an installation are never cleanup candidates, whatever this is
            set to.
          </p>
        </section>

        <section className="panel">
          <h3>Catalogue</h3>
          <p className="small muted">
            The server catalogue ships with the app and is only ever replaced by a newer, fully
            validated copy downloaded from this project's official GitHub repository over HTTPS.
            Catalogue files are pure data — nothing from them is executed.
          </p>
          <div className="row mt-1">
            <button className="btn" onClick={() => void checkCatalogue()} disabled={checking}>
              {checking ? "Checking…" : "Check for catalogue updates"}
            </button>
            {settings?.catalogueUpdateCheckedAt && (
              <span className="faint small">
                Last checked {timeAgo(settings.catalogueUpdateCheckedAt)}
              </span>
            )}
          </div>
          {updateResult && <p className="small mt-1">{updateResult}</p>}
        </section>

        <section className="panel">
          <h3>Data & privacy</h3>
          <ul className="feature-list">
            <li>
              No telemetry, analytics or crash reporting — the app never phones home except to fetch
              catalogue data and the live statistics you see on screen.
            </li>
            <li>
              No account, no email, no password is ever requested or stored. Private-server logins
              happen inside the game or the project's own launcher.
            </li>
            <li>
              Settings and your installation library are plain files in your local app-data folder.
            </li>
            <li>
              Game configuration changes are backed up as <code>*.wsh-backup</code> before the first
              modification.
            </li>
          </ul>
          <div className="row mt-2">
            <button
              className="btn btn-ghost"
              disabled={!appInfo}
              onClick={() =>
                appInfo &&
                void bridge
                  .openPath(appInfo.dataDir)
                  .then((r) => !r.ok && toast(r.error ?? "Could not open folder", "error"))
              }
            >
              Open data folder
            </button>
            <button
              className="btn btn-ghost"
              onClick={() =>
                void bridge
                  .openExternal("https://github.com/DLinacre/firestorm-wow")
                  .then((r) => !r.ok && toast(r.error ?? "Could not open link", "error"))
              }
            >
              Project on GitHub
            </button>
          </div>
        </section>

        <section className="panel">
          <h3>About</h3>
          <dl className="kv">
            <dt>App version</dt>
            <dd>{appInfo ? appInfo.version : "…"}</dd>
            <dt>Platform</dt>
            <dd>{appInfo ? appInfo.platform : "…"}</dd>
            <dt>Data folder</dt>
            <dd style={{ wordBreak: "break-all" }}>{appInfo ? appInfo.dataDir : "…"}</dd>
            <dt>Edition</dt>
            <dd>Emberforge edition — original branding, no Blizzard assets</dd>
          </dl>
          <p className="faint small mt-2">
            Unofficial community tool. Not affiliated with, endorsed by, or connected to Blizzard
            Entertainment. World of Warcraft is a trademark of Blizzard Entertainment, Inc.
          </p>
        </section>
      </div>
    </>
  );
}
