/**
 * Fact tokens. Drafts never contain literal figures, names or dates the owner gave us —
 * they contain {{fact:some.key}} tokens that are rendered from the Fact table. A token whose
 * fact is not CONFIRMED renders as a visible placeholder: [CONFIRM: label].
 * Pure module (no DB) so it can be unit-tested and used on client and server.
 */

export const TOKEN_RE = /\{\{fact:([a-z0-9_]+(?:\.[a-z0-9_]+)+)\}\}/g;
/** {{cite:ID}} marks a sentence's source; it prints as a numbered reference to the Sources appendix. */
export const CITE_RE = /\{\{cite:([a-z0-9]+)\}\}/g;
export const FACT_KEY_RE = /^[a-z0-9_]+(?:\.[a-z0-9_]+)+$/;

export type FactStatusLite = "NEEDED" | "PROPOSED" | "CONFIRMED" | "REJECTED";

export interface FactLite {
  key: string;
  label: string;
  value: unknown;
  unit?: string | null;
  status: FactStatusLite;
}

export function tokensIn(markdown: string): string[] {
  return [...new Set([...markdown.matchAll(TOKEN_RE)].map((m) => m[1]))];
}

export function formatFactValue(f: Pick<FactLite, "value" | "unit">, opts: { unit?: boolean } = {}): string {
  const v = f.value;
  if (v === null || v === undefined || v === "") return "";
  const numeric = typeof v === "number" ? v : typeof v === "string" && /^-?\d+(\.\d+)?$/.test(v.trim()) ? Number(v) : null;
  const usd = f.unit === "USD" || !!f.unit?.startsWith("USD/");
  const cents = usd && numeric !== null && !Number.isInteger(numeric);
  const s =
    numeric !== null
      ? numeric.toLocaleString("en-US", { minimumFractionDigits: cents ? 2 : 0, maximumFractionDigits: 2 })
      : typeof v === "string"
        ? v
        : JSON.stringify(v);
  // Text values ("Mon–Sat 6am–3pm", "SBA loan: 185,000; ...") carry their own wording.
  if (!f.unit || numeric === null) return s;
  if (usd) {
    const per = f.unit.startsWith("USD/") ? `/${f.unit.slice(4)}` : "";
    return `$${s}${opts.unit === false ? "" : per}`;
  }
  if (f.unit === "%") return `${s}%`;
  return opts.unit === false ? s : `${s} ${f.unit}`;
}

function escapeRe(s: string) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * True when the prose right after a token already states the unit, e.g. "{{fact:x}} years"
 * (unit "years") or "{{fact:y}} times per week" (unit "posts/week"). The token then renders
 * as the bare number so the unit isn't doubled.
 */
export function unitEchoed(unit: string | null | undefined, after: string): boolean {
  if (!unit || unit === "%" || unit === "USD") return false;
  const a = after.replace(/^[\s*_]+/, "").toLowerCase();
  const [head, per] = unit.toLowerCase().split("/");
  const first = head.startsWith("usd") ? "" : head.trim().split(/\s+/)[0].replace(/s$/, "");
  if (first && a.startsWith(first)) return true;
  if (per) {
    const p = escapeRe(per.trim());
    if (new RegExp(`^(?:[a-z]+\\s+){0,2}(?:per|a|an|each|/)\\s*${p}`).test(a)) return true;
  }
  return false;
}

export type Segment =
  | { kind: "text"; text: string }
  | { kind: "fact"; key: string; text: string; state: "confirmed" | "proposed" | "missing" };

/** Splits markdown into text and resolved-fact segments (used by the renderer and exporters). */
export function resolveTokens(markdown: string, facts: Map<string, FactLite>): Segment[] {
  const out: Segment[] = [];
  let last = 0;
  for (const m of markdown.matchAll(TOKEN_RE)) {
    if (m.index! > last) out.push({ kind: "text", text: markdown.slice(last, m.index) });
    const key = m[1];
    const f = facts.get(key);
    const end = m.index! + m[0].length;
    const text = f ? formatFactValue(f, { unit: !unitEchoed(f.unit, markdown.slice(end, end + 40)) }) : "";
    if (f && f.status === "CONFIRMED" && text) {
      out.push({ kind: "fact", key, text, state: "confirmed" });
    } else if (f && f.status === "PROPOSED" && text) {
      out.push({ kind: "fact", key, text, state: "proposed" });
    } else {
      out.push({ kind: "fact", key, text: `[CONFIRM: ${f?.label ?? key}]`, state: "missing" });
    }
    last = m.index! + m[0].length;
  }
  if (last < markdown.length) out.push({ kind: "text", text: markdown.slice(last) });
  return out;
}

/** Plain-text rendering (exports, previews). Unconfirmed facts become [CONFIRM: …] placeholders. */
export function renderPlain(markdown: string, facts: Map<string, FactLite>): string {
  return resolveTokens(markdown, facts)
    .map((s) => (s.kind === "text" ? s.text : s.state === "confirmed" ? s.text : s.state === "proposed" ? `[CONFIRM: ${s.text}]` : s.text))
    .join("");
}

export interface DraftCheck {
  unknownTokens: string[];
  /** Literal figures that should have been fact tokens (dollar amounts, percentages, wages, phone numbers). */
  literalFigures: string[];
  placeholders: string[];
  /** {{cite:ID}} markers that don't match a stored source. */
  unknownCites: string[];
}

const LITERAL_FIGURE_RES = [
  /\$\s?\d[\d,]*(?:\.\d+)?(?:\s?(?:k|K|m|M|million|thousand))?/g, // $1,500 / $7.50 / $2M
  /\b\d+(?:\.\d+)?\s?%/g, // 12%
  /\b\d{3}[-.\s]\d{3}[-.\s]\d{4}\b/g, // phone numbers
  /\b\d[\d,]{2,}\s?(?:sq\.?\s?ft|square feet)\b/gi, // 2,000 sq ft
];

/**
 * Validates a draft before saving: every token must reference an existing fact, and figures
 * must come through tokens rather than being typed into prose.
 */
export function checkDraft(markdown: string, knownKeys: Set<string>, knownCites: Set<string> = new Set()): DraftCheck {
  const stripped = markdown.replace(TOKEN_RE, "").replace(CITE_RE, "");
  const literalFigures = [...new Set(LITERAL_FIGURE_RES.flatMap((re) => [...stripped.matchAll(re)].map((m) => m[0].trim())))];
  return {
    unknownTokens: tokensIn(markdown).filter((k) => !knownKeys.has(k)),
    literalFigures,
    placeholders: [...stripped.matchAll(/\[CONFIRM:[^\]]*\]/g)].map((m) => m[0]),
    unknownCites: [...new Set([...markdown.matchAll(CITE_RE)].map((m) => m[1]))].filter((id) => !knownCites.has(id)),
  };
}

/**
 * Some required facts are collections satisfied by structured rows rather than a single Fact.
 * Returns the set of required-fact keys that count as confirmed.
 */
export function confirmedKeys(
  facts: FactLite[],
  people: { kind: string; confirmed: boolean }[],
  competitors: { confirmed: boolean }[] = [],
): Set<string> {
  const keys = new Set(facts.filter((f) => f.status === "CONFIRMED").map((f) => f.key));
  const has = (kind: string) => people.some((p) => p.kind === kind && p.confirmed);
  if (has("OWNER")) keys.add("people.owners");
  if (has("EMPLOYEE")) keys.add("people.employees");
  if (has("ADVISOR")) keys.add("people.advisors");
  if (competitors.filter((c) => c.confirmed).length >= 3) keys.add("competitors.confirmed");
  return keys;
}
