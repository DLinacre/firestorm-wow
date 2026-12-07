/**
 * Pure path-string helpers shared by the main process and the renderer
 * (no node imports — safe to bundle anywhere).
 */

/**
 * A path the app is willing to read, write, copy from or delete.
 * Pure string logic — safe to run in the renderer as well as the main
 * process (no node imports).
 *
 * Requirements:
 * - absolute (no accidental relative writes)
 * - no `..` traversal segments
 * - not a filesystem root (never operate on an entire drive)
 * - no NUL bytes
 */
export function isSafeInstallPath(target: string): boolean {
  if (typeof target !== "string" || target.length === 0) return false;
  if (target.includes("\0")) return false;

  const isAbsolute =
    target.startsWith("/") || target.startsWith("\\") || /^[A-Za-z]:[\\/]/.test(target);
  if (!isAbsolute) return false;

  const norm = target.replace(/[\\/]+$/, "");
  if (norm.length === 0) return false;

  const segments = norm.split(/[\\/]/).filter(Boolean);
  if (segments.some((s) => s === "..")) return false;

  // Reject drive roots and the filesystem root.
  if (/^[A-Za-z]:$/.test(norm)) return false;
  if (norm === "/" || norm === "\\" || /^[A-Za-z]:[\\/]?$/.test(norm)) return false;

  return true;
}

/** Strip characters that are invalid in Windows paths and trailing dots/spaces. */
export function sanitizePathSegment(segment: string): string {
  return segment
    .replace(/[<>:"/\\|?*]/g, "")
    .replace(/[. ]+$/g, "")
    .trim();
}

/** Join with the separator implied by the root (Windows roots use backslashes). */
export function joinPath(root: string, ...segments: string[]): string {
  const windows = root.includes("\\") || /^[a-zA-Z]:/.test(root);
  const sep = windows ? "\\" : "/";
  const trimmed = root.replace(/[\\/]+$/, "");
  return [trimmed, ...segments].join(sep);
}

/** Where an installation lives inside the library. */
export function libraryTargetPath(
  libraryRoot: string,
  serverName: string,
  realmName: string,
): string {
  return joinPath(libraryRoot, sanitizePathSegment(serverName), sanitizePathSegment(realmName));
}
