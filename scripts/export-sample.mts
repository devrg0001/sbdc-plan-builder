// Renders a plan's exports to a folder without the job queue (for checking layout).
// Run: NODE_OPTIONS=--conditions=react-server npx tsx scripts/export-sample.mts <planId> <outDir>
import "dotenv/config";
import { writeFile } from "node:fs/promises";
import { adminPrisma, enterTenantForScript } from "@/lib/db";
import { loadExportData } from "@/lib/export/load";
import { buildLendingPlan, buildLoanSummary } from "@/lib/export/lending";
import { renderDocx } from "@/lib/export/docx";
import { renderPdf } from "@/lib/export/pdf";
import { buildProfile } from "@/lib/export/investor";
import { buildDeck } from "@/lib/export/deck/build";
import { renderPptx } from "@/lib/export/deck/pptx";
import { deckPngs } from "@/lib/export/deck/png";

const [planId, out = "."] = process.argv.slice(2);
const plan = await adminPrisma.plan.findUniqueOrThrow({ where: { id: planId }, include: { business: true } });
enterTenantForScript(plan.business.orgId);
const data = await loadExportData(planId);
const builders = plan.track === "INVESTOR" ? ([["profile", buildProfile]] as const) : ([["plan", buildLendingPlan], ["summary", buildLoanSummary]] as const);
for (const [name, build] of builders) {
  const { doc, warnings } = build(data);
  await writeFile(`${out}/${name}.docx`, await renderDocx(doc));
  const pdf = await renderPdf(doc);
  await writeFile(`${out}/${name}.pdf`, pdf.buffer);
  console.log(name, `pdf pages ${pdf.pages}`, `placeholders ${warnings.placeholders.length}`, warnings.notes);
}
if (plan.track === "INVESTOR") {
  const { deck, warnings } = buildDeck(data);
  await writeFile(`${out}/deck.pptx`, await renderPptx(deck));
  const pngs = await deckPngs(deck);
  await Promise.all(pngs.map((p, i) => writeFile(`${out}/slide-${String(i + 1).padStart(2, "0")}.png`, p)));
  console.log("deck", `${deck.slides.length} slides`, `placeholders ${warnings.placeholders.length}`, warnings.placeholders.slice(0, 5), warnings.notes);
}
process.exit(0);
