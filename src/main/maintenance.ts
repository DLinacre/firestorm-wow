/**
 * Maintenance Centre: structural health checks for every installation.
 *
 * Honesty rules: these are structural checks (files present, paths valid,
 * configuration coherent) — NOT full game-file verification. The report
 * says exactly what was checked; "verify files" (deep hash) is a separate,
 * explicit action with its own progress.
 */
import fs from "node:fs/promises";
import path from "node:path";
import type { Catalogue, InstallEntry, MaintenanceIssue, MaintenanceReport } from "../shared/types";
import { readConnection } from "../shared/gameconfig/connection";
import { matchClient } from "../shared/gameconfig/detect";
import { detectClient } from "../shared/gameconfig/detect";

async function exists(p: string): Promise<boolean> {
  try {
    await fs.access(p);
    return true;
  } catch {
    return false;
  }
}

export interface MaintenanceInput {
  installs: InstallEntry[];
  catalogue: Catalogue;
}

export async function runMaintenance(input: MaintenanceInput): Promise<MaintenanceReport> {
  const issues: MaintenanceIssue[] = [];
  const serverName = (id: string) =>
    input.catalogue.servers.find((s) => s.id === id)?.name ??
    input.catalogue.closedServers.find((s) => s.id === id)?.name ??
    id;

  for (const install of input.installs) {
    const messages: string[] = [];
    let severity: MaintenanceIssue["severity"] = "healthy";
    let helpUrl: string | undefined;

    const mark = (s: MaintenanceIssue["severity"]) => {
      const order = ["healthy", "attention", "repair", "manual", "unsupported"] as const;
      if (order.indexOf(s) > order.indexOf(severity)) severity = s;
    };

    // 1. Registered path still exists (disconnected drive?).
    if (!(await exists(install.path))) {
      messages.push(
        `Installation folder is missing: ${install.path} (drive disconnected or folder moved).`,
      );
      mark("attention");
      issues.push({
        installId: install.id,
        serverName: serverName(install.serverId),
        severity,
        messages,
      });
      continue;
    }

    // 2. Executable present?
    const exePath = path.isAbsolute(install.executablePath)
      ? install.executablePath
      : path.join(install.path, install.executablePath);
    if (!(await exists(exePath))) {
      messages.push(`Game executable missing: ${install.executablePath}`);
      mark("repair");
    }

    // 3. Data directory present?
    if (!(await exists(path.join(install.path, "Data")))) {
      messages.push("Data folder missing — the installation is incomplete.");
      mark("repair");
    }

    // 4. Client still matches the server's requirement.
    const detected = await detectClient(install.path);
    const server = input.catalogue.servers.find((s) => s.id === install.serverId);
    if (server) {
      const realm = server.realms.find((r) => r.id === install.realmId);
      const required = realm?.client;
      if (required && detected.client) {
        const match = matchClient(detected, required);
        if (match === "mismatch") {
          messages.push(
            `Client mismatch: folder contains ${detected.client}, server requires ${required}.`,
          );
          mark("repair");
          helpUrl = server.website;
        }
      } else if (!detected.client) {
        messages.push("Client version could not be confirmed automatically.");
        mark("attention");
      }
    }

    // 5. Connection configuration coherent?
    const conn = await readConnection(install.path);
    if (server && server.connection.type === "realmlist" && conn.realmlist) {
      const expected = server.connection.value.toLowerCase();
      if (conn.realmlist.toLowerCase() !== expected) {
        messages.push(
          `Connection points at ${conn.realmlist} but ${server.name} expects ${server.connection.value}.`,
        );
        mark("repair");
        helpUrl = server.website;
      }
    }
    if (!install.configured && server && server.connection.type === "realmlist") {
      messages.push("Connection was never configured for this server (repair will apply it).");
      mark("attention");
    }

    // 6. Backups present?
    if (install.configBackups.length === 0 && install.configured) {
      messages.push("No original configuration backup recorded — run Repair to create one.");
      mark("attention");
    }

    if (messages.length === 0) {
      messages.push("All structural checks passed.");
    }

    issues.push({
      installId: install.id,
      serverName: serverName(install.serverId),
      severity,
      messages,
      ...(helpUrl ? { helpUrl } : {}),
    });
  }

  const summary: Record<MaintenanceIssue["severity"], number> = {
    healthy: 0,
    attention: 0,
    repair: 0,
    manual: 0,
    unsupported: 0,
  };
  for (const i of issues) summary[i.severity] += 1;

  return { generatedAt: Date.now(), issues, summary };
}

/** Copyable troubleshooting report (plain text, no local paths beyond installs'). */
export function formatMaintenanceReport(report: MaintenanceReport): string {
  const lines: string[] = [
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
