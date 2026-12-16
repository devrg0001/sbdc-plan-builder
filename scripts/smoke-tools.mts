// Exercises the advisor's tools against the real DB without calling the model.
// Run: NODE_OPTIONS=--conditions=react-server npx tsx scripts/smoke-tools.ts [--keep]
import "dotenv/config";
import { prisma, helperDb, enterTenantForScript } from "@/lib/db";
import { createPlanFromTemplate } from "@/rubric/instantiate";
import { runTool } from "@/lib/advisor/tools";
import { approveSection, loadPlanState } from "@/lib/plan-service";
import { buildStateNote } from "@/lib/advisor/state-note";

const keep = process.argv.includes("--keep");
const ok = (cond: unknown, msg: string) => { if (!cond) { console.error("FAIL:", msg); process.exitCode = 1; } else console.log("ok  ", msg); };

const org = await prisma.organization.findUniqueOrThrow({ where: { slug: "demo-sbdc" } });
enterTenantForScript(org.id); // row-level security: everything below runs as this organization
const owner = await prisma.user.findUniqueOrThrow({ where: { email: "owner@demo-sbdc.test" } });
const biz = await prisma.business.create({ data: { orgId: org.id, name: "Smoke Test Bakery", stage: "STARTUP", industry: "Neighborhood bakery", city: "Easton", state: "PA", legalForm: "LLC", members: { create: { userId: owner.id } } } });
const plan = await createPlanFromTemplate(helperDb(), biz.id, "LENDING");
await prisma.plan.update({ where: { id: plan.id }, data: { currentSectionKey: "location_analysis" } });

let r = await runTool(plan.id, "record_facts", { facts: [
  { key: "facility.address", label: "facility address", value: "12 Northampton St, Easton, PA", unit: null, status: "confirmed" },
  { key: "facility.square_feet", label: "square footage", value: "1400", unit: "sq ft", status: "confirmed" },
  { key: "facility.zoning", label: "zoning", value: "CB (Central Business)", unit: null, status: "proposed" },
  { key: "lease.monthly_rent", label: "monthly rent", value: "2100", unit: "USD", status: "confirmed" },
] });
ok(!r.isError, `record_facts → ${r.activity}`);

r = await runTool(plan.id, "request_owner_input", { items: [{ key: "lease.term", label: "lease term", question: "How long is the lease, and are there renewal options?", example: "5 years with one 5-year renewal", unit: null }] });
ok(!r.isError, `request_owner_input → ${r.activity}`);

r = await runTool(plan.id, "update_section_draft", { section_key: "location_analysis", covers_items: ["facility", "rents_costs"], markdown: "We will lease a 1,400 sq ft storefront for $2,100 per month." });
ok(r.isError && /typed into the prose/.test(r.content), "draft with literal figures is rejected");

r = await runTool(plan.id, "update_section_draft", { section_key: "location_analysis", covers_items: ["facility"], markdown: "Rent is {{fact:lease.deposit}}." });
ok(r.isError && /don't exist yet/.test(r.content), "draft with unknown token is rejected");

const md = "We will lease a {{fact:facility.square_feet}} storefront at {{fact:facility.address}}, zoned {{fact:facility.zoning}}.\n\nRent is {{fact:lease.monthly_rent}} per month on a {{fact:lease.term}} lease.";
r = await runTool(plan.id, "update_section_draft", { section_key: "location_analysis", covers_items: ["facility", "rents_costs", "not_a_real_item"], markdown: md });
ok(!r.isError && /facility, rents_costs/.test(r.content), "valid draft saved; unknown item keys ignored");

let a = await approveSection(plan.id, "location_analysis");
ok(a.confirmed.length === 0 && a.pending.length === 2, `approval holds items while zoning is only proposed and lease term is needed (${a.pending.map((p) => p.reason).join(" | ")})`);

await prisma.fact.updateMany({ where: { planId: plan.id, key: { in: ["facility.zoning"] } }, data: { status: "CONFIRMED" } });
await prisma.fact.updateMany({ where: { planId: plan.id, key: "lease.term" }, data: { status: "CONFIRMED", value: "5 years with one 5-year renewal" } });
a = await approveSection(plan.id, "location_analysis");
ok(a.confirmed.length === 2 && a.pending.length === 0, "approval confirms items once every fact is confirmed");

r = await runTool(plan.id, "save_people", { people: [{ kind: "OWNER", name: "Dana Ruiz", title: "Owner & head baker", background: "12 years as pastry chef at Hotel Bethlehem", responsibilities: "Production, purchasing", ownership_pct: 100, hourly_wage: null, annual_salary: null, hours_per_week: null }] });
ok(!r.isError, `save_people → ${r.activity}`);

r = await runTool(plan.id, "record_facts", { facts: [{ key: "lease.monthly_rent", label: "monthly rent", value: "1900", unit: "USD", status: "proposed" }] });
ok(/not changed/.test(r.content), "a proposal cannot overwrite an owner-confirmed fact");

r = await runTool(plan.id, "set_current_section", { section_key: "management_team" });
const state = await loadPlanState(plan.id);
const note = buildStateNote(state);
ok(state.currentSectionKey === "management_team" && note.includes('<section_guide section="management_team">') && note.includes("finestkind#management"), "state note carries current section guide + style excerpt");
ok(note.includes("people.owners✓"), "state note shows owners as satisfied");
console.log(`\nstate note: ${note.length} chars`);

if (keep) console.log(`\nKept plan ${plan.id} (Smoke Test Bakery)`);
else { await prisma.business.delete({ where: { id: biz.id } }); console.log("\ncleaned up"); }
await prisma.$disconnect();
