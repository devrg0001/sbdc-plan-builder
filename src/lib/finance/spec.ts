import type { Assumptions, ExpenseKind, Pay, Per, UseCategory } from "./types";

/**
 * The model spec: which lines the model has (startup costs, loans, revenue streams, staff,
 * expenses) and, for every number, the Fact it is bound to. Values live only in Facts, so each
 * assumption has one source of truth with its status (needed / proposed / confirmed), source
 * (owner, document, default) and audit trail. Pure: runs on the server and in the browser.
 */

export interface Spec {
  v: 1;
  /** Years modeled. Absent means 3 (lending plans); investor plans forecast 5. */
  years?: 3 | 5;
  inputs: {
    daysOpenPerMonth: string;
    rampStartPct: string;
    rampMonths: string;
    growthY2Pct: string;
    growthY3Pct: string;
    growthY4Pct?: string; // 5-year forecasts
    growthY5Pct?: string;
    wageGrowthPct: string;
    payrollTaxPct: string;
    taxRatePct: string;
    ownerDrawsMonthly: string;
  };
  uses: { id: string; label: string; category: UseCategory; amount: string; lifeYears: string }[];
  loans: { id: string; label: string; amount: string; ratePct: string; termMonths: string }[];
  equity: { id: string; label: string; amount: string }[];
  streams: { id: string; label: string; per: Per; volume: string; price: string; cogsPct: string }[];
  staff: { id: string; label: string; pay: Pay; count: string; hoursPerWeek: string; rate: string }[];
  expenses: { id: string; label: string; kind: ExpenseKind; amount: string; escalationPct: string }[];
}

export interface FactLite {
  key: string;
  label: string;
  value: unknown;
  unit: string | null;
  status: "NEEDED" | "PROPOSED" | "CONFIRMED" | "REJECTED";
  source: "OWNER" | "DOCUMENT" | "RESEARCH" | "DERIVED" | "SYSTEM";
  prompt?: string | null;
}

export type Group = "Assumptions" | "Startup costs" | "Funding" | "Revenue" | "Payroll" | "Operating expenses";

export interface FieldDef {
  key: string; // fact key
  label: string;
  unit: string | null;
  group: Group;
  required: boolean;
  lineId?: string;
}

export type FieldState = "confirmed" | "document" | "proposed" | "missing" | "optional";

export interface FieldInfo extends FieldDef {
  value: number | null;
  state: FieldState;
  note: string | null;
}

export function parseNumber(v: unknown): number | null {
  if (v === null || v === undefined) return null;
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  const s = String(v).replace(/[$,%\s]/g, "");
  if (!/^-?\d+(\.\d+)?$/.test(s)) return null;
  return Number(s);
}

const PER_LABEL: Record<Per, string> = { day: "per day open", week: "per week", month: "per month" };

