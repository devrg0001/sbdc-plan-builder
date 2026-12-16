import "server-only";
import { createHash } from "node:crypto";
import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { prisma } from "@/lib/db";
import { blobStore } from "@/lib/storage";
import { read } from "@/lib/advisor/prompts";
import { ADVISOR_MODEL } from "@/lib/advisor/model";
import { saveExtraction } from "./save";
import { isTextual } from "./files";
import { documentText } from "./convert";
import { Classification, DOC_TYPES, isDocType, SCHEMAS, type DocType, type ExtractionData } from "./doc-types";

/** An error the worker should not retry; `message` is shown to the owner. */
export class PermanentFailure extends Error {}

function prompt(name: string) {
  const s = read(`extraction/${name}.md`);
  if (!s) throw new Error(`Missing prompt extraction/${name}.md`);
  return s;
}

export function extractionPromptVersion(docType: DocType) {
  return createHash("sha256").update(prompt("common")).update(prompt(docType)).update(ADVISOR_MODEL).digest("hex").slice(0, 12);
}

async function fileBlock(bytes: Buffer, mime: string, title: string): Promise<Anthropic.ContentBlockParam> {
  // Word, Excel and CSV go as plain text converted in code (identifiers already masked).
  if (isTextual(mime)) return { type: "document", source: { type: "text", media_type: "text/plain", data: await documentText(bytes, mime) }, title };
  const data = bytes.toString("base64");
  if (mime === "application/pdf") return { type: "document", source: { type: "base64", media_type: "application/pdf", data } };
  return { type: "image", source: { type: "base64", media_type: mime as "image/png" | "image/jpeg" | "image/webp", data } };
}

let client: Anthropic | null = null;
const anthropic = () => (client ??= new Anthropic());

async function classify(block: Anthropic.ContentBlockParam): Promise<DocType> {
  const res = await anthropic().messages.parse({
    model: ADVISOR_MODEL,
    max_tokens: 2000,
    output_config: { effort: "low", format: zodOutputFormat(Classification) },
    messages: [{ role: "user", content: [block, { type: "text", text: prompt("classify") }] }],
  });
  return res.parsed_output?.doc_type ?? "other";
}

async function extract(block: Anthropic.ContentBlockParam, docType: DocType, pageCount: number | null): Promise<ExtractionData> {
  const res = await anthropic().messages.parse({
    model: ADVISOR_MODEL,
    max_tokens: 16000,
    thinking: { type: "adaptive" },
    output_config: { effort: "medium", format: zodOutputFormat(SCHEMAS[docType]) },
    system: `${prompt("common")}\n\n${prompt(docType)}`,
    messages: [
      {
        role: "user",
        content: [block, { type: "text", text: `Extract this document.${pageCount ? ` It has ${pageCount} page${pageCount === 1 ? "" : "s"}.` : " It was converted from a Word, Excel or CSV file, so it has no pages: set every page to null."}` }],
      },
    ],
  });
  if (res.stop_reason === "refusal") throw new PermanentFailure("This document couldn't be read automatically. You can still enter its figures by answering the advisor.");
  if (res.stop_reason === "max_tokens" || !res.parsed_output) throw new Error(`Extraction incomplete (stop_reason ${res.stop_reason})`);
  return res.parsed_output as ExtractionData;
}

/** Worker job: classify (unless the owner said what it is), extract, check in code, save for review. */
export async function extractDocument(documentId: string) {
  const doc = await prisma.document.findUnique({ where: { id: documentId } });
  if (!doc) return; // deleted while queued
  try {
    const bytes = await blobStore().get(doc.storageKey);
    const block = await fileBlock(bytes, doc.mimeType, doc.filename);
    const docType = isDocType(doc.declaredType) ? doc.declaredType : await classify(block);
    if (!(DOC_TYPES as readonly string[]).includes(docType)) throw new Error(`Bad doc type ${docType}`);
    const data = await extract(block, docType, doc.pageCount);
    await saveExtraction(doc.id, docType, extractionPromptVersion(docType), data, doc.pageCount);
  } catch (e) {
    if (e instanceof Anthropic.BadRequestError) {
      throw new PermanentFailure("This file couldn't be processed. If it's a scan, try a clearer copy, or a PDF instead of a photo.");
    }
    throw e;
  }
}

export async function markFailed(documentId: string, message: string) {
  await prisma.document.updateMany({ where: { id: documentId }, data: { status: "FAILED", error: message } });
}
