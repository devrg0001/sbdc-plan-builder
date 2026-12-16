import Link from "next/link";
import { getSessionUser } from "@/lib/dal";
import { withTenant } from "@/lib/db";
import { loadResearch, PROVIDER_LABEL } from "@/lib/research-service";
import { formatFactValue } from "@/lib/facts";
import { Badge, Card, Disclaimer, PageHeader } from "@/components/ui";
import { CompetitorEditor, FactDecision, MarketDataButton } from "@/components/research/controls";

export default async function ResearchPage({ params }: PageProps<"/plans/[planId]/research">) {
  const { planId } = await params;
  const user = await getSessionUser();
  const { plan, citations, competitors, facts, config } = await withTenant(user.orgId, () => loadResearch(user, planId));
  const owner = user.role === "OWNER";
  const number = new Map(citations.map((c, i) => [c.id, i + 1]));
  const confirmedCount = competitors.filter((c) => c.confirmed).length;
  const pending = facts.filter((f) => f.status === "PROPOSED");
  const decided = facts.filter((f) => f.status === "CONFIRMED");

  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto max-w-4xl px-6 py-8">
        <Link href={`/plans/${planId}`} className="text-sm text-muted hover:text-ink">← Back to the plan</Link>
        <div className="mt-3">
          <PageHeader eyebrow={plan.business.name} title="Research" />
        </div>
        <p className="-mt-5 mb-6 max-w-2xl text-sm leading-6 text-ink-soft">
          Market figures and competitor details come from public data and cited web sources, never from memory. Each one waits here for you to confirm, and every source is listed in your plan&apos;s appendix. Searches never include your name, address, phone, email or tax numbers.
        </p>

        <Card className="p-5">
          <h2 className="font-semibold">Public data</h2>
          <p className="mb-4 mt-1 text-sm text-ink-soft">
            SBA size standard for NAICS {plan.business.naicsCode ?? "(not set)"}, BLS county figures for your industry{config.census ? ", and Census demographics" : ""}. {!config.census && <span className="text-muted">Census demographics need a free API key on the server; the advisor uses cited web research instead.</span>}
          </p>
          {owner ? <MarketDataButton planId={planId} county={plan.business.county} /> : <p className="text-sm text-muted">The owner runs this.</p>}
        </Card>

        {(pending.length > 0 || decided.length > 0) && (
          <Card className="mt-4 overflow-hidden">
            <div className="border-b border-line px-5 py-3">
              <h2 className="font-semibold">Researched figures</h2>
              <p className="text-xs text-muted">Confirmed figures can be used in your plan; the source number points to the list below.</p>
            </div>
            <ul className="divide-y divide-line">
              {[...pending, ...decided].map((f) => (
                <li key={f.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3 text-sm">
                  <div className="min-w-0 flex-1">
                    <p className="text-ink-soft">{f.label}</p>
                    <p className="font-semibold">
                      {formatFactValue({ value: f.value, unit: f.unit })}
                      {f.citationId && number.has(f.citationId) && <sup className="ml-1 text-[11px] font-medium text-accent">[{number.get(f.citationId)}]</sup>}
                    </p>
                  </div>
                  {f.status === "PROPOSED" ? (owner ? <FactDecision planId={planId} factId={f.id} /> : <Badge tone="accent">To confirm</Badge>) : <Badge tone="ok">Confirmed</Badge>}
                </li>
              ))}
            </ul>
          </Card>
        )}

        <h2 className="mb-1 mt-10 font-semibold">Competitors</h2>
        <p className="mb-3 text-sm text-ink-soft">
          Lenders want the three or four closest competitors with their strengths and weaknesses. The advisor proposes them from research; confirm, edit or remove each. {confirmedCount} confirmed.
        </p>
        <div className="space-y-3">
          {competitors.map((c) => (
            <Card key={c.id} className="p-5">
              <div className="mb-2 flex items-center gap-2">
                {c.confirmed ? <Badge tone="ok">Confirmed</Badge> : <Badge tone="accent">Proposed by research</Badge>}
                {c.citationIds.filter((id) => number.has(id)).map((id) => <span key={id} className="text-[11px] font-medium text-accent">[{number.get(id)}]</span>)}
              </div>
              <CompetitorEditor planId={planId} id={c.id} confirmed={c.confirmed} readOnly={!owner} initial={{ name: c.name, location: c.location, background: c.background, pros: c.pros, cons: c.cons }} />
            </Card>
          ))}
          {competitors.length === 0 && <Card className="px-5 py-8 text-center text-sm text-muted">None yet. Ask the advisor to research your competitors, or add one you know.</Card>}
          {owner && (
            <details className="rounded-xl border border-dashed border-line px-5 py-4">
              <summary className="cursor-pointer text-sm font-medium">Add a competitor you know</summary>
              <div className="mt-4"><CompetitorEditor planId={planId} id={null} confirmed={false} readOnly={false} initial={{ name: "", location: null, background: null, pros: [], cons: [] }} /></div>
            </details>
          )}
        </div>

        <h2 className="mb-3 mt-10 font-semibold">Sources</h2>
        <Card className="overflow-hidden">
          {citations.length === 0 ? (
            <p className="px-5 py-8 text-center text-sm text-muted">No sources yet.</p>
          ) : (
            <ol className="divide-y divide-line">
              {citations.map((c, i) => (
                <li key={c.id} className="flex gap-4 px-5 py-3 text-sm">
                  <span className="w-6 shrink-0 text-right font-medium text-muted">{i + 1}.</span>
                  <div className="min-w-0 flex-1">
                    <a href={c.url} target="_blank" rel="noopener noreferrer" className="font-medium text-ink underline-offset-4 hover:underline">{c.title ?? c.url}</a>
                    <p className="mt-0.5 text-xs text-muted">
                      {[c.publisher, PROVIDER_LABEL[c.provider] ?? c.provider, `retrieved ${c.retrievedAt.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}`].filter(Boolean).join(" · ")}
                    </p>
                    {c.snippet && <p className="mt-1 line-clamp-2 text-xs text-ink-soft">“{c.snippet}”</p>}
                    {c.facts.length > 0 && <p className="mt-1 text-xs text-muted">Used for: {c.facts.map((f) => f.label.split(" (")[0]).join("; ")}</p>}
                  </div>
                </li>
              ))}
            </ol>
          )}
        </Card>
        <Disclaimer className="mt-8" />
      </div>
    </div>
  );
}
