import { PDFDocument } from "pdf-lib";
import JSZip from "jszip";

export const MAX_UPLOAD_BYTES = 25 * 1024 * 1024;
/** The model reads up to 100 PDF pages per request. */
export const MAX_PDF_PAGES = 100;

export const DOCX_MIME = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
export const XLSX_MIME = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
export const CSV_MIME = "text/csv";

export type AllowedMime = "application/pdf" | "image/png" | "image/jpeg" | "image/webp" | typeof DOCX_MIME | typeof XLSX_MIME | typeof CSV_MIME;

/** Word, Excel and CSV files are converted to text on the server before they are read. */
export const isTextual = (mime: string) => mime === DOCX_MIME || mime === XLSX_MIME || mime === CSV_MIME;

const ZIP_MAGIC = Buffer.from([0x50, 0x4b, 0x03, 0x04]);

/**
 * Identifies the file from its bytes. The browser's claimed type and the extension are ignored.
 * Office files are zip archives, so they are told apart by the part that defines them.
 */
export async function sniffMime(b: Buffer): Promise<AllowedMime | null> {
  if (b.length >= 5 && b.subarray(0, 5).toString("latin1") === "%PDF-") return "application/pdf";
  if (b.length >= 8 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "image/png";
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (b.length >= 12 && b.subarray(0, 4).toString("latin1") === "RIFF" && b.subarray(8, 12).toString("latin1") === "WEBP") return "image/webp";
  if (b.length >= 4 && b.subarray(0, 4).equals(ZIP_MAGIC)) {
    try {
      const zip = await JSZip.loadAsync(b);
      if (zip.file("word/document.xml")) return DOCX_MIME;
      if (zip.file("xl/workbook.xml")) return XLSX_MIME;
    } catch {
      return null;
    }
    return null;
  }
  if (looksLikeCsv(b)) return CSV_MIME;
  return null;
}

/** UTF-8 text with no control bytes, whose first lines have a consistent delimiter. */
function looksLikeCsv(b: Buffer): boolean {
  if (b.includes(0)) return false;
  const text = new TextDecoder("utf-8", { fatal: false }).decode(b.subarray(0, 64 * 1024));
  if (text.includes("�")) return false;
  if (/[\u0001-\u0008\u000e-\u001f]/.test(text)) return false;
  const lines = text.replace(/^﻿/, "").split(/\r?\n/).filter((l) => l.trim()).slice(0, 10);
  if (lines.length < 2) return false;
  return [",", ";", "\t"].some((d) => lines.every((l) => l.includes(d)));
}

export class UnreadableFile extends Error {}

/** Page count (null for converted text files); rejects password-protected or broken PDFs with an owner-facing message. */
export async function countPages(b: Buffer, mime: AllowedMime): Promise<number | null> {
  if (isTextual(mime)) return null;
  if (mime !== "application/pdf") return 1;
  let doc: PDFDocument;
  let n: number;
  try {
    // pdf-lib accepts some broken files at load and fails later, so the count is inside the try too.
    doc = await PDFDocument.load(b, { ignoreEncryption: true, updateMetadata: false });
    n = doc.getPageCount();
  } catch {
    throw new UnreadableFile("This PDF couldn't be opened. It may be damaged; try exporting or scanning it again.");
  }
  if (doc.isEncrypted) throw new UnreadableFile("This PDF is password-protected. Remove the password (or print it to a new PDF) and upload it again.");
  if (n < 1) throw new UnreadableFile("This PDF has no pages.");
  if (n > MAX_PDF_PAGES) throw new UnreadableFile(`This PDF has ${n} pages; the limit is ${MAX_PDF_PAGES}. Upload just the pages that matter.`);
  return n;
}
