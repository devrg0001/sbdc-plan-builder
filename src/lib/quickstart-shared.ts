/**
 * Quick start: shared types and pure helpers (no DB, no network), used by the server lookup,
 * the review screen and the unit tests.
 *
 * Everything the quick start suggests (read from what the owner typed, from a file they dropped,
 * or found on the web) is a *suggestion* until the owner checks it. Each detail keeps where it
 * came from; web details keep the page they were found on.
 */

export type DetailSource = "OWNER" | "DOCUMENT" | "RESEARCH";

export interface DetailSourcePage {
  url: string;
  title: string | null;
  snippet: string;
}

export interface Detail {
  key: string;
  label: string;
  value: string;
  source: DetailSource;
  /** File name, for details read from an upload. */
  file?: string | null;
  /** Pages a web detail was found on (at least one; uncited web lines are dropped). */
  pages?: DetailSourcePage[];
}

/** What the owner decided for each suggested detail on the review screen. */
export type DetailDecision = "confirmed" | "later" | "wrong";

/** The only plan facts the quick start may fill. Keys match the rubric's required facts. */
export const DETAIL_KEYS = {
  "business.address": "business address",
  "business.phone": "business phone",
  "business.email": "business email",
  "business.website": "website",
  "business.start_date": "date the business started",
  "operations.hours": "hours of operation",
  "offering.description": "products and services",
  "market.service_area": "service area",
  "market.primary_customer": "primary customers",
} as const;
export type DetailKey = keyof typeof DETAIL_KEYS;
export const isDetailKey = (k: string): k is DetailKey => Object.hasOwn(DETAIL_KEYS, k);

/** Web lookup lines → fact keys. WHAT_IT_DOES feeds the "what does the business do" field. */
export const WEB_LINE_KEYS: Record<string, DetailKey | "what_it_does"> = {
  WHAT_IT_DOES: "what_it_does",
  STARTED: "business.start_date",
  ADDRESS: "business.address",
  PHONE: "business.phone",
  EMAIL: "business.email",
  WEBSITE: "business.website",
  HOURS: "operations.hours",
  PRODUCTS: "offering.description",
  SERVICE_AREA: "market.service_area",
  CUSTOMERS: "market.primary_customer",
};

export type FoundStatus = "yes" | "no" | "unsure";

export interface ParsedLookup {
  found: FoundStatus;
  whatItDoes: { value: string; pages: number[] } | null;
  lines: { key: DetailKey; value: string; pages: number[] }[];
}

const CITE_MARK = /\{\{src:(\d+)\}\}/g;

/**
 * Parses the lookup answer. The answer is text with {{src:N}} markers (N = index into the
 * sources list) appended after each cited passage. Lines look like `KEY: value`. A detail
 * line with no source on it is dropped: nothing reaches the owner that a page didn't say.
 */
export function parseLookup(text: string): ParsedLookup {
  let found: FoundStatus = "unsure";
  let whatItDoes: ParsedLookup["whatItDoes"] = null;
  const lines: ParsedLookup["lines"] = [];
  const seen = new Set<string>();
  for (const raw of text.split(/\n+/)) {
    const pages = [...new Set([...raw.matchAll(CITE_MARK)].map((m) => Number(m[1])))];
    const line = raw.replace(CITE_MARK, "").replace(/^[\s*\-•]+/, "").replace(/\*\*/g, "").trim();
    const m = /^([A-Z_]{4,14})\s*:\s*(.+)$/.exec(line);
    if (!m) continue;
    const [, tag, rest] = m;
    const value = rest.replace(/\s+/g, " ").replace(/\s+([,.;])/g, "$1").trim().slice(0, 600);
    if (tag === "FOUND") {
      const v = value.toLowerCase();
      found = v.startsWith("yes") ? "yes" : v.startsWith("no") ? "no" : "unsure";
      continue;
    }
    const key = WEB_LINE_KEYS[tag];
    if (!key || !pages.length || !value || /^(unknown|not found|n\/a|none|not listed)\b/i.test(value)) continue;
    if (key === "what_it_does") {
      if (!whatItDoes) whatItDoes = { value, pages };
      continue;
    }
    if (seen.has(key)) continue;
    seen.add(key);
    lines.push({ key, value, pages });
  }
  return { found, whatItDoes, lines };
}

/** The stage a lookup suggests: a business with a past start date is already operating. */
export function stageFromStart(start: string | null | undefined, now = new Date()): "EXISTING" | null {
  const y = start ? /\b(19|20)\d{2}\b/.exec(start)?.[0] : null;
  return y && Number(y) < now.getFullYear() ? "EXISTING" : null;
}

/** Normalises a website value to an https URL, or null when it isn't one. */
export function normaliseUrl(v: string): string | null {
  const s = v.trim().replace(/[).,;]+$/, "");
  const withScheme = /^https?:\/\//i.test(s) ? s : /^[\w-]+(\.[\w-]+)+(\/\S*)?$/.test(s) ? `https://${s}` : null;
  if (!withScheme) return null;
  try {
    const u = new URL(withScheme);
    return u.protocol === "https:" || u.protocol === "http:" ? u.toString() : null;
  } catch {
    return null;
  }
}
