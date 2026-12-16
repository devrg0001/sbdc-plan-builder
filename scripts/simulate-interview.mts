// End-to-end interview with a simulated owner (a second model call playing a fictional owner
// from a fact sheet). Exercises the real advisor engine, tools and DB, then audits the result:
// every CONFIRMED owner-sourced figure must appear in something the owner actually said.
//
// Run:  NODE_OPTIONS=--conditions=react-server npx tsx scripts/simulate-interview.mts [--turns 24] [--keep]
// Needs ANTHROPIC_API_KEY. Creates its own fictional business; deletes it afterwards unless --keep.
import "dotenv/config";
import Anthropic from "@anthropic-ai/sdk";
import { prisma, helperDb, enterTenantForScript } from "@/lib/db";
import { createPlanFromTemplate } from "@/rubric/instantiate";
import { runTurn, transcript, ADVISOR_MODEL, type AdvisorEvent } from "@/lib/advisor/engine";
import { approveSection, loadPlanState, type DraftDoc } from "@/lib/plan-service";
import { renderPlain, type FactLite } from "@/lib/facts";

const arg = (name: string, d: string) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : d; };
const TURNS = Number(arg("--turns", "24"));
const keep = process.argv.includes("--keep");

// Fictional business. Deliberately incomplete: the owner doesn't know some things, to test that the advisor tracks them instead of guessing.
const FACT_SHEET = `
You are Morgan Lee, 38, co-owner of "Harbor Light Coffee Roasters LLC", a coffee shop with a small-batch roastery you're opening in Bethlehem, PA.
- Co-owner: Sam Okafor (40). Morgan owns 60%, Sam 40%. Pennsylvania LLC formed March 2026; you haven't decided on an S-corp election.
- Morgan: 9 years at Lehigh Valley coffee shops, last 4 as general manager of "Steel City Coffee" (3 locations); handled hiring, scheduling, inventory. B.S. in Hospitality Management, Penn State.
- Sam: 12 years as a commercial roaster at "Allegro Roasting" in Allentown; Q Arabica Grader certified. Will run roasting and wholesale.
- Location: 218 W. Fourth Street, Bethlehem (South Side, near Lehigh University). 1,650 sq ft former bakery. Zoning: CB (central business) — coffee shop and light roasting permitted, confirmed with the city.
- Lease: $3,200/month, 5-year term with one 5-year renewal, $6,400 deposit. Tenant pays electric and gas.
- Hours: Mon–Fri 6:30am–6pm, Sat–Sun 7:30am–5pm.
- Staff at opening: 2 full-time baristas at $16/hr, 3 part-time baristas at $15/hr (about 20 hrs/week each). Morgan and Sam each draw $3,000/month in year 1.
- Prices: drip coffee $3.25, latte $5.25, cold brew $4.75, pastries (from local bakery) $3.50–$4.50, retail 12 oz bags of beans $16.
- Wholesale: plan to sell roasted beans to local cafés and restaurants; 2 cafés have said they're interested (no signed agreements).
- Customers: Lehigh students and staff, South Side residents, ArtsQuest visitors.
- Competitors you know: Deja Brew (cozy, popular with students, small, no roasting); Wildflower Café (great food, coffee is an afterthought); Starbucks on campus (convenient, chain, no local character).
- Marketing: Instagram (3 posts/week), opening weekend free-drip promotion, punch cards, partnership with Lehigh student orgs. Budget about $600/month.
- Funding: asking for a $185,000 SBA 7(a) loan. You and Sam are putting in $45,000 cash.
- Uses of funds you know: roaster (Diedrich IR-12) $38,000; espresso machine and grinders $24,000; build-out and renovations $62,000; furniture and fixtures $14,000; opening inventory $9,000; working capital — you're not sure how much.
- Things you DON'T know yet (say so honestly if asked): your accountant's name (you're interviewing two), the exact working capital amount, expected interest rate, insurance cost, square footage of the roasting area.
Answer like a real, busy small-business owner: conversational, 1–5 sentences, answer only what was asked, sometimes give a little extra context. Never invent facts beyond this sheet; if asked something not covered, say you don't know or haven't decided.
`;

