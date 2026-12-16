import "server-only";
import { cache } from "react";
import { redirect, notFound, forbidden } from "next/navigation";
import { auth } from "@/auth";
import { prisma, withTenant } from "@/lib/db";
import type { Prisma } from "@/generated/prisma/client";
import type { Role } from "@/generated/prisma/enums";
import { planScope, type SessionUser } from "@/lib/scope";

/**
 * Data-access layer. Every read/write of tenant data goes through here so that
 * scoping rules live in one place:
 *   OWNER     → businesses they are a member of
 *   COUNSELOR → businesses assigned to them
 *   ADMIN     → every business in their organization
 * Always intersected with the user's organization, and run under that organization's
 * row-level-security context (withTenant) so Postgres enforces the org boundary as well.
 */

export type { SessionUser } from "@/lib/scope";
export { businessScope, planScope } from "@/lib/scope";

export const getSessionUser = cache(async (): Promise<SessionUser> => {
  const session = await auth();
  if (!session?.user?.id) redirect("/signin");
  if (!session.user.orgId) redirect("/signin?error=NoOrganization");
  return { ...session.user, orgId: session.user.orgId };
});

export async function requireRole(...roles: Role[]) {
  const user = await getSessionUser();
  if (!roles.includes(user.role)) forbidden();
  return user;
}

const planListInclude = {
  business: { select: { id: true, name: true, stage: true, city: true, state: true, members: { select: { user: { select: { name: true, email: true } } } } } },
  items: { select: { status: true, item: { select: { optional: true, origin: true, section: { select: { output: true } } } } } },
  // Unresolved placeholders: anything that would still print as [CONFIRM: …].
  facts: { where: { status: { in: ["NEEDED" as const, "PROPOSED" as const] } }, select: { id: true } },
  scores: { select: { score: true } },
  _count: { select: { comments: { where: { resolved: false } } } },
} satisfies Prisma.PlanInclude;

export async function listPlans(user: SessionUser) {
  return withTenant(user.orgId, () => prisma.plan.findMany({ where: planScope(user), include: planListInclude, orderBy: { lastActivityAt: "desc" } }));
}

export async function getPlan(user: SessionUser, planId: string) {
  const plan = await withTenant(user.orgId, () => prisma.plan.findFirst({
    where: { id: planId, ...planScope(user) },
    include: {
      business: true,
      template: true,
      sections: {
        include: { section: { include: { items: { orderBy: { order: "asc" } } } } },
        orderBy: { section: { order: "asc" } },
      },
      items: true,
      facts: { where: { status: "NEEDED", NOT: { key: { startsWith: "model." } } } },
    },
  }));
  if (!plan) notFound(); // same response whether it doesn't exist or isn't yours
  return plan;
}

export async function audit(user: SessionUser, action: string, targetType: string, targetId?: string, meta?: Prisma.InputJsonValue) {
  await prisma.auditLog.create({ data: { orgId: user.orgId, actorId: user.id, action, targetType, targetId, meta } });
}

// ───────────── Admin ─────────────

export async function listOrgUsers(user: SessionUser) {
  if (user.role !== "ADMIN") forbidden();
  return prisma.user.findMany({ where: { orgId: user.orgId }, orderBy: [{ role: "asc" }, { email: "asc" }] });
}

export async function setUserRole(user: SessionUser, targetUserId: string, role: Role) {
  if (user.role !== "ADMIN") forbidden();
  if (targetUserId === user.id) throw new Error("Admins cannot change their own role.");
  const res = await prisma.user.updateMany({ where: { id: targetUserId, orgId: user.orgId }, data: { role } });
  if (res.count !== 1) notFound();
  await audit(user, "user.set_role", "user", targetUserId, { role });
}

export async function recentAudit(user: SessionUser, take = 50) {
  if (user.role !== "ADMIN") forbidden();
  return prisma.auditLog.findMany({ where: { orgId: user.orgId }, include: { actor: { select: { email: true } } }, orderBy: { createdAt: "desc" }, take });
}

export async function getOrg(user: SessionUser) {
  return prisma.organization.findUniqueOrThrow({ where: { id: user.orgId } });
}

/** Owners who are members of the plan's business may change it. Counselors/admins are read-only here. */
export async function requirePlanWrite(planId: string) {
  const user = await getSessionUser();
  if (user.role !== "OWNER") forbidden();
  const plan = await withTenant(user.orgId, () => prisma.plan.findFirst({ where: { id: planId, ...planScope(user) }, select: { id: true } }));
  if (!plan) notFound();
  return user;
}

export async function getWorkspace(user: SessionUser, planId: string) {
  const plan = await withTenant(user.orgId, () => prisma.plan.findFirst({
    where: { id: planId, ...planScope(user) },
    include: {
      business: true,
      sections: { include: { section: { include: { items: { orderBy: { order: "asc" } } } } }, orderBy: { section: { order: "asc" } } },
      items: true,
      facts: { orderBy: { createdAt: "asc" } },
      people: { orderBy: { createdAt: "asc" } },
    },
  }));
  if (!plan) notFound();
  return plan;
}
