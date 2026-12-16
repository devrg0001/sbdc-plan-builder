import "server-only";
import { forbidden, notFound } from "next/navigation";
import { z } from "zod";
import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/db";
import { audit, planScope, type SessionUser } from "@/lib/dal";
import { FACT_KEY_RE } from "@/lib/facts";
import { upsertFacts } from "@/lib/plan-service";
import { compute } from "@/lib/finance/engine";
import { draftSpec, fieldDefs, referencedKeys, resolve, type Spec } from "@/lib/finance/spec";
import { workbookBuffer } from "@/lib/finance/xlsx";
import { factsOf } from "@/lib/finance/summary";

/**
 * Financial model service. The spec (lines and fact bindings) is versioned in FinancialModel;
 * every number lives in a Fact. Callers run inside withTenant().
 */

/** Rubric items the model itself satisfies (narrative items are approved with their sections). */
export const MODEL_ITEMS = ["year1_monthly", "years2_3", "assumptions", "opening_balance_sheet", "income_statement", "cash_flow", "break_even", "debt_service", "five_year", "projections"];

async function planFor(user: SessionUser, planId: string) {
  const plan = await prisma.plan.findFirst({ where: { id: planId, ...planScope(user) }, select: { id: true, track: true, business: { select: { name: true } } } });
  if (!plan) notFound();
  return plan;
}


async function seedFacts(planId: string, seeds: ReturnType<typeof draftSpec>["seeds"]) {
  for (const s of seeds) {
    await prisma.fact.upsert({
      where: { planId_key: { planId, key: s.key } },
      create: { planId, key: s.key, label: s.label, unit: s.unit, value: s.value ?? undefined, status: s.value === null ? "NEEDED" : "PROPOSED", source: s.source, prompt: s.note || null },
      update: {},
    });
  }
}

export async function loadFinancials(user: SessionUser, planId: string) {
  const plan = await planFor(user, planId);
  let model = await prisma.financialModel.findFirst({ where: { planId }, orderBy: { version: "desc" } });
  if (!model) {
    if (user.role !== "OWNER") return { plan, model: null, spec: null, resolved: null, outputs: null, facts: null };
    // First visit by the owner: draft the model from what the plan already knows.
    const facts = await factsOf(planId);
    const owners = await prisma.person.count({ where: { planId, kind: "OWNER" } });
    const { spec, seeds } = draftSpec(facts, { owners, years: plan.track === "INVESTOR" ? 5 : 3 });
    await seedFacts(planId, seeds);
    model = await snapshot(planId, spec, user.id);
    await audit(user, "financials.create", "Plan", planId);
  } else if (user.role !== "OWNER") {
    await audit(user, "financials.view", "Plan", planId);
  }
  const spec = model.assumptions as unknown as Spec;
  const facts = await factsOf(planId);
  const resolved = resolve(spec, facts);
  return { plan, model, spec, resolved, outputs: compute(resolved.assumptions), facts };
}

/** Save a new version of the model from the current facts; recompute and cache outputs. */
async function snapshot(planId: string, spec: Spec, actorId: string) {
  const facts = await factsOf(planId);
  const resolved = resolve(spec, facts);
  const outputs = compute(resolved.assumptions);
  const last = await prisma.financialModel.findFirst({ where: { planId }, orderBy: { version: "desc" }, select: { version: true } });
  const model = await prisma.financialModel.create({
    data: {
      planId,
      version: (last?.version ?? 0) + 1,
      assumptions: spec as unknown as Prisma.InputJsonValue,
      outputs: { annual: outputs.annual, dscr: outputs.dscr, breakEven: outputs.breakEven, sourcesUses: { totalSources: outputs.sourcesUses.totalSources, totalUses: outputs.sourcesUses.totalUses }, missing: resolved.missing.length } as unknown as Prisma.InputJsonValue,
      checks: outputs.checks as unknown as Prisma.InputJsonValue,
      createdById: actorId,
    },
  });
  // The model's rubric items are drafted once nothing is missing; approval confirms them.
  if (resolved.missing.length === 0) await setModelItems(planId, "DRAFTED");
  else await setModelItems(planId, "IN_PROGRESS");
  return model;
}

async function setModelItems(planId: string, status: "IN_PROGRESS" | "DRAFTED" | "CONFIRMED") {
  const items = await prisma.planItem.findMany({ where: { planId, item: { key: { in: MODEL_ITEMS } } }, select: { id: true, status: true } });
  for (const i of items) {
    if (i.status === "NOT_APPLICABLE") continue;
    await prisma.planItem.update({ where: { id: i.id }, data: { status } });
  }
}

// ——— Saving ———

const id = z.string().regex(/^[a-z0-9_]{1,40}$/);
const label = z.string().trim().min(1).max(120);
const key = z.string().regex(FACT_KEY_RE).max(120);
export const SpecSchema = z.object({
  v: z.literal(1),
  years: z.union([z.literal(3), z.literal(5)]).optional(),
  inputs: z.object({
    daysOpenPerMonth: key, rampStartPct: key, rampMonths: key, growthY2Pct: key, growthY3Pct: key,
    growthY4Pct: key.optional(), growthY5Pct: key.optional(),
    wageGrowthPct: key, payrollTaxPct: key, taxRatePct: key, ownerDrawsMonthly: key,
  }),
  uses: z.array(z.object({ id, label, category: z.enum(["fixed_asset", "inventory", "deposit", "preopening", "working_capital"]), amount: key, lifeYears: key })).max(40),
  loans: z.array(z.object({ id, label, amount: key, ratePct: key, termMonths: key })).max(5),
  equity: z.array(z.object({ id, label, amount: key })).max(10),
  streams: z.array(z.object({ id, label, per: z.enum(["day", "week", "month"]), volume: key, price: key, cogsPct: key })).max(12),
  staff: z.array(z.object({ id, label, pay: z.enum(["hourly", "monthly"]), count: key, hoursPerWeek: key, rate: key })).max(20),
  expenses: z.array(z.object({ id, label, kind: z.enum(["monthly", "pct_revenue"]), amount: key, escalationPct: key })).max(40),
});

