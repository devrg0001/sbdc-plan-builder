import { horizonOf, WEEKS_PER_MONTH, type Assumptions, type AnnualRow, type Check, type LoanSchedule, type Outputs, type Per, type Series } from "./types";

/**
 * The financial engine. Pure and deterministic: the same assumptions always give the same
 * statements. Every formula here is mirrored cell-for-cell in the XLSX export (xlsx.ts), and a
 * test evaluates the workbook's formulas and compares them to these results.
 *
 * Conventions (also stated on the workbook's Notes sheet):
 * - Month 1 is the first month of operations; the loan is funded and the startup money spent
 *   just before it (the opening balance sheet).
 * - Volume ramps linearly from rampStartPct in month 1 to 100% in month rampMonths.
 * - Growth and raises apply from the start of each projection year.
 * - Inventory is held constant after opening (purchases equal cost of goods sold).
 * - Fixed assets depreciate straight-line over their life, from month 1.
 * - Pre-opening expenses are expensed before opening (they reduce opening equity).
 * - Owner draws are distributions: they reduce cash, not profit (pass-through entities).
 * - Income tax, if any, is taken monthly on positive pre-tax income.
 */

const zerosOf = (n: number): Series => new Array(n).fill(0);
const sum = (s: Series, from = 0, to = s.length) => s.slice(from, to).reduce((a, b) => a + b, 0);
export const yearOf = (monthIndex: number) => Math.floor(monthIndex / 12) + 1; // index 0 → year 1

export function perMonthFactor(per: Per, daysOpenPerMonth: number) {
  return per === "day" ? daysOpenPerMonth : per === "week" ? WEEKS_PER_MONTH : 1;
}

/** Ramp factor for month m (1-based). */
export function rampFactor(m: number, rampStartPct: number, rampMonths: number) {
  if (rampMonths <= 1) return 1;
  const start = rampStartPct / 100;
  return Math.min(1, start + ((1 - start) * (m - 1)) / (rampMonths - 1));
}

/** Volume multiplier for a year: growth compounds from year 2 (rates[0] = year-2 growth, rates[1] = year 3, …). */
export function growthFactor(year: number, ...rates: number[]) {
  let f = 1;
  for (let y = 2; y <= year; y++) f *= 1 + (rates[y - 2] ?? 0) / 100;
  return f;
}

/** Level monthly payment (same as Excel's -PMT(rate/12, n, amount)). */
export function payment(amount: number, ratePct: number, termMonths: number) {
  if (amount <= 0 || termMonths <= 0) return 0;
  const r = ratePct / 100 / 12;
  return r === 0 ? amount / termMonths : (amount * r) / (1 - Math.pow(1 + r, -termMonths));
}

export function loanSchedule(l: Assumptions["loans"][number], months = 36): LoanSchedule {
  const pmt = payment(l.amount, l.ratePct, l.termMonths);
  const r = l.ratePct / 100 / 12;
  const interest = zerosOf(months), principal = zerosOf(months), balance = zerosOf(months);
  let bal = l.amount;
  for (let i = 0; i < months; i++) {
    if (i < l.termMonths && bal > 0) {
      interest[i] = bal * r;
      principal[i] = pmt - interest[i];
      bal -= principal[i];
    }
    balance[i] = bal;
  }
  return { id: l.id, label: l.label, payment: pmt, interest, principal, balance };
}