/** Every number the spec needs, with the label a fact for it should carry. */
export function fieldDefs(spec: Spec): FieldDef[] {
  const i = spec.inputs;
  const out: FieldDef[] = [
    { key: i.daysOpenPerMonth, label: "days open per month", unit: "days", group: "Assumptions", required: true },
    { key: i.rampStartPct, label: "sales in month 1 (% of full volume)", unit: "%", group: "Assumptions", required: true },
    { key: i.rampMonths, label: "month sales reach full volume", unit: "months", group: "Assumptions", required: true },
    { key: i.growthY2Pct, label: "sales growth, year 2", unit: "%", group: "Assumptions", required: true },
    { key: i.growthY3Pct, label: "sales growth, year 3", unit: "%", group: "Assumptions", required: true },
    ...(spec.years === 5 && i.growthY4Pct && i.growthY5Pct
      ? [
          { key: i.growthY4Pct, label: "sales growth, year 4", unit: "%", group: "Assumptions" as const, required: true },
          { key: i.growthY5Pct, label: "sales growth, year 5", unit: "%", group: "Assumptions" as const, required: true },
        ]
      : []),
    { key: i.wageGrowthPct, label: "yearly raises", unit: "%", group: "Payroll", required: false },
    { key: i.payrollTaxPct, label: "employer payroll taxes (% of wages)", unit: "%", group: "Payroll", required: true },
    { key: i.taxRatePct, label: "business income tax rate", unit: "%", group: "Assumptions", required: true },
    { key: i.ownerDrawsMonthly, label: "owner draws per month (all owners)", unit: "USD", group: "Assumptions", required: true },
  ];
  for (const u of spec.uses) {
    out.push({ key: u.amount, label: u.label, unit: "USD", group: "Startup costs", required: true, lineId: u.id });
    if (u.category === "fixed_asset") out.push({ key: u.lifeYears, label: `${u.label}: useful life`, unit: "years", group: "Startup costs", required: true, lineId: u.id });
  }
  for (const l of spec.loans) {
    out.push({ key: l.amount, label: `${l.label}: amount`, unit: "USD", group: "Funding", required: true, lineId: l.id });
    out.push({ key: l.ratePct, label: `${l.label}: interest rate`, unit: "%", group: "Funding", required: true, lineId: l.id });
    out.push({ key: l.termMonths, label: `${l.label}: term`, unit: "months", group: "Funding", required: true, lineId: l.id });
  }
  for (const e of spec.equity) out.push({ key: e.amount, label: e.label, unit: "USD", group: "Funding", required: true, lineId: e.id });
  for (const s of spec.streams) {
    out.push({ key: s.volume, label: `${s.label}: sales ${PER_LABEL[s.per]} (units or customers)`, unit: null, group: "Revenue", required: true, lineId: s.id });
    out.push({ key: s.price, label: `${s.label}: average price per sale`, unit: "USD", group: "Revenue", required: true, lineId: s.id });
    out.push({ key: s.cogsPct, label: `${s.label}: cost of goods (% of sales)`, unit: "%", group: "Revenue", required: true, lineId: s.id });
  }
  for (const p of spec.staff) {
    out.push({ key: p.count, label: `${p.label}: number of people`, unit: null, group: "Payroll", required: true, lineId: p.id });
    if (p.pay === "hourly") out.push({ key: p.hoursPerWeek, label: `${p.label}: hours per week each`, unit: "hours/week", group: "Payroll", required: true, lineId: p.id });
    out.push({ key: p.rate, label: p.pay === "hourly" ? `${p.label}: hourly wage` : `${p.label}: monthly salary each`, unit: p.pay === "hourly" ? "USD/hr" : "USD", group: "Payroll", required: true, lineId: p.id });
  }
  for (const e of spec.expenses) {
    out.push({ key: e.amount, label: e.kind === "pct_revenue" ? `${e.label} (% of sales)` : `${e.label} per month`, unit: e.kind === "pct_revenue" ? "%" : "USD", group: "Operating expenses", required: true, lineId: e.id });
    if (e.kind === "monthly") out.push({ key: e.escalationPct, label: `${e.label}: yearly increase`, unit: "%", group: "Operating expenses", required: false, lineId: e.id });
  }
  return out;
}

export interface Resolved {
  assumptions: Assumptions;
  fields: FieldInfo[];
  missing: FieldInfo[];
  proposed: FieldInfo[];
}

/** Turn a spec plus the plan's facts into engine inputs. Unknown numbers count as 0 and are listed as missing. */
export function resolve(spec: Spec, facts: Map<string, FactLite>): Resolved {
  const fields: FieldInfo[] = fieldDefs(spec).map((d) => {
    const f = facts.get(d.key);
    const value = f && (f.status === "CONFIRMED" || f.status === "PROPOSED") ? parseNumber(f.value) : null;
    let state: FieldState;
    if (value === null) state = d.required ? "missing" : "optional";
    else if (f!.status === "PROPOSED") state = "proposed";
    else state = f!.source === "DOCUMENT" ? "document" : "confirmed";
    return { ...d, value, state, note: f?.prompt ?? null };
  });
  const byKey = new Map(fields.map((f) => [f.key, f.value ?? 0]));
  const n = (k: string) => byKey.get(k) ?? 0;
  const i = spec.inputs;
  const five = spec.years === 5 && !!i.growthY4Pct && !!i.growthY5Pct;
  const assumptions: Assumptions = {
    years: five ? 5 : 3,
    ...(five ? { growthY4Pct: n(i.growthY4Pct!), growthY5Pct: n(i.growthY5Pct!) } : {}),
    daysOpenPerMonth: n(i.daysOpenPerMonth),
    rampStartPct: n(i.rampStartPct),
    rampMonths: n(i.rampMonths),
    growthY2Pct: n(i.growthY2Pct),
    growthY3Pct: n(i.growthY3Pct),
    wageGrowthPct: n(i.wageGrowthPct),
    payrollTaxPct: n(i.payrollTaxPct),
    taxRatePct: n(i.taxRatePct),
    ownerDrawsMonthly: n(i.ownerDrawsMonthly),
    uses: spec.uses.map((u) => ({ id: u.id, label: u.label, category: u.category, amount: n(u.amount), lifeYears: u.category === "fixed_asset" ? n(u.lifeYears) : 0 })),
    loans: spec.loans.map((l) => ({ id: l.id, label: l.label, amount: n(l.amount), ratePct: n(l.ratePct), termMonths: n(l.termMonths) })),
    equity: spec.equity.map((e) => ({ id: e.id, label: e.label, amount: n(e.amount) })),
    streams: spec.streams.map((s) => ({ id: s.id, label: s.label, per: s.per, volume: n(s.volume), price: n(s.price), cogsPct: n(s.cogsPct) })),
    staff: spec.staff.map((p) => ({ id: p.id, label: p.label, pay: p.pay, count: n(p.count), hoursPerWeek: p.pay === "hourly" ? n(p.hoursPerWeek) : 0, rate: n(p.rate) })),
    expenses: spec.expenses.map((e) => ({ id: e.id, label: e.label, kind: e.kind, amount: n(e.amount), escalationPct: e.kind === "monthly" ? n(e.escalationPct) : 0 })),
  };
  return { assumptions, fields, missing: fields.filter((f) => f.state === "missing"), proposed: fields.filter((f) => f.state === "proposed") };
}

