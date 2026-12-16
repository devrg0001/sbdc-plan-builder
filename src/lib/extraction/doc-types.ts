/**
 * Document types we extract, their typed output schemas, the arithmetic checks done in code,
 * and how extracted fields map onto plan facts. Pure module (no DB, no SDK) so it is unit-tested.
 *
 * Every extracted value carries the 1-based page it was read from. Citations can't be combined
 * with structured output in one call, so the page is a field of the schema itself.
 */
import { z } from "zod";
import { maskIdentifiers } from "@/lib/redact";

export const DOC_TYPES = ["income_statement", "business_tax_return", "balance_sheet", "bank_statement", "lease", "quote", "resume", "other"] as const;
export type DocType = (typeof DOC_TYPES)[number];

export const DOC_TYPE_LABEL: Record<DocType, string> = {
  income_statement: "Profit & loss (incl. QuickBooks) or Schedule C",
  business_tax_return: "Business tax return (1065, 1120, 1120-S)",
  balance_sheet: "Balance sheet (incl. QuickBooks)",
  bank_statement: "Bank statement",
  lease: "Lease or letter of intent",
  quote: "Quote or estimate",
  resume: "Résumé",
  other: "Other",
};

export function isDocType(s: string | null | undefined): s is DocType {
  return !!s && (DOC_TYPES as readonly string[]).includes(s);
}

// ───────────── Schemas ─────────────

const page = z.number().int().nullable().describe("1-based page number the value was read from; null if not found");
const Money = z.object({ amount: z.number().nullable().describe("Plain number in dollars, no symbols; null if not printed"), page });
const Num = z.object({ value: z.number().nullable(), page });
const Text = z.object({ value: z.string().nullable(), page });
const Line = z.object({ label: z.string(), amount: z.number(), page });

const common = {
  document_summary: z.string().describe("One sentence: what this document is, who issued it, and the period or date it covers"),
  notes: z.array(z.string()).describe("Anything illegible, ambiguous, handwritten or contradictory; empty if none"),
};

export const SCHEMAS = {
  income_statement: z.object({
    ...common,
    form: z.enum(["schedule_c", "profit_and_loss", "other_tax_return"]),
    prepared_with: z.enum(["quickbooks", "other_software", "unknown"]).describe("quickbooks if it is a QuickBooks report (title block, 'Accrual Basis'/'Cash Basis' line, QuickBooks footer)"),
    accounting_basis: z.enum(["accrual", "cash", "unknown"]),
    business_name: Text,
    period_start: Text.describe("YYYY-MM-DD"),
    period_end: Text.describe("YYYY-MM-DD"),
    revenue_lines: z.array(Line),
    total_revenue: Money,
    cost_of_goods_sold: Money,
    gross_profit: Money,
    expense_lines: z.array(Line),
    total_expenses: Money,
    net_income: Money,
  }),
  business_tax_return: z.object({
    ...common,
    form: z.enum(["1065", "1120", "1120S"]),
    tax_year: Text.describe("YYYY; for a fiscal year, the year it ends"),
    business_name: Text,
    gross_receipts: Money.describe("Line 1a gross receipts or sales"),
    returns_allowances: Money.describe("Line 1b"),
    cost_of_goods_sold: Money.describe("Line 2"),
    gross_profit: Money.describe("Line 3"),
    total_income: Money.describe("Total income (loss): line 8 on 1065, line 11 on 1120, line 6 on 1120-S"),
    officer_compensation: Money.describe("Compensation of officers (1120/1120-S) or guaranteed payments to partners (1065)"),
    salaries_wages: Money,
    rent: Money,
    depreciation: Money,
    interest: Money,
    total_deductions: Money,
    ordinary_business_income: Money.describe("Ordinary business income (loss) on 1065/1120-S, or taxable income on 1120 (line 30)"),
    total_tax: Money.describe("1120 only: total tax; null otherwise"),
    total_assets_end_of_year: Money.describe("Schedule L total assets, end of year column"),
  }),
  balance_sheet: z.object({
    ...common,
    prepared_with: z.enum(["quickbooks", "other_software", "unknown"]),
    as_of: Text.describe("YYYY-MM-DD"),
    asset_lines: z.array(Line),
    total_assets: Money,
    liability_lines: z.array(Line),
    total_liabilities: Money,
    equity_lines: z.array(Line),
    total_equity: Money,
  }),
  bank_statement: z.object({
    ...common,
    bank_name: Text,
    account_last4: Text.describe("Only the last 4 digits of the account number, never the full number"),
    period_start: Text.describe("YYYY-MM-DD"),
    period_end: Text.describe("YYYY-MM-DD"),
    beginning_balance: Money,
    total_deposits: Money,
    total_withdrawals: Money,
    ending_balance: Money,
  }),
  lease: z.object({
    ...common,
    landlord: Text,
    premises_address: Text,
    square_feet: Num,
    monthly_rent: Money.describe("Base monthly rent in the first year"),
    term_months: Num,
    start_date: Text.describe("YYYY-MM-DD"),
    security_deposit: Money,
    rent_escalation: Text.describe("How rent increases, in the document's words, e.g. '3% per year'"),
    permitted_use: Text,
    tenant_improvement_allowance: Money,
    renewal_option: Text,
    utilities_paid_by: Text,
  }),
  quote: z.object({
    ...common,
    vendor: Text,
    quote_date: Text.describe("YYYY-MM-DD"),
    valid_until: Text.describe("YYYY-MM-DD"),
    purpose: Text.describe("What the quote is for, e.g. 'build-out of café space' or 'coffee roaster'"),
    lines: z.array(Line),
    subtotal: Money,
    tax: Money,
    total: Money,
  }),
  resume: z.object({
    ...common,
    person_name: Text,
    current_title: Text,
    positions: z.array(z.object({ title: z.string(), organization: z.string(), start: z.string().nullable(), end: z.string().nullable(), summary: z.string().nullable(), page })),
    education: z.array(z.object({ credential: z.string(), institution: z.string(), year: z.string().nullable(), page })),
    certifications: z.array(z.object({ name: z.string(), page })),
  }),
  other: z.object({ ...common }),
} satisfies Record<DocType, z.ZodType>;

