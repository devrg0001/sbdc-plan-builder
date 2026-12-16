import { describe, expect, it } from "vitest";
import { breakEvenTiming, derivedTermFacts, investorTerms, sustainedFrom } from "@/lib/finance/investor";
import { compute } from "@/lib/finance/engine";
import { fit, textHeight, textWidth, wrapPara, type Para } from "@/lib/export/deck/primitives";
import type { FactLite } from "@/lib/finance/spec";
import type { Assumptions } from "@/lib/finance/types";

const facts = (entries: [string, string | number, ("CONFIRMED" | "PROPOSED" | "NEEDED")?, ("OWNER" | "DERIVED")?][]) =>
  new Map<string, FactLite>(entries.map(([key, value, status = "CONFIRMED", source = "OWNER"]) => [key, { key, label: key, value: String(value), unit: null, status, source }]));

describe("investor terms", () => {
  it("derives post-money and equity from the raise and pre-money valuation", () => {
    const t = investorTerms(facts([["funding.request_amount", 750000], ["funding.pre_money_valuation", 3000000], ["funding.founder_cash", 60000], ["funding.founder_noncash", 90000], ["funding.outside_to_date", 125000]]));
    expect(t.postMoney).toBe(3750000);
    expect(t.equityPct).toBe(20);
    expect(t.derived).toEqual({ preMoney: false, equityPct: true });
    expect(t.fundingToDate).toBe(275000);
    expect(t.problems).toEqual([]);
    expect(derivedTermFacts(t).map((f) => [f.key, f.value])).toEqual([["funding.post_money_valuation", 3750000], ["funding.equity_offered_pct", 20]]);
  });
  it("derives the pre-money valuation when the owner states the equity offered", () => {
    const t = investorTerms(facts([["funding.request_amount", 500000], ["funding.equity_offered_pct", 25]]));
    expect(t.preMoney).toBe(1500000);
    expect(t.postMoney).toBe(2000000);
    expect(t.derived.preMoney).toBe(true);
    expect(derivedTermFacts(t).find((f) => f.key === "funding.pre_money_valuation")?.value).toBe(1500000);
  });
  it("flags owner figures that disagree instead of fixing them, and stores nothing derived", () => {
    const t = investorTerms(facts([["funding.request_amount", 750000], ["funding.pre_money_valuation", 3000000], ["funding.equity_offered_pct", 25]]));
    expect(t.problems[0]).toMatch(/doesn't match/);
    expect(t.problems[0]).toContain("20%");
    expect(derivedTermFacts(t)).toEqual([]);
  });
  it("ignores an earlier derived equity figure when the valuation changes", () => {
    const t = investorTerms(facts([["funding.request_amount", 750000], ["funding.pre_money_valuation", 4250000], ["funding.equity_offered_pct", 20, "CONFIRMED", "DERIVED"]]));
    expect(t.problems).toEqual([]);
    expect(t.equityPct).toBe(15);
  });
  it("lists what's missing and doesn't use unanswered facts", () => {
    const t = investorTerms(facts([["funding.request_amount", 750000, "NEEDED"]]));
    expect(t.raise).toBeNull();
    expect(t.missing).toEqual(["amount being raised", "pre-money valuation or equity offered"]);
    expect(t.fundingToDate).toBeNull();
  });
  it("rejects impossible values", () => {
    expect(investorTerms(facts([["funding.request_amount", 100], ["funding.equity_offered_pct", 120]])).problems).toContain("The equity offered must be between 0% and 100%.");
  });
});

describe("break-even timing", () => {
  it("finds the month a series turns positive for good", () => {
    expect(sustainedFrom([-5, -1, 2, -1, 3, 4])).toBe(5);
    expect(sustainedFrom([1, 2])).toBe(1);
    expect(sustainedFrom([1, -2])).toBeNull();
  });
  it("reports profit and cash-flow months and the peak funding need from the model", () => {
    const a: Assumptions = {
      years: 5, daysOpenPerMonth: 30, rampStartPct: 10, rampMonths: 12, growthY2Pct: 50, growthY3Pct: 20, growthY4Pct: 10, growthY5Pct: 5,
      wageGrowthPct: 0, payrollTaxPct: 0, taxRatePct: 0, ownerDrawsMonthly: 0,
      uses: [{ id: "wc", label: "Working capital", category: "working_capital", amount: 100000, lifeYears: 0 }],
      loans: [], equity: [{ id: "eq", label: "Seed", amount: 100000 }],
      streams: [{ id: "s", label: "Sales", per: "month", volume: 100, price: 100, cogsPct: 20 }],
      staff: [{ id: "f", label: "Founder", pay: "monthly", count: 1, hoursPerWeek: 40, rate: 5000 }],
      expenses: [{ id: "rent", label: "Rent", kind: "monthly", amount: 1000, escalationPct: 0 }],
    };
    const t = breakEvenTiming(compute(a));
    expect(t.profitMonth).not.toBeNull();
    expect(t.profitMonth!).toBeGreaterThan(1);
    expect(t.cashFlowMonth).toBe(t.profitMonth); // no debt, draws or depreciation: the same month
    expect(t.peakFundingNeed).toBeGreaterThan(0);
  });
});

describe("deck text fitting", () => {
  const p = (text: string, extra: Partial<Para> = {}): Para => ({ runs: [{ text }], ...extra });
  it("measures Georgia wider than Arial and bold wider than regular", () => {
    expect(textWidth("Revenue", "head", 20)).toBeGreaterThan(textWidth("Revenue", "body", 20));
    expect(textWidth("Revenue", "body", 20, true)).toBeGreaterThan(textWidth("Revenue", "body", 20));
  });
  it("wraps by words and never splits one", () => {
    const lines = wrapPara(p("Row-level water data that small vineyards can finally afford"), "head", 30, 5);
    expect(lines.length).toBeGreaterThan(1);
    expect(lines.flatMap((l) => l.words.map((w) => w.text)).join(" ")).toBe("Row-level water data that small vineyards can finally afford");
    for (const l of lines) expect(l.width).toBeLessThanOrEqual(5 + 1e-9);
  });
  it("shrinks text to fit its box, and reports overflow below the minimum", () => {
    const paras = [p("A takeaway headline of about twelve words that must fit two lines")];
    const r = fit(paras, "head", 6, 1.2, 40, 20, 1.1);
    expect(r.overflow).toBe(false);
    expect(r.size).toBeLessThan(40);
    expect(textHeight(paras, "head", r.size, 6 * 0.96, 1.1)).toBeLessThanOrEqual(1.2);
    expect(fit([p("word ".repeat(400))], "body", 3, 1, 14, 10, 1.2).overflow).toBe(true);
  });
});
