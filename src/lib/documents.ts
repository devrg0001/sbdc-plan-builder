import "server-only";
import { createHash } from "node:crypto";
import { forbidden, notFound } from "next/navigation";
import { prisma } from "@/lib/db";
import { audit, businessScope, planScope, type SessionUser } from "@/lib/dal";
import { blobStore, newStorageKey } from "@/lib/storage";
import { enqueue } from "@/lib/jobs";
import { countPages, isTextual, MAX_UPLOAD_BYTES, sniffMime, UnreadableFile } from "@/lib/extraction/files";
import { documentText } from "@/lib/extraction/convert";
import { isDocType, sameValue, suggestFacts, suggestPerson, type Check, type DocType, type ExtractionData } from "@/lib/extraction/doc-types";
import { FACT_KEY_RE } from "@/lib/facts";
import { savePeople, upsertFacts } from "@/lib/plan-service";

export class UploadRejected extends Error {}

async function planFor(user: SessionUser, planId: string) {
  const plan = await prisma.plan.findFirst({ where: { id: planId, ...planScope(user) }, select: { id: true, businessId: true, business: { select: { orgId: true } } } });
  if (!plan) notFound();
  return plan;
}

async function docFor(user: SessionUser, planId: string, docId: string) {
  const plan = await planFor(user, planId);
  const doc = await prisma.document.findFirst({ where: { id: docId, businessId: plan.businessId } });
  if (!doc) notFound();
  return { plan, doc };
}

function safeFilename(name: string) {
  const base = name.split(/[\\/]/).pop() ?? "document";
  return base.replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, 120) || "document";
}

export async function uploadDocument(user: SessionUser, planId: string, file: { name: string; bytes: Buffer; declaredType: string | null }) {
  if (user.role !== "OWNER") forbidden();
  const plan = await planFor(user, planId);
  const { bytes } = file;
  if (bytes.length === 0) throw new UploadRejected("That file is empty.");
  if (bytes.length > MAX_UPLOAD_BYTES) throw new UploadRejected("Files can be up to 25 MB.");
  const mime = await sniffMime(bytes);
  if (!mime) throw new UploadRejected("Upload a PDF, a photo (PNG, JPEG or WebP), a Word file (.docx), an Excel file (.xlsx) or a CSV. Older .doc and .xls files: save them in the newer format or as PDF first.");
  let pageCount: number | null;
  try {
    pageCount = await countPages(bytes, mime);
    // Converting now rejects unreadable or oversized files at upload rather than in the worker.
    if (isTextual(mime)) await documentText(bytes, mime);
  } catch (e) {
    if (e instanceof UnreadableFile) throw new UploadRejected(e.message);
    throw e;
  }
  const sha256 = createHash("sha256").update(bytes).digest("hex");
  const dup = await prisma.document.findFirst({ where: { businessId: plan.businessId, sha256 }, select: { filename: true } });
  if (dup) throw new UploadRejected(`You've already uploaded this file (${dup.filename}).`);

  const storageKey = newStorageKey();
  await blobStore().put(storageKey, bytes);
  const filename = safeFilename(file.name);
  const doc = await prisma.document.create({
    data: {
      businessId: plan.businessId,
      uploadedById: user.id,
      filename,
      mimeType: mime,
      sizeBytes: bytes.length,
      storageKey,
      sha256,
      declaredType: isDocType(file.declaredType) ? file.declaredType : null,
      pageCount,
      status: "PROCESSING",
      pages: { create: Array.from({ length: pageCount ?? 0 }, (_, i) => ({ pageNumber: i + 1 })) },
    },
  });
  await enqueue(plan.business.orgId, "extract_document", { documentId: doc.id, planId });
  await audit(user, "document.upload", "Document", doc.id, { filename, sizeBytes: bytes.length, pageCount });
  return doc.id;
}

export async function listDocuments(user: SessionUser, planId: string) {
  const plan = await planFor(user, planId);
  return prisma.document.findMany({
    where: { businessId: plan.businessId },
    orderBy: { createdAt: "desc" },
    select: { id: true, filename: true, docType: true, status: true, pageCount: true, sizeBytes: true, error: true, createdAt: true },
  });
}

export async function retryDocument(user: SessionUser, planId: string, docId: string) {
  if (user.role !== "OWNER") forbidden();
  const { plan, doc } = await docFor(user, planId, docId);
  if (doc.status !== "FAILED") return;
  await prisma.document.update({ where: { id: doc.id }, data: { status: "PROCESSING", error: null } });
  await enqueue(plan.business.orgId, "extract_document", { documentId: doc.id, planId });
}

/** Owners can delete their documents: the encrypted file and every row derived from it. */
export async function deleteDocument(user: SessionUser, planId: string, docId: string) {
  if (user.role !== "OWNER") forbidden();
  const { doc } = await docFor(user, planId, docId);
  await blobStore().delete(doc.storageKey);
  await prisma.document.delete({ where: { id: doc.id } }); // pages and extractions cascade; facts keep their value, lose the page link
  await audit(user, "document.delete", "Document", doc.id, { filename: doc.filename });
}