export function compute(a: Assumptions): Outputs {
  const months = horizonOf(a);
  const years = months / 12;
  const zeros = () => zerosOf(months);
  const add = (...ss: Series[]): Series => zeros().map((_, i) => ss.reduce((t, s) => t + s[i], 0));
  // Sources & uses
  const sources = [...a.loans.map((l) => ({ label: l.label, amount: l.amount })), ...a.equity.map((e) => ({ label: e.label, amount: e.amount }))];
  const totalSources = sources.reduce((t, s) => t + s.amount, 0);
  const totalUses = a.uses.reduce((t, u) => t + u.amount, 0);
  const byCat = (c: string) => a.uses.filter((u) => u.category === c).reduce((t, u) => t + u.amount, 0);

  // Opening balance sheet: everything not spent on assets or expenses is cash.
  const fixedAssets = byCat("fixed_asset"), inventory = byCat("inventory"), deposits = byCat("deposit"), preopening = byCat("preopening");
  const cash = totalSources - fixedAssets - inventory - deposits - preopening;
  const loansTotal = a.loans.reduce((t, l) => t + l.amount, 0);
  const ownerEquity = a.equity.reduce((t, e) => t + e.amount, 0);
  const totalAssets = cash + inventory + deposits + fixedAssets;
  const totalEquity = ownerEquity - preopening;

  // Monthly projection
  const ramp = zeros().map((_, i) => rampFactor(i + 1, a.rampStartPct, a.rampMonths));
  const growth = zeros().map((_, i) => growthFactor(yearOf(i), a.growthY2Pct, a.growthY3Pct, a.growthY4Pct ?? 0, a.growthY5Pct ?? 0));
  const revenueByStream: Record<string, Series> = {};
  const cogsByStream: Series[] = [];
  for (const s of a.streams) {
    const base = s.volume * perMonthFactor(s.per, a.daysOpenPerMonth) * s.price;
    revenueByStream[s.id] = zeros().map((_, i) => base * ramp[i] * growth[i]);
    cogsByStream.push(revenueByStream[s.id].map((v) => (v * s.cogsPct) / 100));
  }
  const revenue = add(...Object.values(revenueByStream));
  const cogs = add(...cogsByStream);
  const grossProfit = revenue.map((v, i) => v - cogs[i]);

  const raise = (i: number) => Math.pow(1 + a.wageGrowthPct / 100, yearOf(i) - 1);
  const payrollByLine: Record<string, Series> = {};
  for (const p of a.staff) {
    const base = p.pay === "hourly" ? p.count * p.hoursPerWeek * p.rate * WEEKS_PER_MONTH : p.count * p.rate;
    payrollByLine[p.id] = zeros().map((_, i) => base * raise(i));
  }
  const payroll = add(...Object.values(payrollByLine));
  const payrollTax = payroll.map((v) => (v * a.payrollTaxPct) / 100);

  const expenseByLine: Record<string, Series> = {};
  for (const e of a.expenses) {
    expenseByLine[e.id] =
      e.kind === "pct_revenue"
        ? revenue.map((v) => (v * e.amount) / 100)
        : zeros().map((_, i) => e.amount * Math.pow(1 + e.escalationPct / 100, yearOf(i) - 1));
  }
  const expenses = add(...Object.values(expenseByLine));

  const depreciation = zeros().map((_, i) =>
    a.uses
      .filter((u) => u.category === "fixed_asset" && u.lifeYears > 0)
      .reduce((t, u) => t + (i + 1 <= u.lifeYears * 12 ? u.amount / (u.lifeYears * 12) : 0), 0),
  );

  const loans = a.loans.map((l) => loanSchedule(l, months));
  const interest = add(...loans.map((l) => l.interest));
  const principal = add(...loans.map((l) => l.principal));

  const preTax = revenue.map((_, i) => grossProfit[i] - payroll[i] - payrollTax[i] - expenses[i] - depreciation[i] - interest[i]);
  const incomeTax = preTax.map((v) => (Math.max(0, v) * a.taxRatePct) / 100);
  const netIncome = preTax.map((v, i) => v - incomeTax[i]);
  const ownerDraws = zeros().map(() => a.ownerDrawsMonthly);
  const netCashFlow = netIncome.map((v, i) => v + depreciation[i] - principal[i] - ownerDraws[i]);
  const beginningCash = zeros(), endingCash = zeros();
  for (let i = 0; i < months; i++) {
    beginningCash[i] = i === 0 ? cash : endingCash[i - 1];
    endingCash[i] = beginningCash[i] + netCashFlow[i];
  }

  const annual: AnnualRow[] = Array.from({ length: years }, (_, k) => k + 1).map((year) => {
    const f = (year - 1) * 12, t = year * 12;
    const row = {
      year,
      revenue: sum(revenue, f, t),
      cogs: sum(cogs, f, t),
      grossProfit: sum(grossProfit, f, t),
      payroll: sum(payroll, f, t),
      payrollTax: sum(payrollTax, f, t),
      expenses: sum(expenses, f, t),
      depreciation: sum(depreciation, f, t),
      interest: sum(interest, f, t),
      preTax: sum(preTax, f, t),
      incomeTax: sum(incomeTax, f, t),
      netIncome: sum(netIncome, f, t),
      principal: sum(principal, f, t),
      ownerDraws: sum(ownerDraws, f, t),
      debtService: 0,
      netCashFlow: sum(netCashFlow, f, t),
      endingCash: endingCash[t - 1],
    };
    row.debtService = row.interest + row.principal;
    return row;
  });

  // Break-even (year-1 averages). Percent-of-sales expenses are variable, the rest fixed.
  const y1 = annual[0];
  const varPct = a.expenses.filter((e) => e.kind === "pct_revenue").reduce((t, e) => t + e.amount, 0);
  const grossMarginPct = y1.revenue > 0 ? (y1.grossProfit / y1.revenue) * 100 : 0;
  const fixedExpensesY1 = a.expenses.filter((e) => e.kind === "monthly").reduce((t, e) => t + sum(expenseByLine[e.id], 0, 12), 0);
  const fixedCostsMonthly = (y1.payroll + y1.payrollTax + fixedExpensesY1 + y1.depreciation + y1.interest) / 12;
  const contribution = (grossMarginPct - varPct) / 100;
  const revenueMonthly = contribution > 0 ? fixedCostsMonthly / contribution : null;
  const cashFixedMonthly = fixedCostsMonthly - y1.depreciation / 12 + y1.principal / 12 + a.ownerDrawsMonthly;
  const cashRevenueMonthly = contribution > 0 ? cashFixedMonthly / contribution : null;

  const dscr = annual.map((r) => (r.debtService > 0 ? (r.netIncome + r.depreciation + r.interest - r.ownerDraws) / r.debtService : null));

  let lowestCash = endingCash[0], lowestCashMonth = 1;
  endingCash.forEach((v, i) => {
    if (v < lowestCash) [lowestCash, lowestCashMonth] = [v, i + 1];
  });
  const fte = a.staff.reduce((t, p) => t + (p.pay === "hourly" ? (p.count * p.hoursPerWeek) / 40 : p.count), 0);

  const outputs: Outputs = {
    sourcesUses: {
      sources,
      uses: a.uses.map((u) => ({ label: u.label, category: u.category, amount: u.amount })),
      totalSources,
      totalUses,
      difference: totalSources - totalUses,
    },
    opening: {
      cash,
      inventory,
      deposits,
      fixedAssets,
      totalAssets,
      loans: loansTotal,
      ownerEquity,
      preopeningExpensed: preopening,
      totalEquity,
      totalLiabilitiesEquity: loansTotal + totalEquity,
    },
    monthly: {
      ramp, growth, revenueByStream, revenue, cogs, grossProfit, payrollByLine, payroll, payrollTax, expenseByLine, expenses,
      depreciation, interest, preTax, incomeTax, netIncome, principal, ownerDraws, netCashFlow, beginningCash, endingCash,
    },
    loans,
    annual,
    breakEven: {
      grossMarginPct,
      fixedCostsMonthly,
      revenueMonthly,
      revenuePerDay: revenueMonthly !== null && a.daysOpenPerMonth > 0 ? revenueMonthly / a.daysOpenPerMonth : null,
      cashFixedMonthly,
      cashRevenueMonthly,
    },
    dscr,
    stats: { lowestCash, lowestCashMonth, fte, revenuePerFte: fte > 0 ? y1.revenue / fte : null },
    checks: [],
  };
  outputs.checks = checksFor(a, outputs);
  return outputs;
}

