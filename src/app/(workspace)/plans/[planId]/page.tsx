import { getSessionUser, getWorkspace, audit } from "@/lib/dal";
import { listDocuments } from "@/lib/documents";
import { prisma } from "@/lib/db";
import { withTenant } from "@/lib/db";
import { transcript, advisorConfigured } from "@/lib/advisor/engine";
import { Workspace } from "@/components/workspace/workspace";
import type { DraftDoc } from "@/lib/plan-service";
import type { WorkspaceProps } from "@/components/workspace/types";

export default async function PlanWorkspacePage({ params }: PageProps<"/plans/[planId]">) {
  const { planId } = await params;
  const user = await getSessionUser();
  const plan = await getWorkspace(user, planId);
  if (user.role !== "OWNER") await audit(user, "plan.view", "plan", plan.id);

  const [docs, chat, model, citations, competitors, openComments] = await withTenant(user.orgId, () =>
    Promise.all([
      listDocuments(user, plan.id),
      transcript(plan.id),
      prisma.financialModel.findFirst({ where: { planId: plan.id }, orderBy: { version: "desc" }, select: { approvedAt: true } }),
      prisma.citation.findMany({ where: { planId: plan.id }, orderBy: { retrievedAt: "asc" }, select: { id: true, title: true, url: true, publisher: true } }),
      prisma.competitor.findMany({ where: { planId: plan.id }, select: { confirmed: true } }),
      prisma.comment.count({ where: { planId: plan.id, resolved: false } }),
    ]),
  );
  const modelNeeded = plan.facts.filter((f) => f.key.startsWith("model.") && f.status === "NEEDED").length;
  const status = new Map(plan.items.map((i) => [i.itemId, i]));
  const props: WorkspaceProps = {
    planId: plan.id,
    businessName: plan.business.name,
    track: plan.track,
    currentSectionKey: plan.currentSectionKey ?? plan.sections[0].section.key,
    sections: plan.sections.map((ps) => {
      const d = ps.draft as DraftDoc | null;
      return {
        key: ps.section.key,
        title: ps.section.title,
        output: ps.section.output,
        description: ps.section.description,
        approved: Boolean(ps.approvedAt),
        markdown: d?.markdown ?? null,
        draftSource: d?.source ?? null,
        items: ps.section.items.map((it) => ({
          key: it.key,
          text: it.text,
          status: status.get(it.id)?.status ?? "MISSING",
          optional: it.optional,
          automatic: it.satisfiedBy.length > 0 && it.satisfiedBy.every((s) => s === "EXPORT"),
          satisfiedBy: it.satisfiedBy,
          naReason: status.get(it.id)?.naReason ?? null,
        })),
      };
    }),
    // Financial-model inputs are filled in on the Financials page, so they're left out here.
    facts: plan.facts.filter((f) => !f.key.startsWith("model.")).map((f) => ({ id: f.id, key: f.key, label: f.label, value: f.value, unit: f.unit, status: f.status, prompt: f.prompt, example: f.example })),
    people: plan.people.map((p) => ({ kind: p.kind, confirmed: p.confirmed })),
    transcript: chat,
    readOnly: user.role !== "OWNER",
    advisorReady: advisorConfigured(),
    citations: citations.map((c, i) => ({ id: c.id, n: i + 1, title: c.title ?? c.publisher ?? c.url, url: c.url })),
    research: { sources: citations.length, competitorsProposed: competitors.filter((c) => !c.confirmed).length, competitorsConfirmed: competitors.filter((c) => c.confirmed).length },
    financials: { started: Boolean(model), needed: modelNeeded, approved: Boolean(model?.approvedAt) },
    review: { openComments, status: plan.status },
    documents: {
      total: docs.length,
      toReview: docs.filter((d) => d.status === "NEEDS_REVIEW").length,
      processing: docs.filter((d) => d.status === "PROCESSING" || d.status === "UPLOADED").length,
    },
  };

  return <Workspace {...props} />;
}
