import type { ReactNode } from "react";
import type { ItemStatus } from "@/generated/prisma/enums";

export function cx(...c: (string | false | null | undefined)[]) {
  return c.filter(Boolean).join(" ");
}

export function Card({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cx("rounded-xl border border-line bg-surface", className)}>{children}</div>;
}

export function PageHeader({ eyebrow, title, children }: { eyebrow?: string; title: string; children?: ReactNode }) {
  return (
    <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
      <div>
        {eyebrow && <p className="mb-1 text-xs font-medium uppercase tracking-[0.14em] text-muted">{eyebrow}</p>}
        <h1 className="text-[28px] font-semibold leading-tight tracking-tight text-ink">{title}</h1>
      </div>
      {children}
    </div>
  );
}

export function Badge({ children, tone = "neutral", title }: { children: ReactNode; tone?: "neutral" | "accent" | "ok" | "warn"; title?: string }) {
  const tones = {
    neutral: "bg-missing-soft text-ink-soft",
    accent: "bg-accent-soft text-[#7a520c]",
    ok: "bg-ok-soft text-ok",
    warn: "bg-warn-soft text-warn",
  };
  return (
    <span title={title} className={cx("inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-medium leading-4", tones[tone])}>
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
    <div className={cx("h-1.5 w-full overflow-hidden rounded-full bg-missing-soft", className)} role="progressbar" aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100}>
      <div className="h-full rounded-full bg-ink transition-[width]" style={{ width: `${percent}%` }} />
    </div>
  );
}

export function Button({ children, variant = "primary", className, ...rest }: React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: "primary" | "secondary" | "ghost" }) {
  const v = {
    primary: "bg-ink text-white hover:bg-[#0c182a]",
    secondary: "border border-line bg-surface text-ink hover:bg-paper",
    ghost: "text-ink-soft hover:text-ink hover:bg-paper",
  };
  return (
    <button {...rest} className={cx("inline-flex h-10 items-center justify-center gap-2 rounded-lg px-4 text-sm font-medium transition-colors disabled:opacity-50", v[variant], className)}>
      {children}
    </button>
  );
}

export function Disclaimer({ className }: { className?: string }) {
  return (
    <p className={cx("text-xs leading-5 text-muted", className)}>
      This tool is a planning aid. It is not legal, tax or financial advice. Review your plan with your SBDC counselor and, where needed, a licensed professional.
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