/**
 * While inputs are missing (counted as 0), projection checks such as cash running out or DSCR
 * are noise. Only checks that don't depend on the projections are shown until the model is complete.
 */
const STRUCTURAL = new Set(["funding_gap", "unassigned", "balance_sheet", "opening_cash"]);
export function checksToShow(checks: Check[], missing: number): Check[] {
  return missing > 0 ? checks.filter((c) => STRUCTURAL.has(c.id) || c.id.startsWith("cogs_")) : checks;
}

const usd = (n: number) => `$${Math.round(Math.abs(n)).toLocaleString("en-US")}`;

/** Sanity checks a loan officer would raise. Thresholds are stated in the message. */
export function checksFor(a: Assumptions, o: Outputs): Check[] {
  const c: Check[] = [];
  const { difference, totalSources, totalUses } = o.sourcesUses;
  if (difference < -0.005) c.push({ id: "funding_gap", level: "error", message: `Uses (${usd(totalUses)}) are more than sources (${usd(totalSources)}): a funding gap of ${usd(difference)}.` });
  else if (difference > 0.005)
    c.push({ id: "unassigned", level: "warn", message: `${usd(difference)} of the funding isn't assigned to a use. It's counted as opening cash; say what it's for (usually working capital) so sources and uses balance line by line.` });
  if (Math.abs(o.opening.totalAssets - o.opening.totalLiabilitiesEquity) > 0.005)
    c.push({ id: "balance_sheet", level: "error", message: "Opening balance sheet doesn't balance." });
  if (o.opening.cash < -0.005) c.push({ id: "opening_cash", level: "error", message: `Opening cash is negative (${usd(o.opening.cash)}).` });

  const neg = o.monthly.endingCash.findIndex((v) => v < 0);
  if (neg >= 0) c.push({ id: "negative_cash", level: "error", message: `Cash runs out in month ${neg + 1} (lowest: −${usd(o.stats.lowestCash)} in month ${o.stats.lowestCashMonth}). Add working capital, cut costs or revisit the sales ramp.` });

  o.dscr.forEach((d, i) => {
    if (d !== null && d < 1.25)
      c.push({ id: `dscr_y${i + 1}`, level: d < 1 ? "error" : "warn", message: `Year ${i + 1} debt service coverage is ${d.toFixed(2)}×. Many lenders look for at least 1.25×${d < 1 ? "; below 1.0× the business can't cover its loan payments from operations" : ""}.` });
  });

  for (const s of a.streams) if (s.cogsPct < 0 || s.cogsPct >= 100) c.push({ id: `cogs_${s.id}`, level: "error", message: `${s.label}: cost of goods must be between 0% and 100% of sales.` });
  if (o.breakEven.revenueMonthly === null && o.annual[0].revenue > 0) c.push({ id: "no_margin", level: "error", message: "Gross margin after percent-of-sales costs is zero or negative, so there is no break-even point." });
  if (a.streams.length > 0 && (a.rampMonths <= 1 || a.rampStartPct >= 100))
    c.push({ id: "no_ramp", level: "info", message: "Sales start at full volume in month 1. Lenders usually expect a ramp-up for a new location; make sure that's intended." });
  if (a.uses.some((u) => u.category === "fixed_asset" && u.amount > 0 && u.lifeYears <= 0))
    c.push({ id: "no_life", level: "info", message: "A fixed asset has no useful life, so it isn't depreciated (fine for land, not for equipment)." });
  const n = (o.monthly.revenue[11] ?? 0) > 0 && o.breakEven.revenueMonthly ? o.monthly.revenue[11] / o.breakEven.revenueMonthly : null;
  if (n !== null && n < 1) c.push({ id: "below_break_even", level: "warn", message: `Month-12 sales are ${Math.round(n * 100)}% of break-even.` });
  return c;
}
