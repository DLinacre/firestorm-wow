/**
 * Single-launch lock for a shared physical client.
 *
 * Two server profiles must never change the same installation's
 * configuration at the same time, and a profile switch must wait until
 * the game has closed. The lock is a small JSON file next to the client
 * (inside RealmDeck's data dir, keyed by client id) — atomic writes only.
 */
import fs from "node:fs/promises";
import path from "node:path";

export interface LockState {
  clientId: string;
  /** Install/profile id that holds the lock. */
  ownerId: string;
  pid: number;
  acquiredAt: number;
}

export interface LockCheck {
  held: boolean;
  state?: LockState;
  /** True when the holder's process is gone — the lock is stale. */
  stale?: boolean;
}

/** Is the recorded pid currently alive? (Windows + POSIX.) */
export function pidAlive(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    // EPERM means the process exists but belongs to someone else.
    return (e as NodeJS.ErrnoException).code === "EPERM";
  }
}

export function isStale(
  state: LockState,
  alive: boolean,
  now: number,
  maxAgeMs = 12 * 3600_000,
): boolean {
  if (!alive) return true;
  return now - state.acquiredAt > maxAgeMs;
}

export class ClientLock {
  constructor(private readonly lockDir: string) {}

  private fileFor(clientId: string): string {
    const safe = clientId.replace(/[^a-zA-Z0-9._-]/g, "_");
    return path.join(this.lockDir, `${safe}.lock.json`);
  }

  async check(clientId: string): Promise<LockCheck> {
    try {
      const raw = await fs.readFile(this.fileFor(clientId), "utf8");
      const state = JSON.parse(raw) as LockState;
      const alive = pidAlive(state.pid);
      if (isStale(state, alive, Date.now())) {
        return { held: false, state, stale: true };
      }
      return { held: true, state };
    } catch {
      return { held: false };
    }
  }

  /**
   * Acquire the lock for `ownerId`. Returns false when another live
   * owner holds it. Stale locks are replaced automatically.
   */
  async acquire(clientId: string, ownerId: string): Promise<boolean> {
    const current = await this.check(clientId);
    if (current.held && current.state?.ownerId !== ownerId) return false;
    const state: LockState = {
      clientId,
      ownerId,
      pid: process.pid,
      acquiredAt: Date.now(),
    };
    await fs.mkdir(this.lockDir, { recursive: true });
    const file = this.fileFor(clientId);
    const tmp = `${file}.${process.pid}.tmp`;
    await fs.writeFile(tmp, JSON.stringify(state), "utf8");
    await fs.rename(tmp, file); // atomic on the same volume
    return true;
  }

  async release(clientId: string, ownerId: string): Promise<void> {
    try {
      const raw = await fs.readFile(this.fileFor(clientId), "utf8");
      const state = JSON.parse(raw) as LockState;
      if (state.ownerId === ownerId) {
        await fs.rm(this.fileFor(clientId), { force: true });
      }
    } catch {
      /* already gone */
    }
  }
}
