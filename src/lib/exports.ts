import "server-only";
import { forbidden, notFound } from "next/navigation";
import sharp from "sharp";
import { prisma } from "@/lib/db";
import { audit, businessScope, planScope, type SessionUser } from "@/lib/dal";
import { enqueue } from "@/lib/jobs";
import { blobStore, newStorageKey } from "@/lib/storage";
import { loadExportData } from "@/lib/export/load";
import { buildLendingPlan, buildLoanSummary } from "@/lib/export/lending";
import { buildProfile } from "@/lib/export/investor";
import { buildDeck } from "@/lib/export/deck/build";
import { EXPORT_GROUPS, exportFilename, EXPORT_KINDS, isExportKind, type StoredWarnings } from "@/lib/export/kinds";
import { usableAccent } from "@/lib/export/image";
import { signExportLink, signPreviewLink } from "@/lib/signed-url";

/**
 * Exports run as background jobs (the worker renders them into encrypted storage). Owners and
 * their assigned counselors can request and download them; every download is audited.
 */

async function planFor(user: SessionUser, planId: string) {
  const plan = await prisma.plan.findFirst({ where: { id: planId, ...planScope(user) }, include: { business: true } });
  if (!plan) notFound();
  return plan;
}

export async function requestExport(user: SessionUser, planId: string, group: string) {
  const plan = await planFor(user, planId);
  const g = EXPORT_GROUPS[group];
  if (!g || !g.tracks.includes(plan.track)) notFound();
  for (const kind of g.kinds) {
    const job = await prisma.exportJob.create({ data: { planId, kind } });
    await enqueue(plan.business.orgId, "export", { exportId: job.id, planId });
  }
  await audit(user, "export.request", "Plan", planId, { group });
}

/** What each export would warn about right now, before anything is rendered, keyed by export group. */
export async function exportPreview(user: SessionUser, planId: string) {
  const plan = await planFor(user, planId);
  const data = await loadExportData(planId);
  const groups: Record<string, { placeholders: { section: string; text: string }[]; notes: string[] }> =
    plan.track === "LENDING"
      ? { plan: buildLendingPlan(data).warnings, summary: buildLoanSummary(data).warnings }
      : { profile: buildProfile(data).warnings, deck: buildDeck(data).warnings };
  return { groups, hasLogo: !!plan.business.logoKey, accent: plan.business.accentColor };
}

export async function listExports(user: SessionUser, planId: string) {
  const plan = await planFor(user, planId);
  const rows = await prisma.exportJob.findMany({ where: { planId }, orderBy: { createdAt: "desc" }, take: 30 });
  const secret = process.env.AUTH_SECRET!;
  return rows.map((r) => {
    const kind = isExportKind(r.kind) ? EXPORT_KINDS[r.kind] : null;
    return {
      id: r.id,
      kind: r.kind,
      label: kind ? `${kind.label} (${kind.format})` : r.kind,
      status: r.status,
      createdAt: r.createdAt.toISOString(),
      finishedAt: r.finishedAt?.toISOString() ?? null,
      warnings: (r.warnings as StoredWarnings | null) ?? null,
      filename: isExportKind(r.kind) ? exportFilename(plan.business.name, r.kind, r.createdAt) : r.kind,
      url: r.status === "DONE" && r.storageKey ? signExportLink(secret, r.id, user.id) : null,
      previews: r.status === "DONE" ? ((r.warnings as StoredWarnings | null)?.previews ?? []).map((_, n) => signPreviewLink(secret, r.id, n + 1, user.id)) : [],
    };
  });
}

/** File bytes for the signed-link route: scope checked again, every read audited. */
export async function readExportFile(user: SessionUser, exportId: string) {
  const job = await prisma.exportJob.findFirst({ where: { id: exportId, plan: planScope(user) }, include: { plan: { include: { business: true } } } });
  if (!job || job.status !== "DONE" || !job.storageKey || !isExportKind(job.kind)) notFound();
  const bytes = await blobStore().get(job.storageKey);
  await audit(user, "export.download", "ExportJob", job.id, { kind: job.kind, planId: job.planId });
  return { bytes, mime: EXPORT_KINDS[job.kind].mime, filename: exportFilename(job.plan.business.name, job.kind, job.createdAt) };
}

