/** Brand mark: a ledger page with a rising line, in navy and amber. */
export function LogoMark({ className = "h-8 w-8", inverse = false }: { className?: string; inverse?: boolean }) {
  return (
    <svg viewBox="0 0 32 32" className={className} aria-hidden>
      <rect width="32" height="32" rx="8" fill={inverse ? "rgba(255,255,255,0.1)" : "var(--color-ink)"} />
      <path d="M9 22.5h14" stroke="rgba(255,255,255,0.25)" strokeWidth="1.5" strokeLinecap="round" />
      <path d="M9 18h14M9 13.5h8" stroke="rgba(255,255,255,0.14)" strokeWidth="1.5" strokeLinecap="round" />
      <path d="M9.5 20 14 15.5l3 2.5 5.5-6.5" fill="none" stroke="var(--color-accent)" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="22.5" cy="11.5" r="1.9" fill="var(--color-accent)" />
    </svg>
  );
}

export function Wordmark({ inverse = false }: { inverse?: boolean }) {
  return (
    <span className="flex items-center gap-2.5">
      <LogoMark inverse={inverse} />
      <span className="leading-none">
        <span className={`block text-[15px] font-semibold tracking-tight ${inverse ? "text-white" : "text-ink"}`}>Plan Builder</span>
        <span className={`mt-0.5 block text-[10px] font-medium uppercase tracking-[0.18em] ${inverse ? "text-white/55" : "text-muted"}`}>SBDC</span>
      </span>
    </span>
  );
}
