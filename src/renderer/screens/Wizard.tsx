/**
 * Guided install wizard: server → realm → folder → client → install → play.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { useStore } from "../lib/store";
import { bridge } from "../lib/bridge";
import { playInstall } from "../lib/play";
import { BrandMark, Emblem } from "../components/Emblem";
import { formatBytes, formatDuration } from "../lib/format";
import { aggregateStatus, installLabel } from "../lib/serverView";
import { isSafeInstallPath, libraryTargetPath } from "@shared/util/paths";
import type { DetectedClient, DownloadProgress, InstallEntry } from "@shared/types";

type StepKey = "server" | "realm" | "location" | "client" | "install" | "done";

const STEP_LABELS: { key: StepKey; label: string }[] = [
  { key: "server", label: "1 · Server" },
  { key: "realm", label: "2 · Realm" },
  { key: "location", label: "3 · Folder" },
  { key: "client", label: "4 · Game client" },
  { key: "install", label: "5 · Install" },
  { key: "done", label: "6 · Play" },
];

function PhaseLabel({ p }: { p: DownloadProgress }) {
  const label =
    p.phase === "downloading"
      ? "Downloading the official client…"
      : p.phase === "verifying"
        ? "Verifying the download (SHA-256)…"
        : p.phase === "extracting"
          ? "Extracting files safely (path-traversal protected)…"
          : p.phase === "copying"
            ? "Copying game files into your library…"
            : p.phase === "done"
              ? "Complete"
              : p.phase === "cancelled"
                ? "Cancelled"
                : p.phase === "error"
                  ? "Failed"
                  : "Working…";
  const detail =
    p.phase === "downloading" || p.phase === "copying" || p.phase === "extracting"
      ? `${formatBytes(p.receivedBytes)}${p.totalBytes !== null ? ` of ${formatBytes(p.totalBytes)}` : ""}${
          p.phase === "downloading" && p.bytesPerSecond > 0
            ? ` · ${formatBytes(p.bytesPerSecond)}/s${p.fraction !== null ? ` · ${formatDuration((p.totalBytes! - p.receivedBytes) / Math.max(1, p.bytesPerSecond))} left` : ""}`
            : ""
        }`
      : "";

  return (
    <div className="stack" style={{ gap: 8 }}>
      <div className="row" style={{ justifyContent: "space-between" }}>
        <strong>{label}</strong>
        <span className="small faint">{detail}</span>
      </div>
      <div
        className="progress-track"
        role="progressbar"
        aria-valuenow={p.fraction !== null ? Math.round(p.fraction * 100) : undefined}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-label={label}
      >
        <div
          className={`progress-fill ${p.fraction === null ? "indeterminate" : ""}`}
          style={{ width: p.fraction !== null ? `${Math.round(p.fraction * 100)}%` : undefined }}
        />
      </div>
      {p.phase === "error" && p.error && (
        <div className="banner error">
          <span aria-hidden="true">✖</span>
          <div>{p.error}</div>
        </div>
      )}
    </div>
  );
}

export function Wizard() {
  const { params, catalogue, serverById, navigate, toast, reloadInstalls, stats } = useStore();

  const [stepIndex, setStepIndex] = useState<number>(() => (params.serverId ? 1 : 0));
  const [serverId, setServerId] = useState<string | null>(params.serverId ?? null);
  const [realmId, setRealmId] = useState<string | null>(null);
  const [installRoot, setInstallRoot] = useState<string | null>(null);
  const [disk, setDisk] = useState<{ freeBytes: number; totalBytes: number } | null>(null);
  const [copyIntoLibrary, setCopyIntoLibrary] = useState(true);
  const [sourceFolder, setSourceFolder] = useState<string | null>(null);
  const [detection, setDetection] = useState<DetectedClient | null>(null);
  const [directSize, setDirectSize] = useState<{ url: string; bytes: number | null } | null>(null);
  const [progress, setProgress] = useState<DownloadProgress | null>(null);
  const [messages, setMessages] = useState<string[]>([]);
  const [entry, setEntry] = useState<InstallEntry | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [started, setStarted] = useState(false);

  const pendingJobs = useRef(new Map<string, (p: DownloadProgress) => void>());
  const downloadJobId = useRef<string | null>(null);

  const server = serverId ? serverById(serverId) : null;
  const realm = server && realmId ? (server.realms.find((r) => r.id === realmId) ?? null) : null;
  const automated = server?.installSupport === "automated";
  const directDownload = server?.clientDownloads.find((d) => d.kind === "direct") ?? null;
  const step = STEP_LABELS[stepIndex]!.key;
  // undefined = still checking, null = server did not report a size.
  const directSizeBytes =
    directSize && directDownload && directSize.url === directDownload.url
      ? directSize.bytes
      : undefined;

  const targetPath = useMemo(() => {
    if (!server || !realm || !installRoot) return null;
    return libraryTargetPath(installRoot, server.name, realm.name);
  }, [server, realm, installRoot]);

  // Subscribe to progress events from every phase of the pipeline.
  useEffect(() => {
    const jobs = pendingJobs.current;
    const off = bridge.onDownloadProgress((p) => {
      setProgress(p);
      const resolver = jobs.get(p.jobId);
      if (resolver && (p.phase === "done" || p.phase === "error" || p.phase === "cancelled")) {
        jobs.delete(p.jobId);
        resolver(p);
      }
    });
    return () => {
      off();
      jobs.clear();
    };
  }, []);

  const waitForJob = (jobId: string) =>
    new Promise<DownloadProgress>((resolve) => pendingJobs.current.set(jobId, resolve));

  const log = (line: string) => setMessages((m) => [...m, line]);

  // Defaults: library root + head size for direct downloads.
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const root = await bridge.defaultInstallRoot();
      if (!cancelled && root.ok && root.value) setInstallRoot(root.value);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!directDownload || !automated) return;
    let cancelled = false;
    void (async () => {
      const res = await bridge.headSize(directDownload.url);
      if (!cancelled && res.ok)
        setDirectSize({ url: directDownload.url, bytes: res.value ?? null });
    })();
    return () => {
      cancelled = true;
    };
  }, [directDownload, automated]);

  const refreshDisk = async (folder: string) => {
    const res = await bridge.checkDiskSpace(folder);
    if (res.ok && res.value)
      setDisk({ freeBytes: res.value.freeBytes, totalBytes: res.value.totalBytes });
    else setDisk(null);
  };

  useEffect(() => {
    if (!installRoot) return;
    let cancelled = false;
    void (async () => {
      const res = await bridge.checkDiskSpace(installRoot);
      if (cancelled) return;
      if (res.ok && res.value)
        setDisk({ freeBytes: res.value.freeBytes, totalBytes: res.value.totalBytes });
      else setDisk(null);
    })();
    return () => {
      cancelled = true;
    };
  }, [installRoot]);

  const browseRoot = async () => {
    const picked = await bridge.chooseFolder("Choose where games should be installed");
    if (picked.ok && picked.value) {
      setInstallRoot(picked.value);
      await refreshDisk(picked.value);
    }
  };

  const pickSourceFolder = async () => {
    const picked = await bridge.chooseFolder("Choose your existing game folder");
    if (!picked.ok) {
      toast(picked.error ?? "Could not open the folder picker.", "error");
      return;
    }
    if (!picked.value) return;
    setSourceFolder(picked.value);
    const det = await bridge.detectClient(picked.value);
    if (det.ok && det.value) {
      setDetection(det.value);
      if (det.value.problems.length > 0) {
        toast(det.value.problems[0] ?? "This folder does not look like a game client.", "error");
      }
    } else {
      setDetection(null);
      toast(det.error ?? "Could not inspect that folder.", "error");
    }
  };

  const goNext = () => setStepIndex((i) => Math.min(STEP_LABELS.length - 1, i + 1));
  const goBack = () => setStepIndex((i) => Math.max(0, i - 1));

  const looksLikeGame = detection !== null && detection.problems.length === 0;

  const canAdvance =
    (step === "server" && !!server) ||
    (step === "realm" && !!realm) ||
    (step === "location" && !!installRoot && isSafeInstallPath(installRoot)) ||
    (step === "client" && (automated || (sourceFolder !== null && looksLikeGame)));

  const runInstall = async () => {
    if (!server || !realm || !installRoot) return;
    setBusy(true);
    setStarted(true);
    setError(null);
    setMessages([]);
    setProgress(null);
    try {
      if (automated && directDownload) {
        log("Requesting the official client download over HTTPS…");
        const start = await bridge.startDownload(
          directDownload.url,
          installRoot,
          directDownload.sha256,
        );
        if (!start.ok || !start.value)
          throw new Error(start.error ?? "Could not start the download.");
        downloadJobId.current = start.value.jobId;
        log(`Download started: ${directDownload.url}`);
        const final = await waitForJob(start.value.jobId);
        downloadJobId.current = null;
        if (final.phase === "cancelled") {
          log("Download cancelled by user.");
          setBusy(false);
          return;
        }
        if (final.phase !== "done" || !final.filePath) {
          throw new Error(final.error ?? "The download failed.");
        }
        log(`Download complete: ${final.filePath}`);

        log(`Extracting into ${targetPath}…`);
        const extracted = await bridge.extractZip(final.filePath, targetPath!);
        if (!extracted.ok || !extracted.value)
          throw new Error(extracted.error ?? "Extraction failed.");
        log(`Extracted ${extracted.value.entries} files.`);

        log("Registering the installation and writing the realmlist configuration…");
        const added = await bridge.addInstall({
          serverId: server.id,
          realmId: realm.id,
          sourcePath: targetPath!,
          copy: false,
          client: realm.client,
          expansion: server.expansions[0]?.name ?? "",
        });
        if (!added.ok || !added.value)
          throw new Error(added.error ?? "Could not register the installation.");
        for (const m of added.value.messages) log(m);
        setEntry(added.value.entry);
      } else {
        if (!sourceFolder) throw new Error("Choose the game folder first.");
        const messages: string[] = [];
        if (copyIntoLibrary && targetPath) {
          log(`Copying ${sourceFolder} → ${targetPath} (large clients take a while)…`);
        } else {
          log("Registering the existing folder in place (no files are moved)…");
        }
        const added = await bridge.addInstall({
          serverId: server.id,
          realmId: realm.id,
          sourcePath: sourceFolder,
          copy: copyIntoLibrary,
          client: realm.client,
          expansion: server.expansions[0]?.name ?? "",
          detected: detection ?? undefined,
        });
        if (!added.ok || !added.value)
          throw new Error(added.error ?? "Could not register the installation.");
        messages.push(...added.value.messages);
        messages.forEach(log);
        setEntry(added.value.entry);
      }

      await reloadInstalls();
      log("Done — installation is ready.");
      setStepIndex(STEP_LABELS.findIndex((s) => s.key === "done"));
      toast(`${server.name} installed successfully.`, "success");
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      setError(message);
      log(`Error: ${message}`);
      toast(message, "error");
    } finally {
      setBusy(false);
    }
  };

  const cancelDownload = async () => {
    if (downloadJobId.current) await bridge.cancelDownload(downloadJobId.current);
  };

  const play = async () => {
    if (!entry) return;
    const ok = await playInstall(entry, server, toast);
    if (ok) await reloadInstalls();
  };

  const clientMatch = (() => {
    if (!detection || !realm) return null;
    if (detection.client === null)
      return {
        ok: true as const,
        text: "Client version could not be confirmed — double-check it matches the server's requirement.",
      };
    if (detection.client === realm.client)
      return { ok: true as const, text: `This looks like the right client (${detection.client}).` };
    return {
      ok: false as const,
      text: `This folder looks like a ${detection.client} client, but ${server?.name} needs ${realm.client}. Choose a different folder.`,
    };
  })();

  return (
    <div className="wizard-shell">
      <div
        className="row"
        style={{ width: "100%", maxWidth: 880, justifyContent: "space-between" }}
      >
        <div className="row" style={{ gap: 10 }}>
          <BrandMark size={34} />
          <strong style={{ fontFamily: "var(--font-display)", color: "var(--gold-bright)" }}>
            Install wizard
          </strong>
        </div>
        <button
          className="btn btn-ghost btn-sm"
          onClick={() => navigate(server ? "server" : "dashboard", { serverId: server?.id })}
        >
          ✕ Cancel
        </button>
      </div>

      <div className="wizard-box">
        <div className="wizard-steps" aria-label="Installation steps">
          {STEP_LABELS.map((s, i) => (
            <div
              key={s.key}
              className={`wizard-step ${i === stepIndex ? "active" : ""} ${i < stepIndex ? "done" : ""}`}
            >
              {s.label}
            </div>
          ))}
        </div>

        {error && (
          <div className="banner error mb-2">
            <span aria-hidden="true">✖</span>
            <div>
              <strong>Installation failed.</strong> {error} Nothing was registered — you can retry
              or go back and adjust your choices. Your files were not deleted.
            </div>
          </div>
        )}

        {/* ---------------------------------------------------------- step 1 */}
        {step === "server" && (
          <section className="panel">
            <h3>Step 1 — Choose a server</h3>
            <p className="muted small">
              Only projects from the verified catalogue appear here. Each installation gets its own
              folder and configuration, so installing one server never affects another.
            </p>
            <div className="pick-grid mt-2">
              {(catalogue?.servers ?? []).map((s) => {
                const status = aggregateStatus(s, stats[s.id]);
                return (
                  <button
                    key={s.id}
                    className={`pick-card ${serverId === s.id ? "selected" : ""}`}
                    onClick={() => {
                      setServerId(s.id);
                      setRealmId(null);
                    }}
                    aria-pressed={serverId === s.id}
                  >
                    <div className="row" style={{ gap: 10 }}>
                      <Emblem name={s.name} accent={s.accent} size={36} />
                      <div>
                        <div className="title">{s.name}</div>
                        <div className="sub">
                          {s.expansions.map((e) => e.name).join(" · ")} · {installLabel(s).text}
                        </div>
                      </div>
                    </div>
                    <div className="row mt-1" style={{ gap: 6 }}>
                      <span className={`status-dot ${status}`} aria-hidden="true" />
                      <span className="small faint">
                        {status === "online"
                          ? "Realms online"
                          : status === "offline"
                            ? "All realms offline"
                            : "Status unknown"}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
            <div className="row mt-3" style={{ justifyContent: "flex-end" }}>
              <button className="btn btn-primary" disabled={!server} onClick={goNext}>
                Next: choose a realm →
              </button>
            </div>
          </section>
        )}

        {/* ---------------------------------------------------------- step 2 */}
        {step === "realm" && server && (
          <section className="panel">
            <h3>Step 2 — Choose a realm</h3>
            <p className="muted small">
              Each realm keeps its own configuration. You can switch later from the library without
              re-downloading anything.
            </p>
            <div className="pick-grid mt-2">
              {server.realms.map((r) => {
                const rs = stats[server.id]?.realms.find((x) => x.realmId === r.id);
                return (
                  <button
                    key={r.id}
                    className={`pick-card ${realmId === r.id ? "selected" : ""}`}
                    onClick={() => setRealmId(r.id)}
                    aria-pressed={realmId === r.id}
                  >
                    <div className="title">{r.name}</div>
                    <div className="sub">
                      {r.type ?? "Type not published"} · {r.xpRate ?? "XP rate not published"} ·
                      client {r.client}
                    </div>
                    <div className="row mt-1" style={{ gap: 6 }}>
                      {rs && (
                        <>
                          <span className={`status-dot ${rs.status}`} aria-hidden="true" />
                          <span className="small faint">
                            {rs.status === "online"
                              ? "Online"
                              : rs.status === "offline"
                                ? "Offline"
                                : "Unknown"}
                            {rs.online !== null
                              ? ` · ${rs.online.toLocaleString("en-GB")} players`
                              : " · count unavailable"}
                          </span>
                        </>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
            <div className="row mt-3" style={{ justifyContent: "space-between" }}>
              <button className="btn btn-ghost" onClick={goBack}>
                ← Back
              </button>
              <button className="btn btn-primary" disabled={!realm} onClick={goNext}>
                Next: choose a folder →
              </button>
            </div>
          </section>
        )}

        {/* ---------------------------------------------------------- step 3 */}
        {step === "location" && server && realm && (
          <section className="panel">
            <h3>Step 3 — Where should this game live?</h3>
            {automated ? (
              <>
                <p className="muted small">
                  The client is downloaded and extracted into a tidy folder under your library root.
                  You can change the root now or later in Settings.
                </p>
                <div className="banner info mt-2">
                  <span aria-hidden="true">📁</span>
                  <div>
                    <strong>Will be created:</strong>
                    <br />
                    <code>{targetPath ?? "…"}</code>
                  </div>
                </div>
              </>
            ) : (
              <>
                <p className="muted small">
                  If you already own the game files you can import them on the next step — either
                  copied into the library (safe, keeps the original untouched) or used in place.
                </p>
                <div className="row mt-2">
                  <button
                    className={`filter-toggle ${copyIntoLibrary ? "on" : ""}`}
                    onClick={() => setCopyIntoLibrary(true)}
                    aria-pressed={copyIntoLibrary}
                  >
                    Copy into the library (recommended)
                  </button>
                  <button
                    className={`filter-toggle ${!copyIntoLibrary ? "on" : ""}`}
                    onClick={() => setCopyIntoLibrary(false)}
                    aria-pressed={!copyIntoLibrary}
                  >
                    Use my folder in place (no copy)
                  </button>
                </div>
                {copyIntoLibrary && (
                  <div className="banner info mt-2">
                    <span aria-hidden="true">📁</span>
                    <div>
                      <strong>Will be created:</strong>
                      <br />
                      <code>{targetPath ?? "…"}</code>
                    </div>
                  </div>
                )}
              </>
            )}

            <div className="row mt-3">
              <button className="btn" onClick={() => void browseRoot()}>
                Browse… choose library root
              </button>
              <span className="small faint" style={{ wordBreak: "break-all" }}>
                {installRoot ?? "Loading default…"}
              </span>
            </div>
            {disk && (
              <p className="small muted mt-1">
                Free space: <strong>{formatBytes(disk.freeBytes)}</strong> of{" "}
                {formatBytes(disk.totalBytes)}
                {disk.freeBytes < 30 * 1024 ** 3 && (
                  <span style={{ color: "var(--maintenance)" }}>
                    {" "}
                    — less than 30 GB free; a full client may not fit.
                  </span>
                )}
              </p>
            )}
            <div className="row mt-3" style={{ justifyContent: "space-between" }}>
              <button className="btn btn-ghost" onClick={goBack}>
                ← Back
              </button>
              <button className="btn btn-primary" disabled={!installRoot} onClick={goNext}>
                Next: game client →
              </button>
            </div>
          </section>
        )}

        {/* ---------------------------------------------------------- step 4 */}
        {step === "client" && server && realm && (
          <section className="panel">
            <h3>Step 4 — Get the game client</h3>
            {automated && directDownload ? (
              <>
                <p className="muted small">
                  This project publishes a direct client archive. RealmDeck downloads it over HTTPS,
                  verifies it when a checksum is published, and extracts it with path-traversal
                  protection.
                </p>
                <div className="banner info mt-2">
                  <span aria-hidden="true">⬇</span>
                  <div>
                    <strong>{directDownload.label}</strong>
                    <br />
                    <span className="small" style={{ wordBreak: "break-all" }}>
                      {directDownload.url}
                    </span>
                    <br />
                    <span className="small faint">
                      {directSizeBytes === undefined
                        ? "Size: checking…"
                        : directSizeBytes === null
                          ? "Size: not reported by the server"
                          : `Size: ${formatBytes(directSizeBytes)}`}
                      {directDownload.sha256
                        ? " · SHA-256 published — will be verified"
                        : " · No official checksum published — the archive will be validated by structure only"}
                    </span>
                  </div>
                </div>
              </>
            ) : (
              <>
                <p className="muted small">
                  Open the official source below and obtain the client the way this project intends
                  (launcher, torrent or download page). This app never downloads from third-party
                  file hosts and never runs an installer for you. When you already have the files,
                  import the folder instead.
                </p>
                <div className="stack mt-2" style={{ gap: 8 }}>
                  {server.clientDownloads.length === 0 && (
                    <div className="banner warn">
                      <span aria-hidden="true">⚠</span>
                      <div>No official download link is published — see the server's website.</div>
                    </div>
                  )}
                  {server.clientDownloads.map((dl) => (
                    <div key={dl.url} className="row" style={{ justifyContent: "space-between" }}>
                      <div>
                        <strong className="small">{dl.label}</strong>
                        <div className="faint small">
                          {dl.kind === "torrent"
                            ? "Torrent / magnet link"
                            : dl.kind === "launcher"
                              ? "Official launcher"
                              : dl.kind === "direct"
                                ? "Direct download"
                                : "Official page"}
                        </div>
                      </div>
                      <div className="row" style={{ gap: 6 }}>
                        <button
                          className="btn btn-sm"
                          onClick={() =>
                            void bridge
                              .openExternal(dl.url)
                              .then((r) => !r.ok && toast(r.error ?? "Could not open", "error"))
                          }
                        >
                          Open official download
                        </button>
                        <button
                          className="btn btn-ghost btn-sm"
                          onClick={() =>
                            void navigator.clipboard
                              .writeText(dl.url)
                              .then(() => toast("Link copied.", "success"))
                              .catch(() => toast("Clipboard unavailable.", "error"))
                          }
                        >
                          Copy link
                        </button>
                      </div>
                    </div>
                  ))}
                </div>

                <div className="divider" />
                <div className="row" style={{ justifyContent: "space-between" }}>
                  <div>
                    <strong>Already have the game?</strong>
                    <div className="faint small">
                      {sourceFolder
                        ? sourceFolder
                        : "Pick the folder that contains the game executable."}
                    </div>
                    {detection && (
                      <div className="small mt-1">
                        <span
                          className={`chip ${looksLikeGame ? (clientMatch?.ok ? "green" : "red") : "red"}`}
                        >
                          {looksLikeGame
                            ? `${detection.expansion ?? "Unknown expansion"} · client ${detection.client ?? "unknown"} · ${detection.confidence} confidence`
                            : (detection.problems[0] ??
                              "This folder does not look like a game client")}
                        </span>
                        {clientMatch && (
                          <span
                            className="small"
                            style={{ color: clientMatch.ok ? "var(--online)" : "var(--danger)" }}
                          >
                            {" "}
                            {clientMatch.text}
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                  <button className="btn" onClick={() => void pickSourceFolder()}>
                    {sourceFolder ? "Choose a different folder…" : "Import from folder…"}
                  </button>
                </div>
              </>
            )}

            <div className="row mt-3" style={{ justifyContent: "space-between" }}>
              <button className="btn btn-ghost" onClick={goBack}>
                ← Back
              </button>
              <button className="btn btn-primary" disabled={!canAdvance} onClick={goNext}>
                Next: review & install →
              </button>
            </div>
          </section>
        )}

        {/* ---------------------------------------------------------- step 5 */}
        {step === "install" && server && realm && (
          <section className="panel">
            <h3>Step 5 — Install & configure</h3>
            {!started ? (
              <>
                <dl className="kv mt-1">
                  <dt>Server</dt>
                  <dd>{server.name}</dd>
                  <dt>Realm</dt>
                  <dd>{realm.name}</dd>
                  <dt>Client</dt>
                  <dd>
                    {realm.client} ({server.expansions.map((e) => e.name).join(", ")})
                  </dd>
                  <dt>Destination</dt>
                  <dd>
                    <code>
                      {automated ? targetPath : copyIntoLibrary ? targetPath : sourceFolder}
                    </code>
                  </dd>
                  <dt>Configuration</dt>
                  <dd>
                    {server.connection.type === "realmlist"
                      ? `Writes realmlist.wtf = ${server.connection.value} (with automatic backup)`
                      : server.connection.type === "config-realmlist"
                        ? `Writes SET realmlist "${server.connection.value}" in WTF/Config.wtf (with automatic backup)`
                        : server.connection.type === "config-portal"
                          ? `Writes SET portal "${server.connection.value}" in WTF/Config.wtf (with automatic backup)`
                          : server.connection.type === "launcher"
                            ? "Handled by the official launcher — the Hub does not touch it"
                            : "Follow the official connection guide (links on the previous step)"}
                  </dd>
                </dl>
                <p className="faint small mt-2">
                  A backup of any existing configuration is saved as <code>*.wsh-backup</code>{" "}
                  before the first change, so Repair and “Restore original config” can always undo
                  it.
                </p>
                <div className="row mt-3" style={{ justifyContent: "space-between" }}>
                  <button className="btn btn-ghost" onClick={goBack} disabled={busy}>
                    ← Back
                  </button>
                  <button
                    className="btn btn-primary btn-lg"
                    onClick={() => void runInstall()}
                    disabled={busy}
                  >
                    {automated
                      ? "Download & install"
                      : copyIntoLibrary
                        ? "Copy & install"
                        : "Register & configure"}
                  </button>
                </div>
              </>
            ) : (
              <div className="stack" style={{ gap: 14 }}>
                {progress ? (
                  <PhaseLabel p={progress} />
                ) : (
                  <div className="row">
                    <div className="skeleton" style={{ height: 14, flex: 1 }} />
                  </div>
                )}
                {busy && progress?.phase === "downloading" && (
                  <div className="row">
                    <button className="btn btn-danger btn-sm" onClick={() => void cancelDownload()}>
                      Cancel download
                    </button>
                    <span className="faint small">
                      Resumable — restarting continues where it stopped.
                    </span>
                  </div>
                )}
                <div className="log-lines" aria-live="polite">
                  {messages.length === 0 ? "Preparing…" : messages.join("\n")}
                </div>
                {error && (
                  <div className="row" style={{ justifyContent: "space-between" }}>
                    <button
                      className="btn"
                      onClick={() => {
                        setStarted(false);
                        setError(null);
                        setProgress(null);
                      }}
                    >
                      ← Try again
                    </button>
                    <button className="btn btn-ghost" onClick={goBack}>
                      Change options
                    </button>
                  </div>
                )}
              </div>
            )}
          </section>
        )}

        {/* ---------------------------------------------------------- step 6 */}
        {step === "done" && entry && (
          <section className="panel" style={{ textAlign: "center" }}>
            <Emblem
              name={server?.name ?? entry.path}
              accent={server?.accent ?? "#d9b26a"}
              size={72}
            />
            <h3 className="mt-2">{server?.name ?? "Installation"} is ready</h3>
            <p className="muted">
              Installed at <code>{entry.path}</code>
            </p>
            {messages.length > 0 && (
              <div className="log-lines mt-2" style={{ textAlign: "left" }}>
                {messages.join("\n")}
              </div>
            )}
            <div className="row mt-3" style={{ justifyContent: "center" }}>
              <button className="btn btn-primary btn-lg" onClick={() => void play()}>
                ▶ Play
              </button>
              <button
                className="btn btn-lg"
                onClick={() =>
                  void bridge
                    .openPath(entry.path)
                    .then((r) => !r.ok && toast(r.error ?? "Could not open folder", "error"))
                }
              >
                Open folder
              </button>
              <button className="btn btn-ghost btn-lg" onClick={() => navigate("library")}>
                Go to library
              </button>
            </div>
            <p className="faint small mt-3">
              Each installation is independent — install another server any time from the library.
            </p>
          </section>
        )}
      </div>
    </div>
  );
}
