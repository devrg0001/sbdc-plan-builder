import Link from "next/link";
import { requireRole, listPlans } from "@/lib/dal";
import { computeProgress } from "@/lib/progress";
import { Card, PageHeader, ProgressBar, Badge, STAGE_LABEL } from "@/components/ui";

export default async function CounselorPage() {
  const user = await requireRole("COUNSELOR", "ADMIN");
  const plans = await listPlans(user);

  return (
    <>
      <PageHeader eyebrow={user.role === "ADMIN" ? "Everyone in your center" : "Assigned to you"} title="Clients" />
      <Card className="overflow-hidden">
        <table className="w-full text-sm">
          <thead className="border-b border-line bg-paper/60 text-left text-xs uppercase tracking-wider text-muted">
            <tr>
              <th className="px-5 py-3 font-medium">Business</th>
              <th className="px-5 py-3 font-medium">Owner</th>
              <th className="px-5 py-3 font-medium">Track</th>
              <th className="w-56 px-5 py-3 font-medium">Rubric completion</th>
              <th className="px-5 py-3 font-medium">Open placeholders</th>
              <th className="px-5 py-3 font-medium">Last activity</th>
            </tr>
          </thead>
          <tbody>
            {plans.length === 0 && (
              <tr><td colSpan={6} className="px-5 py-10 text-center text-muted">No clients assigned yet.</td></tr>
            )}
            {plans.map((p) => {
              const prog = computeProgress(p.items.map((i) => ({ status: i.status, optional: i.item.optional, output: i.item.section.output })));
              const owner = p.business.members[0]?.user;
              return (
                <tr key={p.id} className="border-b border-line last:border-0 hover:bg-paper/50">
                  <td className="px-5 py-4">
                    <Link href={`/plans/${p.id}`} className="font-medium text-ink hover:underline">{p.business.name}</Link>
                    <p className="text-xs text-muted">{STAGE_LABEL[p.business.stage]}</p>
                  </td>
                  <td className="px-5 py-4 text-ink-soft">{owner?.name ?? owner?.email ?? "—"}</td>
                  <td className="px-5 py-4"><Badge tone={p.track === "LENDING" ? "neutral" : "accent"}>{p.track === "LENDING" ? "Lending" : "Investor"}</Badge></td>
                  <td className="px-5 py-4">
                    <div className="mb-1 text-xs text-muted">{prog.percent}%</div>
                    <ProgressBar percent={prog.percent} />
                  </td>
                  <td className="px-5 py-4">{p.facts.length > 0 ? <Badge tone="warn">{p.facts.length}</Badge> : <span className="text-muted">0</span>}</td>
                  <td className="px-5 py-4 text-ink-soft">{p.lastActivityAt.toLocaleDateString()}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </Card>
    </>
  );
}
