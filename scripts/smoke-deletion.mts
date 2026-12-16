/**
 * Smoke test for data deletion and the retention purge: creates a throwaway fictional business
 * with a plan, a document blob and an export blob, backdates its activity past the org's
 * retention, runs the purge, and checks the rows and files are gone.
 * Run: NODE_OPTIONS=--conditions=react-server npx tsx scripts/smoke-deletion.mts
 */
import "dotenv/config";
import { prisma, helperDb, enterTenantForScript } from "@/lib/db";
import { blobStore, newStorageKey } from "@/lib/storage";
import { createPlanFromTemplate } from "@/rubric/instantiate";
import { expiredBusinesses, purgeRetention } from "@/lib/deletion";

const owner = await prisma.user.findUniqueOrThrow({ where: { email: "owner@demo-sbdc.test" } });
const orgId = owner.orgId!;
enterTenantForScript(orgId);
const org = await prisma.organization.findUniqueOrThrow({ where: { id: orgId } });
if (!org.retentionDays) throw new Error("Set a retention period in /admin first");

// Leftovers from an interrupted run.
for (const b of await prisma.business.findMany({ where: { orgId, name: "Purge Test Bakery (throwaway)" }, select: { id: true } })) await prisma.business.delete({ where: { id: b.id } });
const docKey = newStorageKey(), expKey = newStorageKey(), prevKey = newStorageKey();
for (const k of [docKey, expKey, prevKey]) await blobStore().put(k, Buffer.from("fictional test bytes"));
const biz = await prisma.business.create({
  data: { orgId, name: "Purge Test Bakery (throwaway)", stage: "STARTUP", industry: "Bakery", members: { create: { userId: owner.id } } },
});
const before = await expiredBusinesses(orgId);
const plan = await createPlanFromTemplate(helperDb(), biz.id, "LENDING");
await prisma.document.create({ data: { businessId: biz.id, uploadedById: owner.id, filename: "x.pdf", mimeType: "application/pdf", sizeBytes: 20, storageKey: docKey, sha256: docKey, status: "NEEDS_REVIEW" } });
await prisma.exportJob.create({ data: { planId: plan.id, kind: "deck_pptx", status: "DONE", storageKey: expKey, warnings: { placeholders: [], notes: [], previews: [prevKey] } } });

const old = new Date(Date.now() - (org.retentionDays + 5) * 86_400_000);
await prisma.business.update({ where: { id: biz.id }, data: { createdAt: old } });
const notYet = (await expiredBusinesses(orgId)).ids.includes(biz.id);
await prisma.plan.update({ where: { id: plan.id }, data: { lastActivityAt: old } });
const expired = await expiredBusinesses(orgId);

const n = await purgeRetention(orgId);
const gone = !(await prisma.business.findUnique({ where: { id: biz.id } })) && !(await prisma.plan.findUnique({ where: { id: plan.id } }));
const filesGone = await Promise.all([docKey, expKey, prevKey].map((k) => blobStore().get(k).then(() => false, () => true)));
const log = await prisma.auditLog.findFirst({ where: { action: "retention.purge", targetId: biz.id } });
console.log({
  freshNotExpired: !before.ids.includes(biz.id),
  recentPlanKeepsIt: !notYet,
  expiredAfterBackdate: expired.ids.includes(biz.id),
  purged: n,
  rowsGone: gone,
  filesGone,
  audit: log?.meta,
  othersKept: (await prisma.business.count({ where: { orgId } })) > 0,
});
await prisma.$disconnect();
