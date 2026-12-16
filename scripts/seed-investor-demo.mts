// Creates a fictional investor-track plan ("Fieldnote Labs", demo data) owned by the demo owner,
// with drafts, people, competitors, a five-year model and deal terms, so the profile and deck can
// be rendered and reviewed. Every figure is an owner-stated fact of this fictional company.
// Run: NODE_OPTIONS=--conditions=react-server npx tsx scripts/seed-investor-demo.mts
import "dotenv/config";
import sharp from "sharp";
import { prisma, helperDb, enterTenantForScript } from "@/lib/db";
import { createPlanFromTemplate } from "@/rubric/instantiate";
import { approveSection, saveDraft, savePeople, upsertFacts, syncInvestorTerms } from "@/lib/plan-service";
import { blobStore, newStorageKey } from "@/lib/storage";
import { factsOf } from "@/lib/finance/summary";
import { resolve, type Spec } from "@/lib/finance/spec";
import { compute } from "@/lib/finance/engine";

const org = await prisma.organization.findUniqueOrThrow({ where: { slug: "demo-sbdc" } });
enterTenantForScript(org.id);
const owner = await prisma.user.findUniqueOrThrow({ where: { email: "owner@demo-sbdc.test" } });

const old = await prisma.business.findFirst({ where: { orgId: org.id, name: "Fieldnote Labs" } });
if (old) await prisma.business.delete({ where: { id: old.id } });