export type ExtractionData<T extends DocType = DocType> = z.infer<(typeof SCHEMAS)[T]>;

export const Classification = z.object({
  doc_type: z.enum(DOC_TYPES),
  confidence: z.enum(["high", "medium", "low"]),
  reason: z.string().describe("One short sentence"),
});

// ───────────── Masking ─────────────

/** Masks SSNs/EINs in every string of an extraction before it is stored or shown. */
export function maskDeep<T>(v: T): T {
  if (typeof v === "string") return maskIdentifiers(v).text as T;
  if (Array.isArray(v)) return v.map(maskDeep) as T;
  if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, maskDeep(x)])) as T;
  return v;
}

// ───────────── Checks done in code ─────────────

export interface Check {
  id: string;
  ok: boolean;
  message: string;
}

const TOLERANCE = 1; // dollars: printed statements round to whole dollars

function near(a: number, b: number) {
  return Math.abs(a - b) <= TOLERANCE;
}

const usd = (n: number) => `$${n.toLocaleString("en-US", { maximumFractionDigits: 2 })}`;

function sumCheck(id: string, what: string, lines: { amount: number }[], total: { amount: number | null }): Check | null {
  if (!lines.length || total.amount === null) return null;
  const sum = lines.reduce((s, l) => s + l.amount, 0);
  return near(sum, total.amount)
    ? { id, ok: true, message: `${what} add up to the printed total (${usd(total.amount)}).` }
    : { id, ok: false, message: `${what} add up to ${usd(sum)}, but the printed total is ${usd(total.amount)}.` };
}

function eqCheck(id: string, label: string, computed: number | null, printed: number | null, printedLabel: string): Check | null {
  if (computed === null || printed === null) return null;
  return near(computed, printed)
    ? { id, ok: true, message: `${label} matches ${printedLabel} (${usd(printed)}).` }
    : { id, ok: false, message: `${label} comes to ${usd(computed)}, but ${printedLabel} is ${usd(printed)}.` };
}

function pagesInRange(v: unknown, pageCount: number | null, out: Set<number>) {
  if (Array.isArray(v)) v.forEach((x) => pagesInRange(x, pageCount, out));
  else if (v && typeof v === "object") {
    for (const [k, x] of Object.entries(v)) {
      if (k === "page" && typeof x === "number" && pageCount && (x < 1 || x > pageCount)) out.add(x);
      else pagesInRange(x, pageCount, out);
    }
  }
}

const sub = (a: number | null, b: number | null) => (a === null || b === null ? null : a - b);

