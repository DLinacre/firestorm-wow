/**
 * Filesystem-aware path helpers for the main process. The pure rules live
 * in `shared/util/paths.ts` (also used by the renderer); this module adds
 * the parts that need `node:path` and the platform.
 */
import path from "node:path";

export { isSafeInstallPath } from "../util/paths";

/** True when `child` is `parent` itself or lives beneath it. */
export function isInside(parent: string, child: string): boolean {
  const p = path.resolve(parent);
  const c = path.resolve(child);
  const cmp = (s: string) => (process.platform === "win32" ? s.toLowerCase() : s);
  const pc = cmp(p);
  const cc = cmp(c);
  if (cc === pc) return true;
  const withSep = pc.endsWith(path.sep) ? pc : pc + path.sep;
  return cc.startsWith(withSep);
}

/**
 * Zip entry name safety (zip-slip protection): no absolute paths, no drive
 * letters, no `..` traversal, no NUL bytes. Both `/` and `\` count as
 * separators because archives may use either.
 */
export function isSafeArchiveEntry(name: string): boolean {
  if (typeof name !== "string" || name.length === 0) return false;
  if (name.includes("\0")) return false;
  if (name.startsWith("/") || name.startsWith("\\")) return false;
  if (/^[A-Za-z]:/.test(name)) return false;
  const segments = name.split(/[\\/]/);
  if (segments.some((s) => s === "..")) return false;
  if (segments.every((s) => s === "" || s === ".")) return false;
  return true;
}

/** Default library root for new installations. */
export function defaultLibraryRoot(platform: string = process.platform): string {
  if (platform === "win32") return "C:\\Games\\WoW Private Servers";
  const home = process.env.HOME ?? "~";
  return path.join(home, "Games", "WoW Private Servers");
}
