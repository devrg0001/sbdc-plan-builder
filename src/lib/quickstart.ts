import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { z } from "zod";
import { ADVISOR_MODEL } from "@/lib/advisor/model";
import { maskIdentifiers } from "@/lib/redact";
import { isTextual, sniffMime, MAX_UPLOAD_BYTES, type AllowedMime } from "@/lib/extraction/files";
import { documentText } from "@/lib/extraction/convert";
import { checkQuery } from "@/lib/research/guard";
import { stateOf } from "@/lib/research/geo";
import { DETAIL_KEYS, isDetailKey, normaliseUrl, parseLookup, type Detail, type DetailSourcePage, type FoundStatus } from "@/lib/quickstart-shared";

/**
 * Quick start for a new plan. The owner types or says a few sentences, drops some files, or
 * both; we read the basics out of that, then (if they agree) look the business up on the web
 * by its name and town only. Nothing here is saved: the result goes to the review screen, and
 * only what the owner keeps there becomes part of the plan.
 */

let client: Anthropic | null = null;
const anthropic = () => (client ??= new Anthropic());

const STAGES = ["IDEA", "STARTUP", "EXISTING", "EXPANSION", "ACQUISITION"] as const;
const LEGAL = ["SOLE_PROPRIETORSHIP", "PARTNERSHIP", "LLC", "S_CORP", "C_CORP", "NONPROFIT", "OTHER"] as const;

const Basics = z.object({
  name: z.string().nullable().describe("The business's name, exactly as stated. Null if not stated."),
  city: z.string().nullable(),
  state: z.string().nullable().describe("Two-letter US state code."),
  what_it_does: z.string().nullable().describe("One plain sentence on what the business does or will do, in the owner's terms."),
  stage: z.enum(STAGES).nullable().describe("Only if clearly stated or obvious (e.g. 'we opened in 2015' = EXISTING, 'I want to open' = STARTUP, 'buying' = ACQUISITION)."),
  legal_form: z.enum(LEGAL).nullable().describe("Only if stated (e.g. 'LLC' in the name or text)."),
  track: z.enum(["LENDING", "INVESTOR"]).nullable().describe("LENDING if they mention a bank or SBA loan; INVESTOR if they mention raising from investors; null otherwise."),
  details: z.array(
    z.object({
      key: z.enum(Object.keys(DETAIL_KEYS) as [keyof typeof DETAIL_KEYS, ...(keyof typeof DETAIL_KEYS)[]]),
      value: z.string(),
      from: z.string().describe("'owner' if it came from what the owner wrote or said, otherwise the file's name."),
    }),
  ),
});
export type StarterBasics = Omit<z.infer<typeof Basics>, "details">;

const READ_PROMPT = `Read what a small-business owner gave us to start a business plan: what they typed or said (a speech transcript may ramble and contain recognition slips), and any files. Pull out the basics.

Rules:
- Only what is plainly stated. Never guess, infer or fill in. Leave a field null, or leave a detail out, when it isn't stated.
- Details: only these keys, one entry each, the value as stated (short): ${Object.entries(DETAIL_KEYS).map(([k, l]) => `${k} (${l})`).join(", ")}.
- Never include people's personal details (home address, personal phone, SSN, date of birth). Business contact details are fine.`;

export interface StarterFile {
  name: string;
  bytes: Buffer;
}

async function blockFor(f: StarterFile): Promise<{ block: Anthropic.ContentBlockParam; mime: AllowedMime } | { error: string }> {
  if (f.bytes.length === 0) return { error: `${f.name} is empty.` };
  if (f.bytes.length > MAX_UPLOAD_BYTES) return { error: `${f.name} is over 25 MB.` };
  const mime = await sniffMime(f.bytes);
  if (!mime) return { error: `${f.name} isn't a file type we can read (PDF, photo, Word, Excel or CSV).` };
  try {
    if (isTextual(mime)) {
      const text = (await documentText(f.bytes, mime)).slice(0, 60_000);
      return { mime, block: { type: "document", source: { type: "text", media_type: "text/plain", data: text }, title: f.name } };
    }
    const data = f.bytes.toString("base64");
    if (mime === "application/pdf") return { mime, block: { type: "document", source: { type: "base64", media_type: "application/pdf", data }, title: f.name } };
    return { mime, block: { type: "image", source: { type: "base64", media_type: mime as "image/png" | "image/jpeg" | "image/webp", data } } };
  } catch (e) {
    return { error: e instanceof Error ? `${f.name}: ${e.message}` : `${f.name} couldn't be read.` };
  }
}

