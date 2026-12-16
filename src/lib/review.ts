import "server-only";
import { forbidden, notFound } from "next/navigation";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { audit, planScope, type SessionUser } from "@/lib/dal";
import type { DraftDoc } from "@/lib/plan-service";
import type { ScoreValue } from "@/generated/prisma/enums";

/**
 * Counselor review: section comments (owner and counselor can both write and resolve), rubric
 * scoring (Met / Partial / Not met plus a comment, as on the SBDC scoring sheet; counselors and
 * admins only), and the plan's review status. Callers run inside withTenant().
 */

async function planFor(user: SessionUser, planId: string) {
  const plan = await prisma.plan.findFirst({ where: { id: planId, ...planScope(user) }, include: { business: true } });
  if (!plan) notFound();
  return plan;
}

const reviewer = (u: SessionUser) => u.role === "COUNSELOR" || u.role === "ADMIN";

export async function loadReview(user: SessionUser, planId: string) {
  const plan = await planFor(user, planId);
  const [sections, items, scores, comments, facts] = await Promise.all([
    prisma.planSection.findMany({ where: { planId }, include: { section: { include: { items: { orderBy: { order: "asc" } } } } }, orderBy: { section: { order: "asc" } } }),
    prisma.planItem.findMany({ where: { planId } }),
    prisma.rubricScore.findMany({ where: { planId }, include: { counselor: { select: { name: true, email: true } } } }),
    prisma.comment.findMany({ where: { planId }, include: { author: { select: { name: true, email: true, role: true } } }, orderBy: { createdAt: "asc" } }),
    prisma.fact.findMany({ where: { planId }, select: { key: true, label: true, value: true, unit: true, status: true } }),
  ]);
  if (user.role !== "OWNER") await audit(user, "review.view", "Plan", planId);
  const status = new Map(items.map((i) => [i.itemId, i]));
  const scoreBy = new Map(scores.map((s) => [s.itemId, s]));
  return {
    plan: { id: plan.id, track: plan.track, status: plan.status, businessName: plan.business.name },
    facts,
    sections: sections.map((ps) => ({
      id: ps.id,
      key: ps.section.key,
      title: ps.section.title,
      output: ps.section.output,
      approved: !!ps.approvedAt,
      markdown: (ps.draft as DraftDoc | null)?.markdown ?? null,
      items: ps.section.items.map((it) => ({
        id: it.id,
        key: it.key,
        text: it.text,
        optional: it.optional,
        status: status.get(it.id)?.status ?? "MISSING",
        score: scoreBy.get(it.id)?.score ?? null,
        scoreComment: scoreBy.get(it.id)?.comment ?? null,
        scoredBy: scoreBy.get(it.id)?.counselor.name ?? scoreBy.get(it.id)?.counselor.email ?? null,
      })),
      comments: comments
        .filter((c) => c.planSectionId === ps.id)
        .map((c) => ({ id: c.id, body: c.body, resolved: c.resolved, createdAt: c.createdAt.toISOString(), author: c.author.name ?? c.author.email, authorRole: c.author.role, mine: c.authorId === user.id })),
    })),
    general: comments.filter((c) => !c.planSectionId).map((c) => ({ id: c.id, body: c.body, resolved: c.resolved, createdAt: c.createdAt.toISOString(), author: c.author.name ?? c.author.email, authorRole: c.author.role, mine: c.authorId === user.id })),
    canScore: reviewer(user),
  };
}
export type ReviewData = Awaited<ReturnType<typeof loadReview>>;

const Body = z.string().trim().min(1, "Write a comment first.").max(4000);

export async function addComment(user: SessionUser, planId: string, sectionKey: string | null, body: string) {
  await planFor(user, planId);
  const text = Body.parse(body);
  let planSectionId: string | null = null;
  if (sectionKey) {
    const ps = await prisma.planSection.findFirst({ where: { planId, section: { key: sectionKey } }, select: { id: true } });
    if (!ps) notFound();
    planSectionId = ps.id;
  }
  const c = await prisma.comment.create({ data: { planId, planSectionId, authorId: user.id, body: text } });
  await audit(user, "comment.add", "Plan", planId, { commentId: c.id, sectionKey });
  return c.id;
}

