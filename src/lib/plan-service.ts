import "server-only";
import { prisma } from "@/lib/db";
import { Prisma } from "@/generated/prisma/client";
import type { PersonKind, FactSource } from "@/generated/prisma/enums";
import { checkDraft, confirmedKeys, FACT_KEY_RE, tokensIn, type FactLite } from "@/lib/facts";
import { derivedTermFacts, INVESTOR_KEYS, investorTerms } from "@/lib/finance/investor";
import type { FactLite as SpecFact } from "@/lib/finance/spec";

/**
 * Plan-state mutations shared by the advisor's tools and the owner's UI actions.
 * Callers are responsible for authorization (DAL checks plan access first).
 */

export interface DraftDoc {
  markdown: string;
  coveredItems: string[];
  source: "advisor" | "owner";
}

export async function loadPlanState(planId: string) {
  return prisma.plan.findUniqueOrThrow({
    where: { id: planId },
    include: {
      business: true,
      sections: {
        include: { section: { include: { items: { orderBy: { order: "asc" } } } } },
        orderBy: { section: { order: "asc" } },
      },
      items: { include: { item: true } },
      facts: { orderBy: { createdAt: "asc" } },
      people: { orderBy: { createdAt: "asc" } },
      competitors: true,
    },
  });
}
export type PlanState = Awaited<ReturnType<typeof loadPlanState>>;

async function touch(planId: string, data: Prisma.PlanUpdateInput = {}) {
  const plan = await prisma.plan.update({ where: { id: planId }, data: { lastActivityAt: new Date(), ...data }, select: { track: true } });
  if (plan.track === "INVESTOR") await syncInvestorTerms(planId);
}

/**
 * Keep the derived side of an investor deal (post-money, and equity % or pre-money) in step with
 * what the owner stated. Derived facts are CONFIRMED only when every input is confirmed.
 */
export async function syncInvestorTerms(planId: string) {
  const rows = await prisma.fact.findMany({ where: { planId, key: { startsWith: "funding." } }, select: { key: true, label: true, value: true, unit: true, status: true, source: true } });
  const facts = new Map(rows.map((f) => [f.key, f as SpecFact]));
  const t = investorTerms(facts);
  const inputsConfirmed = [INVESTOR_KEYS.raise, INVESTOR_KEYS.preMoney, INVESTOR_KEYS.equityPct]
    .map((k) => facts.get(k))
    .filter((f) => f && f.source !== "DERIVED")
    .every((f) => f!.status === "CONFIRMED");
  const want = derivedTermFacts(t);
  for (const d of want) {
    const cur = facts.get(d.key);
    if (cur && cur.source !== "DERIVED" && cur.status !== "NEEDED") continue; // never overwrite what the owner stated
    const status = inputsConfirmed ? "CONFIRMED" : "PROPOSED";
    if (cur && cur.source === "DERIVED" && cur.status === status && Number(cur.value) === d.value) continue;
    await prisma.fact.upsert({
      where: { planId_key: { planId, key: d.key } },
      create: { planId, key: d.key, label: d.label, value: d.value, unit: d.unit, status, source: "DERIVED", prompt: d.note },
      update: { label: d.label, value: d.value, unit: d.unit, status, source: "DERIVED", prompt: d.note },
    });
  }
  // A derived figure whose inputs went away (or now conflict) goes back to "needed".
  const wantKeys = new Set(want.map((d) => d.key));
  for (const k of [INVESTOR_KEYS.postMoney, INVESTOR_KEYS.equityPct, INVESTOR_KEYS.preMoney]) {
    const cur = facts.get(k);
    if (cur?.source === "DERIVED" && cur.status !== "NEEDED" && !wantKeys.has(k)) {
      await prisma.fact.update({ where: { planId_key: { planId, key: k } }, data: { status: "NEEDED", value: Prisma.DbNull } });
    }
  }
  return t;
}

// ───────────── Facts ─────────────

export interface FactInput {
  key: string;
  label: string;
  value: string | null;
  unit?: string | null;
  status: "confirmed" | "proposed" | "needed";
  prompt?: string | null;
  example?: string | null;
  source?: FactSource;
  /** Page of an uploaded document the value was read from (source DOCUMENT). */
  documentPageId?: string | null;
  /** Source a researched value came from (source RESEARCH). */
  citationId?: string | null;
}

