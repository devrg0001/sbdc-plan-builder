import ExcelJS from "exceljs";
import { checksToShow } from "./engine";
import { Evaluator, colName, type CellSource, type Value } from "./formula";
import { USE_CATEGORY_LABEL, type Outputs } from "./types";
import type { FieldInfo, FieldState, Resolved, Spec } from "./spec";

/**
 * XLSX export. Every statement is a live formula over the Assumptions sheet, mirroring
 * engine.ts, so a loan officer (or the owner) can change an input in Excel and watch the plan
 * recalculate. Cached results are filled in by our formula evaluator so previews show numbers.
 * `cells` maps engine outputs to the cells that compute them; tests use it to prove parity.
 */

export interface WorkbookMeta {
  businessName: string;
  preparedOn: Date;
}

export interface CellRef {
  ref: string; // Sheet!A1
  scale?: number; // engine value × scale = cell value (percent → fraction, outflows negative)
}

const NAVY = "FF13233A", INK_SOFT = "FF3B4A60", MUTED = "FF6B7686", LINE = "FFE3E1DA", PAPER = "FFF7F6F2";
const INPUT_FILL = "FFFFF8E1", INPUT_FONT = "FF1F4E9A", MISSING_FILL = "FFFBE3E3", MISSING_FONT = "FFA12B2B";
const USD = '$#,##0;[Red]-$#,##0', USD2 = '$#,##0.00;[Red]-$#,##0.00', PCT = "0.0%", NUM = "#,##0.##", RATIO = '0.00"×"';

const STATE_LABEL: Record<FieldState, string> = { confirmed: "Confirmed", document: "From a document", proposed: "Proposed: confirm", missing: "MISSING", optional: "Not set (0)" };
const STATE_RANK: Record<FieldState, number> = { missing: 4, proposed: 3, optional: 1, document: 1, confirmed: 0 };
const BASIS = { monthly: "per month", pct_revenue: "% of sales" } as const;

type Registry = Map<string, Map<string, { formula: string } | Value>>;