export function validate(docType: DocType, data: ExtractionData, pageCount: number | null): Check[] {
  const checks: (Check | null)[] = [];
  if (docType === "income_statement") {
    const d = data as ExtractionData<"income_statement">;
    checks.push(sumCheck("revenue_sum", "Revenue lines", d.revenue_lines, d.total_revenue));
    checks.push(eqCheck("gross_profit", "Revenue minus cost of goods sold", sub(d.total_revenue.amount, d.cost_of_goods_sold.amount ?? 0), d.gross_profit.amount, "the printed gross profit"));
    checks.push(sumCheck("expense_sum", "Expense lines", d.expense_lines, d.total_expenses));
    checks.push(eqCheck("net_income", "Gross profit minus total expenses", sub(d.gross_profit.amount, d.total_expenses.amount), d.net_income.amount, "the printed net income"));
  } else if (docType === "business_tax_return") {
    const d = data as ExtractionData<"business_tax_return">;
    const net = d.gross_receipts.amount === null ? null : d.gross_receipts.amount - (d.returns_allowances.amount ?? 0);
    checks.push(eqCheck("gross_profit", "Gross receipts minus returns and cost of goods sold", net === null ? null : net - (d.cost_of_goods_sold.amount ?? 0), d.gross_profit.amount, "the printed gross profit"));
    checks.push(eqCheck("ordinary_income", "Total income minus total deductions", sub(d.total_income.amount, d.total_deductions.amount), d.form === "1120" ? null : d.ordinary_business_income.amount, "the printed ordinary business income"));
  } else if (docType === "balance_sheet") {
    const d = data as ExtractionData<"balance_sheet">;
    checks.push(sumCheck("assets_sum", "Asset lines", d.asset_lines, d.total_assets));
    checks.push(sumCheck("liabilities_sum", "Liability lines", d.liability_lines, d.total_liabilities));
    checks.push(sumCheck("equity_sum", "Equity lines", d.equity_lines, d.total_equity));
    const le = d.total_liabilities.amount !== null && d.total_equity.amount !== null ? d.total_liabilities.amount + d.total_equity.amount : null;
    checks.push(eqCheck("balances", "Liabilities plus equity", le, d.total_assets.amount, "total assets"));
  } else if (docType === "bank_statement") {
    const d = data as ExtractionData<"bank_statement">;
    const b = d.beginning_balance.amount, dep = d.total_deposits.amount, wd = d.total_withdrawals.amount;
    const end = b !== null && dep !== null && wd !== null ? b + dep - Math.abs(wd) : null;
    checks.push(eqCheck("balance_roll", "Beginning balance plus deposits minus withdrawals", end, d.ending_balance.amount, "the ending balance"));
  } else if (docType === "quote") {
    const d = data as ExtractionData<"quote">;
    const base = d.subtotal.amount !== null ? d.subtotal : d.tax.amount ? { amount: null } : d.total;
    checks.push(sumCheck("lines_sum", "Line items", d.lines, base));
    const st = d.subtotal.amount !== null ? d.subtotal.amount + (d.tax.amount ?? 0) : null;
    checks.push(eqCheck("total", "Subtotal plus tax", st, d.total.amount, "the quoted total"));
  }
  const bad = new Set<number>();
  pagesInRange(data, pageCount, bad);
  if (bad.size) checks.push({ id: "pages", ok: false, message: `Some values point to pages that don't exist (${[...bad].join(", ")}). Check them against the document.` });
  return checks.filter((c): c is Check => c !== null);
}

// ───────────── Mapping to plan facts ─────────────

export interface FactSuggestion {
  /** Stable id within the extraction (the field path). */
  id: string;
  key: string;
  label: string;
  value: string;
  unit: string | null;
  page: number | null;
  /** Quotes: the owner chooses which plan figure the total supports. */
  chooseKey?: boolean;
}

export interface PersonSuggestion {
  name: string;
  background: string;
  page: number | null;
}

function slug(s: string | null | undefined, fallback: string) {
  const out = (s ?? "").toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 30);
  return out || fallback;
}

const yearOf = (d: string | null) => d?.match(/\b(19|20)\d{2}\b/)?.[0] ?? null;
const num = (n: number | null) => (n === null ? null : String(Math.round(n * 100) / 100));

