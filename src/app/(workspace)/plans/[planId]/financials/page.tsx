import { PlanNav } from "@/components/plan-nav";
import { getSessionUser } from "@/lib/dal";
import { withTenant } from "@/lib/db";
import { loadFinancials } from "@/lib/financials";
import { Disclaimer, PageHeader } from "@/components/ui";
import { FinancialsEditor } from "@/components/financials/editor";

export default async function FinancialsPage({ params }: PageProps<"/plans/[planId]/financials">) {
  const { planId } = await params;
  const user = await getSessionUser();
  const data = await withTenant(user.orgId, () => loadFinancials(user, planId));
  const owner = user.role === "OWNER";

  return (
    <div className="bg-grain min-h-0 flex-1 overflow-y-auto">
      <div className="animate-rise mx-auto max-w-6xl px-6 py-8">
        <PlanNav planId={planId} businessName={data.plan.business.name} owner={owner} />
        <div>
          <PageHeader title="Financials" />
        </div>
        {!data.spec || !data.model || !data.facts ? (
          <p className="text-sm text-muted">The owner hasn&apos;t started the financial model yet.</p>
        ) : (
          <FinancialsEditor
            key={data.model.version}
            planId={planId}
            owner={owner}
            version={data.model.version}
            approvedAt={data.model.approvedAt?.toISOString() ?? null}
            spec={data.spec}
            facts={[...data.facts.values()].map((f) => ({ ...f, value: f.value as string | number | null }))}
          />
        )}
        <Disclaimer className="mt-8" />
      </div>
    </div>
  );
}
