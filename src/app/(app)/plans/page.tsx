import Link from "next/link";
import { getOrg, getSessionUser, listPlans } from "@/lib/dal";
import { DeleteData } from "@/components/plans/delete-data";
import { computeProgress } from "@/lib/progress";
import { Card, PageHeader, ProgressBar, Badge, STAGE_LABEL, TRACK_LABEL } from "@/components/ui";

export default async function PlansPage() {
  const user = await getSessionUser();
  const [plans, org] = await Promise.all([listPlans(user), getOrg(user)]);
  const businesses = [...new Map(plans.map((p) => [p.business.id, { id: p.business.id, name: p.business.name }])).values()];

  return (
    <>
      <PageHeader eyebrow="Your work" title="My plans">
        <Link href="/plans/new" className="inline-flex h-10 items-center rounded-lg bg-ink px-4 text-sm font-medium text-white hover:bg-[#0c182a]">
          Start a new plan
        </Link>
      </PageHeader>

      {plans.length === 0 && (
        <Card className="p-10 text-center">
          <p className="font-medium">No plans yet</p>
          <p className="mt-1 text-sm text-muted">Start a plan and the advisor will walk you through it one section at a time.</p>
        </Card>
      )}

      <div className="grid gap-4 md:grid-cols-2">
        {plans.map((p) => {
          const prog = computeProgress(p.items.map((i) => ({ status: i.status, optional: i.item.optional, output: i.item.section.output })));
          return (
            <Link key={p.id} href={`/plans/${p.id}`} className="group">
              <Card className="p-6 transition-shadow group-hover:shadow-[0_2px_12px_rgba(19,35,58,0.08)]">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="text-lg font-semibold tracking-tight">{p.business.name}</p>
                    <p className="mt-0.5 text-sm text-muted">
                      {STAGE_LABEL[p.business.stage]} · {[p.business.city, p.business.state].filter(Boolean).join(", ")}
                    </p>
                  </div>
                  <Badge tone={p.track === "LENDING" ? "neutral" : "accent"}>{TRACK_LABEL[p.track]}</Badge>
                </div>
                <div className="mt-6 flex items-baseline justify-between text-sm">
                  <span className="font-medium">{prog.percent}% complete</span>
                  <span className="text-muted">{prog.confirmed} confirmed · {prog.drafted} drafted · {prog.missing} to do</span>
                </div>
                <ProgressBar percent={prog.percent} className="mt-2" />
                {p.facts.length > 0 && <p className="mt-4 text-sm text-warn">{p.facts.length} item(s) need your input</p>}
              </Card>
            </Link>
          );
        })}
      </div>
      {user.role === "OWNER" && user.email && <DeleteData businesses={businesses} email={user.email} retentionDays={org.retentionDays} />}
    </>
  );
}