export const SaveSchema = z.object({
  version: z.number().int().positive(),
  spec: SpecSchema,
  /** Values the owner entered or explicitly confirmed; null clears a value. */
  values: z.record(key, z.number().finite().min(-1e12).max(1e12).nullable()),
});

export class StaleModel extends Error {}

export async function saveFinancials(user: SessionUser, planId: string, input: z.infer<typeof SaveSchema>) {
  if (user.role !== "OWNER") forbidden();
  await planFor(user, planId);
  const latest = await prisma.financialModel.findFirst({ where: { planId }, orderBy: { version: "desc" }, select: { version: true, assumptions: true } });
  if (!latest || latest.version !== input.version) throw new StaleModel("The model changed in another tab. Reload to see the latest version.");
  const spec = input.spec as Spec;
  const facts = await factsOf(planId);

  // Lines can bind to an existing plan fact or to a model.* fact; nothing else.
  const defs = fieldDefs(spec);
  const keys = referencedKeys(spec);
  for (const k of keys) if (!k.startsWith("model.") && !facts.has(k)) throw new Error(`Unknown fact ${k}`);
  for (const k of Object.keys(input.values)) if (!keys.has(k)) throw new Error(`Value for a field that isn't in the model: ${k}`);

  const byKey = new Map(defs.map((d) => [d.key, d]));
  const changes = Object.entries(input.values).map(([k, v]) => {
    const d = byKey.get(k);
    const f = facts.get(k);
    return {
      key: k,
      label: f?.label ?? d?.label ?? k,
      value: v === null ? null : String(v),
      unit: f?.unit ?? d?.unit ?? null,
      status: v === null ? ("needed" as const) : ("confirmed" as const),
      source: "OWNER" as const,
    };
  });
  // Clearing a value the owner had confirmed puts it back to "needed".
  for (const c of changes.filter((c) => c.status === "needed")) {
    await prisma.fact.updateMany({ where: { planId, key: c.key }, data: { status: "NEEDED", value: Prisma.DbNull, confirmedAt: null, confirmedById: null } });
  }
  await upsertFacts(planId, changes.filter((c) => c.status !== "needed"), user.id);

  // New lines get a needed fact per field, so they show up as inputs to fill.
  const fresh = await factsOf(planId);
  for (const d of defs) {
    if (fresh.has(d.key) || !d.key.startsWith("model.")) continue;
    if (!d.required) continue;
    await prisma.fact.create({ data: { planId, key: d.key, label: d.label, unit: d.unit, status: "NEEDED", source: "OWNER" } });
  }
  // Model facts no longer referenced by any line are removed (other plan facts are kept).
  const unused = [...fresh.keys()].filter((k) => k.startsWith("model.") && !keys.has(k));
  if (unused.length) await prisma.fact.deleteMany({ where: { planId, key: { in: unused } } });

  const model = await snapshot(planId, spec, user.id);
  await audit(user, "financials.save", "Plan", planId, { version: model.version, changed: changes.length });
  return model;
}

export async function approveFinancials(user: SessionUser, planId: string, version: number) {
  if (user.role !== "OWNER") forbidden();
  await planFor(user, planId);
  const model = await prisma.financialModel.findFirst({ where: { planId }, orderBy: { version: "desc" } });
  if (!model || model.version !== version) throw new StaleModel("The model changed since you opened it. Reload and review it again.");
  const spec = model.assumptions as unknown as Spec;
  const resolved = resolve(spec, await factsOf(planId));
  if (resolved.missing.length) throw new Error(`${resolved.missing.length} inputs are still missing.`);
  const outputs = compute(resolved.assumptions);
  const errors = outputs.checks.filter((c) => c.level === "error");
  if (errors.length) throw new Error(`Fix these first: ${errors.map((e) => e.message).join(" ")}`);
  // Approving accepts the proposed defaults the owner was shown.
  await upsertFacts(planId, resolved.proposed.map((p) => ({ key: p.key, label: p.label, value: String(p.value), unit: p.unit, status: "confirmed" as const, source: "OWNER" as const })), user.id);
  await prisma.financialModel.update({ where: { id: model.id }, data: { approvedAt: new Date(), approvedById: user.id } });
  await setModelItems(planId, "CONFIRMED");
  await audit(user, "financials.approve", "Plan", planId, { version, defaultsAccepted: resolved.proposed.length });
}

export async function financialsWorkbook(user: SessionUser, planId: string) {
  const { plan, spec, resolved, outputs } = await loadFinancials(user, planId);
  if (!spec || !resolved || !outputs) notFound();
  const buf = await workbookBuffer(spec, resolved, outputs, { businessName: plan.business.name, preparedOn: new Date() });
  await audit(user, "export.xlsx", "Plan", planId, { missing: resolved.missing.length });
  const filename = `${plan.business.name.replace(/[^A-Za-z0-9]+/g, "-").replace(/^-|-$/g, "")}-financials.xlsx`;
  return { buf, filename };
}
