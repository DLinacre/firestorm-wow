/**
 * Storage Manager — real drive information, install space planning and
 * safe cleanup previews.
 */
import { useCallback, useEffect, useState } from "react";
import { HardDrive, RefreshCw, Trash2, ShieldAlert, CheckCircle2 } from "lucide-react";
import { useStore } from "../lib/store";
import { bridge } from "../lib/bridge";
import { formatBytes } from "../lib/format";
import type { CleanupPlan, DriveInfo, SpacePlan } from "@shared/types";

function pct(drive: DriveInfo): number {
  if (drive.totalBytes <= 0) return 0;
  return Math.min(100, Math.round(((drive.totalBytes - drive.freeBytes) / drive.totalBytes) * 100));
}

export function Storage() {
  const { toast, reloadSettings } = useStore();
  const [drives, setDrives] = useState<DriveInfo[]>([]);
  const [loading, setLoading] = useState(false);
  const [plan, setPlan] = useState<SpacePlan | null>(null);
  const [planForm, setPlanForm] = useState({ extracted: "", download: "", dest: "" });
  const [cleanup, setCleanup] = useState<CleanupPlan | null>(null);
  const [selectedPaths, setSelectedPaths] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);

  const reload = useCallback(async () => {
    setLoading(true);
    try {
      const res = await bridge.listDrives();
      if (res.ok && res.value) setDrives(res.value);
      else toast(res.error ?? "Could not read drive information.", "error");
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    // Deferred: initial load starts after the effect commits (react-hooks rule).
    const timer = window.setTimeout(() => void reload(), 0);
    return () => window.clearTimeout(timer);
  }, [reload]);

  const parseGb = (s: string): number | null => {
    const n = Number.parseFloat(s.replace(",", "."));
    return Number.isFinite(n) && n >= 0 ? Math.round(n * 1024 ** 3) : null;
  };

  const runPlan = useCallback(async () => {
    const dest = planForm.dest || drives[0]?.path || "";
    if (!dest) {
      toast("Choose a destination drive first.", "error");
      return;
    }
    const res = await bridge.planSpace({
      downloadBytes: planForm.download ? parseGb(planForm.download) : null,
      extractedBytes: planForm.extracted ? parseGb(planForm.extracted) : null,
      destPath: dest,
    });
    if (res.ok && res.value) setPlan(res.value);
    else toast(res.error ?? "Could not calculate space.", "error");
  }, [planForm, drives, toast]);

  const previewCleanup = useCallback(async () => {
    setBusy(true);
    try {
      const res = await bridge.cleanupPreview();
      if (res.ok && res.value) {
        setCleanup(res.value);
        setSelectedPaths(new Set(res.value.items.filter((i) => i.selected).map((i) => i.path)));
      } else {
        toast(res.error ?? "Could not build the cleanup preview.", "error");
      }
    } finally {
      setBusy(false);
    }
  }, [toast]);

  const runCleanup = useCallback(async () => {
    if (selectedPaths.size === 0) {
      toast("Nothing selected.", "info");
      return;
    }
    const confirmed = window.confirm(
      `Delete ${selectedPaths.size} file(s)?\n\nRealmDeck only removes files inside its own data folder (partial downloads, old logs, temp folders). Game installations are never touched.`,
    );
    if (!confirmed) return;
    setBusy(true);
    try {
      const res = await bridge.runCleanup([...selectedPaths]);
      if (res.ok && res.value) {
        toast(
          `Removed ${res.value.removed} file(s) — ${formatBytes(res.value.bytes)} recovered.`,
          "success",
        );
        await previewCleanup();
      } else {
        toast(res.error ?? "Cleanup failed.", "error");
      }
    } finally {
      setBusy(false);
    }
  }, [selectedPaths, toast, previewCleanup]);

  const setDefaultDrive = async (drive: DriveInfo) => {
    const res = await bridge.setSettings({
      defaultInstallRoot: `${drive.path}WoW Private Servers`,
    });
    if (res.ok) {
      toast(`Default install location set to ${drive.path}WoW Private Servers`, "success");
      await reloadSettings();
    } else {
      toast(res.error ?? "Could not save setting.", "error");
    }
  };

  const totalFree = drives.reduce((s, d) => s + d.freeBytes, 0);
  const totalSize = drives.reduce((s, d) => s + d.totalBytes, 0);

  return (
    <>
      <header className="topbar">
        <h2>Storage</h2>
        <span className="chip muted">
          {drives.length} drive{drives.length === 1 ? "" : "s"} · {formatBytes(totalFree)} free of{" "}
          {formatBytes(totalSize)}
        </span>
        <div className="spacer" />
        <button className="btn btn-sm" disabled={loading} onClick={() => void reload()}>
          <RefreshCw size={14} /> {loading ? "Refreshing…" : "Refresh"}
        </button>
      </header>

      <div className="content">
        <div className="grid cards">
          {drives.map((drive) => (
            <article key={drive.path} className="card">
              <div className="row" style={{ gap: 10 }}>
                <HardDrive size={20} />
                <strong>
                  {drive.letter ? `${drive.letter}:` : drive.path}
                  {drive.label ? ` ${drive.label}` : ""}
                </strong>
                <div className="spacer" />
                <span className="chip muted">{drive.kind}</span>
                {drive.system && <span className="chip muted">system</span>}
              </div>
              <div className="row mt-2" style={{ gap: 16 }}>
                <div>
                  <div className="faint small">Total</div>
                  <strong>{formatBytes(drive.totalBytes)}</strong>
                </div>
                <div>
                  <div className="faint small">Used</div>
                  <strong>{formatBytes(drive.totalBytes - drive.freeBytes)}</strong>
                </div>
                <div>
                  <div className="faint small">Free</div>
                  <strong>{formatBytes(drive.freeBytes)}</strong>
                </div>
                <div>
                  <div className="faint small">Usage</div>
                  <strong>{pct(drive)}%</strong>
                </div>
              </div>
              <div className="progress-track mt-2" aria-hidden>
                <div
                  className={`progress-bar ${pct(drive) >= 90 ? "danger" : pct(drive) >= 75 ? "warn" : ""}`}
                  style={{ width: `${pct(drive)}%` }}
                />
              </div>
              {drive.fileSystem && <div className="small faint mt-1">{drive.fileSystem}</div>}
              <div className="row mt-2">
                <button className="btn btn-sm" onClick={() => void setDefaultDrive(drive)}>
                  Use as default install drive
                </button>
              </div>
            </article>
          ))}
        </div>

        <h3 className="section-title mt-3">Installation space calculator</h3>
        <div className="panel">
          <div className="row" style={{ gap: 10, flexWrap: "wrap" }}>
            <label className="field">
              <span>Extracted size (GB)</span>
              <input
                inputMode="decimal"
                placeholder="e.g. 18.4"
                value={planForm.extracted}
                onChange={(e) => setPlanForm((f) => ({ ...f, extracted: e.target.value }))}
              />
            </label>
            <label className="field">
              <span>Download size (GB)</span>
              <input
                inputMode="decimal"
                placeholder="e.g. 7.8"
                value={planForm.download}
                onChange={(e) => setPlanForm((f) => ({ ...f, download: e.target.value }))}
              />
            </label>
            <label className="field">
              <span>Destination</span>
              <select
                value={planForm.dest}
                onChange={(e) => setPlanForm((f) => ({ ...f, dest: e.target.value }))}
              >
                <option value="">{drives[0]?.path ?? "—"}</option>
                {drives.map((d) => (
                  <option key={d.path} value={d.path}>
                    {d.letter ? `${d.letter}:` : d.path} ({formatBytes(d.freeBytes)} free)
                  </option>
                ))}
              </select>
            </label>
            <button className="btn btn-primary" onClick={() => void runPlan()}>
              Calculate
            </button>
          </div>
          {plan && (
            <div className="mt-2">
              <div className="row" style={{ gap: 10, flexWrap: "wrap" }}>
                <span className={`chip ${plan.ok ? "green" : "red"}`}>
                  {plan.ok ? "Enough space" : "Not enough space"}
                </span>
                {plan.remainingBytes !== null && (
                  <span className="chip muted">
                    Estimated remaining: {formatBytes(plan.remainingBytes)}
                  </span>
                )}
                {plan.shortfallBytes > 0 && (
                  <span className="chip red">
                    Shortfall: {formatBytes(plan.shortfallBytes)} on destination
                  </span>
                )}
              </div>
              {plan.warnings.map((w) => (
                <div key={w} className="small mt-1" style={{ color: "var(--amber, #e5c07b)" }}>
                  {w}
                </div>
              ))}
              <div className="small faint mt-1">
                Download:{" "}
                {plan.downloadBytes !== null ? formatBytes(plan.downloadBytes) : "unknown"} ·
                Extracted:{" "}
                {plan.extractedBytes !== null ? formatBytes(plan.extractedBytes) : "unknown"} ·
                Temp: {plan.tempBytes !== null ? formatBytes(plan.tempBytes) : "unknown"}
              </div>
            </div>
          )}
        </div>

        <h3 className="section-title mt-3">Download cache & cleanup</h3>
        <div className="panel">
          {!cleanup && (
            <div className="row" style={{ gap: 10 }}>
              <p className="grow small faint">
                Preview which incomplete downloads, temporary folders and old logs RealmDeck could
                remove. Game installations and shared clients are always protected.
              </p>
              <button className="btn" disabled={busy} onClick={() => void previewCleanup()}>
                <Trash2 size={14} /> Preview cleanup
              </button>
            </div>
          )}
          {cleanup && (
            <>
              <div className="row" style={{ gap: 10 }}>
                <strong className="grow">
                  Potential space recovery: {formatBytes(cleanup.selectedBytes)}
                </strong>
                <button className="btn btn-sm" onClick={() => setCleanup(null)}>
                  Close
                </button>
                <button
                  className="btn btn-danger btn-sm"
                  disabled={busy || selectedPaths.size === 0}
                  onClick={() => void runCleanup()}
                >
                  <Trash2 size={14} /> Delete selected ({selectedPaths.size})
                </button>
              </div>
              {cleanup.items.length === 0 ? (
                <p className="small faint mt-2">
                  <CheckCircle2 size={14} /> Nothing to clean up — your cache is already tidy.
                </p>
              ) : (
                <ul className="stack mt-2" style={{ gap: 6, listStyle: "none", padding: 0 }}>
                  {cleanup.items.map((item) => (
                    <li key={item.path} className="row" style={{ gap: 8 }}>
                      <input
                        type="checkbox"
                        checked={selectedPaths.has(item.path)}
                        onChange={(e) =>
                          setSelectedPaths((s) => {
                            const next = new Set(s);
                            if (e.target.checked) next.add(item.path);
                            else next.delete(item.path);
                            return next;
                          })
                        }
                      />
                      <span className="grow small" style={{ wordBreak: "break-all" }}>
                        {item.path}
                        <span className="faint"> — {item.reason}</span>
                      </span>
                      <span className="chip muted">{formatBytes(item.bytes)}</span>
                    </li>
                  ))}
                </ul>
              )}
              <p className="small mt-2" style={{ color: "var(--amber, #e5c07b)" }}>
                <ShieldAlert size={14} /> Nothing outside RealmDeck's data folder can be deleted
                here.
              </p>
            </>
          )}
        </div>
      </div>
    </>
  );
}
