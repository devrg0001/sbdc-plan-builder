/**
 * Financial statements as document tables. Every figure comes from the engine's outputs
 * (src/lib/finance/engine.ts); nothing here does its own projections, only sums and formatting.
 */
import type { Assumptions, Outputs, Series } from "@/lib/finance/types";
import { USE_CATEGORY_LABEL } from "@/lib/finance/types";
import type { FieldInfo, Resolved } from "@/lib/finance/spec";
import type { Block, RowStyle, TableBlock } from "./doc";

type Row = TableBlock["rows"][number];

/** Statement style: whole dollars, negatives in parentheses. */
export function money(n: number | null | undefined, opts: { sign?: boolean } = {}) {
  if (n === null || n === undefined || !Number.isFinite(n)) return "—";
  const r = Math.round(n);
  if (r === 0) return opts.sign === false ? "0" : "$0";
  const s = Math.abs(r).toLocaleString("en-US");
  const body = opts.sign === false ? s : `$${s}`;
  return r < 0 ? `(${body})` : body;
}
const plain = (n: number) => money(n, { sign: false });
const pctOf = (n: number | null, d = 1) => (n === null || !Number.isFinite(n) ? "—" : `${n.toFixed(d)}%`);
const sum = (s: Series, from: number, to: number) => s.slice(from, to).reduce((a, b) => a + b, 0);
const yearSum = (s: Series, y: number) => sum(s, y * 12, y * 12 + 12);

function row(label: string, values: string[], style: RowStyle = "normal"): Row {
  return { cells: [label, ...values], style };
}
function section(label: string, width: number): Row {
  return { cells: [label, ...Array(width).fill("")], style: "section" };
}

// ───────────── Sources & uses ─────────────

export function sourcesUsesTable(o: Outputs): TableBlock {
  const su = o.sourcesUses;
  const total = su.totalUses || 1;
  const rows: Row[] = [section("Uses of funds", 2)];
  for (const u of su.uses) rows.push(row(u.label, [money(u.amount), pctOf((u.amount / total) * 100)]));
  rows.push(row("Total uses", [money(su.totalUses), su.totalUses ? "100.0%" : "—"], "total"));
  rows.push(section("Sources of funds", 2));
  const st = su.totalSources || 1;
  for (const s of su.sources) rows.push(row(s.label, [money(s.amount), pctOf((s.amount / st) * 100)]));
  rows.push(row("Total sources", [money(su.totalSources), su.totalSources ? "100.0%" : "—"], "total"));
  return {
    t: "table",
    caption: "Sources and uses of funds",
    columns: [{ label: "Item", weight: 3 }, { label: "Amount", align: "right" }, { label: "% of total", align: "right" }],
    rows,
    note: Math.abs(su.difference) >= 1 ? `Sources and uses differ by ${money(su.difference)}.` : undefined,
  };
}

export function categoryTable(o: Outputs): TableBlock | null {
  const byCat = new Map<string, number>();
  for (const u of o.sourcesUses.uses) byCat.set(u.category, (byCat.get(u.category) ?? 0) + u.amount);
  if (byCat.size < 2) return null;
  return {
    t: "table",
    caption: "Uses of funds by category",
    columns: [{ label: "Category", weight: 3 }, { label: "Amount", align: "right" }],
    rows: [...byCat].map(([c, v]) => row(USE_CATEGORY_LABEL[c as keyof typeof USE_CATEGORY_LABEL] ?? c, [money(v)])).concat([row("Total", [money(o.sourcesUses.totalUses)], "total")]),
  };
}

export function loanTermsTable(a: Assumptions, o: Outputs): TableBlock | null {
  if (!o.loans.length) return null;
  return {
    t: "table",
    caption: "Loan terms",
    columns: [{ label: "Loan", weight: 2.5 }, { label: "Amount", align: "right" }, { label: "Rate", align: "right" }, { label: "Term", align: "right" }, { label: "Monthly payment", align: "right" }],
    rows: o.loans.map((l) => {
      const src = a.loans.find((x) => x.id === l.id)!;
      return row(l.label, [money(src.amount), pctOf(src.ratePct, 2), `${src.termMonths} months`, money(l.payment)]);
    }),
  };
}

