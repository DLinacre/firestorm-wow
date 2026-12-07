/**
 * Applies a server's connection configuration to an installed game folder.
 *
 * Every file is backed up before its first modification. Backups are kept
 * for the lifetime of the installation so a repair or removal can restore
 * the original state. Nothing outside the installation folder is ever
 * touched, and unrelated game files are never overwritten.
 */
import fs from "node:fs/promises";
import path from "node:path";
import type { ConfigBackup, ConnectionConfig } from "../types";

const BACKUP_SUFFIX = ".wsh-backup";

async function exists(p: string): Promise<boolean> {
  try {
    await fs.access(p);
    return true;
  } catch {
    return false;
  }
}

/** Create the first backup of `file` if none exists yet. */
async function backupOnce(file: string): Promise<ConfigBackup | null> {
  if (!(await exists(file))) return null;
  const backupPath = file + BACKUP_SUFFIX;
  if (await exists(backupPath)) return null;
  await fs.copyFile(file, backupPath);
  return { path: file, backupPath, createdAt: Date.now() };
}

function upsertWtfLine(content: string, key: "realmlist" | "portal", value: string): string {
  const line = `SET ${key} "${value}"`;
  const re = new RegExp(`^SET\\s+${key}\\s+"[^"]*"\\s*$`, "im");
  if (re.test(content)) {
    return content.replace(re, line);
  }
  const trimmed = content.replace(/\s*$/, "");
  return trimmed ? `${trimmed}\n${line}\n` : `${line}\n`;
}

export function readWtfSetting(content: string, key: "realmlist" | "portal"): string | null {
  const m = content.match(new RegExp(`^SET\\s+${key}\\s+"([^"]*)"\\s*$`, "im"));
  return m?.[1] ?? null;
}

export interface ApplyResult {
  /** Files written (absolute paths). */
  written: string[];
  backups: ConfigBackup[];
  /** Human-readable outcome for launcher/guide based connections. */
  note: string;
  /** False when nothing could be configured automatically. */
  applied: boolean;
}

async function dataLocaleDirs(installDir: string): Promise<string[]> {
  const dataDir = path.join(installDir, "Data");
  if (!(await exists(dataDir))) return [];
  const entries = await fs.readdir(dataDir, { withFileTypes: true });
  return entries
    .filter((e) => e.isDirectory() && /^[a-z]{2}[A-Z]{2}$/.test(e.name))
    .map((e) => path.join(dataDir, e.name));
}

/**
 * Apply the connection setting for a server to `installDir`.
 * Idempotent: running it twice produces the same result.
 */
export async function applyConnection(
  installDir: string,
  conn: ConnectionConfig,
  knownBackups: ConfigBackup[] = [],
): Promise<ApplyResult> {
  const backups: ConfigBackup[] = [...knownBackups];
  const written: string[] = [];
  const hasBackupFor = (p: string) => backups.some((b) => b.path === p);

  const record = async (file: string) => {
    if (hasBackupFor(file)) return;
    const b = await backupOnce(file);
    if (b) backups.push(b);
  };

  if (conn.type === "launcher") {
    return {
      written,
      backups,
      applied: true,
      note: conn.note ?? "The server's official launcher manages the connection.",
    };
  }
  if (conn.type === "guide") {
    return {
      written,
      backups,
      applied: false,
      note: conn.note ?? "Connection must be configured using the server's official guide.",
    };
  }

  if (conn.type === "realmlist") {
    const localeDirs = await dataLocaleDirs(installDir);
    const targets: string[] = [];
    for (const dir of localeDirs) {
      const file = path.join(dir, "realmlist.wtf");
      if (await exists(file)) targets.push(file);
    }
    if (targets.length === 0) {
      // No locale folder yet — create the standard one.
      const fallback = path.join(installDir, "Data", "enUS");
      await fs.mkdir(fallback, { recursive: true });
      targets.push(path.join(fallback, "realmlist.wtf"));
    }
    for (const file of targets) {
      await record(file);
      await fs.writeFile(file, `set realmlist ${conn.value}\n`, "utf8");
      written.push(file);
    }
    // Newer config may also carry a realmlist line — keep it in sync.
    const configWtf = path.join(installDir, "WTF", "Config.wtf");
    if (await exists(configWtf)) {
      const current = await fs.readFile(configWtf, "utf8");
      if (/^SET\s+realmlist\s+"/im.test(current)) {
        await record(configWtf);
        await fs.writeFile(configWtf, upsertWtfLine(current, "realmlist", conn.value), "utf8");
        written.push(configWtf);
      }
    }
    return {
      written,
      backups,
      applied: true,
      note: conn.note ?? `realmlist set to ${conn.value}`,
    };
  }

  // config-realmlist / config-portal → WTF/Config.wtf
  const key = conn.type === "config-portal" ? "portal" : "realmlist";
  const configWtf = path.join(installDir, "WTF", "Config.wtf");
  const wtfDir = path.dirname(configWtf);
  await fs.mkdir(wtfDir, { recursive: true });
  let current = "";
  if (await exists(configWtf)) {
    current = await fs.readFile(configWtf, "utf8");
    await record(configWtf);
  }
  await fs.writeFile(configWtf, upsertWtfLine(current, key, conn.value), "utf8");
  written.push(configWtf);
  return {
    written,
    backups,
    applied: true,
    note: conn.note ?? `Config.wtf ${key} set to ${conn.value}`,
  };
}

/** Restore every recorded backup (used by repair/rollback). */
export async function restoreBackups(backups: ConfigBackup[]): Promise<string[]> {
  const restored: string[] = [];
  for (const b of backups) {
    if (await exists(b.backupPath)) {
      await fs.copyFile(b.backupPath, b.path);
      restored.push(b.path);
    }
  }
  return restored;
}

/** Read the currently configured connection from an installation (best effort). */
export async function readConnection(
  installDir: string,
): Promise<{ realmlist?: string; portal?: string }> {
  const out: { realmlist?: string; portal?: string } = {};
  const configWtf = path.join(installDir, "WTF", "Config.wtf");
  if (await exists(configWtf)) {
    const content = await fs.readFile(configWtf, "utf8");
    const portal = readWtfSetting(content, "portal");
    const rl = readWtfSetting(content, "realmlist");
    if (portal) out.portal = portal;
    if (rl) out.realmlist = rl;
  }
  if (!out.realmlist) {
    const localeDirs = await dataLocaleDirs(installDir);
    for (const dir of localeDirs) {
      const file = path.join(dir, "realmlist.wtf");
      if (await exists(file)) {
        const content = await fs.readFile(file, "utf8");
        const m = content.match(/set\s+realmlist\s+(\S+)/i);
        if (m) {
          out.realmlist = m[1];
          break;
        }
      }
    }
  }
  return out;
}