export function suggestFacts(docType: DocType, data: ExtractionData): FactSuggestion[] {
  const out: FactSuggestion[] = [];
  const add = (id: string, key: string, label: string, value: string | null, unit: string | null, page: number | null, extra: Partial<FactSuggestion> = {}) => {
    if (value !== null && value !== "") out.push({ id, key, label, value, unit, page, ...extra });
  };

  if (docType === "income_statement") {
    const d = data as ExtractionData<"income_statement">;
    const year = yearOf(d.period_end.value) ?? yearOf(d.period_start.value) ?? "unknown";
    const form = d.form === "schedule_c" ? "Schedule C" : d.form === "profit_and_loss" ? (d.prepared_with === "quickbooks" ? "QuickBooks P&L" : "P&L") : "tax return";
    const k = `history.y${year}`;
    add("total_revenue", `${k}.revenue`, `Revenue, ${year} (${form})`, num(d.total_revenue.amount), "USD", d.total_revenue.page);
    add("cost_of_goods_sold", `${k}.cogs`, `Cost of goods sold, ${year} (${form})`, num(d.cost_of_goods_sold.amount), "USD", d.cost_of_goods_sold.page);
    add("gross_profit", `${k}.gross_profit`, `Gross profit, ${year} (${form})`, num(d.gross_profit.amount), "USD", d.gross_profit.page);
    add("total_expenses", `${k}.total_expenses`, `Total expenses, ${year} (${form})`, num(d.total_expenses.amount), "USD", d.total_expenses.page);
    add("net_income", `${k}.net_income`, `Net income, ${year} (${form})`, num(d.net_income.amount), "USD", d.net_income.page);
  } else if (docType === "business_tax_return") {
    const d = data as ExtractionData<"business_tax_return">;
    const year = yearOf(d.tax_year.value) ?? "unknown";
    const form = `Form ${d.form === "1120S" ? "1120-S" : d.form}`;
    const k = `history.y${year}`;
    const net = d.gross_receipts.amount === null ? null : d.gross_receipts.amount - (d.returns_allowances.amount ?? 0);
    add("gross_receipts", `${k}.revenue`, `Revenue, ${year} (${form}, net of returns)`, num(net), "USD", d.gross_receipts.page);
    add("cost_of_goods_sold", `${k}.cogs`, `Cost of goods sold, ${year} (${form})`, num(d.cost_of_goods_sold.amount), "USD", d.cost_of_goods_sold.page);
    add("gross_profit", `${k}.gross_profit`, `Gross profit, ${year} (${form})`, num(d.gross_profit.amount), "USD", d.gross_profit.page);
    add("total_deductions", `${k}.total_expenses`, `Total deductions, ${year} (${form})`, num(d.total_deductions.amount), "USD", d.total_deductions.page);
    add("ordinary_business_income", `${k}.net_income`, `${d.form === "1120" ? "Taxable income" : "Ordinary business income"}, ${year} (${form})`, num(d.ordinary_business_income.amount), "USD", d.ordinary_business_income.page);
    add("officer_compensation", `${k}.owner_compensation`, `${d.form === "1065" ? "Guaranteed payments to partners" : "Officer compensation"}, ${year} (${form})`, num(d.officer_compensation.amount), "USD", d.officer_compensation.page);
    add("depreciation", `${k}.depreciation`, `Depreciation, ${year} (${form})`, num(d.depreciation.amount), "USD", d.depreciation.page);
    add("interest", `${k}.interest`, `Interest expense, ${year} (${form})`, num(d.interest.amount), "USD", d.interest.page);
    add("total_assets_end_of_year", `${k}.total_assets`, `Total assets, end of ${year} (${form} Schedule L)`, num(d.total_assets_end_of_year.amount), "USD", d.total_assets_end_of_year.page);
  } else if (docType === "balance_sheet") {
    const d = data as ExtractionData<"balance_sheet">;
    const asOf = d.as_of.value ?? "unknown date";
    const k = `history.balance_${slug(d.as_of.value, "unknown")}`;
    add("total_assets", `${k}.total_assets`, `Total assets (balance sheet, ${asOf})`, num(d.total_assets.amount), "USD", d.total_assets.page);
    add("total_liabilities", `${k}.total_liabilities`, `Total liabilities (balance sheet, ${asOf})`, num(d.total_liabilities.amount), "USD", d.total_liabilities.page);
    add("total_equity", `${k}.total_equity`, `Owner's equity (balance sheet, ${asOf})`, num(d.total_equity.amount), "USD", d.total_equity.page);
  } else if (docType === "bank_statement") {
    const d = data as ExtractionData<"bank_statement">;
    const acct = d.account_last4.value?.replace(/\D/g, "").slice(-4) || "acct";
    add("ending_balance", `funding.cash_on_hand_${acct}`, `Bank balance, account ending ${acct} (statement ending ${d.period_end.value ?? "?"})`, num(d.ending_balance.amount), "USD", d.ending_balance.page);
  } else if (docType === "lease") {
    const d = data as ExtractionData<"lease">;
    add("premises_address", "facility.address", "Facility address", d.premises_address.value, null, d.premises_address.page);
    add("square_feet", "facility.square_feet", "Facility size", num(d.square_feet.value), "sq ft", d.square_feet.page);
    add("monthly_rent", "lease.monthly_rent", "Monthly rent (first year)", num(d.monthly_rent.amount), "USD", d.monthly_rent.page);
    add("term_months", "lease.term_months", "Lease term", num(d.term_months.value), "months", d.term_months.page);
    add("start_date", "lease.start_date", "Lease start date", d.start_date.value, null, d.start_date.page);
    add("security_deposit", "lease.deposit", "Security deposit", num(d.security_deposit.amount), "USD", d.security_deposit.page);
    add("rent_escalation", "lease.escalation", "Rent increases", d.rent_escalation.value, null, d.rent_escalation.page);
    add("permitted_use", "lease.permitted_use", "Permitted use under the lease", d.permitted_use.value, null, d.permitted_use.page);
    add("tenant_improvement_allowance", "lease.ti_allowance", "Tenant improvement allowance", num(d.tenant_improvement_allowance.amount), "USD", d.tenant_improvement_allowance.page);
    add("renewal_option", "lease.renewal_option", "Renewal option", d.renewal_option.value, null, d.renewal_option.page);
    add("utilities_paid_by", "lease.utilities", "Utilities", d.utilities_paid_by.value, null, d.utilities_paid_by.page);
  } else if (docType === "quote") {
    const d = data as ExtractionData<"quote">;
    const total = d.total.amount ?? d.subtotal.amount;
    const page = d.total.amount !== null ? d.total.page : d.subtotal.page;
    const what = d.purpose.value ?? "quote";
    add("total", `funding.${slug(d.purpose.value, "quote")}_cost`, `${what[0].toUpperCase()}${what.slice(1)} (quote from ${d.vendor.value ?? "vendor"})`, num(total), "USD", page, { chooseKey: true });
    add("vendor", `funding.${slug(d.purpose.value, "quote")}_vendor`, `Vendor for ${what}`, d.vendor.value, null, d.vendor.page);
  }
  return out;
}