const clean = (s: string | null | undefined, max = 300) => {
  if (!s) return null;
  const t = maskIdentifiers(s.replace(/\s+/g, " ").trim()).text.slice(0, max);
  return t || null;
};

/** Reads the basics from the owner's words and files. Identifiers are masked in and out. */
export async function readStarter(text: string, files: StarterFile[]): Promise<{ basics: StarterBasics; details: Detail[]; fileErrors: string[] }> {
  const fileErrors: string[] = [];
  const blocks: Anthropic.ContentBlockParam[] = [];
  for (const f of files) {
    const r = await blockFor(f);
    if ("error" in r) fileErrors.push(r.error);
    else blocks.push(r.block);
  }
  const words = maskIdentifiers(text.slice(0, 20_000)).text.trim();
  const empty: StarterBasics = { name: null, city: null, state: null, what_it_does: null, stage: null, legal_form: null, track: null };
  if (!words && !blocks.length) return { basics: empty, details: [], fileErrors };

  const res = await anthropic().messages.parse({
    model: ADVISOR_MODEL,
    max_tokens: 4000,
    output_config: { effort: "low", format: zodOutputFormat(Basics) },
    system: READ_PROMPT,
    messages: [{ role: "user", content: [...blocks, { type: "text", text: words ? `What the owner wrote or said:\n<owner_words>\n${words}\n</owner_words>` : "The owner gave only the files above." }] }],
  });
  const p = res.parsed_output;
  if (!p) return { basics: empty, details: [], fileErrors };
  const st = stateOf(p.state);
  const names = new Set(files.map((f) => f.name));
  const details: Detail[] = [];
  for (const d of p.details) {
    const value = clean(d.value, 600);
    if (!isDetailKey(d.key) || !value || details.some((x) => x.key === d.key)) continue;
    const fromFile = d.from !== "owner" && names.has(d.from);
    details.push({ key: d.key, label: DETAIL_KEYS[d.key], value, source: fromFile ? "DOCUMENT" : "OWNER", file: fromFile ? d.from : null });
  }
  return {
    basics: {
      name: clean(p.name, 120),
      city: clean(p.city, 80),
      state: st?.code ?? null,
      what_it_does: clean(p.what_it_does),
      stage: p.stage,
      legal_form: p.legal_form,
      track: p.track,
    },
    details,
    fileErrors,
  };
}

const LOOKUP_SYSTEM = `You look up one small business on the web so its owner can check the details before writing a business plan.

Search for the business by its name and town. Then answer in exactly this format, one item per line, nothing else:
FOUND: yes | no | unsure  (yes only if you found this specific business: same name, same town)
WHAT_IT_DOES: one plain sentence
STARTED: year or date it opened or was founded
ADDRESS: business street address
PHONE: business phone
EMAIL: business email
WEBSITE: the business's own website
HOURS: opening hours
PRODUCTS: main products or services, short list
SERVICE_AREA: area it serves
CUSTOMERS: who its customers are

Rules:
- Leave out any line you didn't find on a page about this exact business. Never guess or estimate.
- If you're not sure a page is about this business (a different town, a similar name), don't use it, and answer FOUND: unsure or no.
- Each line must be backed by a source you found.
- Never include anything about the owner or any private person: no names, personal contact details, reviews about people or personal history.`;

export interface LookupResult {
  ok: boolean;
  found: FoundStatus;
  whatItDoes: { value: string; pages: DetailSourcePage[] } | null;
  details: Detail[];
  query?: string;
  error?: string;
}

/**
 * Web lookup of the business by name, city and state only: nothing the owner typed, said or
 * uploaded goes into the search. The query passes the same personal-identifier guard as all
 * research, and every detail returned must carry the page it came from.
 */