// ───────────── Assumptions ─────────────

const BASIS: Record<FieldInfo["state"], string> = {
  confirmed: "Confirmed by owner",
  document: "From uploaded document",
  proposed: "Suggested default",
  missing: "Needed",
  optional: "Not used",
};

export function formatField(f: FieldInfo): string {
  if (f.value === null) return "—";
  const v = f.value;
  switch (f.unit) {
    case "USD":
      return money(v);
    case "USD/hr":
      return `$${v.toFixed(2)}/hour`;
    case "%":
      return `${v}%`;
    case null:
      return v.toLocaleString("en-US");
    default:
      return `${v.toLocaleString("en-US")} ${f.unit}`;
  }
}

export function assumptionsTable(r: Resolved): TableBlock {
  const rows: Row[] = [];
  let group = "";
  for (const f of r.fields) {
    if (f.state === "optional" && f.value === null) continue;
    if (f.group !== group) {
      group = f.group;
      rows.push(section(group, 2));
    }
    const label = f.label.charAt(0).toUpperCase() + f.label.slice(1);
    rows.push({ cells: [label, f.state === "missing" ? [{ text: "[CONFIRM: value needed]", placeholder: true }] : formatField(f), BASIS[f.state]] });
  }
  return { t: "table", caption: "Assumptions behind the projections", columns: [{ label: "Assumption", weight: 3.4 }, { label: "Value", align: "right", weight: 1.3 }, { label: "Basis", weight: 1.6 }], rows };
}

// ───────────── Income statement and cash flow ─────────────

function lineLabels(a: Assumptions) {
  return {
    stream: new Map(a.streams.map((s) => [s.id, s.label])),
    staff: new Map(a.staff.map((s) => [s.id, s.label])),
    expense: new Map(a.expenses.map((e) => [e.id, e.label])),
  };
}

/** Rows shared by the annual and monthly statements; `pick` turns a monthly series into the column values. */
function incomeRows(a: Assumptions, o: Outputs, pick: (s: Series) => number[], fmt: (n: number) => string, width: number): Row[] {
  const m = o.monthly;
  const L = lineLabels(a);
  const r = (label: string, s: Series, style: RowStyle = "normal") => row(label, pick(s).map(fmt), style);
  const rows: Row[] = [section("Revenue", width)];
  const streams = Object.keys(m.revenueByStream);
  if (streams.length > 1) for (const id of streams) rows.push(r(L.stream.get(id) ?? id, m.revenueByStream[id]));
  rows.push(r("Total revenue", m.revenue, "subtotal"));
  rows.push(r("Cost of goods sold", m.cogs));
  rows.push(r("Gross profit", m.grossProfit, "subtotal"));
  rows.push(section("Operating expenses", width));
  for (const id of Object.keys(m.payrollByLine)) rows.push(r(`Wages: ${L.staff.get(id) ?? id}`, m.payrollByLine[id]));
  rows.push(r("Payroll taxes", m.payrollTax));
  for (const id of Object.keys(m.expenseByLine)) rows.push(r(L.expense.get(id) ?? id, m.expenseByLine[id]));
  rows.push(r("Depreciation", m.depreciation));
  const opex = m.payroll.map((v, i) => v + m.payrollTax[i] + m.expenses[i] + m.depreciation[i]);
  rows.push(r("Total operating expenses", opex, "subtotal"));
  rows.push(r("Operating income", m.grossProfit.map((v, i) => v - opex[i]), "subtotal"));
  rows.push(r("Interest expense", m.interest));
  rows.push(r("Income before taxes", m.preTax, "subtotal"));
  if (a.taxRatePct > 0) rows.push(r("Income tax", m.incomeTax));
  rows.push(r("Net income", m.netIncome, "total"));
  return rows;
}