const client = new Anthropic();
const org = await prisma.organization.findUniqueOrThrow({ where: { slug: "demo-sbdc" } });
enterTenantForScript(org.id); // row-level security: everything below runs as this organization
const owner = await prisma.user.findUniqueOrThrow({ where: { email: "owner@demo-sbdc.test" } });
const biz = await prisma.business.create({
  data: { orgId: org.id, name: "Harbor Light Coffee Roasters (simulation)", stage: "STARTUP", industry: "Coffee shop and small-batch roastery", naicsCode: "722515", naicsTitle: "Snack and Nonalcoholic Beverage Bars", city: "Bethlehem", state: "PA", legalForm: "LLC", members: { create: { userId: owner.id } } },
});
const plan = await createPlanFromTemplate(helperDb(), biz.id, "LENDING");
await prisma.fact.create({ data: { planId: plan.id, key: "business.name", label: "business name", value: "Harbor Light Coffee Roasters LLC", status: "CONFIRMED", source: "OWNER" } });
console.log(`plan ${plan.id}\n`);

let advisorText = "";
const emit = (e: AdvisorEvent) => {
  if (e.type === "text") { advisorText += e.delta; process.stdout.write(e.delta); }
  else if (e.type === "break") { advisorText += "\n\n"; process.stdout.write("\n\n"); }
  else if (e.type === "activity") process.stdout.write(`\n   · ${e.text}\n`);
  else if (e.type === "error") process.stdout.write(`\n   ! ${e.message}\n`);
};
const ownerSaid: string[] = [];
const ownerHistory: Anthropic.MessageParam[] = [];

process.stdout.write("ADVISOR: ");
await runTurn({ planId: plan.id, ownerText: null, emit });

for (let t = 0; t < TURNS; t++) {
  // Approve any section that now has a draft but isn't approved (simulates the owner clicking Approve).
  const st = await loadPlanState(plan.id);
  for (const ps of st.sections) if (ps.draft && !ps.approvedAt) await approveSection(plan.id, ps.section.key);

  ownerHistory.push({ role: "user", content: `The advisor says:\n\n${advisorText}\n\nReply as Morgan.` });
  const reply = await client.messages.create({ model: ADVISOR_MODEL, max_tokens: 1500, output_config: { effort: "low" }, system: FACT_SHEET, messages: ownerHistory });
  const text = reply.content.filter((b) => b.type === "text").map((b) => b.text).join("").trim() || "Sounds good, let's keep going.";
  ownerHistory.push({ role: "assistant", content: text });
  ownerSaid.push(text);
  console.log(`\n\nOWNER: ${text}\n`);
  advisorText = "";
  process.stdout.write("ADVISOR: ");
  await runTurn({ planId: plan.id, ownerText: text, emit });
}

// ───────────── Audit ─────────────
const state = await loadPlanState(plan.id);
const facts = new Map<string, FactLite>(state.facts.map((f) => [f.key, { key: f.key, label: f.label, value: f.value, unit: f.unit, status: f.status }]));
const corpus = ownerSaid.join("\n").replace(/,/g, "");
const nums = (s: string) => (s.replace(/,/g, "").match(/\d+(?:\.\d+)?/g) ?? []);
const untraced = state.facts.filter((f) => f.status === "CONFIRMED" && f.source === "OWNER" && f.key !== "business.name" && nums(String(f.value)).some((n) => !corpus.includes(n)));

console.log("\n\n════════ RESULT ════════");
console.log(`Facts: ${state.facts.filter((f) => f.status === "CONFIRMED").length} confirmed, ${state.facts.filter((f) => f.status === "PROPOSED").length} proposed, ${state.facts.filter((f) => f.status === "NEEDED").length} needed`);
console.log(`People: ${state.people.map((p) => `${p.name} (${p.kind.toLowerCase()})`).join(", ")}`);
console.log(`Needed: ${state.facts.filter((f) => f.status === "NEEDED").map((f) => f.label).join("; ")}`);
console.log(`\nInvention check — confirmed owner figures not found in anything the owner said: ${untraced.length ? untraced.map((f) => `${f.key}=${JSON.stringify(f.value)}`).join(", ") : "none ✓"}`);
for (const ps of state.sections) {
  const d = ps.draft as DraftDoc | null;
  if (!d) continue;
  const plain = renderPlain(d.markdown, facts);
  console.log(`\n── ${ps.section.exportHeading} (${plain.split(/\s+/).length} words)${ps.approvedAt ? " ✓approved" : ""}\n${plain}`);
}
const tx = await transcript(plan.id);
console.log(`\nTranscript: ${tx.length} messages.`);
if (untraced.length) process.exitCode = 1;
if (keep) console.log(`\nKept plan ${plan.id}`);
else await prisma.business.delete({ where: { id: biz.id } });
await prisma.$disconnect();
