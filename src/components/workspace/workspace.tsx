"use client";

import { useTransition } from "react";
import Link from "next/link";
import type { WorkspaceProps } from "./types";
import { computeProgress } from "@/lib/progress";
import { selectSection } from "@/app/(workspace)/plans/[planId]/actions";
import { ChatPanel } from "./chat-panel";
import { SectionPanel } from "./section-panel";
import { ProgressRing, StatusDot, cx } from "@/components/ui";

export function Workspace(p: WorkspaceProps) {
  const [pending, start] = useTransition();
  const current = p.sections.find((s) => s.key === p.currentSectionKey) ?? p.sections[0];
  const owned = p.sections.filter((s) => s.output !== "review");
  const overall = computeProgress(p.sections.flatMap((s) => s.items.map((i) => ({ status: i.status, optional: i.optional, output: s.output, automatic: i.automatic }))));
  const needed = p.facts.filter((f) => f.status === "NEEDED" || f.status === "PROPOSED").length;

  return (
    <div className="grid min-h-0 flex-1 grid-cols-[272px_minmax(0,1fr)_minmax(0,1.05fr)] overflow-hidden">
      {/* Left: rubric progress */}
      <aside className="flex min-h-0 flex-col border-r border-line bg-surface">
        <div className="border-b border-line p-4">
          <Link href={p.readOnly ? "/counselor" : "/plans"} className="text-xs font-medium text-muted hover:text-ink">← {p.readOnly ? "Clients" : "All plans"}</Link>
          <div className="mt-3 flex items-center gap-3">
            <ProgressRing percent={overall.percent} size={46} stroke={4} />
            <div className="min-w-0">
              <p className="truncate font-semibold leading-tight tracking-tight" title={p.businessName}>{p.businessName}</p>
              <p className="mt-0.5 text-xs text-muted">{overall.confirmed} of {overall.total} items confirmed</p>
            </div>
          </div>
          {needed > 0 && (
            <p className="mt-3 flex items-center gap-2 rounded-lg bg-accent-soft px-2.5 py-1.5 text-xs font-medium text-accent-deep">
              <span className="h-1.5 w-1.5 rounded-full bg-accent" />{needed} detail{needed > 1 ? "s" : ""} waiting on you
            </p>
          )}
          <ul className="mt-3 space-y-0.5">
            <ToolLink href={`/plans/${p.planId}/documents`} icon="M6 3h6l4 4v10H6zM12 3v4h4" label="Documents">
              {p.documents.toReview > 0 ? <Pill tone="warn">{p.documents.toReview} to review</Pill> : p.documents.processing > 0 ? <Pill>Reading…</Pill> : p.documents.total > 0 ? <Pill>{p.documents.total} uploaded</Pill> : <Pill>Upload</Pill>}
            </ToolLink>
            <ToolLink href={`/plans/${p.planId}/financials`} icon="M4 16V9M10 16V4M16 16v-5" label="Financials">
              {!p.financials.started ? <Pill>Start</Pill> : p.financials.needed > 0 ? <Pill tone="warn">{p.financials.needed} needed</Pill> : p.financials.approved ? <Pill tone="ok">Approved</Pill> : <Pill>Ready to approve</Pill>}
            </ToolLink>
            <ToolLink href={`/plans/${p.planId}/research`} icon="M9 15a6 6 0 1 0 0-12 6 6 0 0 0 0 12zM13.5 13.5 17 17" label="Research">
              {p.research.competitorsProposed > 0 ? <Pill tone="warn">{p.research.competitorsProposed} to confirm</Pill> : p.research.sources > 0 ? <Pill>{p.research.sources} source{p.research.sources === 1 ? "" : "s"}</Pill> : null}
            </ToolLink>
            <ToolLink href={`/plans/${p.planId}/review`} icon="M4 5h12v8H9l-4 3v-3H4z" label="Review">
              {p.review.openComments > 0 ? <Pill tone="warn">{p.review.openComments} comment{p.review.openComments === 1 ? "" : "s"}</Pill> : p.review.status === "SUBMITTED_FOR_REVIEW" ? <Pill>Submitted</Pill> : p.review.status === "REVIEWED" ? <Pill tone="ok">Reviewed</Pill> : null}
            </ToolLink>
            <ToolLink href={`/plans/${p.planId}/exports`} icon="M10 3v10M6 9l4 4 4-4M4 17h12" label="Export">
              <Pill>{p.track === "INVESTOR" ? "Word · PDF · PPT" : "Word · PDF · Excel"}</Pill>
            </ToolLink>
          </ul>
        </div>
        <p className="px-4 pb-1 pt-4 text-[10px] font-semibold uppercase tracking-[0.14em] text-muted">Sections</p>
        <nav className="min-h-0 flex-1 overflow-y-auto px-2 pb-2">
          {owned.map((s, i) => {
            const prog = computeProgress(s.items.map((it) => ({ status: it.status, optional: it.optional, automatic: it.automatic })));
            const isCurrent = s.key === current.key;
            const allAuto = s.items.every((it) => it.automatic || it.optional);
            const OUTPUT_LABEL: Record<string, string> = { profile: "Client profile", deck: "Pitch deck" };
            const heading = OUTPUT_LABEL[s.output] && owned[i - 1]?.output !== s.output ? OUTPUT_LABEL[s.output] : null;
            return (
              <div key={s.key}>
              {heading && <p className={cx("px-2.5 pb-1 text-[11px] font-semibold uppercase tracking-wide text-muted", i > 0 ? "pt-4" : "pt-1")}>{heading}</p>}
              <button disabled={p.readOnly ? false : pending}
                onClick={() => (p.readOnly ? null : start(() => selectSection(p.planId, s.key)))}
                className={cx("relative flex w-full items-center gap-2.5 rounded-lg px-2.5 py-[7px] text-left text-[13.5px] transition-colors", isCurrent ? "bg-paper font-medium text-ink before:absolute before:inset-y-1.5 before:left-0 before:w-[3px] before:rounded-full before:bg-accent" : "text-ink-soft hover:bg-paper/60")}>
                <span className="w-5 font-mono text-[11px] text-muted">{String(i + 1).padStart(2, "0")}</span>
                <span className="flex-1 truncate">{s.title}</span>
                <SectionMark approved={s.approved} percent={prog.percent} hasDraft={Boolean(s.markdown)} auto={allAuto} />
              </button>
              </div>
            );
          })}
        </nav>
        <div className="border-t border-line p-3 text-[11px] leading-4 text-muted">
          <span className="mr-3 inline-flex items-center gap-1"><StatusDot status="MISSING" /> to do</span>
          <span className="mr-3 inline-flex items-center gap-1"><StatusDot status="DRAFTED" /> drafted</span>
          <span className="inline-flex items-center gap-1"><StatusDot status="CONFIRMED" /> confirmed</span>
          <p className="mt-2">A planning aid, not legal, tax or financial advice.</p>
        </div>
      </aside>

      {/* Center: chat */}
      <section className="flex min-h-0 flex-col border-r border-line bg-paper">
        <div className="flex h-12 shrink-0 items-center gap-2 border-b border-line bg-surface px-6 text-sm">
          <span className="relative flex h-2 w-2"><span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-ok/50" /><span className="relative inline-flex h-2 w-2 rounded-full bg-ok" /></span>
          <span className="text-muted">Advisor · working on</span><span className="font-medium">{current.title}</span>
          {p.readOnly && <span className="ml-auto rounded-full bg-paper px-2 py-0.5 text-xs text-muted">Read-only</span>}
        </div>
        <ChatPanel planId={p.planId} initial={p.transcript} readOnly={p.readOnly} advisorReady={p.advisorReady} />
      </section>

      {/* Right: draft + needs input */}
      <section className="flex min-h-0 flex-col bg-surface">
        <SectionPanel planId={p.planId} section={current} facts={p.facts} citations={p.citations} readOnly={p.readOnly} />
      </section>
    </div>
  );
}