function cashRows(o: Outputs, pick: (s: Series) => number[], fmt: (n: number) => string, last: (s: Series) => number[]): Row[] {
  const m = o.monthly;
  const neg = (s: Series) => s.map((v) => -v);
  return [
    row("Net income", pick(m.netIncome).map(fmt)),
    row("Add back depreciation", pick(m.depreciation).map(fmt)),
    row("Loan principal repaid", pick(neg(m.principal)).map(fmt)),
    row("Owner draws", pick(neg(m.ownerDraws)).map(fmt)),
    row("Net cash flow", pick(m.netCashFlow).map(fmt), "subtotal"),
    row("Ending cash", last(m.endingCash).map(fmt), "total"),
  ];
}

const years = (o: Outputs) => o.annual.map((y) => `Year ${y.year}`);

export function annualIncomeTable(a: Assumptions, o: Outputs): TableBlock {
  const pick = (s: Series) => o.annual.map((_, y) => yearSum(s, y));
  const rows = incomeRows(a, o, pick, money, o.annual.length);
  const gm = o.annual.map((y) => (y.revenue ? pctOf((y.grossProfit / y.revenue) * 100) : "—"));
  rows.splice(rows.findIndex((r) => r.cells[0] === "Gross profit") + 1, 0, row("Gross margin", gm));
  return { t: "table", caption: `Projected income statement, years 1–${o.annual.length}`, columns: [{ label: "", weight: 2.6 }, ...years(o).map((l) => ({ label: l, align: "right" as const }))], rows };
}

export function annualCashTable(o: Outputs): TableBlock {
  const pick = (s: Series) => o.annual.map((_, y) => yearSum(s, y));
  const rows = [row("Beginning cash", o.annual.map((_, y) => money(o.monthly.beginningCash[y * 12]))), ...cashRows(o, pick, money, (s) => o.annual.map((_, y) => s[y * 12 + 11]))];
  return { t: "table", caption: `Projected cash flow, years 1–${o.annual.length}`, columns: [{ label: "", weight: 2.6 }, ...years(o).map((l) => ({ label: l, align: "right" as const }))], rows };
}

const MONTHS = Array.from({ length: 12 }, (_, i) => `M${i + 1}`);

export function monthlyIncomeTable(a: Assumptions, o: Outputs): TableBlock {
  const pick = (s: Series) => [...s.slice(0, 12), sum(s, 0, 12)];
  return {
    t: "table",
    caption: "Year 1 projected income statement by month (US dollars)",
    compact: true,
    columns: [{ label: "", weight: 2.3 }, ...MONTHS.map((l) => ({ label: l, align: "right" as const })), { label: "Year 1", align: "right", weight: 1.15 }],
    rows: incomeRows(a, o, pick, plain, 13),
  };
}

export function monthlyCashTable(o: Outputs): TableBlock {
  const pick = (s: Series) => [...s.slice(0, 12), sum(s, 0, 12)];
  const rows = [row("Beginning cash", [...o.monthly.beginningCash.slice(0, 12), o.monthly.beginningCash[0]].map(plain)), ...cashRows(o, pick, plain, (s) => [...s.slice(0, 12), s[11]])];
  return {
    t: "table",
    caption: "Year 1 projected cash flow by month (US dollars)",
    compact: true,
    columns: [{ label: "", weight: 2.3 }, ...MONTHS.map((l) => ({ label: l, align: "right" as const })), { label: "Year 1", align: "right", weight: 1.15 }],
    rows,
    note: "M1 is the first month of operation after the loan closes.",
  };
}

// ───────────── Balance sheet, break-even, debt service ─────────────

