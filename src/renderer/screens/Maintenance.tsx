/**
 * Maintenance Centre — structural health checks with honest statuses and
 * a copyable report. Structural checks only; deep file verification is a
 * separate, explicit action.
 */
import { useCallback, useEffect, useState } from "react";
import {
  Wrench,
  RefreshCw,
  Copy,
  CheckCircle2,
  AlertTriangle,
  ShieldAlert,
  LifeBuoy,
  Ban,
} from "lucide-react";
import { useStore } from "../lib/store";
import { bridge } from "../lib/bridge";
import type { MaintenanceIssue, MaintenanceReport } from "@shared/types";

const SEVERITY_META: Record<
  MaintenanceIssue["severity"],
  { label: string; icon: typeof CheckCircle2; chip: string }
> = {
  healthy: { label: "Healthy", icon: CheckCircle2, chip: "green" },
  attention: { label: "Needs attention", icon: AlertTriangle, chip: "blue" },
  repair: { label: "Repair recommended", icon: Wrench, chip: "gold" },
  manual: { label: "Manual action required", icon: LifeBuoy, chip: "muted" },
  unsupported: { label: "Unsupported", icon: Ban, chip: "red" },
};

function reportToText(report: MaintenanceReport): string {
  const lines = [
    "RealmDeck maintenance report",
    `Generated: ${new Date(report.generatedAt).toISOString()}`,
    `Summary: ${report.summary.healthy} healthy · ${report.summary.attention} need attention · ${report.summary.repair} repair recommended · ${report.summary.manual} manual · ${report.summary.unsupported} unsupported`,
    "",
  ];
  for (const issue of report.issues) {
    lines.push(`[${issue.severity.toUpperCase()}] ${issue.serverName} (${issue.installId})`);
    for (const m of issue.messages) lines.push(`  - ${m}`);
    if (issue.helpUrl) lines.push(`  Official help: ${issue.helpUrl}`);
    lines.push("");
  }
  lines.push("Checks performed: folder present, executable present, Data folder present,");
  lines.push("client version vs server requirement, connection configuration, config backups.");
  lines.push("Note: structural checks only — game files were not hash-verified.");
  return lines.join("\n");
}

export function Maintenance() {
  const { toast, installs, navigate } = useStore();
  const [report, setReport] = useState<MaintenanceReport | null>(null);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);

  const run = useCallback(async () => {
    setBusy(true);
    try {
      const res = await bridge.maintenanceReport();
      if (res.ok && res.value) setReport(res.value);
      else toast(res.error ?? "Maintenance check failed.", "error");
    } finally {
      setBusy(false);
    }
  }, [toast]);

  useEffect(() => {
    // Deferred: initial load starts after the effect commits (react-hooks rule).
    const timer = window.setTimeout(() => void run(), 0);
    return () => window.clearTimeout(timer);
  }, [run]);

  const copyReport = async () => {
    if (!report) return;
    try {
      await navigator.clipboard.writeText(reportToText(report));
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
      toast("Report copied to clipboard.", "success");
    } catch {
      toast("Clipboard unavailable — select the report manually.", "error");
    }
  };

  const repair = async (installId: string) => {
    const res = await bridge.repairInstall(installId);
    if (res.ok) {
      toast(res.value?.messages.join(" ") ?? "Repair finished.", "success");
      await run();
    } else {
      toast(res.error ?? "Repair failed.", "error");
    }
  };

  return (
    <>
      <header className="topbar">
        <h2>Maintenance</h2>
        {report && (
          <span className="chip muted">
            {report.summary.healthy}/{report.issues.length} healthy
          </span>
        )}
        <div className="spacer" />
        <button className="btn btn-sm" disabled={busy} onClick={() => void copyReport()}>
          {copied ? <CheckCircle2 size={14} /> : <Copy size={14} />} Copy report
        </button>
        <button className="btn btn-primary btn-sm" disabled={busy} onClick={() => void run()}>
          <RefreshCw size={14} /> {busy ? "Checking…" : "Run checks"}
        </button>
      </header>

      <div className="content">
        {report && (
          <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
            {(Object.keys(SEVERITY_META) as MaintenanceIssue["severity"][]).map((key) => {
              const meta = SEVERITY_META[key];
              const count = report.summary[key];
              if (count === 0 && key !== "healthy") return null;
              return (
                <span key={key} className={`chip ${meta.chip}`}>
                  <meta.icon size={12} /> {count} {meta.label}
                </span>
              );
            })}
          </div>
        )}

        {installs.length === 0 && (
          <div className="empty-state card mt-2">
            <Wrench size={40} />
            <h3>Nothing to maintain yet</h3>
            <p>
              Installations you add will be checked here for missing files and configuration drift.
            </p>
            <button className="btn btn-primary" onClick={() => navigate("wizard", {})}>
              Install a server
            </button>
          </div>
        )}

        <div className="stack mt-2" style={{ gap: 12 }}>
          {report?.issues.map((issue) => {
            const meta = SEVERITY_META[issue.severity];
            const Icon = meta.icon;
            return (
              <article key={issue.installId} className="card">
                <div className="row" style={{ gap: 10 }}>
                  <Icon size={18} />
                  <strong className="grow">{issue.serverName}</strong>
                  <span className={`chip ${meta.chip}`}>{meta.label}</span>
                </div>
                <ul className="small mt-1">
                  {issue.messages.map((m) => (
                    <li key={m}>{m}</li>
                  ))}
                </ul>
                <div className="row mt-1" style={{ gap: 8 }}>
                  {issue.severity === "repair" && (
                    <button
                      className="btn btn-primary btn-sm"
                      onClick={() => void repair(issue.installId)}
                    >
                      <Wrench size={14} /> Repair
                    </button>
                  )}
                  {issue.helpUrl && (
                    <button
                      className="btn btn-sm"
                      onClick={() => void bridge.openExternal(issue.helpUrl!)}
                    >
                      <LifeBuoy size={14} /> Official guide
                    </button>
                  )}
                  <button className="btn btn-ghost btn-sm" onClick={() => navigate("library")}>
                    Open in library
                  </button>
                </div>
              </article>
            );
          })}
        </div>

        <p className="faint small mt-3">
          <ShieldAlert size={14} /> These are structural checks (paths, executables, configuration).
          They are not a full hash-verification of every game file — RealmDeck never claims more
          than it checked.
        </p>
      </div>
    </>
  );
}
