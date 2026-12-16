import "server-only";
import { prisma } from "@/lib/db";
import { loadPlanState, type DraftDoc } from "@/lib/plan-service";
import { factsOf } from "@/lib/finance/summary";
import { resolve, type Spec } from "@/lib/finance/spec";
import { compute } from "@/lib/finance/engine";
import { blobStore } from "@/lib/storage";
import { DOC_TYPE_LABEL, isDocType } from "@/lib/extraction/doc-types";

/**
 * Everything an export needs, read once under the caller's tenant context. No Next.js imports:
 * the worker renders exports.
 */
export async function loadExportData(planId: string) {
  const state = await loadPlanState(planId);
  const facts = await factsOf(planId);
  const model = await prisma.financialModel.findFirst({ where: { planId }, orderBy: { version: "desc" } });
  let financials = null;
  if (model) {
    const spec = model.assumptions as unknown as Spec;
    const resolved = resolve(spec, facts);
    financials = { version: model.version, approved: !!model.approvedAt, spec, resolved, outputs: compute(resolved.assumptions) };
  }
  const documents = await prisma.document.findMany({
    where: { businessId: state.businessId, status: { in: ["REVIEWED", "NEEDS_REVIEW"] } },
    select: { id: true, filename: true, docType: true, status: true, pageCount: true, createdAt: true },
    orderBy: { createdAt: "asc" },
  });
  const citations = await prisma.citation.findMany({ where: { planId }, orderBy: { retrievedAt: "asc" } });
  let logo: { data: Buffer; mime: "image/png" | "image/jpeg" } | undefined;
  const b = state.business;
  if (b.logoKey && (b.logoMime === "image/png" || b.logoMime === "image/jpeg")) {
    try {
      logo = { data: await blobStore().get(b.logoKey), mime: b.logoMime };
    } catch {
      logo = undefined; // a missing logo never blocks an export
    }
  }
  const drafts = new Map<string, DraftDoc>();
  for (const s of state.sections) if (s.draft) drafts.set(s.section.key, s.draft as unknown as DraftDoc);
  return {
    state,
    facts,
    drafts,
    financials,
    documents: documents.map((d) => ({ ...d, typeLabel: isDocType(d.docType) ? DOC_TYPE_LABEL[d.docType] : "Document" })),
    citations,
    logo,
  };
}
export type ExportData = Awaited<ReturnType<typeof loadExportData>>;
