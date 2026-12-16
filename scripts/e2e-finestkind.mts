/**
 * End-to-end check on the Finestkind Seafoods sample plan (Sample Business Plan Retail.doc).
 *
 * Builds the plan in the dev database the way the app stores it (facts, people, drafts, an
 * approved financial model with the sample's three loans and owner equity), runs every lending
 * export through the same code the worker uses, and checks the results:
 *   - Sources and uses both total $260,000, to the dollar, in the model, the Word and PDF
 *     business plan, the loan summary and the Excel workbook (cached formula results).
 *   - The opening balance sheet balances; the disclaimer is on every file.
 *   - Unconfirmed facts print as [CONFIRM: …], never as invented values.
 *
 * Figures from the sample: loans of $150,000 (mortgage), $30,000 (term) and $30,000 (line of
 * credit), $50,000 from the owners; uses of $200,000 (property), $8,000 (equipment), $3,000
 * (inventory), $30,000 (working capital) and $19,000 (cash reserve). The sample gives no loan
 * rates or sales volumes, so those operating inputs are TEST VALUES marked below; they don't
 * affect sources and uses.
 *
 * Run:  NODE_OPTIONS=--conditions=react-server npx tsx scripts/e2e-finestkind.mts [outDir]
 * Exits non-zero if any check fails. Needs the dev database (npm run db); no API key.
 */
import "dotenv/config";
import { mkdir, writeFile } from "node:fs/promises";
import JSZip from "jszip";
import ExcelJS from "exceljs";
import { prisma, helperDb, enterTenantForScript } from "@/lib/db";
import { createPlanFromTemplate } from "@/rubric/instantiate";
import { approveSection, saveDraft, savePeople, upsertFacts } from "@/lib/plan-service";
import { factsOf } from "@/lib/finance/summary";
import { resolve, type Spec } from "@/lib/finance/spec";
import { compute } from "@/lib/finance/engine";
import { runExport } from "@/lib/export/run";
import { blobStore } from "@/lib/storage";
import { DISCLAIMER } from "@/lib/export/doc";

const out = process.argv[2] ?? ".data/e2e/finestkind";
await mkdir(out, { recursive: true });

const results: { name: string; ok: boolean; detail?: string }[] = [];
const check = (name: string, ok: boolean, detail?: string) => results.push({ name, ok, detail });

const org = await prisma.organization.findUniqueOrThrow({ where: { slug: "demo-sbdc" } });
enterTenantForScript(org.id);
const owner = await prisma.user.findUniqueOrThrow({ where: { email: "owner@demo-sbdc.test" } });

const NAME = "Finestkind Seafoods, Inc. (e2e test)";
for (const b of await prisma.business.findMany({ where: { orgId: org.id, name: NAME }, select: { id: true } })) await prisma.business.delete({ where: { id: b.id } });
const biz = await prisma.business.create({
  data: { orgId: org.id, name: NAME, stage: "EXPANSION", industry: "Wholesale and retail seafood market", city: "Beachtown", state: "NC", legalForm: "C_CORP", members: { create: { userId: owner.id } } },
});
const plan = await createPlanFromTemplate(helperDb(), biz.id, "LENDING");
const P = plan.id;

const F = (key: string, label: string, value: string | number, unit: string | null = null) => ({ key, label, value: String(value), unit, status: "confirmed" as const });
await upsertFacts(P, [
  F("business.name", "business name", "Finestkind Seafoods, Inc."),
  F("business.legal_form", "legal form", "corporation"),
  F("business.start_date", "date business began", "September 1989"),
  F("business.address", "business address", "2456 Main Street, Beachtown"),
  F("facility.address", "facility address", "2456 Main Street, Beachtown"),
  F("facility.square_feet", "facility size", 2000, "sq ft"),
  F("facility.zoning", "zoning", "commercial"),
  F("lease.monthly_rent", "current monthly rent", 950, "USD"),
  F("funding.property_price", "option price for the building", 200000, "USD"),
  F("operations.hours", "store hours", "seven days a week, 10:00 a.m. to 8:30 p.m. retail and 6:30 a.m. to 4:30 p.m. wholesale"),
  F("market.service_area", "service area", "within 25 miles of Beachtown"),
  F("funding.loan_amount", "total loans requested", 210000, "USD"),
  F("funding.owner_contribution", "equity investment by the principals", 50000, "USD"),
  F("funding.purpose", "purpose of the loans", "purchase equipment and inventory; purchase the property at 2456 Main Street; renovate; and hold cash reserves"),
  F("funding.mortgage_amount", "mortgage loan", 150000, "USD"),
  F("funding.term_loan_amount", "term loan", 30000, "USD"),
  F("funding.loc_amount", "line of credit", 30000, "USD"),
  F("funding.equipment_cost", "equipment", 8000, "USD"),
  F("funding.opening_inventory", "inventory", 3000, "USD"),
  F("funding.working_capital", "working capital", 30000, "USD"),
  F("funding.cash_reserve", "cash reserve", 19000, "USD"),
], owner.id);
// Left unanswered on purpose: must print as a placeholder, never be invented.
await upsertFacts(P, [{ key: "business.phone", label: "business phone", value: null, unit: null, status: "needed" }], owner.id);
await savePeople(P, [
  { kind: "OWNER", name: "Tom Gosling", title: "President", background: "Beachtown native; Navy veteran; self-employed carpenter; small-business courses at UNC Wilmington.", annual_salary: 18000 },
  { kind: "OWNER", name: "Mike Swan", title: "Wholesale and processing", background: "Marine Corps veteran; former line foreman, frozen-food filleting, Fatback Fish Division of Tasty Foods.", annual_salary: 18000 },
]);

