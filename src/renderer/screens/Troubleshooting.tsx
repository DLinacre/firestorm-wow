import { useEffect, useState } from "react";
import { useStore } from "../lib/store";
import { bridge } from "../lib/bridge";
import type { LogLine } from "@shared/types";

const FAQ: { q: string; a: string }[] = [
  {
    q: "Windows SmartScreen says the app is “unrecognized” — is it safe?",
    a: "SmartScreen warns because new, unsigned executables have no established reputation — this applies to most open-source projects that cannot afford expensive code-signing certificates. The app is built from public source code in this repository: you can inspect the build workflow, download only from this project's GitHub Releases page, and verify the published SHA-256 checksums against the files you downloaded. If you do not trust a file, do not run it — that is exactly the right instinct.",
  },
  {
    q: "My antivirus quarantined the private server's launcher. Why?",
    a: "Private-server launchers are almost always unsigned, and some behaviours (self-updating, patching game files) look similar to what malware does — so heuristic scanners flag them. This Hub never runs those launchers for you: it opens the official download page in your browser and lets you decide. Check any flagged file against the checksums or signatures the project itself publishes before allowing it.",
  },
  {
    q: "The download stopped or failed halfway.",
    a: "Downloads are resumable: start the install again and it continues from where it stopped (partial data is kept with a .part file). If a checksum mismatch is reported, the incomplete file is deleted automatically and the next attempt starts fresh. Nothing else on your system is touched.",
  },
  {
    q: "“Player count unavailable” — why is there no number?",
    a: "Because the project does not publish a live population figure, or its official page stopped showing one. This app never estimates numbers, never substitutes Discord member counts, and never shows a cached figure as if it were live. When a source is down you see “Live statistics temporarily unavailable” with a retry button instead.",
  },
  {
    q: "A count showed 0 for a realm that is clearly active.",
    a: "When an official page shows a zero for a realm it no longer tracks (some legacy realm lists do this), the Hub treats that value as unavailable rather than displaying a misleading zero.",
  },
  {
    q: "The game starts but I cannot connect / wrong server.",
    a: "Open Installed games, press Change realm to re-write the configuration (a backup is kept), or use Repair to verify files. If the project uses an official launcher, press the Play button — the Hub will open the official launcher page instead of pretending the bare game executable will connect.",
  },
  {
    q: "“This folder looks like a … client, but the server requires …”",
    a: "The wizard detected a different client version than the server needs. Install the correct client (the server's page links to it), or pick the right folder. RealmDeck will not import a client that would only fail at the login screen.",
  },
  {
    q: "I get “Permission denied” choosing an install folder.",
    a: "Pick a folder you own — the default is C:\\Games\\WoW Private Servers. Avoid Program Files (Windows blocks writes there without admin rights), and never run the app as administrator; it is designed to work without elevation.",
  },
  {
    q: "Can I install several servers at once?",
    a: "Yes — every installation gets its own folder and its own configuration, so switching projects never rewrites another one's realmlist. Just run the wizard again from Installed games.",
  },
];

export function Troubleshooting() {
  const { navigate, toast } = useStore();
  const [logs, setLogs] = useState<LogLine[] | null>(null);

  const loadLogs = async () => {
    const res = await bridge.getLogs();
    if (res.ok && res.value) setLogs(res.value);
    else setLogs([]);
  };

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const res = await bridge.getLogs();
      if (cancelled) return;
      setLogs(res.ok && res.value ? res.value : []);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const open = (url: string) =>
    void bridge
      .openExternal(url)
      .then((r) => !r.ok && toast(r.error ?? "Could not open link", "error"));

  return (
    <>
      <header className="topbar">
        <h1>Help & troubleshooting</h1>
        <div className="spacer" />
        <button className="btn btn-ghost btn-sm" onClick={() => void loadLogs()}>
          ↻ Reload logs
        </button>
      </header>
      <div className="content stack" style={{ gap: 18, maxWidth: 900 }}>
        <section className="panel">
          <h3>Quick fixes</h3>
          <div className="row mt-1">
            <button className="btn" onClick={() => navigate("library")}>
              Check / repair an installation
            </button>
            <button className="btn" onClick={() => navigate("wizard", {})}>
              Run the install wizard
            </button>
            <button className="btn" onClick={() => navigate("settings")}>
              Settings
            </button>
          </div>
        </section>

        <section className="panel">
          <h3>Frequently asked questions</h3>
          <div className="stack mt-1" style={{ gap: 14 }}>
            {FAQ.map((item) => (
              <details
                key={item.q}
                style={{ borderBottom: "1px solid var(--border)", paddingBottom: 10 }}
              >
                <summary style={{ cursor: "pointer", fontWeight: 600, color: "var(--text)" }}>
                  {item.q}
                </summary>
                <p className="muted small" style={{ marginTop: 8 }}>
                  {item.a}
                </p>
              </details>
            ))}
          </div>
        </section>

        <section className="panel">
          <h3>Connection problems for specific servers</h3>
          <p className="muted small">
            Each server page shows its connection method (realmlist value, Config.wtf portal,
            official launcher or written guide). Use <strong>Change realm</strong> in the library to
            rewrite it safely, or <strong>Restore original config</strong> to undo the Hub's changes
            from the automatic backup.
          </p>
          <div className="row">
            <button className="btn btn-ghost btn-sm" onClick={() => navigate("dashboard")}>
              Server pages
            </button>
            <button
              className="btn btn-ghost btn-sm"
              onClick={() => open("https://github.com/DLinacre/firestorm-wow/issues")}
            >
              Report an issue on GitHub
            </button>
          </div>
        </section>

        <section className="panel">
          <h3>Recent app log</h3>
          <p className="faint small">
            Stored only on this machine (rolling500 lines) — useful when reporting a problem.
          </p>
          <div className="log-lines">
            {logs === null
              ? "Loading…"
              : logs.length === 0
                ? "No log entries yet."
                : logs
                    .slice(-80)
                    .map(
                      (l) =>
                        `${new Date(l.time).toLocaleTimeString("en-GB")} [${l.level}] ${l.message}`,
                    )
                    .join("\n")}
          </div>
        </section>
      </div>
    </>
  );
}
