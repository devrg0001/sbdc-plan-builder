import Link from "next/link";
import { getSessionUser } from "@/lib/dal";
import { prisma, withTenant } from "@/lib/db";
import { loadReview } from "@/lib/review";
import { Badge, Card, Disclaimer, PageHeader } from "@/components/ui";
import { CommentThread, ReviewDraft, ScoreControl, StatusButton } from "@/components/review/controls";
import type { FactLite } from "@/lib/facts";

const STATUS_LABEL = {
  IN_PROGRESS: { label: "In progress", tone: "neutral" },
  SUBMITTED_FOR_REVIEW: { label: "Submitted for review", tone: "accent" },
  REVIEWED: { label: "Reviewed", tone: "ok" },
  ARCHIVED: { label: "Archived", tone: "neutral" },
} as const;

const ITEM_STATUS: Record<string, string> = { MISSING: "Not covered yet", IN_PROGRESS: "In progress", DRAFTED: "Drafted", CONFIRMED: "Confirmed by owner", NOT_APPLICABLE: "Not applicable" };

export default async function ReviewPage({ params }: PageProps<"/plans/[planId]/review">) {
  const { planId } = await params;
  const user = await getSessionUser();
  const { data, citations } = await withTenant(user.orgId, async () => {
    const data = await loadReview(user, planId);
    const citations = await prisma.citation.findMany({ where: { planId }, orderBy: { retrievedAt: "asc" }, select: { id: true, title: true, url: true, publisher: true } });
    return { data, citations };
  });
  const cites = citations.map((c, i) => ({ id: c.id, n: i + 1, title: c.title ?? c.publisher ?? c.url, url: c.url }));
  const facts = data.facts as FactLite[];
  const owner = user.role === "OWNER";
  const st = STATUS_LABEL[data.plan.status];
  const allItems = data.sections.flatMap((s) => s.items);
  const scored = allItems.filter((i) => i.score);
  const openComments = data.sections.reduce((n, s) => n + s.comments.filter((c) => !c.resolved).length, 0) + data.general.filter((c) => !c.resolved).length;
  const placeholders = facts.filter((f) => f.status === "NEEDED" || f.status === "PROPOSED").length;

  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto max-w-5xl px-6 py-8">
        <Link href={owner ? `/plans/${planId}` : "/counselor"} className="text-sm text-muted hover:text-ink">{owner ? "← Back to the plan" : "← Back to clients"}</Link>
        <div className="mt-3">
          <PageHeader eyebrow={data.plan.businessName} title="Counselor review">
            <div className="flex items-center gap-2">
              <Badge tone={st.tone}>{st.label}</Badge>
              {owner && data.plan.status === "IN_PROGRESS" && <StatusButton planId={planId} status="SUBMITTED_FOR_REVIEW" label="Submit for review" />}
              {owner && data.plan.status === "SUBMITTED_FOR_REVIEW" && <StatusButton planId={planId} status="IN_PROGRESS" label="Withdraw submission" variant="secondary" />}
              {!owner && data.plan.status !== "REVIEWED" && <StatusButton planId={planId} status="REVIEWED" label="Mark reviewed" />}
              {!owner && data.plan.status === "REVIEWED" && <StatusButton planId={planId} status="IN_PROGRESS" label="Reopen" variant="secondary" />}
            </div>
          </PageHeader>
        </div>
        <p className="-mt-5 mb-6 max-w-3xl text-sm leading-6 text-ink-soft">
          {owner
            ? "Your counselor's comments and rubric scores appear here. Reply in any thread, and resolve a comment once you've dealt with it. Scores are set by your counselor."
            : "Score each rubric item Met, Partial or Not met, as on the SBDC scoring sheet, and leave comments on any section. The owner sees your comments and scores."}
        </p>

        <div className="mb-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
          {[
            ["Open comments", openComments],
            ["Open placeholders", placeholders],
            ["Items scored", `${scored.length} / ${allItems.length}`],
            ["Met · Partial · Not met", `${scored.filter((i) => i.score === "MET").length} · ${scored.filter((i) => i.score === "PARTIAL").length} · ${scored.filter((i) => i.score === "NOT_MET").length}`],
          ].map(([k, v]) => (
            <Card key={k} className="px-4 py-3">
              <p className="text-xs text-muted">{k}</p>
              <p className="mt-0.5 text-lg font-semibold tabular-nums">{v}</p>
            </Card>
          ))}
        </div>

        <Card className="mb-6 p-5">
          <h2 className="mb-3 text-sm font-semibold">General comments</h2>
          <CommentThread planId={planId} sectionKey={null} comments={data.general} />
        </Card>

        <div className="space-y-6">
          {data.sections.map((s, i) => (
            <Card key={s.key} className="p-5" >
              <div id={s.key} className="flex items-baseline justify-between gap-3">
                <h2 className="text-base font-semibold"><span className="mr-2 font-mono text-xs text-muted">{String(i + 1).padStart(2, "0")}</span>{s.title}</h2>
                <span className="text-xs text-muted">{s.approved ? "Approved by owner" : s.markdown ? "Draft" : "Not drafted"}</span>
              </div>
              {s.markdown ? (
                <details className="mt-3 rounded-lg border border-line bg-paper/30 px-4 py-2">
                  <summary className="cursor-pointer text-sm text-ink-soft">Read the draft</summary>
                  <div className="mt-3 text-sm"><ReviewDraft markdown={s.markdown} facts={facts} citations={cites} /></div>
                </details>
              ) : null}
              <ul className="mt-4 divide-y divide-line border-y border-line">
                {s.items.map((it) => (
                  <li key={it.id} className="flex items-start justify-between gap-4 py-3">
                    <div className="min-w-0 text-sm">
                      <p className="leading-6">{it.text}{it.optional && !/optional/i.test(it.text) && <span className="ml-1 text-xs text-muted">(optional)</span>}</p>
                      <p className="text-xs text-muted">{ITEM_STATUS[it.status] ?? it.status}{it.scoredBy ? ` · scored by ${it.scoredBy}` : ""}</p>
                    </div>
                    <ScoreControl planId={planId} itemId={it.id} score={it.score} comment={it.scoreComment} canScore={data.canScore} />
                  </li>
                ))}
              </ul>
              <div className="mt-4">
                <CommentThread planId={planId} sectionKey={s.key} comments={s.comments} />
              </div>
            </Card>
          ))}
        </div>
        <Disclaimer className="mt-8" />
      </div>
    </div>
  );
}
