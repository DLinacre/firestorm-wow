/**
 * Downloads — active transfer progress, speed/ETA and cache management.
 * Progress events come from the main-process download manager; history is
 * kept honest (only what actually ran in this session).
 */
import { useEffect, useState } from "react";
import { Download, XCircle, Trash2, ShieldCheck } from "lucide-react";
import { useStore } from "../lib/store";
import { bridge } from "../lib/bridge";
import { formatBytes, formatDuration } from "../lib/format";
import type { DownloadProgress } from "@shared/types";

function eta(p: DownloadProgress): string | null {
  if (p.phase !== "downloading" || p.totalBytes === null || p.bytesPerSecond <= 0) return null;
  const remaining = (p.totalBytes - p.receivedBytes) / p.bytesPerSecond;
  if (!Number.isFinite(remaining) || remaining < 0) return null;
  return formatDuration(remaining);
}

export function Downloads() {
  const { toast, navigate } = useStore();
  const [current, setCurrent] = useState<DownloadProgress | null>(null);
  const [history, setHistory] = useState<DownloadProgress[]>([]);

  useEffect(() => {
    const off = bridge.onDownloadProgress((p) => {
      setCurrent(p);
      if (p.phase === "done" || p.phase === "error" || p.phase === "cancelled") {
        setHistory((h) => [p, ...h.filter((x) => x.jobId !== p.jobId)].slice(0, 20));
        if (p.phase === "error") toast(p.error ?? "Download failed.", "error");
        if (p.phase === "done") toast(`Downloaded ${p.filePath ?? ""}`, "success");
      }
    });
    return off;
  }, [toast]);

  const active =
    current && ["downloading", "verifying", "extracting", "copying"].includes(current.phase);

  return (
    <>
      <header className="topbar">
        <h2>Downloads</h2>
        <span className="chip muted">HTTPS · SHA-256 · resumable</span>
        <div className="spacer" />
        <button className="btn btn-sm" onClick={() => navigate("storage")}>
          <Trash2 size={14} /> Cache & cleanup
        </button>
      </header>

      <div className="content">
        {!active && history.length === 0 && (
          <div className="empty-state card">
            <Download size={40} />
            <h3>No downloads in this session</h3>
            <p>
              Client downloads start from the install wizard. Transfers are resumable, verified with
              SHA-256 when the publisher provides a checksum, and only ever fetched from official,
              allowlisted URLs.
            </p>
            <button className="btn btn-primary" onClick={() => navigate("wizard", {})}>
              Start an install
            </button>
          </div>
        )}

        {active && current && (
          <article className="card">
            <div className="row" style={{ gap: 10 }}>
              <Download size={18} />
              <strong className="grow" style={{ wordBreak: "break-all" }}>
                {current.url}
              </strong>
              <button
                className="btn btn-danger btn-sm"
                onClick={() => void bridge.cancelDownload(current.jobId)}
              >
                <XCircle size={14} /> Cancel
              </button>
            </div>
            <div
              className="progress-track mt-2"
              role="progressbar"
              aria-valuenow={Math.round((current.fraction ?? 0) * 100)}
              aria-valuemin={0}
              aria-valuemax={100}
            >
              <div
                className={`progress-fill ${current.fraction === null ? "indeterminate" : ""}`}
                style={{
                  width: current.fraction !== null ? `${current.fraction * 100}%` : undefined,
                }}
              />
            </div>
            <div className="row mt-1" style={{ gap: 8, flexWrap: "wrap" }}>
              <span className="chip muted">
                {formatBytes(current.receivedBytes)}
                {current.totalBytes !== null ? ` / ${formatBytes(current.totalBytes)}` : ""}
              </span>
              {current.bytesPerSecond > 0 && (
                <span className="chip muted">{formatBytes(current.bytesPerSecond)}/s</span>
              )}
              {eta(current) && <span className="chip muted">{eta(current)} left</span>}
              <span className="chip blue">{current.phase}</span>
            </div>
          </article>
        )}

        {history.length > 0 && (
          <>
            <h3 className="section-title mt-3">This session</h3>
            <div className="stack" style={{ gap: 8 }}>
              {history.map((p) => (
                <article key={p.jobId} className="card">
                  <div className="row" style={{ gap: 8 }}>
                    <span
                      className={`chip ${p.phase === "done" ? "green" : p.phase === "error" ? "red" : "muted"}`}
                    >
                      {p.phase}
                    </span>
                    <span className="grow small" style={{ wordBreak: "break-all" }}>
                      {p.filePath ?? p.url}
                    </span>
                    <span className="chip muted">{formatBytes(p.receivedBytes)}</span>
                  </div>
                  {p.phase === "error" && p.error && (
                    <div className="small mt-1" style={{ color: "var(--red, #e06c75)" }}>
                      {p.error}
                    </div>
                  )}
                </article>
              ))}
            </div>
          </>
        )}

        <div className="panel mt-3">
          <div className="row" style={{ gap: 8 }}>
            <ShieldCheck size={16} />
            <strong>How downloads are verified</strong>
          </div>
          <ul className="small mt-1">
            <li>HTTPS only, official allowlisted URLs from the server catalogue.</li>
            <li>SHA-256 checked whenever the publisher publishes a checksum.</li>
            <li>
              Otherwise a local hash is calculated and labelled locally calculated — never presented
              as an official verification.
            </li>
            <li>Archives are extracted with zip-slip and symlink protection.</li>
          </ul>
        </div>
      </div>
    </>
  );
}
