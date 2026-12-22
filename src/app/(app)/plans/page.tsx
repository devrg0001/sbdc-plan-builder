import Link from "next/link";
import { getOrg, getSessionUser, listPlans } from "@/lib/dal";
import { DeleteData } from "@/components/plans/delete-data";
import { computeProgress } from "@/lib/progress";
import { Card, PageHeader, ProgressRing, Badge, STAGE_LABEL, TRACK_LABEL } from "@/components/ui";

export default async function PlansPage() {
  const user = await getSessionUser();
  const [plans, org] = await Promise.all([listPlans(user), getOrg(user)]);
  const businesses = [...new Map(plans.map((p) => [p.business.id, { id: p.business.id, name: p.business.name }])).values()];

  const needInput = plans.reduce((n, p) => n + p.facts.length, 0);
  const first = user.name?.split(" ")[0];

  return (
    <>
      <PageHeader
        eyebrow="Your work"
        title={first ? `Welcome back, ${first}` : "My plans"}
        description={plans.length ? `${plans.length} plan${plans.length === 1 ? "" : "s"} in progress${needInput ? `, ${needInput} detail${needInput === 1 ? "" : "s"} waiting on you` : ""}. Pick up where you left off.` : undefined}
      >
        <Link href="/plans/new" className="inline-flex h-10 items-center gap-2 rounded-lg bg-ink px-4 text-sm font-medium text-white shadow-[var(--shadow-button)] hover:bg-ink-deep">
          <svg viewBox="0 0 16 16" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden><path d="M8 3v10M3 8h10" strokeLinecap="round" /></svg>
          Start a new plan
        </Link>
      </PageHeader>

      {plans.length === 0 && (
        <Card className="px-10 py-14 text-center">
          <p className="font-display text-2xl text-ink">No plans yet</p>
          <p className="mx-auto mt-2 max-w-md text-sm leading-6 text-muted">Start a plan and the advisor will walk you through it one section at a time, asking only for what it can&apos;t look up.</p>
        </Card>
      )}

      <div className="grid gap-5 md:grid-cols-2">
        {plans.map((p) => {
          const prog = computeProgress(p.items.map((i) => ({ status: i.status, optional: i.item.optional, output: i.item.section.output })));
          const investor = p.track === "INVESTOR";
          return (
            <Link key={p.id} href={`/plans/${p.id}`} className="group">
              <Card className="relative h-full overflow-hidden p-6 transition-[box-shadow,transform] duration-200 group-hover:-translate-y-0.5 group-hover:shadow-[var(--shadow-lift)]">
                <span aria-hidden className={`absolute inset-y-0 left-0 w-1 ${investor ? "bg-accent" : "bg-ink"}`} />
                <div className="flex items-start gap-5">
                  <ProgressRing percent={prog.percent} />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-start justify-between gap-3">
                      <p className="truncate text-lg font-semibold tracking-tight">{p.business.name}</p>
                      <Badge tone={investor ? "accent" : "neutral"}>{investor ? "Investor" : "Lending"}</Badge>
                    </div>
                    <p className="mt-0.5 text-sm text-muted">
                      {STAGE_LABEL[p.business.stage]} · {[p.business.city, p.business.state].filter(Boolean).join(", ")} · {TRACK_LABEL[p.track]}
                    </p>
                    <div className="mt-5 grid grid-cols-3 gap-2 text-center">
                      {[["Confirmed", prog.confirmed, "text-ok"], ["Drafted", prog.drafted, "text-warn"], ["To do", prog.missing, "text-ink-soft"]].map(([l, v, c]) => (
                        <div key={l as string} className="rounded-lg bg-paper px-2 py-2">
                          <p className={`tabular text-base font-semibold ${c}`}>{v}</p>
                          <p className="text-[11px] text-muted">{l}</p>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
                <div className="mt-5 flex items-center justify-between border-t border-line-soft pt-4 text-sm">
                  {p.facts.length > 0
                    ? <span className="inline-flex items-center gap-2 font-medium text-warn"><span className="h-1.5 w-1.5 rounded-full bg-accent" />{p.facts.length === 1 ? "1 detail needs" : `${p.facts.length} details need`} your input</span>
                    : <span className="text-muted">Nothing waiting on you</span>}
                  <span className="font-medium text-ink-soft transition-transform group-hover:translate-x-0.5">Continue →</span>
                </div>
              </Card>
            </Link>
          );
        })}
      </div>
      {user.role === "OWNER" && user.email && <DeleteData businesses={businesses} email={user.email} retentionDays={org.retentionDays} />}
    </>
  );
}
