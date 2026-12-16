import "server-only";
import { prisma } from "@/lib/db";
import { blobStore, newStorageKey } from "@/lib/storage";
import { workbookBuffer } from "@/lib/finance/xlsx";
import { loadExportData } from "./load";
import { buildLendingPlan, buildLoanSummary } from "./lending";
import { buildProfile, PROFILE_MAX_PAGES } from "./investor";
import { buildDeck } from "./deck/build";
import { renderPptx } from "./deck/pptx";
import { deckPngs } from "./deck/png";
import { renderDocx } from "./docx";
import { renderPdf } from "./pdf";
import { isExportKind, type ExportKind, type StoredWarnings } from "./kinds";

/** Raised for problems retrying won't fix; the export is marked failed with this message. */
export class ExportFailed extends Error {}

async function render(kind: ExportKind, planId: string): Promise<{ bytes: Buffer; warnings: StoredWarnings }> {
  const data = await loadExportData(planId);
  if (kind === "xlsx") {
    const f = data.financials;
    if (!f) throw new ExportFailed("Open the Financials page first: the workbook is built from the financial model.");
    const bytes = await workbookBuffer(f.spec, f.resolved, f.outputs, { businessName: data.state.business.name, preparedOn: new Date() });
    return { bytes, warnings: { placeholders: [], notes: f.resolved.missing.length ? [`${f.resolved.missing.length} financial inputs are still missing; they count as 0.`] : [] } };
  }
  if (kind === "deck_pptx") {
    const { deck, warnings } = buildDeck(data);
    const bytes = await renderPptx(deck);
    const previews: string[] = [];
    for (const png of await deckPngs(deck)) {
      const key = newStorageKey();
      await blobStore().put(key, png);
      previews.push(key);
    }
    return { bytes, warnings: { ...warnings, pages: deck.slides.length, previews } };
  }
  const build = kind.startsWith("plan_") ? buildLendingPlan : kind.startsWith("profile_") ? buildProfile : buildLoanSummary;
  const { doc, warnings } = build(data);
  const pdf = await renderPdf(doc);
  if (doc.kind === "summary" && pdf.pages > 1) warnings.notes.push(`The summary runs to ${pdf.pages} pages; shorten the executive summary to keep it to one.`);
  if (doc.kind === "profile" && pdf.pages > PROFILE_MAX_PAGES) warnings.notes.push(`The profile runs to ${pdf.pages} pages; the SBDC limit is ${PROFILE_MAX_PAGES}. Shorten the longest sections.`);
  if (kind.endsWith("_docx")) return { bytes: await renderDocx(doc), warnings: { ...warnings, pages: pdf.pages } };
  return { bytes: pdf.buffer, warnings: { ...warnings, pages: pdf.pages } };
}

/** Worker entry point: renders one ExportJob into encrypted storage. Runs under the tenant's context. */
export async function runExport(exportId: string) {
  const job = await prisma.exportJob.findUnique({ where: { id: exportId } });
  if (!job) throw new ExportFailed("Export not found");
  if (job.status === "DONE") return;
  if (!isExportKind(job.kind)) throw new ExportFailed(`Unknown export kind ${job.kind}`);
  await prisma.exportJob.update({ where: { id: job.id }, data: { status: "RUNNING" } });
  const { bytes, warnings } = await render(job.kind, job.planId);
  const storageKey = newStorageKey();
  await blobStore().put(storageKey, bytes);
  await prisma.exportJob.update({ where: { id: job.id }, data: { status: "DONE", storageKey, warnings: warnings as object, finishedAt: new Date() } });
}

export async function markExportFailed(exportId: string, message: string) {
  await prisma.exportJob.update({ where: { id: exportId }, data: { status: "FAILED", warnings: { placeholders: [], notes: [message] }, finishedAt: new Date() } });
}
