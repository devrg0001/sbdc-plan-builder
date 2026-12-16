import { maskIdentifiers } from "@/lib/redact";

/**
 * Keeps personal identifiers out of web searches. Research queries are about industries, places
 * and competitors, so a query may never carry a person's name, an email address, a phone number,
 * a street address, an SSN or an EIN. Identifiers are removed; a query that names a person is
 * refused outright, because removing the name usually changes what is being asked.
 */
export interface QueryCheck {
  ok: boolean;
  query: string;
  removed: string[];
  reason?: string;
}

const EMAIL = /[\w.+-]+@[\w-]+\.[\w.-]+/g;
const PHONE = /(?:\+?1[\s.-]?)?\(?\b\d{3}\)?[\s.-]?\d{3}[\s.-]?\d{4}\b/g;
const STREET = /\b\d{1,6}\s+(?:[NSEW]\.?\s+)?(?:[A-Z][a-z]+\.?\s+){1,4}(?:Street|St|Avenue|Ave|Road|Rd|Boulevard|Blvd|Drive|Dr|Lane|Ln|Way|Court|Ct|Place|Pl|Highway|Hwy|Pike|Terrace|Circle)\b\.?/gi;
const LONG_DIGITS = /\b\d{9,}\b/g;

function escape(s: string) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function checkQuery(raw: string, people: string[]): QueryCheck {
  const removed: string[] = [];
  let q = raw.replace(/\s+/g, " ").trim().slice(0, 300);

  for (const name of people) {
    const parts = name.trim().split(/\s+/).filter((p) => p.length > 1);
    if (!parts.length) continue;
    const full = new RegExp(`\\b${parts.map(escape).join("\\s+")}\\b`, "i");
    // A last name alone counts too, unless it is also an ordinary word in the query's sense
    // (we can't tell), so only names of 4+ letters are checked on their own.
    const last = parts.length > 1 && parts[parts.length - 1].length >= 4 ? new RegExp(`\\b${escape(parts[parts.length - 1])}\\b`, "i") : null;
    if (full.test(q) || (last && last.test(q))) {
      return { ok: false, query: "", removed: [], reason: "Research queries can't include people's names. Search for the business, industry or place instead." };
    }
  }

  const masked = maskIdentifiers(q);
  if (masked.masked) {
    removed.push("tax or social security number");
    q = masked.text.replace(/X{2,}[-X\d]*/g, "");
  }
  for (const [re, label] of [[EMAIL, "email address"], [PHONE, "phone number"], [STREET, "street address"], [LONG_DIGITS, "long number"]] as const) {
    if (re.test(q)) {
      removed.push(label);
      q = q.replace(re, " ");
    }
    re.lastIndex = 0;
  }
  q = q.replace(/\s+/g, " ").replace(/\s+([,.;])/g, "$1").trim();
  if (q.length < 4) return { ok: false, query: "", removed, reason: "Nothing searchable was left after removing personal details." };
  return { ok: true, query: q, removed };
}
