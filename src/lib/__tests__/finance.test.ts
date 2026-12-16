import { describe, expect, it } from "vitest";
import ExcelJS from "exceljs";
import { compute, growthFactor, payment, rampFactor } from "@/lib/finance/engine";
import { Evaluator, type CellSource, type Value } from "@/lib/finance/formula";
import { daysOpenFromHours, draftSpec, resolve, type FactLite } from "@/lib/finance/spec";
import { buildWorkbook, workbookBuffer } from "@/lib/finance/xlsx";
import type { Assumptions, Outputs } from "@/lib/finance/types";

const base = (): Assumptions => ({
  daysOpenPerMonth: 30,
  rampStartPct: 100,
  rampMonths: 1,
  growthY2Pct: 10,
  growthY3Pct: 5,
  wageGrowthPct: 0,
  payrollTaxPct: 10,
  taxRatePct: 0,
  ownerDrawsMonthly: 2000,
  uses: [
    { id: "oven", label: "Oven", category: "fixed_asset", amount: 12000, lifeYears: 5 },
    { id: "inv", label: "Inventory", category: "inventory", amount: 3000, lifeYears: 0 },
    { id: "dep", label: "Deposit", category: "deposit", amount: 2000, lifeYears: 0 },
    { id: "lic", label: "Licenses", category: "preopening", amount: 1000, lifeYears: 0 },
    { id: "wc", label: "Working capital", category: "working_capital", amount: 12000, lifeYears: 0 },
  ],
  loans: [{ id: "loan", label: "Bank loan", amount: 20000, ratePct: 0, termMonths: 20 }],
  equity: [{ id: "own", label: "Owner cash", amount: 10000 }],
  streams: [{ id: "sales", label: "Sales", per: "day", volume: 100, price: 5, cogsPct: 30 }],
  staff: [{ id: "ft", label: "Staff", pay: "hourly", count: 1, hoursPerWeek: 30, rate: 20 }],
  expenses: [
    { id: "rent", label: "Rent", kind: "monthly", amount: 1000, escalationPct: 0 },
    { id: "fees", label: "Card fees", kind: "pct_revenue", amount: 3, escalationPct: 0 },
  ],
});

