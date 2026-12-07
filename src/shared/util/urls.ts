/**
 * URL safety helpers. Only well-formed https URLs on real hostnames are
 * accepted for downloads and external links; loopback, IP-literal and
 * single-label hosts are rejected.
 */

export function isSafeHttpsUrl(raw: string): boolean {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return false;
  }
  if (url.protocol !== "https:") return false;
  if (url.username || url.password) return false;
  const host = url.hostname;
  if (!host || host === "localhost" || host.endsWith(".localhost")) return false;
  if (host.endsWith(".local") || host.endsWith(".internal")) return false;
  // No IP literals (v4 or v6).
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host)) return false;
  if (host.includes(":")) return false;
  // Require a dotted domain with a plausible TLD.
  if (!/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(host)) return false;
  return true;
}

/** Same as isSafeHttpsUrl but throws with a user-facing message. */
export function assertSafeHttpsUrl(raw: string): void {
  if (!isSafeHttpsUrl(raw)) {
    throw new Error(`Refusing unsafe or malformed URL: ${raw}`);
  }
}

export function isLoopbackHost(host: string): boolean {
  return host === "localhost" || host === "127.0.0.1" || host === "::1";
}