export function suggestPerson(docType: DocType, data: ExtractionData): PersonSuggestion | null {
  if (docType !== "resume") return null;
  const d = data as ExtractionData<"resume">;
  if (!d.person_name.value) return null;
  const roles = d.positions.slice(0, 4).map((p) => `${p.title}, ${p.organization}${p.start || p.end ? ` (${p.start ?? "?"}–${p.end ?? "present"})` : ""}`);
  const edu = d.education.map((e) => `${e.credential}, ${e.institution}${e.year ? ` (${e.year})` : ""}`);
  const certs = d.certifications.map((c) => c.name);
  const background = [roles.length ? `Experience: ${roles.join("; ")}.` : "", edu.length ? `Education: ${edu.join("; ")}.` : "", certs.length ? `Certifications: ${certs.join(", ")}.` : ""]
    .filter(Boolean)
    .join(" ");
  return background ? { name: d.person_name.value, background, page: d.person_name.page } : null;
}

/**
 * Whether a document value says the same thing as what the plan already has, so the review
 * screen only flags real disagreements. Numbers compare numerically ("1,650" = "1650"); text
 * ignores case, punctuation and spacing, and counts as the same when one simply adds detail to
 * the other ("218 W. Fourth St, Bethlehem, PA" vs the same with the ZIP code).
 */
export function sameValue(a: string, b: string): boolean {
  const n = (s: string) => s.replace(/[$,\s]/g, "");
  if (/^-?\d+(\.\d+)?$/.test(n(a)) && /^-?\d+(\.\d+)?$/.test(n(b))) return Number(n(a)) === Number(n(b));
  const t = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  const x = t(a), y = t(b);
  if (!x || !y) return x === y;
  return x === y || x.startsWith(y) || y.startsWith(x);
}