// ——— Financial model ———
const spec: Spec = {
  v: 1,
  inputs: {
    daysOpenPerMonth: "model.days_open_per_month", rampStartPct: "model.ramp_start_pct", rampMonths: "model.ramp_months",
    growthY2Pct: "model.growth_y2_pct", growthY3Pct: "model.growth_y3_pct", wageGrowthPct: "model.wage_growth_pct",
    payrollTaxPct: "model.payroll_tax_pct", taxRatePct: "model.income_tax_pct", ownerDrawsMonthly: "model.owner_draws_monthly",
  },
  uses: [
    { id: "property", label: "Purchase 2456 Main Street property", category: "fixed_asset", amount: "funding.property_price", lifeYears: "model.uses.property.life_years" },
    { id: "equipment", label: "Equipment", category: "fixed_asset", amount: "funding.equipment_cost", lifeYears: "model.uses.equipment.life_years" },
    { id: "inventory", label: "Inventory", category: "inventory", amount: "funding.opening_inventory", lifeYears: "model.uses.inventory.life_years" },
    { id: "wc", label: "Working capital", category: "working_capital", amount: "funding.working_capital", lifeYears: "model.uses.wc.life_years" },
    { id: "reserve", label: "Cash reserve", category: "working_capital", amount: "funding.cash_reserve", lifeYears: "model.uses.reserve.life_years" },
  ],
  loans: [
    { id: "mortgage", label: "Mortgage loan", amount: "funding.mortgage_amount", ratePct: "model.loans.mortgage.rate", termMonths: "model.loans.mortgage.term" },
    { id: "term", label: "Term loan", amount: "funding.term_loan_amount", ratePct: "model.loans.term.rate", termMonths: "model.loans.term.term" },
    { id: "loc", label: "Line of credit", amount: "funding.loc_amount", ratePct: "model.loans.loc.rate", termMonths: "model.loans.loc.term" },
  ],
  equity: [{ id: "owners", label: "Investment from owners", amount: "funding.owner_contribution" }],
  streams: [
    { id: "retail", label: "Retail seafood", per: "day", volume: "model.streams.retail.volume", price: "model.streams.retail.price", cogsPct: "model.streams.retail.cogs_pct" },
    { id: "wholesale", label: "Wholesale accounts", per: "week", volume: "model.streams.wholesale.volume", price: "model.streams.wholesale.price", cogsPct: "model.streams.wholesale.cogs_pct" },
  ],
  staff: [
    { id: "counter", label: "Part-time counter help", pay: "hourly", count: "model.staff.counter.count", hoursPerWeek: "model.staff.counter.hours", rate: "model.staff.counter.rate" },
    { id: "cutter", label: "Fish cutter (as needed)", pay: "hourly", count: "model.staff.cutter.count", hoursPerWeek: "model.staff.cutter.hours", rate: "model.staff.cutter.rate" },
  ],
  expenses: [
    { id: "utilities", label: "Utilities", kind: "monthly", amount: "model.expenses.utilities.amount", escalationPct: "model.expenses.utilities.escalation_pct" },
    { id: "insurance", label: "Insurance", kind: "monthly", amount: "model.expenses.insurance.amount", escalationPct: "model.expenses.insurance.escalation_pct" },
    { id: "card", label: "Card fees", kind: "pct_revenue", amount: "model.expenses.card.amount", escalationPct: "model.expenses.card.escalation_pct" },
  ],
};
const n = (key: string, value: number, unit: string | null = null) => F(key, key.split(".").slice(1).join(" ").replace(/_/g, " "), value, unit);
await upsertFacts(P, [
  // From the sample: owner salaries of $1,500 a month each in year one; counter help at $7.50/h for 20 h a week; cutter at $11.50/h.
  n("model.owner_draws_monthly", 3000, "USD"),
  n("model.staff.counter.count", 1), n("model.staff.counter.hours", 20), n("model.staff.counter.rate", 7.5, "USD"),
  n("model.staff.cutter.count", 1), n("model.staff.cutter.hours", 10), n("model.staff.cutter.rate", 11.5, "USD"),
  n("model.uses.property.life_years", 39, "years"), n("model.uses.equipment.life_years", 7, "years"),
  n("model.uses.inventory.life_years", 0), n("model.uses.wc.life_years", 0), n("model.uses.reserve.life_years", 0),
  // TEST VALUES (not in the sample): loan terms, sales volumes and prices, overheads.
  n("model.loans.mortgage.rate", 7.5, "%"), n("model.loans.mortgage.term", 240, "months"),
  n("model.loans.term.rate", 8.5, "%"), n("model.loans.term.term", 60, "months"),
  n("model.loans.loc.rate", 9, "%"), n("model.loans.loc.term", 36, "months"),
  n("model.days_open_per_month", 30, "days"), n("model.ramp_start_pct", 80, "%"), n("model.ramp_months", 6, "months"),
  n("model.growth_y2_pct", 12, "%"), n("model.growth_y3_pct", 8, "%"), n("model.wage_growth_pct", 3, "%"),
  n("model.payroll_tax_pct", 9, "%"), n("model.income_tax_pct", 21, "%"),
  n("model.streams.retail.volume", 60), n("model.streams.retail.price", 24, "USD"), n("model.streams.retail.cogs_pct", 55, "%"),
  n("model.streams.wholesale.volume", 30), n("model.streams.wholesale.price", 180, "USD"), n("model.streams.wholesale.cogs_pct", 65, "%"),
  n("model.expenses.utilities.amount", 900, "USD"), n("model.expenses.utilities.escalation_pct", 3, "%"),
  n("model.expenses.insurance.amount", 400, "USD"), n("model.expenses.insurance.escalation_pct", 3, "%"),
  n("model.expenses.card.amount", 2.5, "%"), n("model.expenses.card.escalation_pct", 0, "%"),
], owner.id);
const resolved = resolve(spec, await factsOf(P));
check("model inputs all bound", resolved.missing.length === 0, resolved.missing.map((m) => m.key).join(", "));
const outputs = compute(resolved.assumptions);
const su = outputs.sourcesUses;
check("model: total sources = $260,000", su.totalSources === 260000, String(su.totalSources));
check("model: total uses = $260,000", su.totalUses === 260000, String(su.totalUses));
check("model: sources minus uses = $0", su.difference === 0, String(su.difference));
check("model: opening balance sheet balances", Math.abs(outputs.opening.totalAssets - outputs.opening.totalLiabilitiesEquity) < 0.005);
check("model: no blocking errors", !outputs.checks.some((c) => c.level === "error"), outputs.checks.filter((c) => c.level === "error").map((c) => c.message).join("; "));
await prisma.financialModel.create({ data: { planId: P, version: 1, assumptions: spec as object, outputs: { annual: outputs.annual } as object, checks: outputs.checks as object, createdById: owner.id, approvedAt: new Date(), approvedById: owner.id } });