describe("engine", () => {
  it("balances the Finestkind sample's sources and uses at $260,000", () => {
    // Sample Business Plan Retail.doc: three loans plus $50,000 from the owners, five uses.
    const o = compute({
      ...base(),
      uses: [
        { id: "property", label: "Purchase 2456 Main Street property", category: "fixed_asset", amount: 200000, lifeYears: 39 },
        { id: "equipment", label: "Equipment", category: "fixed_asset", amount: 8000, lifeYears: 7 },
        { id: "inventory", label: "Inventory", category: "inventory", amount: 3000, lifeYears: 0 },
        { id: "wc", label: "Working capital", category: "working_capital", amount: 30000, lifeYears: 0 },
        { id: "reserve", label: "Cash reserve", category: "working_capital", amount: 19000, lifeYears: 0 },
      ],
      loans: [
        { id: "mortgage", label: "Mortgage loan", amount: 150000, ratePct: 7.5, termMonths: 240 },
        { id: "term", label: "Term loan", amount: 30000, ratePct: 8.5, termMonths: 60 },
        { id: "loc", label: "Line of credit", amount: 30000, ratePct: 9, termMonths: 36 },
      ],
      equity: [{ id: "owners", label: "Investment from owners", amount: 50000 }],
    });
    expect(o.sourcesUses.totalSources).toBe(260000);
    expect(o.sourcesUses.totalUses).toBe(260000);
    expect(o.sourcesUses.difference).toBe(0);
    expect(o.opening.cash).toBe(49000); // working capital + cash reserve
    expect(o.opening.fixedAssets).toBe(208000);
    expect(o.opening.totalAssets).toBe(260000);
    expect(o.opening.totalAssets).toBe(o.opening.totalLiabilitiesEquity);
  });

  it("computes a hand-checkable month", () => {
    const o = compute(base());
    expect(o.sourcesUses.totalSources).toBe(30000);
    expect(o.sourcesUses.totalUses).toBe(30000);
    expect(o.opening.cash).toBe(12000); // 30,000 − 12,000 − 3,000 − 2,000 − 1,000
    expect(o.opening.totalAssets).toBe(o.opening.totalLiabilitiesEquity);
    expect(o.opening.totalEquity).toBe(9000);
    expect(o.monthly.revenue[0]).toBe(15000); // 100 × 30 × $5
    expect(o.monthly.cogs[0]).toBe(4500);
    expect(o.monthly.payroll[0]).toBeCloseTo(2600, 6); // 30 h × $20 × 52/12
    expect(o.monthly.payrollTax[0]).toBeCloseTo(260, 6);
    expect(o.monthly.expenses[0]).toBeCloseTo(1450, 6); // rent + 3% of sales
    expect(o.monthly.depreciation[0]).toBe(200); // 12,000 / 60
    expect(o.monthly.interest[0]).toBe(0);
    expect(o.monthly.principal[0]).toBe(1000); // 0% loan, 20 months
    expect(o.monthly.netIncome[0]).toBeCloseTo(15000 - 4500 - 2600 - 260 - 1450 - 200, 6);
    expect(o.monthly.endingCash[0]).toBeCloseTo(12000 + o.monthly.netIncome[0] + 200 - 1000 - 2000, 6);
    expect(o.monthly.revenue[12]).toBeCloseTo(16500, 6); // year 2: +10%
    expect(o.monthly.revenue[24]).toBeCloseTo(17325, 6); // year 3: +5% more
    expect(o.monthly.principal[20]).toBe(0); // loan repaid after 20 months
    expect(o.annual[0].debtService).toBe(12000);
    expect(o.checks.map((c) => c.id)).toEqual(["no_ramp"]); // the only note: sales start at full volume
  });

  it("matches the standard loan payment", () => {
    expect(payment(185000, 10.5, 120)).toBeCloseTo(2496.31, 1);
    expect(payment(1000, 0, 10)).toBe(100);
    expect(payment(0, 8, 60)).toBe(0);
  });

  it("forecasts five years when asked, compounding growth each year", () => {
    const a = { ...base(), years: 5 as const, growthY4Pct: 20, growthY5Pct: -10 };
    const o = compute(a);
    expect(o.monthly.revenue).toHaveLength(60);
    expect(o.annual.map((r) => r.year)).toEqual([1, 2, 3, 4, 5]);
    expect(o.dscr).toHaveLength(5);
    expect(growthFactor(5, 10, 5, 20, -10)).toBeCloseTo(1.1 * 1.05 * 1.2 * 0.9, 12);
    const y1 = o.annual[0].revenue;
    expect(o.annual[3].revenue / y1).toBeCloseTo(1.1 * 1.05 * 1.2, 9);
    expect(o.annual[4].revenue / y1).toBeCloseTo(1.1 * 1.05 * 1.2 * 0.9, 9);
    // The first three years are identical to the three-year model.
    const three = compute(base());
    expect(o.annual.slice(0, 3).map((r) => r.netIncome)).toEqual(three.annual.map((r) => r.netIncome));
  });

  it("ramps volume linearly", () => {
    expect(rampFactor(1, 50, 5)).toBe(0.5);
    expect(rampFactor(3, 50, 5)).toBe(0.75);
    expect(rampFactor(5, 50, 5)).toBe(1);
    expect(rampFactor(9, 50, 5)).toBe(1);
    expect(rampFactor(1, 40, 1)).toBe(1);
  });

  it("computes break-even with percent-of-sales costs as variable", () => {
    const o = compute(base());
    // Gross margin 70%, variable 3% → contribution 67%. Fixed: 2,600 + 260 + 1,000 + 200 + 0.
    expect(o.breakEven.grossMarginPct).toBeCloseTo(70, 9);
    expect(o.breakEven.fixedCostsMonthly).toBeCloseTo(4060, 6);
    expect(o.breakEven.revenueMonthly).toBeCloseTo(4060 / 0.67, 6);
    expect(o.breakEven.revenuePerDay).toBeCloseTo(4060 / 0.67 / 30, 6);
  });

  it("raises the checks a loan officer would", () => {
    const a = base();
    a.uses.push({ id: "extra", label: "Truck", category: "fixed_asset", amount: 5000, lifeYears: 5 });
    expect(compute(a).checks.map((c) => c.id)).toContain("funding_gap");
    const b = base();
    b.equity[0].amount = 15000;
    expect(compute(b).checks.find((c) => c.id === "unassigned")?.level).toBe("warn");
    const c = base();
    c.streams[0].volume = 10;
    const ids = compute(c).checks.map((x) => x.id);
    expect(ids).toContain("negative_cash");
    expect(ids).toContain("dscr_y1");
    const d = base();
    d.rampStartPct = 50;
    d.rampMonths = 6;
    expect(compute(d).checks.map((x) => x.id)).not.toContain("no_ramp");
  });
});