export async function upsertFacts(planId: string, inputs: FactInput[], actorId?: string) {
  const results: string[] = [];
  for (const f of inputs) {
    if (!FACT_KEY_RE.test(f.key)) {
      results.push(`${f.key}: rejected (keys look like "lease.monthly_rent")`);
      continue;
    }
    const existing = await prisma.fact.findUnique({ where: { planId_key: { planId, key: f.key } } });
    if (f.status === "needed") {
      if (existing && (existing.status === "CONFIRMED" || existing.status === "PROPOSED")) {
        results.push(`${f.key}: already ${existing.status.toLowerCase()} (${JSON.stringify(existing.value)})`);
        continue;
      }
      await prisma.fact.upsert({
        where: { planId_key: { planId, key: f.key } },
        create: { planId, key: f.key, label: f.label, status: "NEEDED", prompt: f.prompt, example: f.example, unit: f.unit },
        update: { label: f.label, status: "NEEDED", prompt: f.prompt, example: f.example, unit: f.unit ?? existing?.unit },
      });
      results.push(`${f.key}: tracked as needs-owner-input`);
      continue;
    }
    // The advisor may not overwrite something the owner confirmed with a mere proposal.
    if (existing?.status === "CONFIRMED" && f.status === "proposed") {
      results.push(`${f.key}: not changed — owner already confirmed ${JSON.stringify(existing.value)}`);
      continue;
    }
    const status = f.status === "confirmed" ? "CONFIRMED" : "PROPOSED";
    const data = {
      label: f.label,
      value: f.value as Prisma.InputJsonValue,
      unit: f.unit ?? null,
      status,
      source: f.source ?? "OWNER",
      documentPageId: f.documentPageId ?? null,
      citationId: f.citationId ?? null,
      confirmedAt: status === "CONFIRMED" ? new Date() : null,
      confirmedById: status === "CONFIRMED" ? (actorId ?? null) : null,
    } as const;
    await prisma.fact.upsert({
      where: { planId_key: { planId, key: f.key } },
      create: { planId, key: f.key, ...data },
      update: data,
    });
    results.push(`${f.key}: ${status.toLowerCase()}`);
  }
  await touch(planId);
  return results;
}

export async function answerFact(planId: string, factId: string, value: string, actorId: string) {
  const f = await prisma.fact.findFirstOrThrow({ where: { id: factId, planId } });
  await prisma.fact.update({
    where: { id: f.id },
    data: { value, status: "CONFIRMED", source: "OWNER", confirmedAt: new Date(), confirmedById: actorId },
  });
  await touch(planId);
}

export async function confirmFact(planId: string, factId: string, actorId: string) {
  await prisma.fact.updateMany({ where: { id: factId, planId }, data: { status: "CONFIRMED", confirmedAt: new Date(), confirmedById: actorId } });
  await touch(planId);
}

export async function rejectFact(planId: string, factId: string) {
  // A rejected proposal goes back to "needed" so it stays tracked.
  await prisma.fact.updateMany({ where: { id: factId, planId }, data: { status: "NEEDED", value: Prisma.DbNull, confirmedAt: null, confirmedById: null } });
  await touch(planId);
}

// ───────────── People ─────────────

export interface PersonInput {
  kind: PersonKind;
  name: string;
  title?: string | null;
  background?: string | null;
  responsibilities?: string | null;
  ownership_pct?: number | null;
  hourly_wage?: number | null;
  annual_salary?: number | null;
  hours_per_week?: number | null;
}

export async function savePeople(planId: string, people: PersonInput[]) {
  const existing = await prisma.person.findMany({ where: { planId } });
  const out: string[] = [];
  for (const p of people) {
    const match = existing.find((e) => e.kind === p.kind && e.name.trim().toLowerCase() === p.name.trim().toLowerCase());
    const data = {
      kind: p.kind,
      name: p.name.trim(),
      title: p.title ?? match?.title ?? null,
      background: p.background ?? match?.background ?? null,
      responsibilities: p.responsibilities ?? match?.responsibilities ?? null,
      ownershipPct: p.ownership_pct ?? match?.ownershipPct ?? null,
      hourlyWage: p.hourly_wage ?? match?.hourlyWage ?? null,
      annualSalary: p.annual_salary ?? match?.annualSalary ?? null,
      hoursPerWeek: p.hours_per_week ?? match?.hoursPerWeek ?? null,
      confirmed: true,
    };
    if (match) await prisma.person.update({ where: { id: match.id }, data });
    else await prisma.person.create({ data: { planId, ...data } });
    out.push(`${p.kind.toLowerCase()} ${p.name}: ${match ? "updated" : "saved"}`);
  }
  await touch(planId);
  return out;
}

// ───────────── Drafts & items ─────────────

export class DraftRejected extends Error {}