/** One slide preview (PNG) of a deck export: scope checked; the first slide's view is audited. */
export async function readExportPreview(user: SessionUser, exportId: string, n: number) {
  const job = await prisma.exportJob.findFirst({ where: { id: exportId, plan: planScope(user) } });
  const keys = (job?.warnings as StoredWarnings | null)?.previews ?? [];
  if (!job || job.status !== "DONE" || !Number.isInteger(n) || n < 1 || n > keys.length) notFound();
  if (n === 1) await audit(user, "export.preview", "ExportJob", job.id, { kind: job.kind, planId: job.planId });
  return blobStore().get(keys[n - 1]);
}

// ───────────── Logo ─────────────

export class LogoRejected extends Error {}
const MAX_LOGO_BYTES = 5 * 1024 * 1024;

/**
 * The most common strong color in the logo, ignoring near-white, near-black and gray pixels
 * (backgrounds and outlines), made dark enough to carry white text.
 */
async function logoAccent(png: Buffer): Promise<string | null> {
  const { data, info } = await sharp(png).resize(64, 64, { fit: "inside" }).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const counts = new Map<string, number>();
  for (let i = 0; i < data.length; i += info.channels) {
    const [r, g, b, a] = [data[i], data[i + 1], data[i + 2], data[i + 3]];
    if (a < 128) continue;
    const max = Math.max(r, g, b), min = Math.min(r, g, b);
    if (max > 240 && min > 225) continue; // white
    if (max < 30) continue; // black
    if (max - min < 28) continue; // gray
    const key = [r, g, b].map((v) => Math.round(v / 24) * 24).join(",");
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const top = [...counts].sort((a, b) => b[1] - a[1])[0];
  if (!top) return null;
  const hex = top[0].split(",").map((v) => Math.min(255, Number(v)).toString(16).padStart(2, "0")).join("");
  return usableAccent(hex);
}

export async function uploadLogo(user: SessionUser, planId: string, bytes: Buffer) {
  if (user.role !== "OWNER") forbidden();
  const plan = await planFor(user, planId);
  if (!bytes.length) throw new LogoRejected("That file is empty.");
  if (bytes.length > MAX_LOGO_BYTES) throw new LogoRejected("Logos can be up to 5 MB.");
  let png: Buffer;
  try {
    // Re-encoding strips metadata and anything that isn't image data.
    png = await sharp(bytes, { limitInputPixels: 40_000_000 }).resize(1200, 1200, { fit: "inside", withoutEnlargement: true }).png().toBuffer();
  } catch {
    throw new LogoRejected("Upload the logo as a PNG, JPEG or WebP image.");
  }
  const accent = await logoAccent(png);
  const key = newStorageKey();
  await blobStore().put(key, png);
  const old = plan.business.logoKey;
  try {
    await prisma.business.update({ where: { id: plan.businessId }, data: { logoKey: key, logoMime: "image/png", accentColor: accent } });
  } catch (e) {
    await blobStore().delete(key); // don't leave an orphaned file behind
    throw e;
  }
  if (old) await blobStore().delete(old);
  await audit(user, "business.logo.upload", "Business", plan.businessId, { accent });
}

export async function removeLogo(user: SessionUser, planId: string) {
  if (user.role !== "OWNER") forbidden();
  const plan = await planFor(user, planId);
  if (plan.business.logoKey) await blobStore().delete(plan.business.logoKey);
  await prisma.business.update({ where: { id: plan.businessId }, data: { logoKey: null, logoMime: null, accentColor: null } });
  await audit(user, "business.logo.remove", "Business", plan.businessId);
}

export async function readLogo(user: SessionUser, businessId: string) {
  const b = await prisma.business.findFirst({ where: { id: businessId, ...businessScope(user) }, select: { logoKey: true } });
  if (!b?.logoKey) notFound();
  return blobStore().get(b.logoKey);
}