function SectionMark({ approved, percent, hasDraft, auto }: { approved: boolean; percent: number; hasDraft: boolean; auto: boolean }) {
  if (auto) return <span className="text-[10px] uppercase tracking-wide text-muted">auto</span>;
  if (approved && percent === 100) return <StatusDot status="CONFIRMED" />;
  if (hasDraft) return <StatusDot status="DRAFTED" />;
  return <StatusDot status="MISSING" />;
}

function ToolLink({ href, icon, label, children }: { href: string; icon: string; label: string; children?: React.ReactNode }) {
  return (
    <li>
      <Link href={href} className="group flex items-center gap-2.5 rounded-lg px-2 py-1.5 text-sm text-ink-soft hover:bg-paper hover:text-ink">
        <span className="grid h-6 w-6 place-items-center rounded-md bg-paper text-muted group-hover:bg-surface group-hover:text-ink">
          <svg viewBox="0 0 20 20" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d={icon} /></svg>
        </span>
        <span className="flex-1 font-medium">{label}</span>
        {children}
      </Link>
    </li>
  );
}

function Pill({ children, tone }: { children: React.ReactNode; tone?: "warn" | "ok" }) {
  return <span className={cx("text-[11px]", tone === "warn" ? "font-medium text-warn" : tone === "ok" ? "font-medium text-ok" : "text-muted")}>{children}</span>;
}
