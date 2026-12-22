import type { ReactNode } from "react";
import type { ItemStatus } from "@/generated/prisma/enums";

export function cx(...c: (string | false | null | undefined)[]) {
  return c.filter(Boolean).join(" ");
}

export function Card({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cx("rounded-2xl border border-line bg-surface shadow-[var(--shadow-card)]", className)}>{children}</div>;
}

export function PageHeader({ eyebrow, title, description, children }: { eyebrow?: string; title: string; description?: ReactNode; children?: ReactNode }) {
  return (
    <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
      <div className="min-w-0">
        {eyebrow && <p className="mb-2 text-[11px] font-semibold uppercase tracking-[0.16em] text-accent">{eyebrow}</p>}
        <h1 className="font-display text-[34px] font-medium leading-[1.1] text-ink md:text-[40px]">{title}</h1>
        {description && <p className="mt-3 max-w-2xl text-[15px] leading-7 text-ink-soft">{description}</p>}
      </div>
      {children}
    </div>
  );
}

/** A labelled figure: used for the summary rows at the top of a page. */
export function Stat({ label, value, hint, tone = "neutral" }: { label: string; value: ReactNode; hint?: ReactNode; tone?: "neutral" | "ok" | "warn" }) {
  const tones = { neutral: "text-ink", ok: "text-ok", warn: "text-warn" };
  return (
    <div className="rounded-2xl border border-line bg-surface px-4 py-3.5 shadow-[var(--shadow-card)]">
      <p className="text-[11px] font-medium uppercase tracking-[0.1em] text-muted">{label}</p>
      <p className={cx("tabular mt-1.5 text-2xl font-semibold tracking-tight", tones[tone])}>{value}</p>
      {hint && <p className="mt-0.5 text-xs text-muted">{hint}</p>}
    </div>
  );
}

export function Badge({ children, tone = "neutral", title, dot = false }: { children: ReactNode; tone?: "neutral" | "accent" | "ok" | "warn" | "ink"; title?: string; dot?: boolean }) {
  const tones = {
    neutral: "bg-missing-soft text-ink-soft ring-missing/15",
    accent: "bg-accent-soft text-accent-deep ring-accent/20",
    ok: "bg-ok-soft text-ok ring-ok/15",
    warn: "bg-warn-soft text-warn ring-warn/15",
    ink: "bg-ink text-white ring-ink",
  };
  return (
    <span title={title} className={cx("inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-medium leading-4 ring-1 ring-inset", tones[tone])}>
      {dot && <span className="h-1.5 w-1.5 rounded-full bg-current opacity-80" />}
      {children}
    </span>
  );
}

const statusMeta: Record<ItemStatus, { label: string; dot: string; text: string }> = {
  MISSING: { label: "Missing", dot: "bg-transparent border border-missing", text: "text-muted" },
  IN_PROGRESS: { label: "In progress", dot: "bg-accent/40 border border-accent", text: "text-warn" },
  DRAFTED: { label: "Drafted", dot: "bg-accent", text: "text-warn" },
  CONFIRMED: { label: "Confirmed", dot: "bg-ok", text: "text-ok" },
  NOT_APPLICABLE: { label: "N/A", dot: "bg-line", text: "text-muted" },
};

export function StatusDot({ status, withLabel = false }: { status: ItemStatus; withLabel?: boolean }) {
  const m = statusMeta[status];
  return (
    <span className="inline-flex items-center gap-1.5" title={m.label}>
      <span className={cx("h-2.5 w-2.5 shrink-0 rounded-full", m.dot)} />
      {withLabel && <span className={cx("text-xs font-medium", m.text)}>{m.label}</span>}
    </span>
  );
}

export function ProgressBar({ percent, className }: { percent: number; className?: string }) {
  return (
    <div className={cx("h-1.5 w-full overflow-hidden rounded-full bg-paper-deep", className)} role="progressbar" aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100}>
      <div
        className={cx("h-full rounded-full transition-[width] duration-700", percent >= 100 ? "bg-ok" : "bg-gradient-to-r from-ink to-ink-soft")}
        style={{ width: `${Math.max(percent, percent > 0 ? 3 : 0)}%` }}
      />
    </div>
  );
}

/** Circular progress, for plan cards and the workspace header. */
export function ProgressRing({ percent, size = 52, stroke = 5 }: { percent: number; size?: number; stroke?: number }) {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const done = percent >= 100;
  return (
    <div className="relative shrink-0" style={{ width: size, height: size }} role="progressbar" aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100}>
      <svg width={size} height={size} className="-rotate-90">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--color-paper-deep)" strokeWidth={stroke} />
        <circle
          cx={size / 2} cy={size / 2} r={r} fill="none"
          stroke={done ? "var(--color-ok)" : percent > 0 ? "var(--color-ink)" : "transparent"}
          strokeWidth={stroke} strokeLinecap="round"
          strokeDasharray={c} strokeDashoffset={c * (1 - percent / 100)}
        />
      </svg>
      <span className="tabular absolute inset-0 grid place-items-center text-[12px] font-semibold text-ink">{percent}%</span>
    </div>
  );
}

export function Button({ children, variant = "primary", className, ...rest }: React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: "primary" | "secondary" | "ghost" }) {
  const v = {
    primary: "bg-ink text-white shadow-[var(--shadow-button)] hover:bg-ink-deep",
    secondary: "border border-line bg-surface text-ink shadow-[0_1px_2px_rgba(19,35,58,0.05)] hover:border-ink/25 hover:bg-paper",
    ghost: "text-ink-soft hover:text-ink hover:bg-paper",
  };
  return (
    <button {...rest} className={cx("inline-flex h-10 items-center justify-center gap-2 rounded-lg px-4 text-sm font-medium transition-[background-color,border-color,transform] active:translate-y-px disabled:pointer-events-none disabled:opacity-50", v[variant], className)}>
      {children}
    </button>
  );
}

export function Disclaimer({ className }: { className?: string }) {
  return (
    <p className={cx("flex gap-2 text-xs leading-5 text-muted", className)}>
      <svg viewBox="0 0 16 16" className="mt-0.5 h-3.5 w-3.5 shrink-0" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden><circle cx="8" cy="8" r="6.25" /><path d="M8 7.25v4M8 4.75v.01" strokeLinecap="round" /></svg>
      <span>This tool is a planning aid. It is not legal, tax or financial advice. Review your plan with your SBDC counselor and, where needed, a licensed professional.</span>
    </p>
  );
}

export const STAGE_LABEL: Record<string, string> = {
  IDEA: "Idea",
  STARTUP: "Startup",
  EXISTING: "Existing business",
  EXPANSION: "Expansion",
  ACQUISITION: "Acquisition",
};

export const TRACK_LABEL: Record<string, string> = { LENDING: "Bank / SBA loan plan", INVESTOR: "Investor profile & pitch" };