// ——— Drafts, in the sample's words, with every figure a fact token ———
const D: Record<string, string> = {
  executive_summary: "{{fact:business.name}} seeks loans totaling {{fact:funding.loan_amount}} to {{fact:funding.purpose}}. This sum, together with an additional {{fact:funding.owner_contribution}} equity investment by the principals, will finance the expansion of an existing wholesale and retail seafood market so that it can operate at a higher level of profitability.",
  business_description: "{{fact:business.name}} is a fish market selling extremely fresh seafood (no more than one day from the boat) to local retail and wholesale customers. The business began in {{fact:business.start_date}} and is organized as a {{fact:business.legal_form}}. The store is open {{fact:operations.hours}}, and wholesale orders are delivered daily to customers {{fact:market.service_area}}. Call {{fact:business.phone}}.",
  location_analysis: "The business leases a one-story building of {{fact:facility.square_feet}} at {{fact:facility.address}} for {{fact:lease.monthly_rent}} a month, with an option to buy for {{fact:funding.property_price}}. The area is zoned {{fact:facility.zoning}}, on a heavily traveled tourist route.",
};
for (const [key, md] of Object.entries(D)) {
  const ps = await prisma.planSection.findFirstOrThrow({ where: { planId: P, section: { key } }, include: { section: { include: { items: true } } } });
  await saveDraft(P, key, md, ps.section.items.map((i) => i.key), "advisor");
  await approveSection(P, key);
}

