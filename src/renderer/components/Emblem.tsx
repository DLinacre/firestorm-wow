/** Original generated emblem art — no third-party logos or artwork. */
interface EmblemProps {
  name: string;
  accent: string;
  size?: number;
  className?: string;
}

function hashString(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}

/**
 * A deterministic rune-shield emblem per server: an original geometric
 * design generated from the server's name, tinted with its accent colour.
 */
export function Emblem({ name, accent, size = 54, className }: EmblemProps) {
  const seed = hashString(name);
  const letter = (name.trim()[0] ?? "?").toUpperCase();
  const variant = seed % 3;
  const gid = `em-${seed.toString(36)}`;

  return (
    <svg
      className={className ? `emblem ${className}` : "emblem"}
      width={size}
      height={size}
      viewBox="0 0 64 64"
      role="img"
      aria-label={`${name} emblem`}
    >
      <defs>
        <linearGradient id={`${gid}-bg`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#1d2331" />
          <stop offset="100%" stopColor="#10131b" />
        </linearGradient>
        <linearGradient id={`${gid}-fg`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={accent} stopOpacity="0.95" />
          <stop offset="100%" stopColor={accent} stopOpacity="0.55" />
        </linearGradient>
      </defs>
      {/* shield body */}
      <path
        d="M32 3 L57 12 L57 32 C57 47 46 57 32 61 C18 57 7 47 7 32 L7 12 Z"
        fill={`url(#${gid}-bg)`}
        stroke={accent}
        strokeWidth="2.4"
        strokeLinejoin="round"
      />
      {/* inner pattern varies by server */}
      {variant === 0 && (
        <path
          d="M32 12 L46 18 L46 32 C46 41 39 47 32 50 C25 47 18 41 18 32 L18 18 Z"
          fill="none"
          stroke={accent}
          strokeOpacity="0.35"
          strokeWidth="1.4"
        />
      )}
      {variant === 1 && (
        <>
          <path
            d="M14 24 L32 16 L50 24"
            fill="none"
            stroke={accent}
            strokeOpacity="0.35"
            strokeWidth="1.4"
          />
          <path
            d="M14 40 L32 48 L50 40"
            fill="none"
            stroke={accent}
            strokeOpacity="0.35"
            strokeWidth="1.4"
          />
        </>
      )}
      {variant === 2 && (
        <circle
          cx="32"
          cy="32"
          r="17"
          fill="none"
          stroke={accent}
          strokeOpacity="0.3"
          strokeWidth="1.4"
        />
      )}
      <text
        x="32"
        y="41"
        textAnchor="middle"
        fontFamily="Cinzel, serif"
        fontSize="26"
        fontWeight="700"
        fill={`url(#${gid}-fg)`}
      >
        {letter}
      </text>
    </svg>
  );
}

/** The application's own brand mark (a stylised portal/rune). */
export function BrandMark({ size = 38 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 48 48"
      role="img"
      aria-label="WoW Private Server Hub"
    >
      <defs>
        <linearGradient id="brand-g" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#f0d191" />
          <stop offset="100%" stopColor="#a97e3a" />
        </linearGradient>
      </defs>
      <circle cx="24" cy="24" r="21" fill="#141824" stroke="url(#brand-g)" strokeWidth="2.5" />
      <path
        d="M24 8 C31 14 34 20 34 27 C34 34 30 38 24 40 C18 38 14 34 14 27 C14 20 17 14 24 8 Z"
        fill="none"
        stroke="url(#brand-g)"
        strokeWidth="2"
      />
      <circle cx="24" cy="26" r="5.5" fill="url(#brand-g)" />
      <circle cx="24" cy="26" r="2.4" fill="#141824" />
    </svg>
  );
}
