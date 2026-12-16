"use client";

import { useTransition } from "react";
import Link from "next/link";
import type { WorkspaceProps } from "./types";
import { computeProgress } from "@/lib/progress";
import { selectSection } from "@/app/(workspace)/plans/[planId]/actions";
import { ChatPanel } from "./chat-panel";
import { SectionPanel } from "./section-panel";
import { ProgressBar, StatusDot, cx } from "@/components/ui";

export function Workspace(p: WorkspaceProps) {
  const [pending, start] = useTransition();
  const current = p.sections.find((s) => s.key === p.currentSectionKey) ?? p.sections[0];
  const owned = p.sections.filter((s) => s.output !== "review");
  const overall = computeProgress(p.sections.flatMap((s) => s.items.map((i) => ({ status: i.status, optional: i.optional, output: s.output, automatic: i.automatic }))));
  const needed = p.facts.filter((f) => f.status === "NEEDED" || f.status === "PROPOSED").length;

  return (
    <div className="grid h-[calc(100vh-56px)] grid-cols-[260px_minmax(0,1fr)_minmax(0,1.05fr)] overflow-hidden">
      {/* Left: rubric progress */}
      <aside className="flex min-h-0 flex-col border-r border-line bg-surface">
        <div className="border-b border-line p-4">
          <Link href={p.readOnly ? "/counselor" : "/plans"} className="text-xs text-muted hover:text-ink">← All plans</Link>
          <p className="mt-1 truncate font-semibold tracking-tight" title={p.businessName}>{p.businessName}</p>
          <div className="mt-3 flex justify-between text-xs"><span className="font-medium">{overall.percent}% complete</span><span className="text-muted">{overall.confirmed}/{overall.total}</span></div>
          <ProgressBar percent={overall.percent} className="mt-1.5" />
          {needed > 0 && <p className="mt-2.5 text-xs text-warn">{needed} detail{needed > 1 ? "s" : ""} waiting on you</p>}
          <Link href={`/plans/${p.planId}/documents`} className="mt-3 flex items-center justify-between rounded-lg border border-line bg-paper/50 px-2.5 py-2 text-sm hover:bg-paper">
            <span className="font-medium">Documents</span>
            <span className="text-xs text-muted">
              {p.documents.toReview > 0 ? (
                <span className="font-medium text-warn">{p.documents.toReview} to review</span>
              ) : p.documents.processing > 0 ? (
                "Reading…"
              ) : p.documents.total > 0 ? (
                `${p.documents.total} uploaded`
              ) : (
                "Upload"
              )}
            </span>
          </Link>
          <Link href={`/plans/${p.planId}/financials`} className="mt-2 flex items-center justify-between rounded-lg border border-line bg-paper/50 px-2.5 py-2 text-sm hover:bg-paper">
            <span className="font-medium">Financials</span>
            <span className="text-xs text-muted">
              {!p.financials.started ? (
                "Start"
              ) : p.financials.needed > 0 ? (
                <span className="font-medium text-warn">{p.financials.needed} needed</span>
              ) : p.financials.approved ? (
                <span className="font-medium text-ok">Approved</span>
              ) : (
                "Ready to approve"
              )}
            </span>
          </Link>
          <Link href={`/plans/${p.planId}/research`} className="mt-2 flex items-center justify-between rounded-lg border border-line bg-paper/50 px-2.5 py-2 text-sm hover:bg-paper">
            <span className="font-medium">Research</span>
            <span className="text-xs text-muted">
              {p.research.competitorsProposed > 0 ? (
                <span className="font-medium text-warn">{p.research.competitorsProposed} to confirm</span>
              ) : p.research.sources > 0 ? (
                `${p.research.sources} source${p.research.sources === 1 ? "" : "s"}`
              ) : (
                "Sources"
              )}
            </span>
          </Link>
          <Link href={`/plans/${p.planId}/review`} className="mt-2 flex items-center justify-between rounded-lg border border-line bg-paper/50 px-2.5 py-2 text-sm hover:bg-paper">
            <span className="font-medium">Review</span>
            <span className="text-xs text-muted">
              {p.review.openComments > 0 ? (
                <span className="font-medium text-warn">{p.review.openComments} comment{p.review.openComments === 1 ? "" : "s"}</span>
              ) : p.review.status === "SUBMITTED_FOR_REVIEW" ? "Submitted" : p.review.status === "REVIEWED" ? <span className="font-medium text-ok">Reviewed</span> : "Comments · scores"}
            </span>
          </Link>
          <Link href={`/plans/${p.planId}/exports`} className="mt-2 flex items-center justify-between rounded-lg border border-line bg-paper/50 px-2.5 py-2 text-sm hover:bg-paper">
            <span className="font-medium">Export</span>
            <span className="text-xs text-muted">{p.track === "INVESTOR" ? "Word · PDF · PowerPoint" : "Word · PDF · Excel"}</span>
          </Link>
        </div>
        <nav className="min-h-0 flex-1 overflow-y-auto p-2">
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
                className={cx("flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm", isCurrent ? "bg-paper font-medium text-ink" : "text-ink-soft hover:bg-paper/60")}>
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
      <section className="flex min-h-0 flex-col border-r border-line bg-paper/40">
        <div className="flex h-12 shrink-0 items-center border-b border-line bg-surface px-6 text-sm">
          <span className="text-muted">Working on</span>&nbsp;<span className="font-medium">{current.title}</span>
          {p.readOnly && <span className="ml-auto rounded-full bg-paper px-2 py-0.5 text-xs text-muted">Read-only</span>}
        </div>
        <ChatPanel planId={p.planId} initial={p.transcript} readOnly={p.readOnly} advisorReady={p.advisorReady} />
      </section>

      {/* Right: draft + needs input */}
      <section className="flex min-h-0 flex-col bg-paper/20">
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