// ——— First draft of a spec from what the plan already knows ———

export interface FactSeed {
  key: string;
  label: string;
  unit: string | null;
  value: string | null; // null → tracked as needed
  source: "DERIVED" | "SYSTEM";
  note: string;
}

export const slugId = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 40) || "line";

const NOT_A_USE = new Set(["funding.loan_amount", "funding.owner_contribution", "funding.gap_reconciliation", "funding.sources", "funding.uses", "funding.equity_requirement"]);
const USE_CATEGORY_BY_KEY: Record<string, UseCategory> = {
  "funding.opening_inventory": "inventory",
  "funding.working_capital": "working_capital",
  "funding.insurance_cost": "preopening",
  "funding.licenses_cost": "preopening",
  "marketing.launch_budget": "preopening",
  "lease.deposit": "deposit",
};

const SUGGESTED_EXPENSES: { id: string; label: string; kind: ExpenseKind }[] = [
  { id: "utilities", label: "Utilities", kind: "monthly" },
  { id: "insurance", label: "Insurance", kind: "monthly" },
  { id: "card_fees", label: "Card processing fees", kind: "pct_revenue" },
  { id: "accounting_legal", label: "Accounting & legal", kind: "monthly" },
  { id: "repairs", label: "Repairs & maintenance", kind: "monthly" },
  { id: "supplies", label: "Supplies", kind: "monthly" },
  { id: "software_phone", label: "Software, POS & phone", kind: "monthly" },
];

/** Days open per month from an hours string such as "Mon–Fri 6:30am–6pm, Sat–Sun 7:30am–5pm". */
export function daysOpenFromHours(hours: string): number | null {
  const h = hours.toLowerCase();
  if (/daily|every day|7 days|seven days|mon\w*\s*[–-]\s*sun/.test(h)) return 365 / 12;
  const sat = /sat/.test(h), sun = /sun/.test(h), weekdays = /mon\w*\s*[–-]\s*fri|weekdays/.test(h);
  if (!weekdays && !sat && !sun) return null;
  const days = (weekdays ? 5 : 0) + (sat ? 1 : 0) + (sun ? 1 : 0);
  return (365 / 12) * (days / 7);
}

const round2 = (n: number) => String(Math.round(n * 100) / 100);

/**
 * Build the first spec. Existing facts are bound directly (the loan, the lease, quotes, staffing);
 * numbers the plan doesn't have become needed facts; a few modeling defaults are proposed with a
 * note and must be confirmed by the owner. Nothing is invented: no revenue figure, cost or price
 * is ever filled in here.
 */