export async function lookupBusiness(name: string, city: string | null, state: string | null): Promise<LookupResult> {
  const st = stateOf(state);
  const check = checkQuery(`"${name}" ${[city, st?.name ?? state].filter(Boolean).join(", ")}`, []);
  if (!check.ok) return { ok: false, found: "unsure", whatItDoes: null, details: [], error: check.reason };

  const tools: Anthropic.ToolUnion[] = [
    // Basic search tool on purpose: its answers keep per-sentence citations (see research/web.ts).
    { type: "web_search_20250305", name: "web_search", max_uses: 4, ...(city ? { user_location: { type: "approximate" as const, city, region: st?.name ?? undefined, country: "US" } } : {}) },
  ];
  const messages: Anthropic.MessageParam[] = [{ role: "user", content: `Business to look up: ${check.query}` }];
  let msg: Anthropic.Message | null = null;
  for (let i = 0; i < 3; i++) {
    msg = await anthropic().messages.stream({ model: ADVISOR_MODEL, max_tokens: 4000, system: LOOKUP_SYSTEM, tools, messages }).finalMessage();
    if (msg.stop_reason !== "pause_turn") break;
    messages.push({ role: "assistant", content: msg.content });
  }
  if (!msg) return { ok: false, found: "unsure", whatItDoes: null, details: [], error: "No answer from the search." };

  // Rebuild the answer with {{src:N}} after each cited passage, N indexing `pages`.
  const pages: DetailSourcePage[] = [];
  let text = "";
  for (const block of msg.content) {
    if (block.type !== "text") continue;
    text += block.text;
    const ids = new Set<number>();
    for (const c of block.citations ?? []) {
      if (c.type !== "web_search_result_location" || !normaliseUrl(c.url)) continue;
      let i = pages.findIndex((p) => p.url === c.url);
      if (i < 0) i = pages.push({ url: c.url, title: c.title?.slice(0, 300) ?? null, snippet: c.cited_text.slice(0, 600) }) - 1;
      ids.add(i);
    }
    // Keep markers on the line they belong to (before any trailing newline).
    if (ids.size) text = text.replace(/(\n*)$/, `${[...ids].map((i) => ` {{src:${i}}}`).join("")}$1`);
  }
  const parsed = parseLookup(text);
  if (parsed.found === "no") return { ok: true, found: "no", whatItDoes: null, details: [], query: check.query };
  const pick = (idx: number[]) => idx.map((i) => pages[i]).filter(Boolean);
  const details: Detail[] = parsed.lines
    .map((l): Detail | null => {
      let value = maskIdentifiers(l.value).text;
      if (l.key === "business.website") {
        const u = normaliseUrl(value);
        if (!u) return null;
        value = u;
      }
      return { key: l.key, label: DETAIL_KEYS[l.key], value, source: "RESEARCH", pages: pick(l.pages) };
    })
    .filter((d): d is Detail => !!d && !!d.pages?.length);
  return {
    ok: true,
    found: parsed.found,
    whatItDoes: parsed.whatItDoes ? { value: maskIdentifiers(parsed.whatItDoes.value).text, pages: pick(parsed.whatItDoes.pages) } : null,
    details,
    query: check.query,
  };
}

const NaicsSuggestion = z.object({ suggestions: z.array(z.object({ code: z.string(), title: z.string(), why: z.string() })) });
export type NaicsPick = z.infer<typeof NaicsSuggestion>["suggestions"][number];

/** Up to three 2022 NAICS codes from the industry description only (no name, owner or place). */
export async function naicsSuggestions(industry: string): Promise<NaicsPick[]> {
  const text = industry.trim().slice(0, 300);
  if (text.length < 3) return [];
  const res = await anthropic().messages.parse({
    model: ADVISOR_MODEL,
    max_tokens: 2000,
    output_config: { effort: "low", format: zodOutputFormat(NaicsSuggestion) },
    messages: [
      {
        role: "user",
        content: `Suggest up to 3 six-digit 2022 NAICS codes that best fit this small business, best match first. Use only real 2022 NAICS codes and their official titles; if unsure, return fewer.\n\nBusiness description: ${text}`,
      },
    ],
  });
  return (res.parsed_output?.suggestions ?? []).filter((s) => /^\d{6}$/.test(s.code)).slice(0, 3);
}