// A simple mark as the logo: a leaf-green rounded square with a white "F".
const logoPng = await sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="480" height="160"><rect x="0" y="10" width="140" height="140" rx="28" fill="#2F6B4F"/><text x="70" y="112" text-anchor="middle" font-family="Georgia" font-weight="700" font-size="96" fill="#fff">F</text><text x="165" y="100" font-family="Georgia" font-weight="700" font-size="60" fill="#1B2430">Fieldnote</text></svg>`)).png().toBuffer();
const logoKey = newStorageKey();
await blobStore().put(logoKey, logoPng);

const biz = await prisma.business.create({
  data: {
    orgId: org.id, name: "Fieldnote Labs", stage: "STARTUP", industry: "Soil-moisture sensors and irrigation software for small vineyards",
    naicsCode: "334519", naicsTitle: "Other Measuring and Controlling Device Manufacturing", city: "Bethlehem", state: "PA", county: "Northampton",
    legalForm: "C_CORP", logoKey, logoMime: "image/png", accentColor: "2F6B4F", members: { create: { userId: owner.id } },
  },
});
const plan = await createPlanFromTemplate(helperDb(), biz.id, "INVESTOR");
const P = plan.id;

const F = (key: string, label: string, value: string | number, unit: string | null = null) => ({ key, label, value: String(value), unit, status: "confirmed" as const });
await upsertFacts(P, [
  F("business.name", "business name", "Fieldnote Labs"),
  F("business.legal_form", "legal form", "Delaware C corporation"),
  F("business.start_date", "date incorporated", "March 2025"),
  F("business.website", "website", "fieldnotelabs.example"),
  F("business.contact_person", "primary contact", "Priya Natarajan, CEO"),
  F("business.email", "contact email", "priya@fieldnotelabs.example"),
  F("business.phone", "contact phone", "610-555-0142"),
  F("business.city_state", "city and state", "Bethlehem, PA"),
  F("offering.stage", "stage of development", "Paid pilots"),
  F("traction.pilot_vineyards", "vineyards in paid pilots", 14, "vineyards"),
  F("traction.water_saved_pct", "water saved by pilot growers", 22, "%"),
  F("offering.kit_price", "sensor kit price", 1800, "USD"),
  F("offering.subscription_price", "monthly software subscription", 95, "USD"),
  F("market.serviceable_vineyards", "vineyards in our first three states (owner estimate)", 1150, "vineyards"),
  F("funding.request_amount", "amount being raised", 750000, "USD"),
  F("funding.instrument", "instrument", "Series Seed preferred stock"),
  F("funding.pre_money_valuation", "pre-money valuation", 3000000, "USD"),
  F("funding.founder_cash", "founder cash invested", 60000, "USD"),
  F("funding.founder_noncash", "founder non-cash investment", 90000, "USD"),
  F("funding.outside_to_date", "funding from others to date", 125000, "USD"),
  F("funding.outside_sources", "sources of outside funding", "friends-and-family SAFE and a state innovation grant"),
  F("funding.uses", "use of proceeds", "manufacturing tooling, first production run, two hires and the 2027 sales season"),
  F("exit.thesis", "exit thesis", "acquisition by an irrigation-equipment or farm-software company within five to seven years"),
  F("exit.horizon_years", "exit horizon", "5 to 7 years"),
], owner.id);

await savePeople(P, [
  { kind: "OWNER", name: "Priya Natarajan", title: "CEO and co-founder", background: "Eight years in product management at an ag-tech firm; launched two field-sensor products.", ownership_pct: 45 },
  { kind: "OWNER", name: "Marcus Hale", title: "CTO and co-founder", background: "Embedded-systems engineer; led low-power radio design for a utility-meter maker.", ownership_pct: 40 },
  { kind: "MANAGER", name: "Elena Park", title: "Head of grower success", background: "Former vineyard manager of a 60-acre estate in the Lehigh Valley.", ownership_pct: 5 },
  { kind: "ADVISOR", name: "Ruth Okafor", title: "Advisor, agricultural extension (fictional)" },
  { kind: "ADVISOR", name: "Hollis & Grant LLP", title: "Corporate counsel (fictional)" },
]);

await prisma.competitor.createMany({ data: [
  { planId: P, name: "Northfield Ag Sensors (fictional)", background: "Probe sensors sold through irrigation dealers.", pros: ["Established dealer network", "Rugged hardware"], cons: ["No vine-level software", "Annual contracts only"], confirmed: true, order: 0 },
  { planId: P, name: "VineWise Cloud (fictional)", background: "Satellite-imagery irrigation advice.", pros: ["No hardware to install"], cons: ["Field-level, not row-level, readings", "Weekly updates only"], confirmed: true, order: 1 },
  { planId: P, name: "Manual probing", background: "Growers checking soil by hand.", pros: ["No cost"], cons: ["Labor-heavy", "Misses overnight changes"], confirmed: true, order: 2 },
] });

// Five-year model, every input bound to a fact.
const spec: Spec = {
  v: 1, years: 5,
  inputs: {
    daysOpenPerMonth: "model.days_open_per_month", rampStartPct: "model.ramp_start_pct", rampMonths: "model.ramp_months",
    growthY2Pct: "model.growth_y2_pct", growthY3Pct: "model.growth_y3_pct", growthY4Pct: "model.growth_y4_pct", growthY5Pct: "model.growth_y5_pct",
    wageGrowthPct: "model.wage_growth_pct", payrollTaxPct: "model.payroll_tax_pct", taxRatePct: "model.income_tax_pct", ownerDrawsMonthly: "model.owner_draws_monthly",
  },
  uses: [
    { id: "tooling", label: "Manufacturing tooling", category: "fixed_asset", amount: "model.uses.tooling.amount", lifeYears: "model.uses.tooling.life_years" },
    { id: "inventory", label: "First production run", category: "inventory", amount: "model.uses.inventory.amount", lifeYears: "model.uses.inventory.life_years" },
    { id: "launch", label: "Launch marketing", category: "preopening", amount: "model.uses.launch.amount", lifeYears: "model.uses.launch.life_years" },
    { id: "wc", label: "Working capital (hires, sales season)", category: "working_capital", amount: "model.uses.wc.amount", lifeYears: "model.uses.wc.life_years" },
  ],
  loans: [],
  equity: [
    { id: "seed", label: "Series Seed investment", amount: "funding.request_amount" },
    { id: "founders", label: "Founder cash", amount: "funding.founder_cash" },
  ],
  streams: [
    { id: "kits", label: "Sensor kits", per: "month", volume: "model.streams.kits.volume", price: "offering.kit_price", cogsPct: "model.streams.kits.cogs_pct" },
    { id: "subs", label: "Software subscriptions", per: "month", volume: "model.streams.subs.volume", price: "offering.subscription_price", cogsPct: "model.streams.subs.cogs_pct" },
  ],
  staff: [
    { id: "founders", label: "Founders", pay: "monthly", count: "model.staff.founders.count", hoursPerWeek: "model.staff.founders.hours", rate: "model.staff.founders.rate" },
    { id: "eng", label: "Firmware engineer", pay: "monthly", count: "model.staff.eng.count", hoursPerWeek: "model.staff.eng.hours", rate: "model.staff.eng.rate" },
    { id: "success", label: "Grower success", pay: "monthly", count: "model.staff.success.count", hoursPerWeek: "model.staff.success.hours", rate: "model.staff.success.rate" },
  ],
  expenses: [
    { id: "rent", label: "Workshop rent", kind: "monthly", amount: "model.expenses.rent.amount", escalationPct: "model.expenses.rent.escalation_pct" },
    { id: "cloud", label: "Cloud and software", kind: "monthly", amount: "model.expenses.cloud.amount", escalationPct: "model.expenses.cloud.escalation_pct" },
    { id: "insurance", label: "Insurance", kind: "monthly", amount: "model.expenses.insurance.amount", escalationPct: "model.expenses.insurance.escalation_pct" },
    { id: "travel", label: "Travel and trade shows", kind: "monthly", amount: "model.expenses.travel.amount", escalationPct: "model.expenses.travel.escalation_pct" },
    { id: "marketing", label: "Marketing", kind: "pct_revenue", amount: "model.expenses.marketing.amount", escalationPct: "model.expenses.marketing.escalation_pct" },
  ],
};
const n = (key: string, value: number, unit: string | null = null) => F(key, key.split(".").slice(1).join(" ").replace(/_/g, " "), value, unit);
await upsertFacts(P, [
  n("model.days_open_per_month", 22, "days"), n("model.ramp_start_pct", 30, "%"), n("model.ramp_months", 12, "months"),
  n("model.growth_y2_pct", 180, "%"), n("model.growth_y3_pct", 110, "%"), n("model.growth_y4_pct", 70, "%"), n("model.growth_y5_pct", 45, "%"),
  n("model.wage_growth_pct", 3, "%"), n("model.payroll_tax_pct", 10, "%"), n("model.income_tax_pct", 21, "%"), n("model.owner_draws_monthly", 0, "USD"),
  n("model.uses.tooling.amount", 120000, "USD"), n("model.uses.tooling.life_years", 5, "years"),
  n("model.uses.inventory.amount", 90000, "USD"), n("model.uses.launch.amount", 60000, "USD"), n("model.uses.wc.amount", 540000, "USD"),
  n("model.streams.kits.volume", 22), n("model.streams.kits.cogs_pct", 46, "%"),
  n("model.streams.subs.volume", 60), n("model.streams.subs.cogs_pct", 12, "%"),
  n("model.staff.founders.count", 2), n("model.staff.founders.hours", 50), n("model.staff.founders.rate", 6500, "USD"),
  n("model.staff.eng.count", 1), n("model.staff.eng.hours", 40), n("model.staff.eng.rate", 8500, "USD"),
  n("model.staff.success.count", 1), n("model.staff.success.hours", 40), n("model.staff.success.rate", 5200, "USD"),
  n("model.expenses.rent.amount", 2400, "USD"), n("model.expenses.rent.escalation_pct", 3, "%"),
  n("model.expenses.cloud.amount", 1300, "USD"), n("model.expenses.cloud.escalation_pct", 10, "%"),
  n("model.expenses.insurance.amount", 650, "USD"), n("model.expenses.insurance.escalation_pct", 3, "%"),
  n("model.expenses.travel.amount", 1800, "USD"), n("model.expenses.travel.escalation_pct", 3, "%"),
  n("model.expenses.marketing.amount", 6, "%"), n("model.expenses.marketing.escalation_pct", 0, "%"),
], owner.id);
const resolved = resolve(spec, await factsOf(P));
if (resolved.missing.length) throw new Error(`model inputs missing: ${resolved.missing.map((m) => m.key).join(", ")}`);
const outputs = compute(resolved.assumptions);
await prisma.financialModel.create({ data: { planId: P, version: 1, assumptions: spec as object, outputs: { annual: outputs.annual } as object, checks: outputs.checks as object, createdById: owner.id, approvedAt: new Date(), approvedById: owner.id } });
await syncInvestorTerms(P);

// Drafts (as the advisor would write them: every figure a token).
const D: Record<string, string> = {
  venture_concept: "Fieldnote Labs makes solar-powered soil-moisture sensors and a phone app that tell small and mid-sized vineyards exactly which rows need water and when. Growers buy a sensor kit at {{fact:offering.kit_price}} and pay {{fact:offering.subscription_price}} a month for the software. The company sells direct to vineyards first, then through regional irrigation dealers.",
  background: "Priya Natarajan and Marcus Hale met while building field sensors for large farms and saw that small vineyards had no affordable way to measure soil moisture row by row. Most still probe the soil by hand, so they over-water to be safe. The founders incorporated Fieldnote Labs in {{fact:business.start_date}} as a {{fact:business.legal_form}} to build a low-cost system for them.",
  company_team: "- **Priya Natarajan**, CEO: eight years of ag-tech product management; launched two field-sensor products.\n- **Marcus Hale**, CTO: embedded-systems engineer; led low-power radio design for a utility-meter maker.\n- **Elena Park**, Head of grower success: former manager of a 60-acre Lehigh Valley vineyard.\n- Open roles funded by this raise: firmware engineer and a second grower-success lead.",
  technology: "Each sensor reads moisture at three root depths and reports over a long-range, low-power radio, so one gateway covers a whole vineyard without Wi-Fi or cellular coverage. The app turns readings into a row-by-row watering plan. The radio firmware and the calibration method for rocky vineyard soils are the company's own; a provisional patent has not yet been filed.",
  targeted_markets: "The company's first market is family-owned vineyards in Pennsylvania, New York and Virginia: {{fact:market.serviceable_vineyards}} by the founders' own count from state winery listings. These growers farm small blocks on varied soils and feel water costs and drought stress most. Larger vineyards and orchards are the next segment once the dealer channel is in place.",
  competition: "Direct competitors sell probe sensors through dealers or satellite-based irrigation advice. Neither gives row-level readings at a price a small vineyard can justify, and most require annual contracts. The main alternative today is manual probing.",
  product_line: "The starter kit covers up to ten acres with six sensors and one gateway at {{fact:offering.kit_price}}. The software subscription is {{fact:offering.subscription_price}} a month per vineyard. A frost-alert add-on and an orchard version are planned for the second year.",
  commercialization: "Fieldnote Labs sells direct to vineyards through state winery associations, extension field days and grower referrals, timed to the spring planting season. From the second year the company plans to sign two regional irrigation dealers who install and service kits for a margin.",
  forecast_results: "The forecast assumes kit sales ramp through the first season and grow with dealer coverage from year two. Software subscriptions grow with the installed base and carry most of the gross margin. The table below comes from the company's financial model.",
  achievements: "The company has {{fact:traction.pilot_vineyards}} vineyards in paid pilots. Pilot growers reported using {{fact:traction.water_saved_pct}} less water over the 2026 season. The second-generation sensor has passed a full winter of field testing.",
  founder_funding: "The founders have invested {{fact:funding.founder_cash}} in cash and {{fact:funding.founder_noncash}} in unpaid work and equipment.",
  non_founder_funding: "Outside funding to date is {{fact:funding.outside_to_date}}, from a {{fact:funding.outside_sources}}.",
  deal_structure: "Fieldnote Labs seeks {{fact:funding.request_amount}} of {{fact:funding.instrument}} at a pre-money valuation of {{fact:funding.pre_money_valuation}}. That is a post-money valuation of {{fact:funding.post_money_valuation}}, giving investors {{fact:funding.equity_offered_pct}} of the company.",
  exit_plan: "The founders expect an {{fact:exit.thesis}}. Irrigation-equipment makers and farm-management software companies are the likely buyers.",
  use_of_proceeds: "Proceeds fund {{fact:funding.uses}}. The raise is planned to carry the company to dealer launch and positive cash flow.",
  deck_company_background: "## A Lehigh Valley company building water tools for small vineyards\n\n- Founded by an ag-tech product lead and an embedded-systems engineer\n- Workshop and test vineyard partners in the Lehigh Valley\n\nNotes: Introduce the company, where we are based and who is on the call.",
  deck_executive_summary: "## Row-level water data that small vineyards can finally afford\n\n- Solar sensors plus an app that says which rows need water, and when\n- {{fact:traction.pilot_vineyards}} vineyards in paid pilots; growers used {{fact:traction.water_saved_pct}} less water\n- Raising {{fact:funding.request_amount}} to reach dealer launch\n\nNotes: The one-minute version: the problem, our product, our traction and the ask.",
  deck_management_team: "## A team that has shipped field sensors and run a vineyard\n\n- Two products launched and a utility-grade radio design between the founders\n- Grower success led by a former vineyard manager\n- Founders have invested {{fact:funding.founder_cash}} in cash\n\nNotes: Why this team: hardware, software and the grower's point of view.",
  deck_customers_needs: "## Small vineyards over-water because they cannot see their soil\n\n- Most growers probe by hand a few times a week\n- Water stress at the wrong moment costs a vintage\n- Labor for manual checks is scarce in the growing season\n- Pilot growers asked for daily, row-level readings\n\nNotes: Share a pilot grower's story here.",
  deck_market_channels: "## Our first market is family vineyards in three states\n\n- Direct sales through winery associations and extension field days\n- Regional irrigation dealers from year two\n- The app is the product's home: alerts, plans and history\n\nNotes: The count is our own from state winery listings; we will replace it with cited figures before the investor meeting.",
  deck_value_proposition: "## Know which rows to water, every morning\n\n- Three-depth readings per sensor, reported every 15 minutes\n- One gateway covers a whole vineyard without cell coverage\n- A watering plan, not just a chart\n\nNotes: Walk through the morning plan screen.",
  deck_competition: "## The only row-level option priced for small growers\n\n- Dealer probe systems cost more and stop at the data\n- Satellite advice is field-level and weekly\n- Our moat: soil calibration data from every pilot season\n\nNotes: Be fair about competitors; investors check.",
  deck_risk_factors: "## The risks we watch, and how we manage them\n\n- Hardware supply: two qualified contract manufacturers\n- Seasonal sales: subscriptions smooth revenue between seasons\n- Weather-driven demand: frost and drought both raise need\n- Dealer execution: pilot one dealer before signing a second\n\nNotes: Name the biggest risk first.",
  deck_financial_overview: "## Subscriptions carry the business to profit\n\n- Kit sales fund the installed base; software adds recurring margin\n- No debt in the plan\n\nNotes: Point to the year the line crosses zero and the assumptions behind growth.",
  deck_funding_sought: "## Raising {{fact:funding.request_amount}} in {{fact:funding.instrument}}\n\n- Funds tooling, the first production run and two hires\n- Carries the company to dealer launch\n\nNotes: The terms on the right are calculated from the raise and the pre-money valuation.",
  deck_manufacturing: "## Built by contract manufacturers, calibrated in-house\n\n- Circuit boards and enclosures from a Pennsylvania contract manufacturer\n- Final calibration and testing in our Bethlehem workshop\n- FCC certification of the radio is scheduled before launch\n\nNotes: Cover cost of goods and the certification timeline.",
  deck_exit_strategy: "## A strategic acquisition in five to seven years\n\n- Irrigation-equipment makers want software and recurring revenue\n- Farm-software companies want field data\n\nNotes: We are building a company that is valuable to acquire, not one built only to sell.",
  deck_final_thoughts: "## Join us in bringing precision irrigation to small vineyards\n\n- Meet our pilot growers at a field day\n- Due-diligence materials are ready\n\nNotes: Thank the audience and propose the next step.",
};
for (const [key, md] of Object.entries(D)) {
  const ps = await prisma.planSection.findFirstOrThrow({ where: { planId: P, section: { key } }, include: { section: { include: { items: true } } } });
  await saveDraft(P, key, md, ps.section.items.map((i) => i.key), "advisor");
  await approveSection(P, key);
}
console.log(`Investor demo plan: ${P}`);
