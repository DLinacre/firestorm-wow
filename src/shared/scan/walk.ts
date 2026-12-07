/**
 * Safe directory walking for game discovery.
 *
 * Guarantees:
 *  - never follows symlinks / junctions / reparse points (loop-proof);
 *  - bounded depth and folder budget (no endless scans);
 *  - skips inaccessible folders and records why;
 *  - fully cancellable via AbortSignal;
 *  - reports progress for the UI.
 *
 * The filesystem is injected so the rules are unit-testable without a
 * real Windows machine.
 */
import path from "node:path";
import fsp from "node:fs/promises";
import fsl from "node:fs";

export interface WalkFile {
  name: string;
  size: number;
}

export interface WalkDir {
  /** Absolute path of the directory itself. */
  path: string;
  /** Files directly inside the directory (capped). */
  files: WalkFile[];
  /** Sub-directory names (not followed symlinks). */
  subdirs: string[];
}

export interface SkipRecord {
  path: string;
  reason: "access-denied" | "reparse-point" | "depth" | "budget" | "error";
  detail?: string;
}

export interface WalkOptions {
  /** Maximum directory depth from the root (root = depth 0). */
  maxDepth?: number;
  /** Stop after visiting this many directories. */
  maxDirs?: number;
  /** Stop after listing this many files in total. */
  maxFiles?: number;
  signal?: AbortSignal;
  /** Called for each visited directory (after its listing is collected). */
  onDir?: (dir: WalkDir) => void | Promise<void>;
  /** Called when a directory is skipped. */
  onSkip?: (skip: SkipRecord) => void;
}

export interface WalkResult {
  dirs: WalkDir[];
  skipped: StopRecord[];
  cancelled: boolean;
  dirsVisited: number;
  filesSeen: number;
}

type StopRecord = SkipRecord;

/** Filesystem surface the walker needs (injectable for tests). */
export interface WalkFs {
  /** Returns dirents; throws on access errors. */
  readdir(dir: string): Promise<{ name: string; isDir(): boolean; isSymlink(): boolean }[]>;
  /** lstat-style check: is this entry a symlink/junction? */
  isLink(entry: { name: string; isSymlink(): boolean }, dir: string): boolean;
  /** File size for files we list (best effort, 0 on failure). */
  fileSize(dir: string, name: string): Promise<number>;
}

export async function walk(
  root: string,
  fsImpl: WalkFs,
  opts: WalkOptions = {},
): Promise<WalkResult> {
  const maxDepth = opts.maxDepth ?? 6;
  const maxDirs = opts.maxDirs ?? 20_000;
  const maxFiles = opts.maxFiles ?? 200_000;
  const result: WalkResult = {
    dirs: [],
    skipped: [],
    cancelled: false,
    dirsVisited: 0,
    filesSeen: 0,
  };

  const queue: { dir: string; depth: number }[] = [{ dir: root, depth: 0 }];
  const visited = new Set<string>();

  while (queue.length > 0) {
    if (opts.signal?.aborted) {
      result.cancelled = true;
      break;
    }
    if (result.dirsVisited >= maxDirs) {
      result.skipped.push({
        path: root,
        reason: "budget",
        detail: `Directory budget (${maxDirs}) reached`,
      });
      break;
    }
    const current = queue.shift()!;
    const key = process.platform === "win32" ? current.dir.toLowerCase() : current.dir;
    if (visited.has(key)) continue;
    visited.add(key);

    let entries: Awaited<ReturnType<WalkFs["readdir"]>>;
    try {
      entries = await fsImpl.readdir(current.dir);
    } catch (e) {
      const err = e as NodeJS.ErrnoException;
      result.skipped.push({
        path: current.dir,
        reason: err.code === "EACCES" || err.code === "EPERM" ? "access-denied" : "error",
        detail: err.code ?? err.message,
      });
      continue;
    }

    const dirRecord: WalkDir = { path: current.dir, files: [], subdirs: [] };
    for (const entry of entries) {
      if (opts.signal?.aborted) {
        result.cancelled = true;
        break;
      }
      const full = path.join(current.dir, entry.name);
      if (fsImpl.isLink(entry, full)) {
        // Never follow symlinks, junctions or other reparse points.
        result.skipped.push({
          path: full,
          reason: "reparse-point",
          detail: "symlink/junction not followed",
        });
        continue;
      }
      if (entry.isDir()) {
        if (current.depth + 1 > maxDepth) {
          result.skipped.push({ path: full, reason: "depth", detail: `max depth ${maxDepth}` });
          continue;
        }
        dirRecord.subdirs.push(entry.name);
        queue.push({ dir: full, depth: current.depth + 1 });
      } else {
        if (result.filesSeen >= maxFiles) continue;
        const size = await fsImpl.fileSize(current.dir, entry.name).catch(() => 0);
        dirRecord.files.push({ name: entry.name, size });
        result.filesSeen += 1;
      }
    }

    result.dirsVisited += 1;
    result.dirs.push(dirRecord);
    await opts.onDir?.(dirRecord);
    if (result.cancelled) break;
  }

  if (opts.signal?.aborted) result.cancelled = true;
  return result;
}

/** Node-backed WalkFs used by the main process (and integration tests). */
export function nodeWalkFs(): WalkFs {
  const linkCache = new Map<string, boolean>();
  return {
    async readdir(dir) {
      const items = await fsp.readdir(dir, { withFileTypes: true });
      return items.map((d) => ({
        name: d.name,
        isDir: () => d.isDirectory(),
        isSymlink: () => d.isSymbolicLink(),
      }));
    },
    isLink(entry, fullPath) {
      // lstat beats the dirent flag: on Windows a junction may still be
      // reported as a directory by readdir, while lstat marks it as a link.
      const cached = linkCache.get(fullPath);
      if (cached !== undefined) return cached;
      let isLink = entry.isSymlink();
      if (!isLink) {
        try {
          isLink = fsl.lstatSync(fullPath, { throwIfNoEntry: false })?.isSymbolicLink() ?? false;
        } catch {
          isLink = false;
        }
      }
      if (linkCache.size > 50_000) linkCache.clear();
      linkCache.set(fullPath, isLink);
      return isLink;
    },
    async fileSize(dir, name) {
      const st = await fsp.stat(path.join(dir, name));
      return st.isFile() ? st.size : 0;
    },
  };
}