export async function saveDraft(planId: string, sectionKey: string, markdown: string, coveredItems: string[], source: "advisor" | "owner") {
  const state = await loadPlanState(planId);
  const ps = state.sections.find((s) => s.section.key === sectionKey);
  if (!ps) throw new DraftRejected(`Unknown section "${sectionKey}".`);
  if (ps.section.output === "review") throw new DraftRejected(`"${ps.section.title}" is scored by the counselor and has no draft.`);

  const known = new Set(state.facts.map((f) => f.key));
  const cites = new Set((await prisma.citation.findMany({ where: { planId }, select: { id: true } })).map((c) => c.id));
  const check = checkDraft(markdown, known, cites);
  if (source === "advisor") {
    const problems: string[] = [];
    if (check.unknownTokens.length) problems.push(`These tokens reference facts that don't exist yet: ${check.unknownTokens.join(", ")}. Create them with record_facts or request_owner_input first.`);
    if (check.literalFigures.length) problems.push(`These figures are typed into the prose: ${check.literalFigures.join(", ")}. Record each as a fact and use its {{fact:key}} token instead.`);
    if (check.unknownCites.length) problems.push(`These {{cite:…}} markers don't match a stored source: ${check.unknownCites.join(", ")}. Only cite IDs returned by research_web or market_data.`);
    if (check.placeholders.length) problems.push(`Don't type [CONFIRM: …] yourself; create the fact with request_owner_input and use its token.`);
    if (problems.length) throw new DraftRejected(problems.join(" "));
  }

  const itemKeys = new Set(ps.section.items.map((i) => i.key));
  const covered = coveredItems.filter((k) => itemKeys.has(k));
  const prev = (ps.draft as DraftDoc | null)?.coveredItems ?? [];
  const doc: DraftDoc = { markdown, coveredItems: source === "owner" ? prev : covered, source };

  await prisma.planSection.update({
    where: { id: ps.id },
    data: { draft: doc as unknown as Prisma.InputJsonValue, draftVersion: { increment: 1 }, approvedAt: null },
  });

  // Covered items become DRAFTED; a changed draft also un-confirms previously confirmed items (needs re-approval).
  const sectionItemIds = ps.section.items.filter((i) => doc.coveredItems.includes(i.key)).map((i) => i.id);
  await prisma.planItem.updateMany({
    where: { planId, itemId: { in: sectionItemIds }, status: { in: ["MISSING", "IN_PROGRESS", "CONFIRMED"] } },
    data: { status: "DRAFTED" },
  });
  await touch(planId, { currentSectionKey: sectionKey });
  return { covered: doc.coveredItems, unknownTokens: check.unknownTokens, literalFigures: check.literalFigures };
}

export async function setCurrentSection(planId: string, sectionKey: string) {
  const state = await loadPlanState(planId);
  if (!state.sections.some((s) => s.section.key === sectionKey)) throw new DraftRejected(`Unknown section "${sectionKey}".`);
  await touch(planId, { currentSectionKey: sectionKey });
}

export async function markNotApplicable(planId: string, sectionKey: string, itemKey: string, reason: string) {
  const state = await loadPlanState(planId);
  const item = state.sections.find((s) => s.section.key === sectionKey)?.section.items.find((i) => i.key === itemKey);
  if (!item) throw new DraftRejected(`Unknown item ${sectionKey}.${itemKey}.`);
  await prisma.planItem.updateMany({ where: { planId, itemId: item.id }, data: { status: "NOT_APPLICABLE", naReason: reason } });
  await touch(planId);
}

export interface ApprovalResult {
  confirmed: string[];
  pending: { item: string; reason: string }[];
}

/**
 * Owner approves the section text. Each covered item becomes CONFIRMED only if all its required
 * facts are confirmed and the draft has no unresolved tokens; otherwise it stays DRAFTED with a reason.
 */
export async function approveSection(planId: string, sectionKey: string): Promise<ApprovalResult> {
  const state = await loadPlanState(planId);
  const ps = state.sections.find((s) => s.section.key === sectionKey);
  if (!ps?.draft) throw new DraftRejected("There's no draft to approve yet.");
  const doc = ps.draft as unknown as DraftDoc;

  const factsLite: FactLite[] = state.facts.map((f) => ({ key: f.key, label: f.label, value: f.value, unit: f.unit, status: f.status }));
  const confirmed = confirmedKeys(factsLite, state.people, state.competitors);
  const unresolved = tokensIn(doc.markdown).filter((k) => !confirmed.has(k));

  const result: ApprovalResult = { confirmed: [], pending: [] };
  for (const item of ps.section.items) {
    const pi = state.items.find((i) => i.itemId === item.id);
    if (!pi || pi.status === "NOT_APPLICABLE") continue;
    if (!doc.coveredItems.includes(item.key)) continue;
    const missingFacts = item.requiredFacts.filter((k) => !confirmed.has(k));
    if (missingFacts.length || unresolved.length) {
      const labels = [...new Set([...missingFacts, ...unresolved])].map((k) => state.facts.find((f) => f.key === k)?.label ?? k);
      result.pending.push({ item: item.text, reason: `Still needs: ${labels.join(", ")}` });
      continue;
    }
    await prisma.planItem.update({ where: { id: pi.id }, data: { status: "CONFIRMED" } });
    result.confirmed.push(item.text);
  }
  await prisma.planSection.update({ where: { id: ps.id }, data: { approvedAt: new Date() } });
  await touch(planId);
  return result;
}