describe("spec", () => {
  const fact = (key: string, value: unknown, unit: string | null = null, extra: Partial<FactLite> = {}): FactLite => ({ key, label: key.split(".").pop()!.replace(/_/g, " "), value, unit, status: "CONFIRMED", source: "OWNER", ...extra });
  const harbor = () =>
    new Map(
      [
        fact("operations.hours", "Mon–Fri 6:30am–6pm, Sat–Sun 7:30am–5pm"),
        fact("business.legal_form", "Limited liability company (LLC)"),
        fact("management.owner_draw_monthly", "3000", "USD", { label: "owner draw, year 1 (each owner)" }),
        fact("facility.buildout_cost", "62000", "USD", { source: "DOCUMENT" }),
        fact("funding.roaster_cost", "38000", "USD", { label: "Diedrich IR-12 roaster" }),
        fact("funding.opening_inventory", "9000", "USD"),
        fact("funding.working_capital", null, "USD", { status: "NEEDED" }),
        fact("funding.loan_amount", "185000", "USD"),
        fact("funding.loan_rate", "10.5", "%"),
        fact("funding.loan_term_months", "120", "months"),
        fact("funding.loan_type", "SBA 7(a)"),
        fact("funding.owner_contribution", "45000", "USD"),
        fact("lease.deposit", "6700", "USD", { source: "DOCUMENT" }),
        fact("lease.monthly_rent", "3350", "USD", { source: "DOCUMENT" }),
        fact("lease.term_months", "60", "months"),
        fact("lease.escalation", "Base Rent increases by three percent (3%) on each anniversary"),
        fact("market.wholesale_interest", "Two cafés"),
        fact("operations.ft_count", "2"),
        fact("operations.ft_hours", "40", "hours/week"),
        fact("operations.ft_wage", "16", "USD/hr"),
      ].map((f) => [f.key, f]),
    );

  it("reads days open from the hours", () => {
    expect(daysOpenFromHours("Mon–Fri 6:30am–6pm, Sat–Sun 7:30am–5pm")).toBeCloseTo(365 / 12, 9);
    expect(daysOpenFromHours("Mon-Fri 9-5")).toBeCloseTo((365 / 12) * (5 / 7), 9);
    expect(daysOpenFromHours("Open daily 7–3")).toBeCloseTo(365 / 12, 9);
    expect(daysOpenFromHours("by appointment")).toBeNull();
  });

  it("binds existing facts and never invents revenue", () => {
    const { spec, seeds } = draftSpec(harbor(), { owners: 2 });
    const seed = (k: string) => seeds.find((s) => s.key === k);
    expect(spec.loans[0]).toMatchObject({ label: "SBA 7(a) loan", amount: "funding.loan_amount", ratePct: "funding.loan_rate" });
    expect(spec.uses.map((u) => [u.amount, u.category])).toEqual(
      expect.arrayContaining([["facility.buildout_cost", "fixed_asset"], ["funding.roaster_cost", "fixed_asset"], ["funding.opening_inventory", "inventory"], ["lease.deposit", "deposit"], ["funding.working_capital", "working_capital"]]),
    );
    expect(spec.uses.find((u) => u.amount === "funding.loan_amount")).toBeUndefined();
    expect(seed("model.uses.facility_buildout_cost.life_years")?.value).toBe("5"); // lease term
    expect(seed("model.owner_draws_monthly")?.value).toBe("6000");
    expect(seed("model.days_open_per_month")?.source).toBe("DERIVED");
    expect(seed("model.payroll_tax_pct")).toMatchObject({ value: "10", source: "SYSTEM" });
    expect(seed("model.income_tax_pct")?.value).toBe("0");
    expect(seed("model.expenses.rent.escalation_pct")?.value).toBe("3");
    expect(spec.streams.map((s) => s.id)).toEqual(["sales", "wholesale"]);
    // Every revenue number is left for the owner.
    for (const s of seeds.filter((x) => x.key.startsWith("model.streams."))) expect(s.value).toBeNull();
    expect(seed("model.ramp_start_pct")?.value).toBeNull();
    expect(spec.staff).toEqual([{ id: "ft", label: "Full-time staff", pay: "hourly", count: "operations.ft_count", hoursPerWeek: "operations.ft_hours", rate: "operations.ft_wage" }]);
  });

  it("resolves facts into assumptions and lists what is missing or proposed", () => {
    const facts = harbor();
    const { spec, seeds } = draftSpec(facts, { owners: 2 });
    for (const s of seeds) facts.set(s.key, { key: s.key, label: s.label, value: s.value, unit: s.unit, status: s.value === null ? "NEEDED" : "PROPOSED", source: s.source, prompt: s.note });
    const r = resolve(spec, facts);
    expect(r.assumptions.loans[0]).toMatchObject({ amount: 185000, ratePct: 10.5, termMonths: 120 });
    expect(r.assumptions.uses.find((u) => u.id === "facility_buildout_cost")).toMatchObject({ amount: 62000, lifeYears: 5 });
    expect(r.missing.map((m) => m.key)).toEqual(expect.arrayContaining(["model.streams.sales.volume", "model.ramp_start_pct", "funding.working_capital"]));
    expect(r.proposed.map((m) => m.key)).toEqual(expect.arrayContaining(["model.payroll_tax_pct", "model.owner_draws_monthly"]));
    expect(r.fields.find((f) => f.key === "lease.monthly_rent")?.state).toBe("document");
    expect(r.fields.find((f) => f.key === "model.wage_growth_pct")?.state).toBe("optional");
  });
});

