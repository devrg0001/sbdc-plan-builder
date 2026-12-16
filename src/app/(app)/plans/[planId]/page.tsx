import Link from "next/link";
import { getSessionUser, getPlan, audit } from "@/lib/dal";
import { computeProgress } from "@/lib/progress";
import { Card, PageHeader, ProgressBar, StatusDot, Badge, TRACK_LABEL, cx } from "@/components/ui";

const SOURCE_LABEL: Record<string, string> = {
  OWNER_INPUT: "You",
  UPLOAD: "Upload",
  RESEARCH: "Research",
  FINANCIAL_MODEL: "Financials",
  DERIVED: "From other sections",
  EXPORT: "Automatic",
  COUNSELOR_REVIEW: "Counselor",
};

const OUTPUT_LABEL: Record<string, string> = { plan: "Business plan", review: "Counselor review", profile: "Client profile", deck: "Pitch deck" };

export default async function PlanPage({ params }: PageProps<"/plans/[planId]">) {
  const { planId } = await params;
  const user = await getSessionUser();
  const plan = await getPlan(user, planId);
  if (user.role !== "OWNER") await audit(user, "plan.view", "plan", plan.id);

  const statusByItem = new Map(plan.items.map((i) => [i.itemId, i]));
  const all = plan.sections.flatMap((ps) => ps.section.items.map((it) => ({ status: statusByItem.get(it.id)?.status ?? "MISSING", optional: it.optional, output: ps.section.output })));
  const overall = computeProgress(all);
  const groups = Object.entries(Object.groupBy(plan.sections, (ps) => ps.section.output));

  return (
    <>
      <Link href={user.role === "OWNER" ? "/plans" : "/counselor"} className="text-sm text-muted hover:text-ink">← Back</Link>
      <PageHeader eyebrow={TRACK_LABEL[plan.track]} title={plan.business.name}>
        <div className="w-64">
          <div className="mb-1.5 flex justify-between text-sm"><span className="font-medium">{overall.percent}% complete</span><span className="text-muted">{overall.total} required items</span></div>
          <ProgressBar percent={overall.percent} />
        </div>
      </PageHeader>

      <Card className="mb-8 flex items-center gap-4 border-accent/30 bg-accent-soft/60 p-5">
        <div className="text-sm leading-6 text-ink-soft">
          <span className="font-medium text-ink">Coming in stage 3:</span> the guided interview. The advisor will work through these sections with you, draft each one, and mark items confirmed as you approve them.
        </div>
      </Card>

      <div className="space-y-10">
        {groups.map(([output, sections]) => (
          <section key={output}>
            {groups.length > 1 && <h2 className="mb-4 text-xs font-medium uppercase tracking-[0.14em] text-muted">{OUTPUT_LABEL[output] ?? output}</h2>}
            <div className="grid gap-4 lg:grid-cols-2">
              {sections!.map((ps, idx) => {
                const items = ps.section.items;
                const prog = computeProgress(items.map((it) => ({ status: statusByItem.get(it.id)?.status ?? "MISSING", optional: it.optional, output })));
                return (
                  <Card key={ps.id} className="p-5">
                    <div className="mb-3 flex items-baseline justify-between gap-3">
                      <h3 className="font-semibold tracking-tight">
                        <span className="mr-2 font-mono text-xs text-muted">{String(idx + 1).padStart(2, "0")}</span>
                        {ps.section.title}
                      </h3>
                      <span className="text-xs text-muted">{output === "review" ? "Scored by counselor" : `${prog.confirmed}/${prog.total}`}</span>
                    </div>
                    {ps.section.description && <p className="mb-3 text-xs leading-5 text-muted">{ps.section.description}</p>}
                    <ul className="space-y-2">
                      {items.map((it) => {
                        const st = statusByItem.get(it.id)?.status ?? "MISSING";
                        return (
                          <li key={it.id} className="flex items-start gap-2.5 text-sm">
                            <span className="mt-1.5"><StatusDot status={st} /></span>
                            <span className={cx("flex-1 leading-6", st === "MISSING" ? "text-ink-soft" : "text-ink")}>
                              {it.text}
                              {it.optional && !/optional/i.test(it.text) && <span className="ml-1.5 text-xs text-muted">(optional)</span>}
                            </span>
                            <span className="mt-0.5 flex shrink-0 gap-1">
                              {it.origin === "SBA_PRACTICE" && <Badge tone="accent" title="Expected by lenders; not on the scoring sheet">Lender</Badge>}
                              <Badge title="Who or what fills this in">{SOURCE_LABEL[it.satisfiedBy[0]]}</Badge>
                            </span>
                          </li>
                        );
                      })}
                    </ul>
                  </Card>
                );
              })}
            </div>
          </section>
        ))}
      </div>
    </>
  );
}