export function draftSpec(facts: Map<string, FactLite>, ctx: { owners: number; years?: 3 | 5 }): { spec: Spec; seeds: FactSeed[] } {
  const seeds: FactSeed[] = [];
  const has = (k: string) => facts.has(k);
  const known = (k: string) => {
    const f = facts.get(k);
    return f && (f.status === "CONFIRMED" || f.status === "PROPOSED") ? f : undefined;
  };
  const seed = (key: string, label: string, unit: string | null, value: string | null, note: string, source: FactSeed["source"] = "SYSTEM") => {
    if (!has(key)) seeds.push({ key, label, unit, value, source, note });
    return key;
  };
  const need = (key: string, label: string, unit: string | null) => seed(key, label, unit, null, "");

  // Global assumptions
  const hours = known("operations.hours");
  const days = hours ? daysOpenFromHours(String(hours.value)) : null;
  const legal = String(known("business.legal_form")?.value ?? "").toLowerCase();
  const passThrough = /llc|limited liability|partnership|sole|s corp|s-corp/.test(legal);
  const drawFact = known("management.owner_draw_monthly");
  const drawEach = drawFact ? parseNumber(drawFact.value) : null;
  const perOwner = drawFact && /each/i.test(drawFact.label);
  const draws = drawEach === null ? null : perOwner ? drawEach * Math.max(1, ctx.owners) : drawEach;

  const inputs: Spec["inputs"] = {
    daysOpenPerMonth: days !== null
      ? seed("model.days_open_per_month", "days open per month", "days", round2(days), `Worked out from your hours (${String(hours!.value)}): 365 days ÷ 12 × days open per week ÷ 7.`, "DERIVED")
      : need("model.days_open_per_month", "days open per month", "days"),
    rampStartPct: need("model.ramp_start_pct", "sales in month 1 (% of full volume)", "%"),
    rampMonths: need("model.ramp_months", "month sales reach full volume", "months"),
    growthY2Pct: need("model.growth_y2_pct", "sales growth, year 2", "%"),
    growthY3Pct: need("model.growth_y3_pct", "sales growth, year 3", "%"),
    ...(ctx.years === 5
      ? {
          growthY4Pct: need("model.growth_y4_pct", "sales growth, year 4", "%"),
          growthY5Pct: need("model.growth_y5_pct", "sales growth, year 5", "%"),
        }
      : {}),
    wageGrowthPct: "model.wage_growth_pct",
    payrollTaxPct: seed("model.payroll_tax_pct", "employer payroll taxes (% of wages)", "%", "10",
      "Default, not a fact. Employer Social Security and Medicare are 7.65% of wages; state and federal unemployment taxes add to that. Confirm with your accountant."),
    taxRatePct: passThrough
      ? seed("model.income_tax_pct", "business income tax rate", "%", "0",
          "Default for a pass-through business (LLC, partnership, sole proprietorship, S corp): the business pays no income tax itself; owners pay on their share. Confirm with your accountant.")
      : need("model.income_tax_pct", "business income tax rate", "%"),
    ownerDrawsMonthly: draws !== null
      ? seed("model.owner_draws_monthly", "owner draws per month (all owners)", "USD", round2(draws),
          perOwner ? `From your owner draw of $${drawEach!.toLocaleString("en-US")} a month each × ${Math.max(1, ctx.owners)} owner${ctx.owners > 1 ? "s" : ""}.` : "From the owner draw in your plan.", "DERIVED")
      : need("model.owner_draws_monthly", "owner draws per month (all owners)", "USD"),
  };

  // Startup costs: every dollar figure the plan lists as a cost.
  const leaseMonths = parseNumber(known("lease.term_months")?.value);
  const uses: Spec["uses"] = [];
  const useKeys = [...facts.values()]
    .filter((f) => f.status !== "REJECTED" && (f.unit === "USD" || f.unit === null) && !NOT_A_USE.has(f.key))
    .filter((f) => USE_CATEGORY_BY_KEY[f.key] || f.key === "facility.buildout_cost" || (f.key.startsWith("funding.") && f.unit === "USD"))
    .map((f) => f.key);
  for (const key of useKeys) {
    const f = facts.get(key)!;
    const category = USE_CATEGORY_BY_KEY[key] ?? "fixed_asset";
    const id = slugId(key);
    const label = f.label.charAt(0).toUpperCase() + f.label.slice(1);
    let life = `model.uses.${id}.life_years`;
    if (category === "fixed_asset") {
      if (key === "facility.buildout_cost" && leaseMonths)
        life = seed(life, `${label}: useful life`, "years", round2(leaseMonths / 12), `Default: build-out in a leased space is written off over the lease term (${leaseMonths} months). Confirm with your accountant.`);
      else if (key === "facility.buildout_cost")
        life = seed(life, `${label}: useful life`, "years", "15", "Default: 15 years for building improvements. Confirm with your accountant.");
      else life = seed(life, `${label}: useful life`, "years", "7", "Default: 7 years, a common life for equipment, furniture and fixtures. Confirm with your accountant.");
    }
    uses.push({ id, label, category, amount: key, lifeYears: life });
  }

  // Funding
  const loans: Spec["loans"] = [];
  if (has("funding.loan_amount"))
    loans.push({
      id: "loan",
      label: known("funding.loan_type") ? `${String(known("funding.loan_type")!.value)} loan` : "Bank loan",
      amount: "funding.loan_amount",
      ratePct: has("funding.loan_rate") ? "funding.loan_rate" : need("funding.loan_rate", "loan interest rate", "%"),
      termMonths: has("funding.loan_term_months") ? "funding.loan_term_months" : need("funding.loan_term_months", "loan term", "months"),
    });
  const equity: Spec["equity"] = has("funding.owner_contribution") ? [{ id: "owner_cash", label: "Owner cash contribution", amount: "funding.owner_contribution" }] : [];

  // Revenue streams: structure only; every number is the owner's.
  const streams: Spec["streams"] = [];
  const addStream = (id: string, label: string, per: Per, priceKey?: string) => {
    streams.push({
      id, label, per,
      volume: need(`model.streams.${id}.volume`, `${label}: sales ${PER_LABEL[per]}`, null),
      price: priceKey && has(priceKey) ? priceKey : need(`model.streams.${id}.price`, `${label}: average price per sale`, "USD"),
      cogsPct: need(`model.streams.${id}.cogs_pct`, `${label}: cost of goods (% of sales)`, "%"),
    });
  };
  addStream("sales", "Customer sales", "day");
  if ([...facts.keys()].some((k) => k.includes("wholesale"))) addStream("wholesale", "Wholesale", "month", "offering.wholesale_price");

  // Staff: bind operations.<x>_count / _hours / _wage triples.
  const staff: Spec["staff"] = [];
  for (const k of facts.keys()) {
    const m = k.match(/^operations\.([a-z0-9]+)_count$/);
    if (!m || !has(`operations.${m[1]}_wage`)) continue;
    const label = m[1] === "ft" ? "Full-time staff" : m[1] === "pt" ? "Part-time staff" : `${m[1]} staff`;
    staff.push({
      id: m[1], label, pay: "hourly", count: k,
      hoursPerWeek: has(`operations.${m[1]}_hours`) ? `operations.${m[1]}_hours` : need(`operations.${m[1]}_hours`, `${label}: hours per week each`, "hours/week"),
      rate: `operations.${m[1]}_wage`,
    });
  }

  // Operating expenses
  const expenses: Spec["expenses"] = [];
  if (has("lease.monthly_rent")) {
    const esc = String(known("lease.escalation")?.value ?? "").match(/(\d+(?:\.\d+)?)\s*(?:%|percent)/i);
    const escKey = esc
      ? seed("model.expenses.rent.escalation_pct", "Rent: yearly increase", "%", esc[1], `From the lease: "${String(known("lease.escalation")!.value).slice(0, 120)}". Applied from the start of each projection year.`, "DERIVED")
      : "model.expenses.rent.escalation_pct";
    expenses.push({ id: "rent", label: "Rent", kind: "monthly", amount: "lease.monthly_rent", escalationPct: escKey });
  }
  if (has("marketing.budget")) expenses.push({ id: "marketing", label: "Marketing", kind: "monthly", amount: "marketing.budget", escalationPct: "model.expenses.marketing.escalation_pct" });
  for (const s of SUGGESTED_EXPENSES) {
    expenses.push({
      id: s.id, label: s.label, kind: s.kind,
      amount: need(`model.expenses.${s.id}.amount`, s.kind === "pct_revenue" ? `${s.label} (% of sales)` : `${s.label} per month`, s.kind === "pct_revenue" ? "%" : "USD"),
      escalationPct: `model.expenses.${s.id}.escalation_pct`,
    });
  }

  return { spec: { v: 1, ...(ctx.years === 5 ? { years: 5 as const } : {}), inputs, uses, loans, equity, streams, staff, expenses }, seeds };
}

/** Fact keys a spec references (to find model facts that are no longer used). */
export function referencedKeys(spec: Spec): Set<string> {
  return new Set(fieldDefs(spec).map((f) => f.key).concat(Object.values(spec.inputs)));
}
