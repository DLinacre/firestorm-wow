/** Formatting helpers (plain language first). */

export function formatCount(n: number | null | undefined): string {
  if (n === null || n === undefined) return "—";
  return n.toLocaleString("en-GB");
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return "—";
  const units = ["B", "KB", "MB", "GB", "TB"];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${value >= 100 || unit === 0 ? Math.round(value) : value.toFixed(1)} ${units[unit]}`;
}

export function formatDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return "—";
  if (seconds < 60) return `${Math.round(seconds)}s`;
  const m = Math.floor(seconds / 60);
  const s = Math.round(seconds % 60);
  if (m < 60) return `${m}m ${s}s`;
  const h = Math.floor(m / 60);
  return `${h}h ${m % 60}m`;
}

/** "just now", "4 min ago", "2 hours ago", "3 days ago" */
export function timeAgo(ts: number | null | undefined, now = Date.now()): string {
  if (!ts) return "never";
  const diff = Math.max(0, now - ts);
  const sec = Math.floor(diff / 1000);
  if (sec < 45) return "just now";
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min} min ago`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr} hour${hr === 1 ? "" : "s"} ago`;
  const day = Math.floor(hr / 24);
  return `${day} day${day === 1 ? "" : "s"} ago`;
}

export function blizzlikeLabel(v: string | { classification: string }): string {
  const c = typeof v === "string" ? v : v.classification;
  switch (c) {
    case "blizzlike":
      return "Blizzlike";
    case "mostly-blizzlike":
      return "Mostly Blizzlike";
    case "custom":
      return "Custom";
    default:
      return "Unknown";
  }
}

export function statusLabel(v: string): string {
  switch (v) {
    case "online":
      return "Online";
    case "offline":
      return "Offline";
    case "maintenance":
      return "Maintenance";
    default:
      return "Unknown";
  }
}

/** First numeric multiplier in a rate string ("x7 (adjustable)" → 7). */
export function rateNumber(rate: string | null | undefined): number | null {
  if (!rate) return null;
  const m = rate.match(/(?:^|\s)x(\d+(?:\.\d+)?)/i);
  if (m) return Number.parseFloat(m[1]!);
  if (/^instant/i.test(rate)) return 100000;
  if (/not published/i.test(rate)) return null;
  const generic = rate.match(/(\d+(?:\.\d+)?)/);
  return generic ? Number.parseFloat(generic[1]!) : null;
}
