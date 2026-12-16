import { PDFDocument } from "pdf-lib";

export const MAX_UPLOAD_BYTES = 25 * 1024 * 1024;
/** The model reads up to 100 PDF pages per request. */
export const MAX_PDF_PAGES = 100;

export type AllowedMime = "application/pdf" | "image/png" | "image/jpeg" | "image/webp";

/** Identifies the file from its bytes. The browser's claimed type and the extension are ignored. */
export function sniffMime(b: Buffer): AllowedMime | null {
  if (b.length >= 5 && b.subarray(0, 5).toString("latin1") === "%PDF-") return "application/pdf";
  if (b.length >= 8 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "image/png";
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (b.length >= 12 && b.subarray(0, 4).toString("latin1") === "RIFF" && b.subarray(8, 12).toString("latin1") === "WEBP") return "image/webp";
  return null;
}

export class UnreadableFile extends Error {}

/** Page count; rejects password-protected or broken PDFs with an owner-facing message. */
export async function countPages(b: Buffer, mime: AllowedMime): Promise<number> {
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
