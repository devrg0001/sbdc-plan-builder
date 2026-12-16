import ExcelJS from "exceljs";
import { fetchCached, SourceUnavailable } from "./http";

/**
 * SBA small business size standards, read from the table SBA publishes (its support page links
 * the current spreadsheet). The same table doubles as the list of valid 6-digit NAICS codes.
 */
const PAGE = "https://www.sba.gov/document/support-table-size-standards";
const FALLBACK = "https://cdn.www.sba.gov/app/uploads/2023/06/23215847/Table%20of%20Size%20Standards_Effective%20March%2017%2C%202023_.xlsx";

export interface SizeStandard {
  naics: string;
  title: string;
  receiptsMillions: number | null;
  employees: number | null;
  footnote: string | null;
}

let cache: { url: string; title: string; rows: Map<string, SizeStandard> } | null = null;

async function tableUrl() {
  try {
    const html = (await fetchCached(PAGE, { ttlDays: 30 })).toString("utf8");
    const m = html.match(/href="(https:\/\/[^"]+\.xlsx)[^"]*"/i);
    return m ? m[1] : FALLBACK;
  } catch {
    return FALLBACK;
  }
}

const num = (v: unknown) => {
  if (typeof v === "number") return v;
  const n = Number(String(v ?? "").replace(/[$,\s]/g, ""));
  return Number.isFinite(n) && String(v ?? "").trim() !== "" ? n : null;
};

export async function sizeStandardsTable() {
  if (cache) return cache;
  const url = await tableUrl();
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load((await fetchCached(url, { ttlDays: 90 })) as unknown as ArrayBuffer);
  const ws = wb.worksheets.find((w) => /table/i.test(w.name)) ?? wb.worksheets[1];
  if (!ws) throw new SourceUnavailable("The SBA size standards table has an unexpected layout.");
  const rows = new Map<string, SizeStandard>();
  ws.eachRow((row) => {
    const v = row.values as unknown[];
    const code = String(v[1] ?? "").trim();
    if (!/^\d{6}$/.test(code)) return;
    rows.set(code, {
      naics: code,
      title: String(v[2] ?? "").replace(/\s+/g, " ").trim(),
      receiptsMillions: num(v[3]),
      employees: num(v[4]),
      footnote: v[5] ? String(v[5]).trim() : null,
    });
  });
  const effective = decodeURIComponent(url).match(/Effective ([A-Za-z]+ \d{1,2}, \d{4})/)?.[1];
  cache = { url, title: `SBA Table of Small Business Size Standards${effective ? `, effective ${effective}` : ""}`, rows };
  return cache;
}

export async function sizeStandard(naics: string) {
  const t = await sizeStandardsTable();
  return { standard: t.rows.get(naics.trim()) ?? null, source: { url: PAGE, title: t.title, publisher: "U.S. Small Business Administration" } };
}

/** Valid 6-digit NAICS code? Returns its official title, or close matches by prefix. */
export async function validateNaics(code: string) {
  const t = await sizeStandardsTable();
  const c = code.trim();
  const hit = t.rows.get(c);
  if (hit) return { valid: true as const, title: hit.title };
  const prefix = c.slice(0, Math.min(4, c.length));
  return { valid: false as const, suggestions: [...t.rows.values()].filter((r) => r.naics.startsWith(prefix)).slice(0, 8).map((r) => ({ code: r.naics, title: r.title })) };
}

export async function searchNaics(words: string) {
  const t = await sizeStandardsTable();
  const terms = words.toLowerCase().split(/\W+/).filter((w) => w.length > 2);
  return [...t.rows.values()]
    .map((r) => ({ r, score: terms.filter((w) => r.title.toLowerCase().includes(w)).length }))
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 8)
    .map((x) => ({ code: x.r.naics, title: x.r.title }));
}
