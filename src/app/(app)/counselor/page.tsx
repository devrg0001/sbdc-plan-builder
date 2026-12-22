import Link from "next/link";
import { requireRole, listPlans } from "@/lib/dal";
import { computeProgress } from "@/lib/progress";
import { scoreSummary } from "@/lib/review";

const STATUS = {
  IN_PROGRESS: { label: "In progress", tone: "neutral" },
  SUBMITTED_FOR_REVIEW: { label: "Awaiting review", tone: "accent" },
  REVIEWED: { label: "Reviewed", tone: "ok" },
  ARCHIVED: { label: "Archived", tone: "neutral" },
} as const;
import { Card, PageHeader, ProgressRing, Badge, Stat, STAGE_LABEL } from "@/components/ui";

export default async function CounselorPage() {
  const user = await requireRole("COUNSELOR", "ADMIN");
  const plans = await listPlans(user);

  return (
    <>
      <PageHeader
        eyebrow={user.role === "ADMIN" ? "Everyone in your center" : "Assigned to you"}
        title="Clients"
        description="Open a plan to read it as the owner sees it, or go straight to the review to score rubric items and comment."
      />
      <div className="mb-6 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Clients" value={plans.length} />
        <Stat label="Awaiting review" value={plans.filter((p) => p.status === "SUBMITTED_FOR_REVIEW").length} tone={plans.some((p) => p.status === "SUBMITTED_FOR_REVIEW") ? "warn" : "neutral"} />
        <Stat label="Open comments" value={plans.reduce((n, p) => n + p._count.comments, 0)} />
        <Stat label="Reviewed" value={plans.filter((p) => p.status === "REVIEWED").length} tone="ok" />
      </div>
      <Card className="overflow-hidden">
        <table className="w-full text-sm">
          <thead className="border-b border-line bg-paper/60 text-left text-[11px] uppercase tracking-[0.1em] text-muted">
            <tr>
              <th className="px-5 py-3 font-medium">Business</th>
              <th className="px-5 py-3 font-medium">Owner</th>
              <th className="px-5 py-3 font-medium">Track</th>
              <th className="px-5 py-3 font-medium">Completion</th>
              <th className="px-5 py-3 font-medium">Placeholders</th>
              <th className="px-5 py-3 font-medium">Review</th>
              <th className="px-5 py-3 font-medium">Last activity</th>
            </tr>
          </thead>
          <tbody>
            {plans.length === 0 && (
              <tr><td colSpan={7} className="px-5 py-10 text-center text-muted">No clients assigned yet.</td></tr>
            )}
            {plans.map((p) => {
              const prog = computeProgress(p.items.map((i) => ({ status: i.status, optional: i.item.optional, output: i.item.section.output })));
              const owner = p.business.members[0]?.user;
              return (
                <tr key={p.id} className="border-b border-line-soft transition-colors last:border-0 hover:bg-paper/60">
                  <td className="px-5 py-4">
                    <div className="flex items-center gap-3">
                      <span className={`grid h-9 w-9 shrink-0 place-items-center rounded-lg text-xs font-semibold ${p.track === "LENDING" ? "bg-ink text-white" : "bg-accent-soft text-accent-deep"}`}>
                        {p.business.name.split(/\s+/).slice(0, 2).map((w) => w[0]).join("").toUpperCase()}
                      </span>
                      <div className="min-w-0">
                        <Link href={`/plans/${p.id}`} className="font-medium text-ink hover:underline">{p.business.name}</Link>
                        <p className="text-xs text-muted">{STAGE_LABEL[p.business.stage]}</p>
                      </div>
                    </div>
                  </td>
                  <td className="px-5 py-4 text-ink-soft">{owner?.name ?? owner?.email ?? "—"}</td>
                  <td className="px-5 py-4"><Badge tone={p.track === "LENDING" ? "neutral" : "accent"}>{p.track === "LENDING" ? "Lending" : "Investor"}</Badge></td>
                  <td className="px-5 py-4">
                    <ProgressRing percent={prog.percent} size={40} stroke={4} />
                  </td>
                  <td className="px-5 py-4">{p.facts.length > 0 ? <Badge tone="warn">{p.facts.length}</Badge> : <span className="text-muted">0</span>}</td>
                  <td className="px-5 py-4">
                    <Link href={`/plans/${p.id}/review`} className="block hover:underline">
                      <Badge tone={STATUS[p.status].tone}>{STATUS[p.status].label}</Badge>
                      <p className="mt-1 text-xs text-muted">
                        {(() => { const s = scoreSummary(p.scores); return p.scores.length ? `${s.met} met · ${s.partial} partial · ${s.notMet} not met` : "Not scored"; })()}
                        {p._count.comments > 0 && <span className="text-warn"> · {p._count.comments} open comment{p._count.comments === 1 ? "" : "s"}</span>}
                      </p>
                    </Link>
                  </td>
                  <td className="px-5 py-4 whitespace-nowrap text-ink-soft">{p.lastActivityAt.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </Card>
    </>
  );
}
