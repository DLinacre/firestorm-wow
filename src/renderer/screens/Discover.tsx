/**
 * Scan My PC — automatic WoW game discovery.
 * Quick scan of known locations, deep/selected scans, cancel, and
 * inspectable detection reports. Nothing is registered without consent.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import {
  Search,
  X,
  FolderOpen,
  RefreshCw,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  HelpCircle,
  Ban,
} from "lucide-react";
import { useStore } from "../lib/store";
import { bridge } from "../lib/bridge";
import { formatBytes } from "../lib/format";
import type { DetectionReport, ScanProgressEvent } from "@shared/types";

const STATUS_ICON: Record<string, typeof Search> = {
  "exact-match": CheckCircle2,
  "likely-match": CheckCircle2,
  "possible-match": HelpCircle,
  incompatible: Ban,
  "unknown-version": HelpCircle,
  "incomplete-installation": AlertTriangle,
};

const STATUS_CLASS: Record<string, string> = {
  "exact-match": "green",
  "likely-match": "green",
  "possible-match": "blue",
  incompatible: "red",
  "unknown-version": "muted",
  "incomplete-installation": "red",
};

export function Discover() {
  const { navigate, toast } = useStore();
  const [scanId, setScanId] = useState<string | null>(null);
  const [progress, setProgress] = useState<ScanProgressEvent | null>(null);
  const [found, setFound] = useState<DetectionReport[]>([]);
  const [selected, setSelected] = useState<DetectionReport | null>(null);
  const [ignored, setIgnored] = useState<Set<string>>(new Set());
  const [registered, setRegistered] = useState<Set<string>>(new Set());
  const scanIdRef = useRef<string | null>(null);

  useEffect(() => {
    const off = bridge.onScanProgress((e) => {
      if (e.scanId !== scanIdRef.current) return;
      setProgress(e);
      if (e.found.length > 0) setFound(e.found);
      if (e.phase === "done" || e.phase === "cancelled" || e.phase === "error") {
        if (e.error) toast(e.error, "error");
        setScanId(null);
        scanIdRef.current = null;
      }
    });
    return off;
  }, [toast]);

  const startScan = useCallback(
    async (mode: "quick" | "deep") => {
      const res = await bridge.startScan({ mode });
      if (res.ok && res.value) {
        scanIdRef.current = res.value.scanId;
        setScanId(res.value.scanId);
        setFound([]);
        setProgress(null);
        setSelected(null);
      } else {
        toast(res.error ?? "Scan could not start.", "error");
      }
    },
    [toast],
  );

  const cancelScan = useCallback(async () => {
    if (!scanIdRef.current) return;
    await bridge.cancelScan(scanIdRef.current);
  }, []);

  const chooseFolder = useCallback(async () => {
    const res = await bridge.chooseFolder("Choose a folder to scan for game clients");
    if (!res.ok || !res.value) return;
    const report = await bridge.detectReport(res.value);
    if (report.ok && report.value) {
      setFound((f) => [report.value!, ...f.filter((x) => x.path !== report.value!.path)]);
      setSelected(report.value);
    } else {
      toast(report.error ?? "Could not inspect that folder.", "error");
    }
  }, [toast]);

  const register = useCallback(
    async (report: DetectionReport) => {
      const res = await bridge.registerClient(report.path);
      if (res.ok) {
        setRegistered((s) => new Set(s).add(report.path));
        toast(`Added to the Shared Game Library: ${report.path}`, "success");
      } else {
        toast(res.error ?? "Could not register this installation.", "error");
      }
    },
    [toast],
  );

  const scanning = scanId !== null;
  const visible = found.filter((f) => !ignored.has(f.path));

  return (
    <>
      <header className="topbar">
        <h2>Scan My PC</h2>
        <span className="chip muted">Local only — nothing is uploaded</span>
        <div className="spacer" />
        {!scanning && (
          <>
            <button className="btn btn-sm" onClick={() => void chooseFolder()}>
              <FolderOpen size={14} /> Choose folder
            </button>
            <button className="btn btn-sm" onClick={() => void startScan("deep")}>
              <Search size={14} /> Deep scan
            </button>
            <button className="btn btn-primary btn-sm" onClick={() => void startScan("quick")}>
              <Search size={14} /> Quick scan
            </button>
          </>
        )}
        {scanning && (
          <button className="btn btn-danger btn-sm" onClick={() => void cancelScan()}>
            <X size={14} /> Cancel scan
          </button>
        )}
      </header>

      <div className="content">
        {progress && scanning && (
          <div className="panel" role="status" aria-live="polite">
            <div className="row" style={{ gap: 10 }}>
              <RefreshCw size={16} className="spin" />
              <strong>
                {progress.phase === "listing"
                  ? "Preparing scan…"
                  : progress.phase === "fingerprinting"
                    ? "Inspecting candidate…"
                    : "Scanning folders…"}
              </strong>
              <span className="chip muted">{progress.dirsVisited} folders</span>
              <span className="chip muted">{found.length} found</span>
            </div>
            {progress.currentPath && (
              <div className="small faint mt-1" style={{ wordBreak: "break-all" }}>
                {progress.currentPath}
              </div>
            )}
            <div className="progress-track mt-2">
              <div className="progress-bar indeterminate" />
            </div>
          </div>
        )}

        {!scanning && found.length === 0 && (
          <div className="empty-state card">
            <Search size={40} />
            <h3>Find your World of Warcraft clients</h3>
            <p>
              RealmDeck checks well-known install locations and the folders you choose — never your
              whole system — and reports what it finds with the evidence used.
            </p>
            <div className="row" style={{ justifyContent: "center", gap: 10 }}>
              <button className="btn btn-primary" onClick={() => void startScan("quick")}>
                Scan my PC
              </button>
              <button className="btn btn-ghost" onClick={() => void chooseFolder()}>
                Choose a folder
              </button>
            </div>
          </div>
        )}

        {visible.length > 0 && (
          <div className="stack" style={{ gap: 14 }}>
            <div className="row" style={{ gap: 8 }}>
              <h3 className="section-title">Discovered installations ({visible.length})</h3>
            </div>
            {visible.map((report) => {
              const Icon = STATUS_ICON[report.status] ?? HelpCircle;
              const isRegistered = registered.has(report.path);
              return (
                <article key={report.path} className="card">
                  <div className="row" style={{ gap: 10, alignItems: "flex-start" }}>
                    <Icon size={20} />
                    <div className="grow">
                      <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
                        <strong>
                          World of Warcraft — {report.expansion ?? "Expansion unknown"}
                        </strong>
                        <span className={`chip ${STATUS_CLASS[report.status] ?? "muted"}`}>
                          {report.statusLabel}
                        </span>
                        {isRegistered && <span className="chip green">In Shared Library</span>}
                      </div>
                      <div className="small faint mt-1" style={{ wordBreak: "break-all" }}>
                        {report.path}
                      </div>
                      <div className="row mt-1" style={{ gap: 8, flexWrap: "wrap" }}>
                        <span className="chip muted">Client {report.client ?? "unknown"}</span>
                        {report.build && <span className="chip muted">Build {report.build}</span>}
                        <span className="chip muted">
                          {report.approxSizeBytes
                            ? `≈ ${formatBytes(report.approxSizeBytes)} data`
                            : "Size unknown"}
                        </span>
                        <span className="chip muted">Confidence: {report.confidence}</span>
                      </div>
                      {report.compatibleServers.length > 0 && (
                        <div className="small mt-1">
                          <strong>{report.compatibleServers.length}</strong> server
                          {report.compatibleServers.length === 1 ? "" : "s"} can use this client
                          {report.compatibleServers.length > 0 && (
                            <span className="faint">
                              {" "}
                              — e.g.{" "}
                              {report.compatibleServers
                                .slice(0, 3)
                                .map((c) => c.serverName)
                                .join(", ")}
                            </span>
                          )}
                        </div>
                      )}
                      {report.problems.length > 0 && (
                        <div className="small mt-1" style={{ color: "var(--red, #e06c75)" }}>
                          {report.problems.join(" ")}
                        </div>
                      )}
                    </div>
                    <div className="install-actions" style={{ flexDirection: "column" }}>
                      <button className="btn btn-sm" onClick={() => setSelected(report)}>
                        Details
                      </button>
                      {report.status !== "incomplete-installation" &&
                        report.status !== "incompatible" && (
                          <button
                            className="btn btn-primary btn-sm"
                            disabled={isRegistered}
                            onClick={() => void register(report)}
                          >
                            {isRegistered ? "Added" : "Add to RealmDeck"}
                          </button>
                        )}
                      <button
                        className="btn btn-ghost btn-sm"
                        onClick={() => setIgnored((s) => new Set(s).add(report.path))}
                      >
                        Ignore
                      </button>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}

        {found.length > 0 && ignored.size > 0 && (
          <button className="btn btn-ghost btn-sm mt-2" onClick={() => setIgnored(new Set())}>
            Show {ignored.size} ignored installation{ignored.size === 1 ? "" : "s"}
          </button>
        )}
      </div>

      {selected && (
        <div className="modal-backdrop" onClick={() => setSelected(null)}>
          <div
            className="card modal"
            role="dialog"
            aria-label="Detection details"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="row">
              <h3>Detection report</h3>
              <div className="spacer" />
              <button className="btn btn-ghost btn-sm" onClick={() => setSelected(null)}>
                <XCircle size={16} />
              </button>
            </div>
            <div className="row mt-2" style={{ gap: 8, flexWrap: "wrap" }}>
              <span className={`chip ${STATUS_CLASS[selected.status] ?? "muted"}`}>
                {selected.statusLabel}
              </span>
              <span className="chip muted">{selected.expansion ?? "Unknown expansion"}</span>
              <span className="chip muted">{selected.client ?? "Unknown client"}</span>
              {selected.build && <span className="chip muted">Build {selected.build}</span>}
            </div>
            <div className="small faint mt-1" style={{ wordBreak: "break-all" }}>
              {selected.path}
            </div>
            <h4 className="mt-2">Evidence</h4>
            <ul className="small">
              {selected.evidence.map((e) => (
                <li key={e}>{e}</li>
              ))}
              {selected.evidence.length === 0 && <li className="faint">No evidence collected.</li>}
            </ul>
            {selected.problems.length > 0 && (
              <>
                <h4>Problems</h4>
                <ul className="small">
                  {selected.problems.map((p) => (
                    <li key={p}>{p}</li>
                  ))}
                </ul>
              </>
            )}
            <div className="row mt-2" style={{ gap: 8 }}>
              {selected.status !== "incomplete-installation" && (
                <button
                  className="btn btn-primary btn-sm"
                  disabled={registered.has(selected.path)}
                  onClick={() => void register(selected)}
                >
                  {registered.has(selected.path) ? "Added" : "Add to RealmDeck"}
                </button>
              )}
              <button className="btn btn-sm" onClick={() => void bridge.openPath(selected.path)}>
                Open folder
              </button>
              <button
                className="btn btn-ghost btn-sm"
                onClick={() => {
                  setIgnored((s) => new Set(s).add(selected.path));
                  setSelected(null);
                }}
              >
                Ignore
              </button>
            </div>
          </div>
        </div>
      )}
      <p className="faint small mt-2">
        Scans run entirely on this PC — no folder lists ever leave it.{" "}
        <button className="linklike" onClick={() => navigate("maintenance")}>
          Run maintenance checks
        </button>
      </p>
    </>
  );
}
