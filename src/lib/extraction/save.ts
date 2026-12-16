import "server-only";
import { prisma } from "@/lib/db";
import { maskDeep, validate, type DocType, type ExtractionData } from "./doc-types";

/**
 * Stores an extraction for review: masks identifiers, runs the arithmetic checks, and marks the
 * document ready. Used by the worker, so it must not import Next.js request APIs.
 */
export async function saveExtraction(documentId: string, docType: DocType, promptVersion: string, raw: ExtractionData, pageCount: number | null) {
  const data = maskDeep(raw);
  const checks = validate(docType, data, pageCount);
  await prisma.extraction.create({ data: { documentId, docType, promptVersion, data: data as object, validation: checks as unknown as object } });
  await prisma.document.update({ where: { id: documentId }, data: { docType, status: docType === "other" ? "REVIEWED" : "NEEDS_REVIEW", error: null } });
  return checks;
}
