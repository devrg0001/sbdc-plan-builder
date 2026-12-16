import "server-only";
import type { PrismaClient } from "@/generated/prisma/client";
import { prisma } from "@/lib/db";
import { blobStore } from "@/lib/storage";

/**
 * Permanent deletion of a client's data: the business, its plans (and everything that hangs off
 * them through cascading foreign keys: facts, drafts, chat, comments, scores, models, exports),
 * its documents, and the encrypted files those rows point to. Audit-log rows are kept (they hold
 * ids and actions, not plan content) so deletions themselves stay accountable.
 *
 * No next/navigation here: the worker's retention purge imports this module. Callers run inside
 * withTenant() and check permissions first.
 */
export async function deleteBusinessData(businessId: string): Promise<{ files: number; plans: number }> {
  const biz = await prisma.business.findUnique({
    where: { id: businessId },
    select: { logoKey: true, documents: { select: { storageKey: true } }, plans: { select: { id: true, exports: { select: { storageKey: true, warnings: true } } } } },
  });
  if (!biz) return { files: 0, plans: 0 };
  const keys = [
    biz.logoKey,
    ...biz.documents.map((d) => d.storageKey),
    ...biz.plans.flatMap((p) => p.exports.flatMap((e) => [e.storageKey, ...(((e.warnings as { previews?: string[] } | null)?.previews) ?? [])])),
  ].filter((k): k is string => !!k);
  const planIds = biz.plans.map((p) => p.id);

  await prisma.$transaction([
    // Queued work for these plans would only fail later.
    ...(planIds.length ? [prisma.job.deleteMany({ where: { status: "QUEUED", OR: planIds.map((id) => ({ payload: { path: ["planId"], equals: id } })) } })] : []),
    prisma.business.delete({ where: { id: businessId } }),
  ]);

  // Files go after the rows, so a failure here leaves orphaned ciphertext (unreadable without its
  // row) rather than rows pointing at missing files.
  let files = 0;
  for (const key of keys) {
    try {
      await blobStore().delete(key);
      files++;
    } catch (e) {
      console.error(`[deletion] couldn't delete blob ${key.slice(0, 8)}…: ${e instanceof Error ? e.message : e}`);
    }
  }
  return { files, plans: planIds.length };
}

/** Businesses whose most recent plan activity (or creation, with no plans) is older than the org's retention. */
export async function expiredBusinesses(orgId: string, now = new Date()) {
  const org = await prisma.organization.findUnique({ where: { id: orgId }, select: { retentionDays: true } });
  if (!org?.retentionDays) return { days: null, ids: [] as string[] };
  const cutoff = new Date(now.getTime() - org.retentionDays * 86_400_000);
  const rows = await prisma.business.findMany({ where: { orgId }, select: { id: true, createdAt: true, plans: { select: { lastActivityAt: true } } } });
  const ids = rows
    .filter((b) => {
      const last = b.plans.reduce((m, p) => (p.lastActivityAt > m ? p.lastActivityAt : m), b.createdAt);
      return last < cutoff;
    })
    .map((b) => b.id);
  return { days: org.retentionDays, ids };
}

/** Worker job: purge every business past the org's retention period. */
export async function purgeRetention(orgId: string, now = new Date()) {
  const { days, ids } = await expiredBusinesses(orgId, now);
  for (const id of ids) {
    const r = await deleteBusinessData(id);
    await prisma.auditLog.create({ data: { orgId, actorId: null, action: "retention.purge", targetType: "Business", targetId: id, meta: { days, ...r } } });
  }
  return ids.length;
}

/**
 * Queues one purge job per organization that has a retention period, at most once a day.
 * Runs on the admin connection (it reads across tenants).
 */
export async function schedulePurges(db: PrismaClient, now = new Date()) {
  const orgs = await db.organization.findMany({ where: { retentionDays: { not: null } }, select: { id: true } });
  const since = new Date(now.getTime() - 20 * 3_600_000);
  let queued = 0;
  for (const o of orgs) {
    const recent = await db.job.findFirst({ where: { orgId: o.id, type: "purge_retention", createdAt: { gte: since } }, select: { id: true } });
    if (!recent) {
      await db.job.create({ data: { orgId: o.id, type: "purge_retention", payload: {} } });
      queued++;
    }
  }
  return queued;
}
