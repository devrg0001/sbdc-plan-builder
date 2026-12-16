import "server-only";
import { prisma } from "@/lib/db";
import { checksToShow, compute } from "./engine";
import { resolve, type FactLite, type Spec } from "./spec";
import { breakEvenTiming, investorTerms } from "./investor";

/**
 * Data access for the financial model that doesn't depend on Next.js, so the advisor tools,
 * scripts and the worker can import it. Callers run inside withTenant().
 */

export async function factsOf(planId: string) {
  const rows = await prisma.fact.findMany({ where: { planId }, select: { key: true, label: true, value: true, unit: true, status: true, source: true, prompt: true } });
  return new Map<string, FactLite>(rows.map((f) => [f.key, f as FactLite]));
}

/** Compact summary for the advisor: the numbers come from the engine, never from the model's arithmetic. */
export async function financialSummary(planId: string) {
  const model = await prisma.financialModel.findFirst({ where: { planId }, orderBy: { version: "desc" } });
  if (!model) return { status: "not_started", note: "The owner hasn't opened the Financials page yet. Suggest they do; the model is drafted from the plan's facts." };
  const spec = model.assumptions as unknown as Spec;
  const facts = await factsOf(planId);
  const resolved = resolve(spec, facts);
  const o = compute(resolved.assumptions);
  const plan = await prisma.plan.findUniqueOrThrow({ where: { id: planId }, select: { track: true } });
  const r0 = (n: number | null) => (n === null ? null : Math.round(n));
  return {
    status: resolved.missing.length ? "incomplete" : model.approvedAt ? "approved" : "complete_not_approved",
    missing_inputs: resolved.missing.map((m) => m.label),
    defaults_to_confirm: resolved.proposed.map((p) => `${p.label}: ${p.value}`),
    note: resolved.missing.length ? "Missing inputs count as 0, so totals below are partial. Don't quote projections to the owner as final." : undefined,
    sources_and_uses: { total_sources: r0(o.sourcesUses.totalSources), total_uses: r0(o.sourcesUses.totalUses), difference: r0(o.sourcesUses.difference), uses: o.sourcesUses.uses.map((u) => ({ label: u.label, amount: r0(u.amount) })) },
    loan_payment_monthly: o.loans.map((l) => ({ loan: l.label, payment: Math.round(l.payment * 100) / 100 })),
    years: o.annual.map((y, i) => ({ year: y.year, revenue: r0(y.revenue), gross_profit: r0(y.grossProfit), net_income: r0(y.netIncome), ending_cash: r0(y.endingCash), dscr: o.dscr[i] === null ? null : Math.round(o.dscr[i]! * 100) / 100 })),
    break_even_sales_per_month: r0(o.breakEven.revenueMonthly),
    lowest_cash: { amount: r0(o.stats.lowestCash), month: o.stats.lowestCashMonth },
    checks: checksToShow(o.checks, resolved.missing.length).map((c) => `${c.level}: ${c.message}`),
    ...(plan.track === "INVESTOR" ? { investor: investorBlock(facts, o) } : {}),
  };
}

function investorBlock(facts: Map<string, FactLite>, o: ReturnType<typeof compute>) {
  const t = investorTerms(facts);
  const be = breakEvenTiming(o);
  return {
    raise: t.raise,
    pre_money_valuation: t.preMoney,
    post_money_valuation: t.postMoney,
    equity_offered_pct: t.equityPct,
    derived: Object.entries(t.derived).filter(([, v]) => v).map(([k]) => k),
    instrument: t.instrument,
    funding_to_date: { founder_cash: t.founderCash, founder_noncash: t.founderNonCash, outside: t.outsideToDate, total: t.fundingToDate },
    break_even: { profitable_from_month: be.profitMonth, cash_flow_positive_from_month: be.cashFlowMonth, note: "Months count from the first month of sales; null means not within the forecast." },
    problems: t.problems,
    missing: t.missing,
  };
}
