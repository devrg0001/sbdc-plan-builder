/**
 * Financial model types. The engine (engine.ts) is pure: it takes resolved numeric assumptions
 * and returns statements. Where each number comes from (a fact, the owner, a default) is handled
 * by spec.ts, which binds every input to a Fact.
 */

export const HORIZON = 36; // months: year 1 monthly, years 2–3 monthly with annual roll-ups
export const WEEKS_PER_MONTH = 52 / 12;

export type UseCategory = "fixed_asset" | "inventory" | "deposit" | "preopening" | "working_capital";
export type Per = "day" | "week" | "month";
export type Pay = "hourly" | "monthly";
export type ExpenseKind = "monthly" | "pct_revenue";

export const USE_CATEGORY_LABEL: Record<UseCategory, string> = {
  fixed_asset: "Equipment, build-out & fixtures",
  inventory: "Opening inventory",
  deposit: "Deposits",
  preopening: "Pre-opening expenses",
  working_capital: "Working capital (cash)",
};

export interface Assumptions {
  daysOpenPerMonth: number;
  rampStartPct: number; // % of full volume in month 1
  rampMonths: number; // month in which volume reaches 100%
  growthY2Pct: number; // volume growth, year 2 over year 1
  growthY3Pct: number;
  wageGrowthPct: number; // per year
  payrollTaxPct: number; // employer taxes on wages
  taxRatePct: number; // entity-level income tax (0 for pass-through)
  ownerDrawsMonthly: number; // all owners together
  uses: { id: string; label: string; category: UseCategory; amount: number; lifeYears: number }[];
  loans: { id: string; label: string; amount: number; ratePct: number; termMonths: number }[];
  equity: { id: string; label: string; amount: number }[];
  streams: { id: string; label: string; per: Per; volume: number; price: number; cogsPct: number }[];
  staff: { id: string; label: string; pay: Pay; count: number; hoursPerWeek: number; rate: number }[];
  expenses: { id: string; label: string; kind: ExpenseKind; amount: number; escalationPct: number }[];
}

export type Series = number[]; // length HORIZON, index 0 = month 1

export interface LoanSchedule {
  id: string;
  label: string;
  payment: number;
  interest: Series;
  principal: Series;
  balance: Series; // end of month
}

export interface Check {
  id: string;
  level: "error" | "warn" | "info";
  message: string;
}

export interface Outputs {
  sourcesUses: {
    sources: { label: string; amount: number }[];
    uses: { label: string; category: UseCategory; amount: number }[];
    totalSources: number;
    totalUses: number;
    difference: number; // sources − uses; positive = unassigned cash
  };
  opening: {
    cash: number;
    inventory: number;
    deposits: number;
    fixedAssets: number;
    totalAssets: number;
    loans: number;
    ownerEquity: number;
    preopeningExpensed: number;
    totalEquity: number;
    totalLiabilitiesEquity: number;
  };
  monthly: {
    ramp: Series;
    growth: Series;
    revenueByStream: Record<string, Series>;
    revenue: Series;
    cogs: Series;
    grossProfit: Series;
    payrollByLine: Record<string, Series>;
    payroll: Series;
    payrollTax: Series;
    expenseByLine: Record<string, Series>;
    expenses: Series;
    depreciation: Series;
    interest: Series;
    preTax: Series;
    incomeTax: Series;
    netIncome: Series;
    principal: Series;
    ownerDraws: Series;
    netCashFlow: Series;
    beginningCash: Series;
    endingCash: Series;
  };
  loans: LoanSchedule[];
  annual: AnnualRow[]; // 3 entries
  breakEven: {
    grossMarginPct: number;
    fixedCostsMonthly: number; // payroll + taxes + operating expenses + depreciation + interest, year-1 average
    revenueMonthly: number | null; // null when gross margin ≤ 0
    revenuePerDay: number | null;
    cashFixedMonthly: number; // fixed cash costs + principal + owner draws
    cashRevenueMonthly: number | null;
  };
  dscr: (number | null)[]; // per year; null without debt
  stats: { lowestCash: number; lowestCashMonth: number; fte: number; revenuePerFte: number | null };
  checks: Check[];
}

export interface AnnualRow {
  year: number;
  revenue: number;
  cogs: number;
  grossProfit: number;
  payroll: number;
  payrollTax: number;
  expenses: number;
  depreciation: number;
  interest: number;
  preTax: number;
  incomeTax: number;
  netIncome: number;
  principal: number;
  ownerDraws: number;
  debtService: number;
  netCashFlow: number;
  endingCash: number;
}