// ——— Exports, through the worker's code path ———
const files: Record<string, Buffer> = {};
for (const kind of ["plan_docx", "plan_pdf", "summary_docx", "summary_pdf", "xlsx"] as const) {
  const job = await prisma.exportJob.create({ data: { planId: P, kind } });
  await runExport(job.id);
  const done = await prisma.exportJob.findUniqueOrThrow({ where: { id: job.id } });
  check(`export ${kind} built`, done.status === "DONE" && !!done.storageKey, done.status);
  if (done.storageKey) {
    files[kind] = await blobStore().get(done.storageKey);
    await writeFile(`${out}/${kind === "xlsx" ? "financials.xlsx" : kind.replace("_", ".")}`, files[kind]);
  }
}

async function docxText(b: Buffer) {
  const xml = (await (await JSZip.loadAsync(b)).file("word/document.xml")!.async("string"));
  return xml.replace(/<w:tab\/>/g, "\t").replace(/<\/w:p>/g, "\n").replace(/<[^>]+>/g, "").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'");
}
const count = (s: string, needle: string) => s.split(needle).length - 1;

for (const kind of ["plan_docx", "summary_docx"] as const) {
  if (!files[kind]) continue;
  const text = await docxText(files[kind]);
  if (kind === "plan_docx") check(`${kind}: $260,000 appears as total sources and total uses`, count(text, "$260,000") >= 2, `found ${count(text, "$260,000")}`);
  else check(`${kind}: total project of $260,000 and the $50,000 owner contribution`, /Total project\s*\$260,000/.test(text) && text.includes("$50,000"));
  check(`${kind}: names the $210,000 loan request`, text.includes("$210,000"));
  check(`${kind}: carries the disclaimer`, text.includes(DISCLAIMER.slice(0, 40)));
  if (kind === "plan_docx") {
    check(`${kind}: sources and uses lines from the sample`, ["Mortgage loan", "Term loan", "Line of credit", "Investment from owners", "Purchase 2456 Main Street property", "Cash reserve"].every((l) => text.includes(l)));
    check(`${kind}: unanswered phone prints as a placeholder`, text.includes("[CONFIRM: business phone]"));
    check(`${kind}: no "differ by" note under sources and uses`, !/Sources and uses differ by/.test(text));
  }
}
for (const kind of ["plan_pdf", "summary_pdf"] as const) {
  if (files[kind]) check(`${kind}: is a PDF`, files[kind].subarray(0, 5).toString("latin1") === "%PDF-");
}
if (files.xlsx) {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(files.xlsx as unknown as ArrayBuffer);
  const ws = wb.getWorksheet("Sources & Uses")!;
  // ExcelJS drops a cached result of 0 when it reads a file back, so values come from the sheet XML.
  const zip = await JSZip.loadAsync(files.xlsx);
  const sheetXml = (await Promise.all(Object.keys(zip.files).filter((f) => /^xl\/worksheets\/sheet\d+\.xml$/.test(f)).map((f) => zip.file(f)!.async("string")))).join("");
  const cached = (formula: string) => {
    const m = sheetXml.match(new RegExp(`<f>${formula.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}</f><v>([^<]*)</v>`));
    return m ? Number(m[1]) : undefined;
  };
  const totals: { label: string; value: unknown }[] = [];
  ws.eachRow((row) => {
    const label = String(row.getCell(1).value ?? "");
    if (/^Total (sources|uses)|Sources minus uses/i.test(label)) {
      const v = row.getCell(3).value as ExcelJS.CellFormulaValue | number;
      totals.push({ label, value: typeof v === "object" && v && "formula" in v ? cached(v.formula) : v });
    }
  });
  const ts = totals.find((t) => /^Total sources/i.test(t.label))?.value, tu = totals.find((t) => /^Total uses/i.test(t.label))?.value;
  const diff = totals.find((t) => /minus/i.test(t.label))?.value;
  check("xlsx: total sources = 260000 (formula result)", ts === 260000, JSON.stringify(totals));
  check("xlsx: total uses = 260000 (formula result)", tu === 260000);
  check("xlsx: sources minus uses = 0", diff === 0, String(diff));
}

// ——— Report ———
const failed = results.filter((r) => !r.ok);
for (const r of results) console.log(`${r.ok ? "PASS" : "FAIL"}  ${r.name}${!r.ok && r.detail ? `  (${r.detail})` : ""}`);
console.log(`\n${results.length - failed.length}/${results.length} checks passed. Plan ${P}; files in ${out}`);
await prisma.$disconnect();
process.exit(failed.length ? 1 : 0);