export function openingBalanceTable(o: Outputs): TableBlock {
  const b = o.opening;
  return {
    t: "table",
    caption: "Opening day balance sheet",
    columns: [{ label: "", weight: 3 }, { label: "Amount", align: "right" }],
    rows: [
      section("Assets", 1),
      row("Cash", [money(b.cash)]),
      row("Inventory", [money(b.inventory)]),
      row("Deposits", [money(b.deposits)]),
      row("Equipment, build-out and fixtures", [money(b.fixedAssets)]),
      row("Total assets", [money(b.totalAssets)], "total"),
      section("Liabilities and equity", 1),
      row("Loans payable", [money(b.loans)]),
      row("Owner equity contributed", [money(b.ownerEquity)]),
      row("Less pre-opening expenses", [money(-b.preopeningExpensed)]),
      row("Total equity", [money(b.totalEquity)], "subtotal"),
      row("Total liabilities and equity", [money(b.totalLiabilitiesEquity)], "total"),
    ],
  };
}

export function breakEvenBlocks(o: Outputs): Block[] {
  const be = o.breakEven;
  const t: TableBlock = {
    t: "table",
    caption: "Break-even analysis (year 1 averages)",
    columns: [{ label: "", weight: 3 }, { label: "Amount", align: "right" }],
    rows: [
      row("Gross margin", [pctOf(be.grossMarginPct)]),
      row("Fixed costs per month (payroll, taxes, operating expenses, depreciation, interest)", [money(be.fixedCostsMonthly)]),
      row("Break-even sales per month", [money(be.revenueMonthly)], "subtotal"),
      row("Break-even sales per day open", [money(be.revenuePerDay)]),
      row("Cash fixed costs per month (adds principal and owner draws)", [money(be.cashFixedMonthly)]),
      row("Cash break-even sales per month", [money(be.cashRevenueMonthly)], "subtotal"),
    ],
  };
  const y1 = o.annual[0];
  const avg = y1 ? y1.revenue / 12 : 0;
  const lines: Block[] = [t];
  if (be.revenueMonthly !== null && y1)
    lines.push({
      t: "para",
      style: "note",
      runs: [{ text: `Projected year 1 sales average ${money(avg)} a month, ${avg >= be.revenueMonthly ? "above" : "below"} the break-even point of ${money(be.revenueMonthly)}.` }],
    });
  return lines;
}

export function debtServiceTable(o: Outputs): TableBlock | null {
  if (!o.loans.length) return null;
  const a = o.annual;
  const cashAvail = a.map((y) => y.netIncome + y.depreciation + y.interest - y.ownerDraws);
  return {
    t: "table",
    caption: "Debt service coverage",
    columns: [{ label: "", weight: 2.6 }, ...years(o).map((l) => ({ label: l, align: "right" as const }))],
    rows: [
      row("Net income", a.map((y) => money(y.netIncome))),
      row("Add back depreciation", a.map((y) => money(y.depreciation))),
      row("Add back interest", a.map((y) => money(y.interest))),
      row("Less owner draws", a.map((y) => money(-y.ownerDraws))),
      row("Cash available for debt service", cashAvail.map((n) => money(n)), "subtotal"),
      row("Debt service (principal and interest)", a.map((y) => money(y.debtService))),
      row("Debt service coverage ratio", o.dscr.map((d) => (d === null ? "n/a" : `${d.toFixed(2)}x`)), "total"),
      row("Loan balance at year end", a.map((_, y) => money(o.loans.reduce((s, l) => s + l.balance[y * 12 + 11], 0)))),
    ],
    note: "Lenders commonly look for coverage of at least 1.25x.",
  };
}

export function keyFigures(o: Outputs) {
  const y1 = o.annual[0];
  return [
    { label: "Total project", value: money(o.sourcesUses.totalUses) },
    { label: "Year 1 revenue", value: money(y1?.revenue) },
    { label: "Year 1 net income", value: money(y1?.netIncome) },
    { label: "Year 1 DSCR", value: o.dscr[0] === null || o.dscr[0] === undefined ? "n/a" : `${o.dscr[0].toFixed(2)}x` },
  ];
}
