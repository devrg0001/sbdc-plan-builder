import { parseNumber, type FactLite } from "./spec";
import type { Outputs, Series } from "./types";

/**
 * Investor terms: the deal arithmetic, done in code so no figure in a profile or deck is the
 * model's own sum. Pure: runs on the server, in the worker and in tests.
 *
 *   post-money valuation = pre-money valuation + amount raised
 *   equity offered       = amount raised ÷ post-money valuation
 *
 * The owner states the raise and either the pre-money valuation or the equity they are offering;
 * the other is derived. When they state all three and the figures disagree, that is flagged
 * rather than silently "fixed".
 */

export const INVESTOR_KEYS = {
  raise: "funding.request_amount",
  preMoney: "funding.pre_money_valuation",
  equityPct: "funding.equity_offered_pct",
  postMoney: "funding.post_money_valuation",
  instrument: "funding.instrument",
  founderCash: "funding.founder_cash",
  founderNonCash: "funding.founder_noncash",
  outside: "funding.outside_to_date",
} as const;

export interface InvestorTerms {
  raise: number | null;
  preMoney: number | null;
  postMoney: number | null;
  /** Percent, 0–100. */
  equityPct: number | null;
  instrument: string | null;
  founderCash: number | null;
  founderNonCash: number | null;
  outsideToDate: number | null;
  fundingToDate: number | null;
  /** Where each derived figure came from: "stated" by the owner or "derived" here. */
  derived: { preMoney: boolean; equityPct: boolean };
  problems: string[];
  missing: string[];
}

const usable = (f: FactLite | undefined) => (f && (f.status === "CONFIRMED" || f.status === "PROPOSED") ? f : undefined);
const num = (facts: Map<string, FactLite>, key: string) => {
  const f = usable(facts.get(key));
  return f ? parseNumber(f.value) : null;
};
const round2 = (n: number) => Math.round(n * 100) / 100;

export function investorTerms(facts: Map<string, FactLite>): InvestorTerms {
  const K = INVESTOR_KEYS;
  const raise = num(facts, K.raise);
  const statedPre = num(facts, K.preMoney);
  // The equity fact may itself be one we derived earlier; only an owner-stated value counts as stated.
  const eqFact = usable(facts.get(K.equityPct));
  const statedEq = eqFact && eqFact.source !== "DERIVED" ? parseNumber(eqFact.value) : null;
  const preFact = usable(facts.get(K.preMoney));
  const preStated = preFact && preFact.source !== "DERIVED" ? statedPre : null;
  const problems: string[] = [];
  const missing: string[] = [];

  let preMoney: number | null = preStated;
  let equityPct: number | null = null;
  const derived = { preMoney: false, equityPct: false };

  if (raise !== null && raise <= 0) problems.push("The amount being raised must be more than $0.");
  if (preStated !== null && preStated <= 0) problems.push("The pre-money valuation must be more than $0.");
  if (statedEq !== null && (statedEq <= 0 || statedEq >= 100)) problems.push("The equity offered must be between 0% and 100%.");

  if (raise !== null && raise > 0) {
    if (preStated !== null && preStated > 0) {
      equityPct = (raise / (preStated + raise)) * 100;
      derived.equityPct = true;
      if (statedEq !== null && Math.abs(statedEq - equityPct) > 0.1) {
        problems.push(
          `The equity offered (${round2(statedEq)}%) doesn't match the raise and pre-money valuation: $${fmt(raise)} on a $${fmt(preStated)} pre-money valuation buys ${round2(equityPct)}% (raise ÷ post-money). Change one of the three.`,
        );
      }
    } else if (statedEq !== null && statedEq > 0 && statedEq < 100) {
      equityPct = statedEq;
      preMoney = raise / (statedEq / 100) - raise;
      derived.preMoney = true;
    }
  }
  if (raise === null) missing.push("amount being raised");
  if (preMoney === null && equityPct === null) missing.push("pre-money valuation or equity offered");

  const postMoney = raise !== null && preMoney !== null ? preMoney + raise : null;
  const founderCash = num(facts, K.founderCash);
  const founderNonCash = num(facts, K.founderNonCash);
  const outsideToDate = num(facts, K.outside);
  const parts = [founderCash, founderNonCash, outsideToDate].filter((n): n is number => n !== null);
  const instrumentFact = usable(facts.get(K.instrument));

  return {
    raise,
    preMoney: preMoney === null ? null : round2(preMoney),
    postMoney: postMoney === null ? null : round2(postMoney),
    equityPct: equityPct === null ? null : Math.round(equityPct * 100) / 100,
    instrument: instrumentFact ? String(instrumentFact.value) : null,
    founderCash,
    founderNonCash,
    outsideToDate,
    fundingToDate: parts.length ? parts.reduce((a, b) => a + b, 0) : null,
    derived,
    problems,
    missing,
  };
}

/**
 * First month from which a series stays at or above zero for the rest of the forecast
 * (1-based), or null if it never does. Used for "when do we break even".
 */
export function sustainedFrom(series: Series): number | null {
  let from: number | null = null;
  for (let i = 0; i < series.length; i++) {
    if (series[i] >= -0.005) from ??= i + 1;
    else from = null;
  }
  return from;
}

export interface BreakEvenTiming {
  /** Month net income turns positive and stays there. */
  profitMonth: number | null;
  /** Month operating cash flow (before financing) turns positive and stays there. */
  cashFlowMonth: number | null;
  /** Lowest cumulative cash position before funding is added: the minimum capital the plan needs. */
  peakFundingNeed: number;
}

export function breakEvenTiming(o: Outputs): BreakEvenTiming {
  const op = o.monthly.netIncome.map((ni, i) => ni + o.monthly.depreciation[i] - o.monthly.principal[i] - o.monthly.ownerDraws[i]);
  let cum = 0, low = 0;
  for (const v of op) { cum += v; low = Math.min(low, cum); }
  return { profitMonth: sustainedFrom(o.monthly.netIncome), cashFlowMonth: sustainedFrom(op), peakFundingNeed: -low };
}

/** Facts to store after the owner states the deal: the derived side, marked DERIVED. */
export function derivedTermFacts(t: InvestorTerms): { key: string; label: string; value: number; unit: string; note: string }[] {
  const out: { key: string; label: string; value: number; unit: string; note: string }[] = [];
  if (t.problems.length) return out;
  if (t.postMoney !== null) out.push({ key: INVESTOR_KEYS.postMoney, label: "post-money valuation", value: t.postMoney, unit: "USD", note: "Calculated: pre-money valuation + amount raised." });
  if (t.derived.equityPct && t.equityPct !== null) out.push({ key: INVESTOR_KEYS.equityPct, label: "equity offered", value: t.equityPct, unit: "%", note: "Calculated: amount raised ÷ post-money valuation." });
  if (t.derived.preMoney && t.preMoney !== null) out.push({ key: INVESTOR_KEYS.preMoney, label: "pre-money valuation", value: t.preMoney, unit: "USD", note: "Calculated: amount raised ÷ equity offered − amount raised." });
  return out;
}

function fmt(n: number) {
  return Math.round(n).toLocaleString("en-US");
}