describe("formula evaluator", () => {
  const sheet = (cells: Record<string, Value | { formula: string }>, names: Record<string, string> = {}): CellSource => ({
    get: (s, a) => (s === "S" ? (cells[a] ?? null) : null),
    name: (n) => (names[n] ? { sheet: "S", addr: names[n] } : null),
  });
  it("follows Excel semantics for the subset we write", () => {
    const ev = new Evaluator(
      sheet(
        {
          A1: 2, A2: 3, A3: "day", B1: { formula: "2+3*4^2" }, B2: { formula: "-A1^2" }, B3: { formula: "SUM(A1:A2)*Rate" },
          B4: { formula: 'IF(A3="DAY",1,0)' }, B5: { formula: "PMT(0.1/12,12,-1000)" }, B6: { formula: 'SUMIF(C1:C3,"x",D1:D3)' },
          C1: "x", C2: "y", C3: "x", D1: 1, D2: 10, D3: 100, B7: { formula: "IF(AND(A1>1,OR(A2<0,A2=3)),MAX(A1,A2,1),MIN(A1,A2))" },
          B8: { formula: "S!A1+'S'!A2" },
        },
        { Rate: "A2" },
      ),
    );
    expect(ev.cell("S", "B1")).toBe(50);
    expect(ev.cell("S", "B2")).toBe(4); // Excel: unary minus binds tighter than ^
    expect(ev.cell("S", "B3")).toBe(15);
    expect(ev.cell("S", "B4")).toBe(1); // text comparison ignores case
    expect(ev.cell("S", "B5")).toBeCloseTo(87.9159, 4);
    expect(ev.cell("S", "B6")).toBe(101);
    expect(ev.cell("S", "B7")).toBe(3);
    expect(ev.cell("S", "B8")).toBe(5);
  });
  it("rejects what it doesn't support", () => {
    expect(() => new Evaluator(sheet({ A1: { formula: "VLOOKUP(1,B1:C2,2)" } })).cell("S", "A1")).toThrow(/Unsupported function/);
  });
});

