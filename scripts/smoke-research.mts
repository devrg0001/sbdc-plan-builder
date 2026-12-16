// Exercises the research tools against the real APIs (one web search request).
// Run: NODE_OPTIONS=--conditions=react-server npx tsx scripts/smoke-research.mts <planId> ["question"]
import "dotenv/config";
import { adminPrisma, enterTenantForScript } from "@/lib/db";
import { runTool } from "@/lib/advisor/tools";

const [planId, question = "Which coffee shops operate on the South Side of Bethlehem, Pennsylvania, near Lehigh University, and what is each known for?"] = process.argv.slice(2);
const plan = await adminPrisma.plan.findUniqueOrThrow({ where: { id: planId }, include: { business: true } });
enterTenantForScript(plan.business.orgId);

const refused = await runTool(planId, "research_web", { question: "Morgan Lee coffee background" });
console.log("guard:", refused.isError ? `refused (${refused.content})` : "NOT REFUSED");

const t0 = Date.now();
const r = await runTool(planId, "research_web", { question });
console.log(`research_web in ${((Date.now() - t0) / 1000).toFixed(1)}s:`, r.activity);
console.log(JSON.stringify(JSON.parse(r.content), null, 2).slice(0, 4000));
process.exit(0);
