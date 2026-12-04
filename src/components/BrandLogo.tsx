/**
 * The Involved mark and wordmark — the one place the logo is drawn.
 * Swap the geometry here (and in public/brand/*.svg for icons) to update it everywhere.
 *
 * tone="light": for ivory/white backgrounds (forest stroke + dot, darker sage check).
 * tone="dark":  for forest backgrounds (ivory stroke, lime dot + check).
 */
const COLORS = {
  light: { stroke: "#183D32", dot: "#183D32", check: "#6B8F55", word: "#183D32", period: "#6B8F55" },
  dark: { stroke: "#F7F5EF", dot: "#C6DE90", check: "#C6DE90", word: "#F7F5EF", period: "#C6DE90" },
} as const;

export function BrandMark({ tone = "light", size = 28, title, className }: { tone?: "light" | "dark"; size?: number; title?: string; className?: string }) {
  const c = COLORS[tone];
  return (
    <svg viewBox="0 0 100 100" width={className ? undefined : size} height={className ? undefined : size} role={title ? "img" : undefined} aria-label={title} aria-hidden={title ? undefined : true} className={`shrink-0 ${className ?? ""}`}>
      <circle cx="35" cy="23" r="9" fill={c.dot} />
      <path d="M24 40 Q25 37 30 37 H42 L24 81 Q23 84 18 84 H10 Q5 84 8 78Z" fill={c.stroke} />
      <path d="M43 43 L55 70 L83 20" fill="none" stroke={c.check} strokeWidth="17" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function Wordmark({ tone = "light", className = "text-[22px]" }: { tone?: "light" | "dark"; className?: string }) {
  const c = COLORS[tone];
  return (
    <span className={`font-bold leading-none tracking-[-0.025em] ${className}`} style={{ color: c.word }}>
      involved<span style={{ color: c.period }}>.</span>
    </span>
  );
}

/** Compact lockup (header): mark + wordmark. Full lockup adds a divider and the tagline. */
export function BrandLogo({ tone = "light", size = "compact" }: { tone?: "light" | "dark"; size?: "compact" | "full" }) {
  if (size === "compact") {
    return (
      <span className="inline-flex items-center gap-1.5" aria-label="Involved">
        <BrandMark tone={tone} size={30} />
        <Wordmark tone={tone} />
      </span>
    );
  }
  const c = COLORS[tone];
  return (
    <span className="inline-flex items-center gap-4" aria-label="Involved. Less logistics. More life.">
      <BrandMark tone={tone} size={64} />
      <span className="h-14 w-px" style={{ background: "#A7B89F" }} aria-hidden="true" />
      <span className="flex flex-col gap-1.5">
        <Wordmark tone={tone} className="text-[38px]" />
        <span className="text-[14px] font-semibold tracking-tight" style={{ color: c.word }} aria-hidden="true">
          Less logistics. <span style={{ color: c.period }}>More life.</span>
        </span>
      </span>
    </span>
  );
}

/** Low-contrast layered mountain silhouettes for brand moments (login, onboarding). Never on task screens. */
export function BrandLandscape({ className = "" }: { className?: string }) {
  return (
    <svg viewBox="0 0 400 120" preserveAspectRatio="none" aria-hidden="true" className={`pointer-events-none ${className}`}>
      <path d="M0 62 C30 50 52 44 80 50 C112 57 128 30 166 32 C204 34 220 56 252 52 C286 48 304 30 340 34 C368 37 386 46 400 44 V120 H0Z" fill="#2F5A4A" opacity=".5" />
      <path d="M0 84 C34 72 62 66 98 74 C134 82 156 62 196 64 C236 66 254 84 292 80 C330 76 356 64 400 70 V120 H0Z" fill="#244B3E" opacity=".75" />
      <path d="M0 102 C40 94 76 90 120 96 C164 102 196 90 240 92 C286 94 320 104 360 100 C378 98 392 96 400 96 V120 H0Z" fill="#12312A" />
    </svg>
  );
}