describe("xlsx export", () => {
  const scenario = (years: 3 | 5 = 3) => {
    const facts = new Map<string, FactLite>();
    const add = (key: string, value: string, unit: string | null = null, label = key) => facts.set(key, { key, label, value, unit, status: "CONFIRMED", source: "OWNER" });
    add("operations.hours", "Mon–Fri 7–6, Sat–Sun 8–4");
    add("business.legal_form", "LLC");
    add("management.owner_draw_monthly", "2500", "USD", "owner draw (each owner)");
    add("facility.buildout_cost", "40000", "USD", "build-out");
    add("funding.espresso_cost", "18000", "USD", "espresso machine");
    add("funding.opening_inventory", "6000", "USD", "opening inventory");
    add("funding.working_capital", "21000", "USD", "working capital");
    add("funding.licenses_cost", "1500", "USD", "licenses");
    add("lease.deposit", "3500", "USD", "lease deposit");
    add("lease.monthly_rent", "2800", "USD");
    add("lease.term_months", "60", "months");
    add("lease.escalation", "3% a year");
    add("funding.loan_amount", "70000", "USD");
    add("funding.loan_rate", "9.75", "%");
    add("funding.loan_term_months", "84", "months");
    add("funding.owner_contribution", "20000", "USD");
    add("operations.ft_count", "2"); add("operations.ft_hours", "40"); add("operations.ft_wage", "17");
    add("operations.pt_count", "2"); add("operations.pt_hours", "18"); add("operations.pt_wage", "15");
    add("market.wholesale_interest", "yes");
    const { spec, seeds } = draftSpec(facts, { owners: 2, years });
    const owner: Record<string, string> = {
      "model.growth_y4_pct": "6", "model.growth_y5_pct": "3",
      "model.ramp_start_pct": "55", "model.ramp_months": "7", "model.growth_y2_pct": "8", "model.growth_y3_pct": "4", "model.wage_growth_pct": "3",
      "model.streams.sales.volume": "180", "model.streams.sales.price": "7.4", "model.streams.sales.cogs_pct": "31",
      "model.streams.wholesale.volume": "120", "model.streams.wholesale.price": "13", "model.streams.wholesale.cogs_pct": "45",
      "model.expenses.utilities.amount": "900", "model.expenses.insurance.amount": "250", "model.expenses.card_fees.amount": "2.9",
      "model.expenses.accounting_legal.amount": "300", "model.expenses.repairs.amount": "200", "model.expenses.supplies.amount": "650",
      "model.expenses.software_phone.amount": "180", "model.expenses.utilities.escalation_pct": "4",
    };
    for (const s of seeds) facts.set(s.key, { key: s.key, label: s.label, value: owner[s.key] ?? s.value, unit: s.unit, status: "CONFIRMED", source: "OWNER" });
    for (const [k, v] of Object.entries(owner)) if (!facts.has(k)) facts.set(k, { key: k, label: k, value: v, unit: null, status: "CONFIRMED", source: "OWNER" });
    const resolved = resolve(spec, facts);
    return { spec, resolved, out: compute(resolved.assumptions) };
  };

  function engineValue(o: Outputs, key: string): number | null {
    const p = key.replace(/^monthly\.loans\./, "loans.").split(".");
    const idx = (s: string) => Number(s) - 1;
    switch (p[0]) {
      case "monthly":
        if (p.length === 4) return (o.monthly[p[1] as "revenueByStream"] as Record<string, number[]>)[p[2]][idx(p[3])];
        return (o.monthly[p[1] as "revenue"] as number[])[idx(p[2])];
      case "loans": {
        const l = o.loans.find((x) => x.id === p[1])!;
        return p[2] === "payment" ? l.payment : (l[p[2] as "interest"] as number[])[idx(p[3])];
      }
      case "annual": return o.annual[idx(p[2])][p[1] as "revenue"];
      case "dscr": return o.dscr[idx(p[1])];
      default: return (o[p[0] as "opening"] as unknown as Record<string, number | null>)[p[1]];
    }
  }

  it("has no missing inputs in the test scenario", () => {
    const { resolved, out } = scenario();
    expect(resolved.missing).toEqual([]);
    expect(out.sourcesUses.difference).toBe(0);
  });

  it.each([3, 5] as const)("writes formulas that reproduce the engine, cell for cell, after a round trip through the file (%i years)", async (years) => {
    const { spec, resolved, out } = scenario(years);
    expect(resolved.missing).toEqual([]);
    expect(out.annual).toHaveLength(years);
    const { cells } = buildWorkbook(spec, resolved, out, { businessName: "Test Café", preparedOn: new Date("2026-12-16") });
    const buf = await workbookBuffer(spec, resolved, out, { businessName: "Test Café", preparedOn: new Date("2026-12-16") });
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buf as unknown as ArrayBuffer);
    const names = new Map<string, { sheet: string; addr: string }>();
    for (const n of wb.definedNames.model as { name: string; ranges: string[] }[]) {
      const m = n.ranges[0].match(/^'?(.+?)'?!\$?([A-Z]+)\$?(\d+)$/)!;
      names.set(n.name, { sheet: m[1], addr: `${m[2]}${m[3]}` });
    }
    let formulas = 0;
    const src: CellSource = {
      get: (s, a) => {
        const c = wb.getWorksheet(s)?.getCell(a);
        if (!c || c.value === null || c.value === undefined) return null;
        if (c.formula) { formulas++; return { formula: c.formula }; }
        return c.value as Value;
      },
      name: (n) => names.get(n) ?? null,
    };
    const ev = new Evaluator(src);
    const keys = Object.keys(cells);
    expect(keys.length).toBeGreaterThan(600);
    for (const key of keys) {
      const { ref, scale = 1 } = cells[key];
      const m = ref.match(/^'?(.+?)'?!([A-Z]+\d+)$/)!;
      const got = ev.cell(m[1], m[2]);
      const want = engineValue(out, key);
      if (want === null) { expect(got, key).toBe("n/a"); continue; }
      expect(typeof got, key).toBe("number");
      expect(Math.abs((got as number) - want * scale), `${key} at ${ref}`).toBeLessThan(1e-6 * Math.max(1, Math.abs(want)));
    }
    expect(formulas).toBeGreaterThan(600);
    // The statements a lender asks for are all there.
    expect(wb.worksheets.map((w) => w.name)).toEqual(["Summary", "Assumptions", "Sources & Uses", "Opening Balance Sheet", "Monthly", "Annual", "Break-even", "Notes"]);
  });

  it("marks missing inputs in the workbook", async () => {
    const { spec, resolved, out } = scenario();
    const field = resolved.fields.find((f) => f.key === "model.streams.sales.volume")!;
    field.state = "missing";
    resolved.missing.push(field);
    const { workbook } = buildWorkbook(spec, resolved, out, { businessName: "Test Café", preparedOn: new Date() });
    expect(String(workbook.getWorksheet("Summary")!.getCell("A4").value)).toMatch(/^INCOMPLETE: 1 input missing/);
  });
});
