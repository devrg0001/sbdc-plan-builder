import Link from "next/link";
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
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto max-w-6xl px-6 py-8">
        <Link href={`/plans/${planId}`} className="text-sm text-muted hover:text-ink">← Back to the plan</Link>
        <div className="mt-3">
          <PageHeader eyebrow={data.plan.business.name} title="Financials" />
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
