import "server-only";
import { forbidden, notFound } from "next/navigation";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { audit, planScope, type SessionUser } from "@/lib/dal";
import { marketSnapshot } from "@/lib/research/market";
import { censusConfigured } from "@/lib/research/census";
import { placesProvider } from "@/lib/research/places";

/** The Research page: sources, researched figures and competitors, scoped and audited. */

async function planFor(user: SessionUser, planId: string) {
  const plan = await prisma.plan.findFirst({ where: { id: planId, ...planScope(user) }, include: { business: true } });
  if (!plan) notFound();
  return plan;
}

export const PROVIDER_LABEL: Record<string, string> = {
  web_search: "Web",
  census_acs: "Census ACS",
  census_cbp: "Census County Business Patterns",
  bls_qcew: "BLS QCEW",
  sba_size_standards: "SBA",
};

export async function loadResearch(user: SessionUser, planId: string) {
  const plan = await planFor(user, planId);
  const [citations, competitors, facts] = await Promise.all([
    prisma.citation.findMany({ where: { planId }, orderBy: { retrievedAt: "asc" }, include: { facts: { select: { key: true, label: true, status: true } } } }),
    prisma.competitor.findMany({ where: { planId }, orderBy: [{ confirmed: "desc" }, { order: "asc" }] }),
    prisma.fact.findMany({ where: { planId, source: "RESEARCH" }, orderBy: { createdAt: "asc" } }),
  ]);
  if (user.role !== "OWNER") await audit(user, "research.view", "Plan", planId);
  return {
    plan,
    citations,
    competitors,
    facts,
    config: { census: censusConfigured(), places: placesProvider().id !== "none" },
  };
}

export async function pullMarketData(user: SessionUser, planId: string) {
  if (user.role !== "OWNER") forbidden();
  await planFor(user, planId);
  const r = await marketSnapshot(planId);
  await audit(user, "research.market_data", "Plan", planId, { recorded: r.recorded.length, unavailable: r.unavailable.length });
  return r;
}

export async function setCounty(user: SessionUser, planId: string, county: string) {
  if (user.role !== "OWNER") forbidden();
  const plan = await planFor(user, planId);
  const c = county.replace(/\s+county$/i, "").trim().slice(0, 80) || null;
  await prisma.business.update({ where: { id: plan.businessId }, data: { county: c } });
}

export const CompetitorInput = z.object({
  name: z.string().trim().min(1).max(120),
  location: z.string().trim().max(200).nullable(),
  background: z.string().trim().max(1500).nullable(),
  pros: z.array(z.string().trim().min(1).max(300)).max(8),
  cons: z.array(z.string().trim().min(1).max(300)).max(8),
});

async function competitorFor(user: SessionUser, planId: string, id: string) {
  if (user.role !== "OWNER") forbidden();
  await planFor(user, planId);
  const c = await prisma.competitor.findFirst({ where: { id, planId } });
  if (!c) notFound();
  return c;
}

/** Owner confirms a competitor, optionally with edits. Confirmed competitors count toward the rubric. */
export async function confirmCompetitor(user: SessionUser, planId: string, id: string, input: z.infer<typeof CompetitorInput>) {
  await competitorFor(user, planId, id);
  const d = CompetitorInput.parse(input);
  await prisma.competitor.update({ where: { id }, data: { ...d, confirmed: true } });
  await syncCompetitorItem(planId);
}

export async function removeCompetitor(user: SessionUser, planId: string, id: string) {
  await competitorFor(user, planId, id);
  await prisma.competitor.delete({ where: { id } });
  await syncCompetitorItem(planId);
}

export async function addCompetitor(user: SessionUser, planId: string, input: z.infer<typeof CompetitorInput>) {
  if (user.role !== "OWNER") forbidden();
  await planFor(user, planId);
  const d = CompetitorInput.parse(input);
  const order = await prisma.competitor.count({ where: { planId } });
  await prisma.competitor.create({ data: { planId, ...d, confirmed: true, order } });
  await syncCompetitorItem(planId);
}

/** The rubric's "3–4 closest competitors" item is in progress until three are confirmed. */
async function syncCompetitorItem(planId: string) {
  const confirmed = await prisma.competitor.count({ where: { planId, confirmed: true } });
  const item = await prisma.planItem.findFirst({ where: { planId, item: { key: "competitors_listed", section: { key: "competitor_analysis" } } } });
  if (!item || item.status === "NOT_APPLICABLE" || item.status === "DRAFTED" || item.status === "CONFIRMED") return;
  await prisma.planItem.update({ where: { id: item.id }, data: { status: confirmed > 0 ? "IN_PROGRESS" : "MISSING" } });
}