export async function setCommentResolved(user: SessionUser, planId: string, commentId: string, resolved: boolean) {
  await planFor(user, planId);
  const res = await prisma.comment.updateMany({ where: { id: commentId, planId }, data: { resolved } });
  if (res.count !== 1) notFound();
  await audit(user, resolved ? "comment.resolve" : "comment.reopen", "Plan", planId, { commentId });
}

export async function setScore(user: SessionUser, planId: string, itemId: string, score: ScoreValue | null, comment: string | null) {
  if (!reviewer(user)) forbidden();
  await planFor(user, planId);
  // The item must belong to this plan's rubric.
  const item = await prisma.planItem.findFirst({ where: { planId, itemId }, select: { id: true } });
  if (!item) notFound();
  const note = comment?.trim() ? comment.trim().slice(0, 2000) : null;
  if (score === null) {
    await prisma.rubricScore.deleteMany({ where: { planId, itemId } });
  } else {
    await prisma.rubricScore.upsert({
      where: { planId_itemId: { planId, itemId } },
      create: { planId, itemId, counselorId: user.id, score, comment: note },
      update: { counselorId: user.id, score, comment: note },
    });
  }
  await audit(user, "rubric.score", "Plan", planId, { itemId, score });
}

export async function setPlanStatus(user: SessionUser, planId: string, status: "SUBMITTED_FOR_REVIEW" | "REVIEWED" | "IN_PROGRESS") {
  const plan = await planFor(user, planId);
  if (status === "SUBMITTED_FOR_REVIEW" && user.role !== "OWNER") forbidden();
  if (status === "REVIEWED" && !reviewer(user)) forbidden();
  await prisma.plan.update({ where: { id: plan.id }, data: { status } });
  await audit(user, "plan.status", "Plan", planId, { status });
}

/** Score totals per plan, for the client list. */
export function scoreSummary(scores: { score: ScoreValue }[]) {
  return { met: scores.filter((s) => s.score === "MET").length, partial: scores.filter((s) => s.score === "PARTIAL").length, notMet: scores.filter((s) => s.score === "NOT_MET").length };
}

// ───────────── Admin: counselor assignments and retention ─────────────

export async function listAssignments(admin: SessionUser) {
  if (admin.role !== "ADMIN") forbidden();
  const [businesses, counselors] = await Promise.all([
    prisma.business.findMany({
      where: { orgId: admin.orgId },
      select: { id: true, name: true, plans: { select: { id: true, track: true } }, members: { select: { user: { select: { email: true, name: true } } } }, counselors: { select: { counselorId: true } } },
      orderBy: { name: "asc" },
    }),
    prisma.user.findMany({ where: { orgId: admin.orgId, role: { in: ["COUNSELOR", "ADMIN"] } }, select: { id: true, name: true, email: true, role: true }, orderBy: { email: "asc" } }),
  ]);
  return { businesses, counselors };
}

export async function assignCounselor(admin: SessionUser, businessId: string, counselorId: string, assigned: boolean) {
  if (admin.role !== "ADMIN") forbidden();
  const [biz, counselor] = await Promise.all([
    prisma.business.findFirst({ where: { id: businessId, orgId: admin.orgId }, select: { id: true } }),
    prisma.user.findFirst({ where: { id: counselorId, orgId: admin.orgId, role: { in: ["COUNSELOR", "ADMIN"] } }, select: { id: true } }),
  ]);
  if (!biz || !counselor) notFound();
  if (assigned) {
    await prisma.counselorAssignment.upsert({
      where: { counselorId_businessId: { counselorId, businessId } },
      create: { orgId: admin.orgId, counselorId, businessId },
      update: {},
    });
  } else {
    await prisma.counselorAssignment.deleteMany({ where: { counselorId, businessId } });
  }
  await audit(admin, assigned ? "counselor.assign" : "counselor.unassign", "Business", businessId, { counselorId });
}

export async function setRetention(admin: SessionUser, days: number | null) {
  if (admin.role !== "ADMIN") forbidden();
  if (days !== null && (!Number.isInteger(days) || days < 30 || days > 3650)) throw new Error("Retention must be between 30 and 3650 days, or kept until deleted.");
  await prisma.organization.update({ where: { id: admin.orgId }, data: { retentionDays: days } });
  await audit(admin, "org.set_retention", "Organization", admin.orgId, { days });
}