export function buildWorkbook(spec: Spec, resolved: Resolved, out: Outputs, meta: WorkbookMeta) {
  const wb = new ExcelJS.Workbook();
  wb.creator = "SBDC Business Plan Builder";
  wb.created = meta.preparedOn;
  wb.calcProperties.fullCalcOnLoad = true;

  const reg: Registry = new Map();
  const names = new Map<string, { sheet: string; addr: string }>();
  const cells: Record<string, CellRef> = {};
  const field = new Map(resolved.fields.map((f) => [f.key, f]));
  const a = resolved.assumptions;

  const sheet = (name: string, widths: number[], opts: Partial<ExcelJS.AddWorksheetOptions> = {}) => {
    const ws = wb.addWorksheet(name, { properties: { defaultRowHeight: 16 }, pageSetup: { orientation: "landscape", fitToPage: true, fitToWidth: 1, fitToHeight: 0, margins: { left: 0.4, right: 0.4, top: 0.5, bottom: 0.5, header: 0.3, footer: 0.3 } }, ...opts });
    widths.forEach((w, i) => (ws.getColumn(i + 1).width = w));
    ws.headerFooter.oddFooter = `&L&8${esc(meta.businessName)} · planning aid, not legal, tax or financial advice&R&8&A · page &P of &N`;
    reg.set(name, new Map());
    return ws;
  };
  const esc = (s: string) => s.replace(/&/g, "&&");
  const put = (ws: ExcelJS.Worksheet, addr: string, v: Value | { formula: string } | null, fmt?: string) => {
    const c = ws.getCell(addr);
    if (v !== null) {
      reg.get(ws.name)!.set(addr, v);
      c.value = typeof v === "object" ? { formula: v.formula } : v;
    }
    if (fmt) c.numFmt = fmt;
    return c;
  };
  const f = (formula: string) => ({ formula });
  const title = (ws: ExcelJS.Worksheet, text: string, sub?: string) => {
    const t = put(ws, "A1", text);
    t.font = { bold: true, size: 15, color: { argb: NAVY } };
    if (sub) {
      const s = put(ws, "A2", sub);
      s.font = { size: 9, italic: true, color: { argb: MUTED } };
    }
    ws.getRow(1).height = 22;
  };
  const header = (ws: ExcelJS.Worksheet, row: number, labels: string[], fromCol = 1) => {
    labels.forEach((l, i) => {
      const c = put(ws, `${colName(fromCol + i)}${row}`, l);
      c.font = { bold: true, color: { argb: "FFFFFFFF" }, size: 10 };
      c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: NAVY } };
      c.alignment = { vertical: "middle", horizontal: i === 0 ? "left" : "right", wrapText: true };
    });
    ws.getRow(row).height = 20;
  };
  const section = (ws: ExcelJS.Worksheet, row: number, text: string) => {
    const c = put(ws, `A${row}`, text);
    c.font = { bold: true, size: 9, color: { argb: INK_SOFT } };
  };
  const total = (ws: ExcelJS.Worksheet, row: number, lastCol: number, strong = false) => {
    for (let col = 1; col <= lastCol; col++) {
      const c = ws.getCell(`${colName(col)}${row}`);
      c.font = { ...(c.font ?? {}), bold: true };
      c.border = { top: { style: "thin", color: { argb: NAVY } }, ...(strong ? { bottom: { style: "double", color: { argb: NAVY } } } : {}) };
      if (strong) c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: PAPER } };
    }
  };
  const inputStyle = (c: ExcelJS.Cell, state: FieldState) => {
    const missing = state === "missing";
    c.font = { color: { argb: missing ? MISSING_FONT : INPUT_FONT } };
    c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: missing ? MISSING_FILL : INPUT_FILL } };
    c.border = { bottom: { style: "hair", color: { argb: LINE } } };
  };
  const statusCell = (ws: ExcelJS.Worksheet, addr: string, states: FieldState[]) => {
    const worst = states.reduce<FieldState>((w, s) => (STATE_RANK[s] > STATE_RANK[w] ? s : w), "confirmed");
    const c = put(ws, addr, STATE_LABEL[worst]);
    c.font = { size: 9, bold: worst === "missing", color: { argb: worst === "missing" ? MISSING_FONT : worst === "proposed" ? "FFA86312" : MUTED } };
    c.alignment = { horizontal: "right" };
  };
  const st = (key: string): FieldState => field.get(key)?.state ?? "optional";
  /** Write an input value bound to a fact; % values are stored as fractions. */
  const input = (ws: ExcelJS.Worksheet, addr: string, key: string, value: number, pct = false, fmt?: string) => {
    const c = put(ws, addr, pct ? value / 100 : value, fmt ?? (pct ? PCT : NUM));
    inputStyle(c, st(key));
    return c;
  };

  // Horizon follows the computed model: 36 months (lending) or 60 (investor forecast).
  const HORIZON = out.monthly.revenue.length;
  const YEARS = HORIZON / 12;
  const YRS = Array.from({ length: YEARS }, (_, k) => k + 1);
  const YEAR_HEAD = YRS.map((y) => `Year ${y}`);

  // ——— Summary (filled after the other sheets exist) ———
  const sum = sheet("Summary", [40, ...YRS.map(() => 16), 4, 60]);

  // ——— Assumptions ———
  const as = sheet("Assumptions", [46, 30, 16, 16, 16, 16, 18, 70]);
  as.views = [{ state: "frozen", ySplit: 3 }];
  title(as, "Assumptions", "Blue cells are inputs: change one and every statement recalculates. Edits made here don't flow back into the app; change them there to keep the plan in step.");
  let r = 4;
  header(as, r, ["General", "Value", "Unit", "", "", "", "Status", "Source / note"]);
  const general: { name: string; key: string; label: string; value: number; pct?: boolean; fmt?: string; unit: string }[] = [
    { name: "DaysOpen", key: spec.inputs.daysOpenPerMonth, label: "Days open per month", value: a.daysOpenPerMonth, unit: "days" },
    { name: "RampStart", key: spec.inputs.rampStartPct, label: "Sales in month 1 (% of full volume)", value: a.rampStartPct, pct: true, unit: "%" },
    { name: "RampMonths", key: spec.inputs.rampMonths, label: "Month sales reach full volume", value: a.rampMonths, unit: "month" },
    { name: "GrowthY2", key: spec.inputs.growthY2Pct, label: "Sales growth, year 2", value: a.growthY2Pct, pct: true, unit: "%" },
    { name: "GrowthY3", key: spec.inputs.growthY3Pct, label: "Sales growth, year 3", value: a.growthY3Pct, pct: true, unit: "%" },
    ...(YEARS === 5 && spec.inputs.growthY4Pct && spec.inputs.growthY5Pct
      ? [
          { name: "GrowthY4", key: spec.inputs.growthY4Pct, label: "Sales growth, year 4", value: a.growthY4Pct ?? 0, pct: true, unit: "%" },
          { name: "GrowthY5", key: spec.inputs.growthY5Pct, label: "Sales growth, year 5", value: a.growthY5Pct ?? 0, pct: true, unit: "%" },
        ]
      : []),
    { name: "WageGrowth", key: spec.inputs.wageGrowthPct, label: "Yearly raises", value: a.wageGrowthPct, pct: true, unit: "%" },
    { name: "PayrollTax", key: spec.inputs.payrollTaxPct, label: "Employer payroll taxes (% of wages)", value: a.payrollTaxPct, pct: true, unit: "%" },
    { name: "TaxRate", key: spec.inputs.taxRatePct, label: "Business income tax rate", value: a.taxRatePct, pct: true, unit: "%" },
    { name: "OwnerDraws", key: spec.inputs.ownerDrawsMonthly, label: "Owner draws per month (all owners)", value: a.ownerDrawsMonthly, fmt: USD, unit: "USD" },
  ];
  for (const g of general) {
    r++;
    put(as, `A${r}`, g.label);
    input(as, `B${r}`, g.key, g.value, g.pct, g.fmt);
    put(as, `C${r}`, g.unit).font = { size: 9, color: { argb: MUTED } };
    statusCell(as, `G${r}`, [st(g.key)]);
    const note = field.get(g.key)?.note;
    if (note) { const c = put(as, `H${r}`, note); c.font = { size: 9, color: { argb: MUTED } }; c.alignment = { wrapText: true, vertical: "top" }; }
    wb.definedNames.add(`Assumptions!$B$${r}`, g.name);
    names.set(g.name, { sheet: "Assumptions", addr: `B${r}` });
  }

  // Startup costs
  r += 2;
  header(as, r, ["Startup costs (uses of funds)", "Category", "Amount", "Life (years)", "", "", "Status", "Source / note"]);
  const useRow: Record<string, number> = {};
  const usesFirst = r + 1;
  for (const u of spec.uses) {
    r++;
    useRow[u.id] = r;
    const au = a.uses.find((x) => x.id === u.id)!;
    put(as, `A${r}`, u.label);
    put(as, `B${r}`, USE_CATEGORY_LABEL[u.category]);
    input(as, `C${r}`, u.amount, au.amount, false, USD);
    if (u.category === "fixed_asset") input(as, `D${r}`, u.lifeYears, au.lifeYears);
    else put(as, `D${r}`, 0).font = { color: { argb: MUTED } };
    statusCell(as, `G${r}`, [st(u.amount), ...(u.category === "fixed_asset" ? [st(u.lifeYears)] : [])]);
    noteFor(as, `H${r}`, [u.amount, u.lifeYears]);
  }
  const usesLast = r;

  // Loans
  r += 2;
  header(as, r, ["Loans", "Amount", "Interest rate", "Term (months)", "Monthly payment", "", "Status"]);
  const loanRow: Record<string, number> = {};
  for (const l of spec.loans) {
    r++;
    loanRow[l.id] = r;
    const al = a.loans.find((x) => x.id === l.id)!;
    put(as, `A${r}`, l.label);
    input(as, `B${r}`, l.amount, al.amount, false, USD);
    input(as, `C${r}`, l.ratePct, al.ratePct, true, "0.00%");
    input(as, `D${r}`, l.termMonths, al.termMonths);
    put(as, `E${r}`, f(`IF(OR(B${r}<=0,D${r}<=0),0,PMT(C${r}/12,D${r},-B${r}))`), USD2);
    statusCell(as, `G${r}`, [st(l.amount), st(l.ratePct), st(l.termMonths)]);
    cells[`loans.${l.id}.payment`] = { ref: `Assumptions!E${r}` };
  }

  // Equity
  r += 2;
  header(as, r, ["Owner and other equity", "Amount", "", "", "", "", "Status"]);
  const equityRow: Record<string, number> = {};
  for (const e of spec.equity) {
    r++;
    equityRow[e.id] = r;
    put(as, `A${r}`, e.label);
    input(as, `B${r}`, e.amount, a.equity.find((x) => x.id === e.id)!.amount, false, USD);
    statusCell(as, `G${r}`, [st(e.amount)]);
  }

  // Revenue streams
  r += 2;
  header(as, r, ["Revenue streams", "Sales counted per", "Sales per period", "Average price", "Cost of goods", "Sales per month", "Status"]);
  const streamRow: Record<string, number> = {};
  for (const s of spec.streams) {
    r++;
    streamRow[s.id] = r;
    const x = a.streams.find((y) => y.id === s.id)!;
    put(as, `A${r}`, s.label);
    put(as, `B${r}`, s.per).alignment = { horizontal: "right" };
    input(as, `C${r}`, s.volume, x.volume);
    input(as, `D${r}`, s.price, x.price, false, USD2);
    input(as, `E${r}`, s.cogsPct, x.cogsPct, true);
    put(as, `F${r}`, f(`C${r}*IF(B${r}="day",DaysOpen,IF(B${r}="week",52/12,1))`), "#,##0.0");
    statusCell(as, `G${r}`, [st(s.volume), st(s.price), st(s.cogsPct)]);
  }

  // Staff
  r += 2;
  header(as, r, ["Payroll", "Paid", "People", "Hours / week each", "Wage or salary", "Monthly cost", "Status"]);
  const staffRow: Record<string, number> = {};
  for (const p of spec.staff) {
    r++;
    staffRow[p.id] = r;
    const x = a.staff.find((y) => y.id === p.id)!;
    put(as, `A${r}`, p.label);
    put(as, `B${r}`, p.pay).alignment = { horizontal: "right" };
    input(as, `C${r}`, p.count, x.count);
    if (p.pay === "hourly") input(as, `D${r}`, p.hoursPerWeek, x.hoursPerWeek);
    else put(as, `D${r}`, 0).font = { color: { argb: MUTED } };
    input(as, `E${r}`, p.rate, x.rate, false, USD2);
    put(as, `F${r}`, f(`IF(B${r}="hourly",C${r}*D${r}*E${r}*52/12,C${r}*E${r})`), USD);
    statusCell(as, `G${r}`, [st(p.count), ...(p.pay === "hourly" ? [st(p.hoursPerWeek)] : []), st(p.rate)]);
  }

  // Operating expenses
  r += 2;
  header(as, r, ["Operating expenses", "Basis", "Amount", "Yearly increase", "", "", "Status", "Source / note"]);
  const expRow: Record<string, number> = {};
  const expFirst = r + 1;
  for (const e of spec.expenses) {
    r++;
    expRow[e.id] = r;
    const x = a.expenses.find((y) => y.id === e.id)!;
    put(as, `A${r}`, e.label);
    put(as, `B${r}`, BASIS[e.kind]).alignment = { horizontal: "right" };
    if (e.kind === "pct_revenue") input(as, `C${r}`, e.amount, x.amount, true);
    else input(as, `C${r}`, e.amount, x.amount, false, USD);
    if (e.kind === "monthly") input(as, `D${r}`, e.escalationPct, x.escalationPct, true);
    else put(as, `D${r}`, 0, PCT).font = { color: { argb: MUTED } };
    statusCell(as, `G${r}`, [st(e.amount), ...(e.kind === "monthly" ? [st(e.escalationPct)] : [])]);
    noteFor(as, `H${r}`, [e.amount, e.escalationPct]);
  }
  const expLast = r;

  function noteFor(ws: ExcelJS.Worksheet, addr: string, keys: string[]) {
    const notes = keys.map((k) => field.get(k)?.note).filter(Boolean) as string[];
    if (notes.length) { const c = put(ws, addr, notes.join(" ")); c.font = { size: 9, color: { argb: MUTED } }; c.alignment = { wrapText: true, vertical: "top" }; }
  }
  const range = (col: string, first: number, last: number) => (last >= first ? `Assumptions!$${col}$${first}:$${col}$${last}` : null);
  const sumif = (cat: string) => {
    const crit = range("B", usesFirst, usesLast);
    return crit ? `SUMIF(${crit},"${USE_CATEGORY_LABEL[cat as keyof typeof USE_CATEGORY_LABEL]}",${range("C", usesFirst, usesLast)})` : "0";
  };

  // ——— Sources & Uses ———
  const su = sheet("Sources & Uses", [52, 30, 16]);
  title(su, "Sources and uses of funds", "Sources must equal uses to the dollar.");
  r = 4;
  header(su, r, ["Sources", "", "Amount"]);
  const srcFirst = r + 1;
  for (const l of spec.loans) { r++; put(su, `A${r}`, l.label); put(su, `C${r}`, f(`Assumptions!B${loanRow[l.id]}`), USD); }
  for (const e of spec.equity) { r++; put(su, `A${r}`, e.label); put(su, `C${r}`, f(`Assumptions!B${equityRow[e.id]}`), USD); }
  r++;
  const srcTotal = r;
  put(su, `A${r}`, "Total sources");
  put(su, `C${r}`, f(r > srcFirst ? `SUM(C${srcFirst}:C${r - 1})` : "0"), USD);
  total(su, r, 3, true);
  cells["sourcesUses.totalSources"] = { ref: `'Sources & Uses'!C${r}` };
  r += 2;
  header(su, r, ["Uses", "Category", "Amount"]);
  const useFirst = r + 1;
  for (const u of spec.uses) { r++; put(su, `A${r}`, u.label); put(su, `B${r}`, f(`Assumptions!B${useRow[u.id]}`)); put(su, `C${r}`, f(`Assumptions!C${useRow[u.id]}`), USD); }
  r++;
  const useTotal = r;
  put(su, `A${r}`, "Total uses");
  put(su, `C${r}`, f(r > useFirst ? `SUM(C${useFirst}:C${r - 1})` : "0"), USD);
  total(su, r, 3, true);
  cells["sourcesUses.totalUses"] = { ref: `'Sources & Uses'!C${r}` };
  r += 2;
  put(su, `A${r}`, "Sources minus uses (should be $0)");
  put(su, `C${r}`, f(`C${srcTotal}-C${useTotal}`), USD).font = { bold: true };
  cells["sourcesUses.difference"] = { ref: `'Sources & Uses'!C${r}` };

  // ——— Opening balance sheet ———
  const ob = sheet("Opening Balance Sheet", [52, 16]);
  title(ob, "Opening-day balance sheet", "The day the loan funds and startup costs are paid, before the first day of sales.");
  r = 4;
  header(ob, r, ["Assets", "Amount"]);
  const obRows: Record<string, number> = {};
  const line = (key: string, label: string, formula: string, strong = false, isTotal = false) => {
    r++;
    obRows[key] = r;
    put(ob, `A${r}`, label);
    put(ob, `B${r}`, f(formula), USD);
    if (isTotal) total(ob, r, 2, strong);
    cells[`opening.${key}`] = { ref: `'Opening Balance Sheet'!B${r}` };
  };
  line("cash", "Cash", `'Sources & Uses'!C${srcTotal}-${sumif("fixed_asset")}-${sumif("inventory")}-${sumif("deposit")}-${sumif("preopening")}`);
  line("inventory", "Inventory", sumif("inventory"));
  line("deposits", "Deposits", sumif("deposit"));
  line("fixedAssets", "Equipment, build-out and fixtures", sumif("fixed_asset"));
  line("totalAssets", "Total assets", `SUM(B${obRows.cash}:B${obRows.fixedAssets})`, true, true);
  r++;
  r++;
  header(ob, r, ["Liabilities and equity", ""]);
  const loanAmts = spec.loans.map((l) => `Assumptions!B${loanRow[l.id]}`);
  const eqAmts = spec.equity.map((e) => `Assumptions!B${equityRow[e.id]}`);
  line("loans", "Loans payable", loanAmts.length ? loanAmts.join("+") : "0");
  line("ownerEquity", "Owner contributions", eqAmts.length ? eqAmts.join("+") : "0");
  line("preopeningExpensed", "Less: pre-opening expenses", `-${sumif("preopening")}`);
  cells["opening.preopeningExpensed"].scale = -1;
  line("totalEquity", "Total equity", `B${obRows.ownerEquity}+B${obRows.preopeningExpensed}`, false, true);
  line("totalLiabilitiesEquity", "Total liabilities and equity", `B${obRows.loans}+B${obRows.totalEquity}`, true, true);
  r += 2;
  put(ob, `A${r}`, "Check: assets minus liabilities and equity (should be $0)").font = { size: 9, color: { argb: MUTED } };
  put(ob, `B${r}`, f(`B${obRows.totalAssets}-B${obRows.totalLiabilitiesEquity}`), USD);

  // ——— Monthly ———
  const mo = sheet("Monthly", [36, ...new Array(HORIZON).fill(12)]);
  mo.views = [{ state: "frozen", xSplit: 1, ySplit: 3 }];
  title(mo, "Monthly projection: income and cash flow", `Year 1 month by month (the 12 months after funding), then years 2–${YEARS}. Month 1 is the first month of sales.`);
  const MC = (m: number) => colName(m + 1); // month m → column (B = month 1)
  const LASTC = MC(HORIZON);
  header(mo, 3, ["Month", ...Array.from({ length: HORIZON }, (_, i) => `M${i + 1}`)]);
  r = 4;
  put(mo, `A${r}`, "Month number").font = { size: 9, color: { argb: MUTED } };
  for (let m = 1; m <= HORIZON; m++) put(mo, `${MC(m)}${r}`, m).font = { size: 9, color: { argb: MUTED } };
  const ROW_M = r;
  r++;
  put(mo, `A${r}`, "Year").font = { size: 9, color: { argb: MUTED } };
  for (let m = 1; m <= HORIZON; m++) put(mo, `${MC(m)}${r}`, Math.floor((m - 1) / 12) + 1).font = { size: 9, color: { argb: MUTED } };
  const ROW_Y = r;
  const mrow = (label: string, formula: (m: number, col: string) => string, opts: { key?: string; fmt?: string; total?: boolean; strong?: boolean; scale?: number; indent?: boolean; muted?: boolean } = {}) => {
    r++;
    const c = put(mo, `A${r}`, label);
    if (opts.indent) c.alignment = { indent: 1 };
    if (opts.muted) c.font = { size: 9, color: { argb: MUTED } };
    for (let m = 1; m <= HORIZON; m++) {
      const col = MC(m);
      put(mo, `${col}${r}`, f(formula(m, col)), opts.fmt ?? USD);
      if (opts.key) cells[`monthly.${opts.key}.${m}`] = { ref: `Monthly!${col}${r}`, scale: opts.scale };
    }
    if (opts.total) total(mo, r, HORIZON + 1, opts.strong);
    return r;
  };
  const blank = () => void r++;
  const sumRows = (rows: number[], col: string) => (rows.length ? `SUM(${col}${rows[0]}:${col}${rows[rows.length - 1]})` : "0");

  const R_RAMP = mrow("Sales ramp (% of full volume)", (_m, c) => `IF(RampMonths<=1,1,MIN(1,RampStart+(1-RampStart)*(${c}$${ROW_M}-1)/(RampMonths-1)))`, { key: "ramp", fmt: "0%", muted: true });
  const R_GROW = mrow("Growth factor", (_m, c) => growthFormula(`${c}$${ROW_Y}`, YEARS), { key: "growth", fmt: "0.00", muted: true });
  blank(); section(mo, ++r, "REVENUE");
  const revRows = spec.streams.map((s) => mrow(s.label, (_m, c) => `Assumptions!$F$${streamRow[s.id]}*Assumptions!$D$${streamRow[s.id]}*${c}$${R_RAMP}*${c}$${R_GROW}`, { key: `revenueByStream.${s.id}`, indent: true }));
  const R_REV = mrow("Total revenue", (_m, c) => sumRows(revRows, c), { key: "revenue", total: true });
  blank(); section(mo, ++r, "COST OF GOODS SOLD");
  const cogsRows = spec.streams.map((s, i) => mrow(s.label, (_m, c) => `${c}${revRows[i]}*Assumptions!$E$${streamRow[s.id]}`, { indent: true }));
  const R_COGS = mrow("Total cost of goods sold", (_m, c) => sumRows(cogsRows, c), { key: "cogs", total: true });
  const R_GP = mrow("Gross profit", (_m, c) => `${c}${R_REV}-${c}${R_COGS}`, { key: "grossProfit", total: true, strong: true });
  blank(); section(mo, ++r, "PAYROLL");
  const payRows = spec.staff.map((p) => mrow(p.label, (_m, c) => `Assumptions!$F$${staffRow[p.id]}*(1+WageGrowth)^(${c}$${ROW_Y}-1)`, { key: `payrollByLine.${p.id}`, indent: true }));
  const R_PAY = mrow("Total wages", (_m, c) => sumRows(payRows, c), { key: "payroll", total: true });
  const R_PTAX = mrow("Employer payroll taxes", (_m, c) => `${c}${R_PAY}*PayrollTax`, { key: "payrollTax" });
  blank(); section(mo, ++r, "OPERATING EXPENSES");
  const expRows = spec.expenses.map((e) => {
    const er = expRow[e.id];
    return mrow(e.label, (_m, c) => `IF(Assumptions!$B$${er}="% of sales",${c}$${R_REV}*Assumptions!$C$${er},Assumptions!$C$${er}*(1+Assumptions!$D$${er})^(${c}$${ROW_Y}-1))`, { key: `expenseByLine.${e.id}`, indent: true });
  });
  const R_EXP = mrow("Total operating expenses", (_m, c) => sumRows(expRows, c), { key: "expenses", total: true });
  blank(); section(mo, ++r, "DEPRECIATION (straight-line)");
  const fixed = spec.uses.filter((u) => u.category === "fixed_asset");
  const depRows = fixed.map((u) => {
    const ur = useRow[u.id];
    return mrow(u.label, (_m, c) => `IF(AND(Assumptions!$D$${ur}>0,${c}$${ROW_M}<=Assumptions!$D$${ur}*12),Assumptions!$C$${ur}/(Assumptions!$D$${ur}*12),0)`, { indent: true });
  });
  const R_DEP = mrow("Total depreciation", (_m, c) => sumRows(depRows, c), { key: "depreciation", total: true });
  blank(); section(mo, ++r, "LOANS");
  const intRows: number[] = [], prinRows: number[] = [];
  for (const l of spec.loans) {
    const lr = loanRow[l.id];
    // Rows are written in order interest, principal, balance; each month reads the prior balance.
    const rInt = r + 1, rPrin = r + 2, rBal = r + 3;
    const prev = (m: number) => (m === 1 ? `Assumptions!$B$${lr}` : `${MC(m - 1)}${rBal}`);
    mrow(`${l.label}: interest`, (m, c) => `IF(AND(${c}$${ROW_M}<=Assumptions!$D$${lr},${prev(m)}>0),${prev(m)}*Assumptions!$C$${lr}/12,0)`, { key: `loans.${l.id}.interest`, indent: true });
    mrow(`${l.label}: principal`, (m, c) => `IF(AND(${c}$${ROW_M}<=Assumptions!$D$${lr},${prev(m)}>0),Assumptions!$E$${lr}-${c}${rInt},0)`, { key: `loans.${l.id}.principal`, indent: true });
    mrow(`${l.label}: balance`, (m, c) => `${prev(m)}-${c}${rPrin}`, { key: `loans.${l.id}.balance`, indent: true, muted: true });
    intRows.push(rInt); prinRows.push(rPrin);
  }
  const R_INT = mrow("Total interest", (_m, c) => (intRows.length ? intRows.map((x) => `${c}${x}`).join("+") : "0"), { key: "interest", total: true });
  const R_PRIN = mrow("Total principal", (_m, c) => (prinRows.length ? prinRows.map((x) => `${c}${x}`).join("+") : "0"), { key: "principal" });
  blank(); section(mo, ++r, "INCOME");
  const R_PRE = mrow("Pre-tax income", (_m, c) => `${c}${R_GP}-${c}${R_PAY}-${c}${R_PTAX}-${c}${R_EXP}-${c}${R_DEP}-${c}${R_INT}`, { key: "preTax", total: true });
  const R_TAX = mrow("Income tax", (_m, c) => `MAX(0,${c}${R_PRE})*TaxRate`, { key: "incomeTax" });
  const R_NI = mrow("Net income", (_m, c) => `${c}${R_PRE}-${c}${R_TAX}`, { key: "netIncome", total: true, strong: true });
  blank(); section(mo, ++r, "CASH FLOW");
  const R_CNI = mrow("Net income", (_m, c) => `${c}${R_NI}`, { indent: true });
  mrow("Add back depreciation (not a cash cost)", (_m, c) => `${c}${R_DEP}`, { indent: true });
  const R_CPRIN = mrow("Loan principal repaid", (_m, c) => `-${c}${R_PRIN}`, { indent: true });
  const R_CDRAW = mrow("Owner draws", () => `-OwnerDraws`, { indent: true, key: "ownerDraws", scale: -1 });
  const R_NCF = mrow("Net cash flow", (_m, c) => `SUM(${c}${R_CNI}:${c}${R_CDRAW})`, { key: "netCashFlow", total: true });
  const rBegin = r + 1, rEnd = r + 2;
  mrow("Beginning cash", (m) => (m === 1 ? `'Opening Balance Sheet'!B${obRows.cash}` : `${MC(m - 1)}${rEnd}`), { key: "beginningCash" });
  mrow("Ending cash", (_m, c) => `${c}${rBegin}+${c}${R_NCF}`, { key: "endingCash", total: true, strong: true });
  void LASTC;

  // ——— Annual ———
  const an = sheet("Annual", [40, ...YRS.map(() => 16)]);
  title(an, `${YEARS === 5 ? "Five" : "Three"}-year summary`, "Each year sums the Monthly sheet.");
  header(an, 3, ["", ...YEAR_HEAD]);
  put(an, "A4", "Year").font = { size: 9, color: { argb: MUTED } };
  YRS.forEach((y) => (put(an, `${colName(y + 1)}4`, y).font = { size: 9, color: { argb: MUTED } }));
  r = 4;
  const yRange = `Monthly!$B$${ROW_Y}:$${MC(HORIZON)}$${ROW_Y}`;
  const arow = (label: string, formula: (col: string) => string, opts: { key?: string; fmt?: string; total?: boolean; strong?: boolean; scale?: number; indent?: boolean } = {}) => {
    r++;
    const c = put(an, `A${r}`, label);
    if (opts.indent) c.alignment = { indent: 1 };
    YRS.forEach((y) => {
      const col = colName(y + 1);
      put(an, `${col}${r}`, f(formula(col)), opts.fmt ?? USD);
      if (opts.key) cells[`annual.${opts.key}.${y}`] = { ref: `Annual!${col}${r}`, scale: opts.scale };
    });
    if (opts.total) total(an, r, YEARS + 1, opts.strong);
    return r;
  };
  const S = (mr: number) => (col: string) => `SUMIF(${yRange},${col}$4,Monthly!$B$${mr}:$${MC(HORIZON)}$${mr})`;
  const A_REV = arow("Revenue", S(R_REV), { key: "revenue" });
  arow("Cost of goods sold", S(R_COGS), { key: "cogs" });
  const A_GP = arow("Gross profit", S(R_GP), { key: "grossProfit", total: true });
  arow("Gross margin", (c) => `IF(${c}${A_REV}>0,${c}${A_GP}/${c}${A_REV},0)`, { fmt: PCT, indent: true });
  const A_PAY = arow("Wages", S(R_PAY), { key: "payroll" });
  const A_PTAX = arow("Employer payroll taxes", S(R_PTAX), { key: "payrollTax" });
  const A_EXP = arow("Operating expenses", S(R_EXP), { key: "expenses" });
  const A_DEP = arow("Depreciation", S(R_DEP), { key: "depreciation" });
  const A_INT = arow("Interest", S(R_INT), { key: "interest" });
  arow("Pre-tax income", S(R_PRE), { key: "preTax", total: true });
  arow("Income tax", S(R_TAX), { key: "incomeTax" });
  const A_NI = arow("Net income", S(R_NI), { key: "netIncome", total: true, strong: true });
  r++;
  section(an, ++r, "CASH FLOW");
  const A_PRIN = arow("Loan principal repaid", S(R_CPRIN), { key: "principal", scale: -1, indent: true });
  const A_DRAW = arow("Owner draws", S(R_CDRAW), { key: "ownerDraws", scale: -1, indent: true });
  arow("Net cash flow", S(R_NCF), { key: "netCashFlow", total: true });
  const A_END = arow("Ending cash", (c) => `Monthly!${MC(12 * (c.charCodeAt(0) - "A".charCodeAt(0)))}${rEnd}`, { key: "endingCash", total: true, strong: true });
  r++;
  section(an, ++r, "DEBT SERVICE");
  const A_DS = arow("Debt service (interest + principal)", (c) => `${c}${A_INT}-${c}${A_PRIN}`, { key: "debtService" });
  r++;
  put(an, `A${r}`, "Debt service coverage ratio (DSCR)").font = { bold: true };
  YRS.forEach((y) => {
    const col = colName(y + 1);
    put(an, `${col}${r}`, f(`IF(${col}${A_DS}>0,(${col}${A_NI}+${col}${A_DEP}+${col}${A_INT}+${col}${A_DRAW})/${col}${A_DS},"n/a")`), RATIO).font = { bold: true };
    cells[`dscr.${y}`] = { ref: `Annual!${col}${r}` };
  });
  const A_DSCR = r;
  r++;
  put(an, `A${r}`, "DSCR = (net income + depreciation + interest − owner draws) ÷ debt service. Many lenders look for at least 1.25×.").font = { size: 9, italic: true, color: { argb: MUTED } };

  // ——— Break-even ———
  const be = sheet("Break-even", [56, 18]);
  title(be, "Break-even analysis", "Year-1 averages. Percent-of-sales costs are variable; everything else is fixed.");
  header(be, 3, ["", "Year 1"]);
  r = 3;
  const brow = (key: string | null, label: string, formula: string, fmt = USD, scale?: number, bold = false) => {
    r++;
    put(be, `A${r}`, label).font = bold ? { bold: true } : {};
    put(be, `B${r}`, f(formula), fmt).font = bold ? { bold: true } : {};
    if (key) cells[`breakEven.${key}`] = { ref: `'Break-even'!B${r}`, scale };
    return r;
  };
  const expCrit = range("B", expFirst, expLast), expAmt = range("C", expFirst, expLast);
  const B_GM = brow("grossMarginPct", "Gross margin", `IF(Annual!B${A_REV}>0,Annual!B${A_GP}/Annual!B${A_REV},0)`, PCT, 0.01);
  const B_VAR = brow(null, "Percent-of-sales costs (card fees and similar)", expCrit ? `SUMIF(${expCrit},"% of sales",${expAmt})` : "0", PCT);
  const B_CON = brow(null, "Contribution margin", `B${B_GM}-B${B_VAR}`, PCT);
  const B_FOPEX = brow(null, "Fixed operating expenses, year 1", `Annual!B${A_EXP}-Annual!B${A_REV}*B${B_VAR}`);
  const B_FIX = brow("fixedCostsMonthly", "Fixed costs per month (wages, payroll taxes, fixed expenses, depreciation, interest)", `(Annual!B${A_PAY}+Annual!B${A_PTAX}+B${B_FOPEX}+Annual!B${A_DEP}+Annual!B${A_INT})/12`);
  const B_BE = brow("revenueMonthly", "Break-even sales per month", `IF(B${B_CON}>0,B${B_FIX}/B${B_CON},"n/a")`, USD, undefined, true);
  brow("revenuePerDay", "Break-even sales per day open", `IF(AND(B${B_CON}>0,DaysOpen>0),B${B_BE}/DaysOpen,"n/a")`, USD);
  r++;
  const B_CFIX = brow("cashFixedMonthly", "Cash needed per month (fixed costs − depreciation + principal + owner draws)", `B${B_FIX}-Annual!B${A_DEP}/12-Annual!B${A_PRIN}/12+OwnerDraws`);
  brow("cashRevenueMonthly", "Sales per month to cover all cash needs", `IF(B${B_CON}>0,B${B_CFIX}/B${B_CON},"n/a")`, USD, undefined, true);

  // ——— Summary ———
  title(sum, meta.businessName, `Financial projections · prepared ${meta.preparedOn.toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" })}`);
  r = 4;
  const missing = resolved.missing.length, proposed = resolved.proposed.length;
  const status = put(sum, `A${r}`, missing ? `INCOMPLETE: ${missing} input${missing > 1 ? "s" : ""} missing (red on the Assumptions sheet). Figures below treat them as $0.` : proposed ? `${proposed} default${proposed > 1 ? "s" : ""} still to be confirmed (marked "Proposed" on the Assumptions sheet).` : "All inputs confirmed by the owner or taken from documents.");
  status.font = { bold: true, color: { argb: missing ? MISSING_FONT : proposed ? "FFA86312" : "FF2F7A55" } };
  r += 2;
  header(sum, r, ["Funding request", "Amount"]);
  const kv = (label: string, formula: string, fmt = USD) => { r++; put(sum, `A${r}`, label); put(sum, `B${r}`, f(formula), fmt); };
  kv("Total project cost", `'Sources & Uses'!C${useTotal}`);
  kv("Loans requested", `'Opening Balance Sheet'!B${obRows.loans}`);
  kv("Owner contribution", `'Opening Balance Sheet'!B${obRows.ownerEquity}`);
  kv("Sources minus uses", `'Sources & Uses'!C${srcTotal}-'Sources & Uses'!C${useTotal}`);
  r += 2;
  header(sum, r, ["Projections", ...YEAR_HEAD]);
  const kv3 = (label: string, ar: number, fmt = USD) => { r++; put(sum, `A${r}`, label); YRS.forEach((y) => put(sum, `${colName(y + 1)}${r}`, f(`Annual!${colName(y + 1)}${ar}`), fmt)); };
  kv3("Revenue", A_REV);
  kv3("Gross profit", A_GP);
  kv3("Net income", A_NI);
  kv3("Ending cash", A_END);
  kv3("Debt service coverage (DSCR)", A_DSCR, RATIO);
  r += 2;
  header(sum, r, ["Break-even", "Per month"]);
  kv("Break-even sales", `'Break-even'!B${B_BE}`);
  r += 2;
  const checks = checksToShow(out.checks, resolved.missing.length);
  if (checks.length) {
    put(sum, `A${r}`, "Things to look at").font = { bold: true, color: { argb: NAVY } };
    for (const c of checks) {
      r++;
      const cell = put(sum, `A${r}`, `${c.level === "error" ? "Problem" : c.level === "warn" ? "Check" : "Note"}: ${c.message}`);
      cell.alignment = { wrapText: true, vertical: "top" };
      sum.mergeCells(`A${r}:${colName(YEARS + 3)}${r}`);
      sum.getRow(r).height = 30;
      cell.font = { size: 10, color: { argb: c.level === "error" ? MISSING_FONT : INK_SOFT } };
    }
    r += 2;
  }
  const disc = put(sum, `A${r}`, "This workbook is a planning aid. It is not legal, tax or financial advice. Review it with your SBDC counselor and, where needed, a licensed professional.");
  disc.font = { size: 9, italic: true, color: { argb: MUTED } };
  sum.mergeCells(`A${r}:${colName(YEARS + 3)}${r}`);
  disc.alignment = { wrapText: true };
  sum.getRow(r).height = 28;

  // ——— Notes ———
  const nt = sheet("Notes", [110]);
  title(nt, "How this model works");
  [
    "Month 1 is the first month of sales. The loan funds and startup costs are paid just before it (see the opening-day balance sheet).",
    `Sales volume ramps in a straight line from the month-1 percentage to 100% in the month you set, then grows by the yearly growth rates from the start of each year after the first (years 2–${YEARS}).`,
    "Revenue = sales per period × periods per month (days open, 52/12 weeks, or 1) × average price × ramp × growth.",
    "Cost of goods is a percentage of each revenue stream. Inventory is held at its opening level (purchases equal cost of goods sold).",
    "Wages: hourly staff cost people × hours per week × wage × 52/12 each month; raises apply from the start of each year.",
    "Operating expenses are a fixed monthly amount (with an optional yearly increase) or a percentage of sales.",
    "Equipment, build-out and fixtures are depreciated straight-line over their useful life. Pre-opening expenses are written off before opening.",
    "Loans are repaid in level monthly payments (Excel's PMT), starting in month 1.",
    "Owner draws are distributions to the owners: they reduce cash but are not an expense of a pass-through business.",
    "Income tax, if any, is taken monthly on positive pre-tax income. Pass-through businesses (LLCs, partnerships, S corporations) usually pay 0% at the business level.",
    "Every input is bound to a fact in the plan. Its status (confirmed, from a document, proposed default, missing) is shown on the Assumptions sheet.",
  ].forEach((t, i) => {
    const c = put(nt, `A${i + 3}`, `${i + 1}. ${t}`);
    c.alignment = { wrapText: true, vertical: "top" };
    nt.getRow(i + 3).height = 30;
  });

  // Fill cached results so viewers that don't recalculate still show numbers.
  const src: CellSource = {
    get: (s, addr) => reg.get(s)?.get(addr) ?? null,
    name: (n) => names.get(n) ?? null,
  };
  const ev = new Evaluator(src);
  for (const [s, m] of reg)
    for (const [addr, v] of m)
      if (typeof v === "object") {
        let result: Value | undefined;
        try { result = ev.cell(s, addr); } catch { result = undefined; }
        wb.getWorksheet(s)!.getCell(addr).value = { formula: v.formula, result } as ExcelJS.CellFormulaValue;
      }

  return { workbook: wb, cells, names };
}

export async function workbookBuffer(spec: Spec, resolved: Resolved, out: Outputs, meta: WorkbookMeta): Promise<Buffer> {
  const { workbook } = buildWorkbook(spec, resolved, out, meta);
  return Buffer.from(await workbook.xlsx.writeBuffer());
}

export type { FieldInfo };

/** Excel growth factor for a year cell: compounds GrowthY2 … GrowthY{years} from year 2. */
export function growthFormula(yearRef: string, years: number): string {
  if (years < 2) return "1";
  const factor = (y: number) => Array.from({ length: y - 1 }, (_, k) => `(1+GrowthY${k + 2})`).join("*");
  let expr = factor(years);
  for (let y = years - 1; y >= 2; y--) expr = `IF(${yearRef}=${y},${factor(y)},${expr})`;
  return `IF(${yearRef}=1,1,${expr})`;
}