/** File bytes for the signed-link route. Scope is checked again here; every read is audited. */
export async function readDocumentFile(user: SessionUser, docId: string) {
  const doc = await prisma.document.findFirst({ where: { id: docId, business: businessScope(user) } });
  if (!doc) notFound();
  const bytes = await blobStore().get(doc.storageKey);
  await audit(user, "document.view", "Document", doc.id, { filename: doc.filename });
  return { doc, bytes };
}

// ───────────── Review ─────────────

export interface ReviewRow {
  id: string;
  key: string;
  label: string;
  value: string;
  unit: string | null;
  page: number | null;
  chooseKey: boolean;
  /** Key used if the owner files a quote total as a new figure (key may be pre-linked to an existing one). */
  newKey: string;
  /** What the plan has now for this key, when it differs (e.g. the owner said a different rent). */
  current: { value: string; status: string; source: string } | null;
}

export async function getReview(user: SessionUser, planId: string, docId: string) {
  const { doc } = await docFor(user, planId, docId);
  if (user.role !== "OWNER") await audit(user, "document.review_view", "Document", doc.id);
  const extraction = await prisma.extraction.findFirst({ where: { documentId: doc.id }, orderBy: { createdAt: "desc" } });
  if (!extraction || !isDocType(extraction.docType)) return { doc, extraction: null, rows: [], person: null, checks: [], usdFacts: [] };
  const docType = extraction.docType as DocType;
  const data = extraction.data as unknown as ExtractionData;
  const suggestions = suggestFacts(docType, data);
  const facts = await prisma.fact.findMany({ where: { planId }, select: { key: true, label: true, value: true, unit: true, status: true, source: true } });
  const byKey = new Map(facts.map((f) => [f.key, f]));
  const usdKnown = facts.filter((f) => f.unit === "USD" && f.value !== null);
  const rows: ReviewRow[] = suggestions.map((sugg) => {
    // A quote total that matches a figure the plan already has (e.g. the build-out cost the owner
    // gave) is pre-linked to it; the owner can still pick another figure or a new one.
    const match = sugg.chooseKey ? usdKnown.find((f) => f.key !== sugg.key && sameValue(String(f.value), sugg.value)) : undefined;
    const s = match ? { ...sugg, key: match.key } : sugg;
    const cur = byKey.get(s.key);
    const curVal = cur?.value === null || cur?.value === undefined ? null : String(cur.value);
    return {
      ...s,
      chooseKey: !!s.chooseKey,
      newKey: sugg.key,
      current: cur && curVal !== null && !sameValue(curVal, s.value) ? { value: curVal, status: cur.status, source: cur.source } : null,
    };
  });
  // Plan figures a quote total could support: any dollar fact.
  const usdFacts = facts.filter((f) => f.unit === "USD").map((f) => ({ key: f.key, label: f.label }));
  return {
    doc,
    extraction: { id: extraction.id, docType, status: extraction.status, summary: (data as { document_summary?: string }).document_summary ?? "", notes: (data as { notes?: string[] }).notes ?? [] },
    rows,
    person: suggestPerson(docType, data),
    checks: (extraction.validation as unknown as Check[] | null) ?? [],
    usdFacts,
  };
}

export interface ReviewDecision {
  id: string;
  accept: boolean;
  key: string;
  label: string;
  value: string;
  unit: string | null;
  page: number | null;
  /** True when the owner edited the extracted value. */
  edited: boolean;
}

export async function applyReview(
  user: SessionUser,
  planId: string,
  docId: string,
  decisions: ReviewDecision[],
  person: { accept: boolean; name: string; kind: "OWNER" | "MANAGER" | "EMPLOYEE" | "ADVISOR"; background: string } | null,
) {
  if (user.role !== "OWNER") forbidden();
  const { doc } = await docFor(user, planId, docId);
  const extraction = await prisma.extraction.findFirst({ where: { documentId: doc.id }, orderBy: { createdAt: "desc" } });
  if (!extraction) notFound();

  const pages = await prisma.documentPage.findMany({ where: { documentId: doc.id }, select: { id: true, pageNumber: true } });
  const pageId = new Map(pages.map((p) => [p.pageNumber, p.id]));
  const accepted = decisions.filter((d) => d.accept && FACT_KEY_RE.test(d.key) && d.value.trim());
  for (const d of accepted) {
    await upsertFacts(
      planId,
      [
        {
          key: d.key,
          label: d.label.slice(0, 200),
          value: d.value.trim().slice(0, 2000),
          unit: d.unit,
          status: "confirmed",
          // An edited value is the owner's correction; the page link is kept for reference.
          source: d.edited ? "OWNER" : "DOCUMENT",
          documentPageId: d.page ? (pageId.get(d.page) ?? null) : null,
        },
      ],
      user.id,
    );
  }
  if (person?.accept && person.name.trim()) {
    await savePeople(planId, [{ kind: person.kind, name: person.name.trim(), background: person.background.trim().slice(0, 4000) }]);
  }
  const anything = accepted.length > 0 || !!person?.accept;
  await prisma.extraction.update({ where: { id: extraction.id }, data: { status: anything ? "CONFIRMED" : "REJECTED", reviewedById: user.id, reviewedAt: new Date() } });
  await prisma.document.update({ where: { id: doc.id }, data: { status: "REVIEWED" } });
  await audit(user, "document.review", "Document", doc.id, { accepted: accepted.map((d) => d.key), person: person?.accept ? person.name : null });
  return { accepted: accepted.length, person: !!person?.accept };
}
