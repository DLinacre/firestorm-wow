/** Settings + rolling log file stores (both plain JSON/text in userData). */
import fs from "node:fs/promises";
import path from "node:path";
import type { LogLine } from "../shared/types";

export interface HubSettings {
  defaultInstallRoot: string | null;
  statsRefreshSeconds: number;
  showClosedServers: boolean;
  catalogueUpdateCheckedAt: number | null;
  lastOpenedScreen: string | null;
  /** Optional lightweight startup scan of known game folders. */
  startupScan?: boolean;
  /** Favourite server ids. */
  favouriteServerIds?: string[];
  /** Installations hidden from suggestions. */
  hiddenInstallIds?: string[];
  /** Notification frequency. */
  notifyLevel?: "all" | "errors" | "off";
  /** Retention for unused download archives (days). */
  archiveRetentionDays?: number;
}

const DEFAULTS: HubSettings = {
  defaultInstallRoot: null,
  statsRefreshSeconds: 120,
  showClosedServers: true,
  catalogueUpdateCheckedAt: null,
  lastOpenedScreen: null,
};

export class SettingsStore {
  private cache: HubSettings | null = null;
  private readonly file: string;

  constructor(dataDir: string) {
    this.file = path.join(dataDir, "settings.json");
  }

  async get(): Promise<HubSettings> {
    if (this.cache) return this.cache;
    try {
      const raw = await fs.readFile(this.file, "utf8");
      this.cache = { ...DEFAULTS, ...(JSON.parse(raw) as Partial<HubSettings>) };
    } catch {
      this.cache = { ...DEFAULTS };
    }
    return this.cache;
  }

  async patch(patch: Partial<HubSettings>): Promise<HubSettings> {
    const current = await this.get();
    const next: HubSettings = { ...current, ...patch };
    // Clamp the refresh interval to something that will not hammer sources.
    next.statsRefreshSeconds = Math.min(3600, Math.max(30, next.statsRefreshSeconds));
    this.cache = next;
    await fs.mkdir(path.dirname(this.file), { recursive: true });
    const tmp = this.file + ".tmp";
    await fs.writeFile(tmp, JSON.stringify(next, null, 2), "utf8");
    await fs.rename(tmp, this.file);
    return next;
  }
}

const MAX_LOG_LINES = 500;

export class LogStore {
  private readonly lines: LogLine[] = [];
  private readonly file: string;

  constructor(dataDir: string) {
    this.file = path.join(dataDir, "hub.log");
  }

  private async append(line: LogLine): Promise<void> {
    this.lines.push(line);
    if (this.lines.length > MAX_LOG_LINES) this.lines.splice(0, this.lines.length - MAX_LOG_LINES);
    try {
      await fs.mkdir(path.dirname(this.file), { recursive: true });
      await fs.appendFile(
        this.file,
        `${new Date(line.time).toISOString()} [${line.level}] ${line.message}\n`,
        "utf8",
      );
    } catch {
      /* logging must never break the app */
    }
  }

  info(message: string): void {
    void this.append({ time: Date.now(), level: "info", message });
  }
  warn(message: string): void {
    void this.append({ time: Date.now(), level: "warn", message });
  }
  error(message: string): void {
    void this.append({ time: Date.now(), level: "error", message });
  }

  async recent(): Promise<LogLine[]> {
    if (this.lines.length === 0) {
      try {
        const raw = await fs.readFile(this.file, "utf8");
        const entries = raw
          .split("\n")
          .filter(Boolean)
          .slice(-MAX_LOG_LINES)
          .map<LogLine>((l) => {
            const m = l.match(/^(\S+) \[(info|warn|error)\] (.*)$/);
            return m
              ? {
                  time: Date.parse(m[1]!) || Date.now(),
                  level: m[2] as LogLine["level"],
                  message: m[3]!,
                }
              : { time: Date.now(), level: "info", message: l };
          });
        this.lines.push(...entries);
      } catch {
        /* no log file yet */
      }
    }
    return [...this.lines];
  }

  async filePath(): Promise<string> {
    return this.file;
  }
}
