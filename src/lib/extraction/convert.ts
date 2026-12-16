/**
 * Converts Word, Excel and CSV uploads to plain text for reading. Done in code on the server:
 * the original file stays in private storage, and SSNs/EINs are masked in the text before it
 * goes anywhere.
 */
import JSZip from "jszip";
import ExcelJS from "exceljs";
import { maskIdentifiers } from "@/lib/redact";
import { CSV_MIME, DOCX_MIME, UnreadableFile, XLSX_MIME } from "./files";

/** Enough for a multi-year P&L or a long lease; beyond this the owner should upload the relevant part. */
export const MAX_TEXT_CHARS = 300_000;
const MAX_ROWS_PER_SHEET = 3000;

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
const decode = (s: string) =>
  s.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (m, e: string) =>
    e[0] === "#" ? String.fromCodePoint(e[1].toLowerCase() === "x" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)) : (ENTITIES[e] ?? m),
  );

/** Text of a run of WordprocessingML: text, tabs and breaks, in document order. */
function runsText(xml: string): string {
  let out = "";
  for (const m of xml.matchAll(/<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>|<w:tab\/>|<w:br\/>|<w:cr\/>/g)) {
    if (m[1] !== undefined) out += decode(m[1]);
    else out += m[0] === "<w:tab/>" ? "\t" : "\n";
  }
  return out;
}

export async function docxText(b: Buffer): Promise<string> {
  const zip = await JSZip.loadAsync(b);
  const xml = await zip.file("word/document.xml")?.async("string");
  if (!xml) throw new UnreadableFile("This Word file has no document body.");
  const body = xml.replace(/^[\s\S]*?<w:body>/, "").replace(/<\/w:body>[\s\S]*$/, "");
  const lines: string[] = [];
  // Tables become pipe-separated rows; everything else is one line per paragraph.
  for (const m of body.matchAll(/<w:tbl>([\s\S]*?)<\/w:tbl>|<w:p[\s>][\s\S]*?<\/w:p>|<w:p\/>/g)) {
    if (m[1] !== undefined) {
      for (const row of m[1].matchAll(/<w:tr[\s>][\s\S]*?<\/w:tr>/g)) {
        const cells = [...row[0].matchAll(/<w:tc>([\s\S]*?)<\/w:tc>/g)].map((c) => runsText(c[1]).replace(/\s+/g, " ").trim());
        lines.push(`| ${cells.join(" | ")} |`);
      }
      lines.push("");
    } else {
      const isListItem = /<w:numPr>/.test(m[0]);
      const t = runsText(m[0]);
      lines.push(isListItem && t.trim() ? `- ${t}` : t);
    }
  }
  return lines.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

function cellText(v: ExcelJS.CellValue): string {
  if (v === null || v === undefined) return "";
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (typeof v === "object") {
    if ("result" in v) return cellText(v.result as ExcelJS.CellValue); // formula: use the cached result
    if ("richText" in v) return v.richText.map((r) => r.text).join("");
    if ("text" in v) return String(v.text);
    if ("error" in v) return String(v.error);
    return "";
  }
  return String(v);
}

const csvCell = (s: string) => (/[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);

export async function xlsxText(b: Buffer): Promise<string> {
  const wb = new ExcelJS.Workbook();
  try {
    await wb.xlsx.load(b as unknown as ArrayBuffer);
  } catch {
    throw new UnreadableFile("This Excel file couldn't be opened. If it's password-protected, remove the password and upload it again.");
  }
  const parts: string[] = [];
  wb.eachSheet((ws) => {
    if (ws.state && ws.state !== "visible") return;
    const rows: string[] = [];
    ws.eachRow({ includeEmpty: false }, (row) => {
      if (rows.length >= MAX_ROWS_PER_SHEET) return;
      const values = (row.values as ExcelJS.CellValue[]).slice(1).map(cellText);
      while (values.length && !values[values.length - 1]) values.pop();
      if (values.some((x) => x.trim())) rows.push(values.map(csvCell).join(","));
    });
    if (rows.length) parts.push(`## Sheet: ${ws.name}\n${rows.join("\n")}`);
  });
  if (!parts.length) throw new UnreadableFile("This spreadsheet is empty.");
  return parts.join("\n\n");
}

export function csvText(b: Buffer): string {
  return new TextDecoder("utf-8").decode(b).replace(/^﻿/, "").trim();
}

/** Plain text of a Word, Excel or CSV upload, with SSNs/EINs masked. */
export async function documentText(b: Buffer, mime: string): Promise<string> {
  const raw = mime === DOCX_MIME ? await docxText(b) : mime === XLSX_MIME ? await xlsxText(b) : mime === CSV_MIME ? csvText(b) : null;
  if (raw === null) throw new Error(`Not a text document: ${mime}`);
  if (!raw.trim()) throw new UnreadableFile("This file has no text in it.");
  if (raw.length > MAX_TEXT_CHARS) throw new UnreadableFile(`This file is too long to read in one go (${raw.length.toLocaleString("en-US")} characters). Upload just the sheet or pages that matter.`);
  return maskIdentifiers(raw).text;
}
