/**
 * Tiny HTML → text helpers used by the statistics adapters.
 *
 * The adapters parse plain text extracted from official pages instead of
 * brittle CSS selectors, so minor markup redesigns do not break them.
 * Scripts, styles and comments are dropped; tags become spaces or newlines.
 */

const ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  hellip: "…",
  mdash: "—",
  ndash: "–",
  rsquo: "’",
  lsquo: "‘",
  rdquo: "”",
  ldquo: "“",
};

export function decodeEntities(input: string): string {
  return input.replace(/&(#x?[0-9a-fA-F]+|[a-zA-Z]+);/g, (whole, body: string) => {
    if (body.startsWith("#x") || body.startsWith("#X")) {
      const code = Number.parseInt(body.slice(2), 16);
      return Number.isFinite(code) ? String.fromCodePoint(code) : whole;
    }
    if (body.startsWith("#")) {
      const code = Number.parseInt(body.slice(1), 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : whole;
    }
    return ENTITIES[body] ?? ENTITIES[body.toLowerCase()] ?? whole;
  });
}

/**
 * Convert an HTML document into collapsed whitespace-separated text with
 * block-level boundaries preserved as newlines.
 */
export function htmlToText(html: string): string {
  let out = html;
  out = out.replace(/<!--[\s\S]*?-->/g, " ");
  out = out.replace(/<(script|style|noscript|svg)[\s\S]*?<\/\1>/gi, " ");
  out = out.replace(
    /<\/?(br|\/p|\/div|\/li|\/tr|\/h[1-6]|\/section|\/article|\/table|\/td|\/th)[^>]*>/gi,
    "\n",
  );
  out = out.replace(/<[^>]+>/g, " ");
  out = decodeEntities(out);
  out = out.replace(/\r/g, "");
  out = out.replace(/[ \t\u00a0]+/g, " ");
  out = out.replace(/ *\n */g, "\n");
  out = out.replace(/\n{3,}/g, "\n\n");
  return out.trim();
}

/** Collapse all whitespace (including newlines) into single spaces. */
export function squash(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

/** Parse a number that may contain thousands separators ("3,499" / "3.499"). */
export function parseCount(raw: string | undefined | null): number | null {
  if (!raw) return null;
  const cleaned = raw.replace(/[^\d]/g, "");
  if (!cleaned) return null;
  const n = Number.parseInt(cleaned, 10);
  return Number.isFinite(n) ? n : null;
}

/**
 * Find `label` in the text and return the first number occurring within
 * `window` characters after it. Returns null when not found.
 */
export function countAfter(text: string, label: string, window = 80): number | null {
  const idx = text.indexOf(label);
  if (idx < 0) return null;
  const slice = text.slice(idx + label.length, idx + label.length + window);
  const m = slice.match(/(\d[\d\s.,']{0,12})\d/);
  return m ? parseCount(m[0]) : null;
}
