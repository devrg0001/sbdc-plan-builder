import "server-only";
import type Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import { upsertFacts, savePeople, saveDraft, setCurrentSection, markNotApplicable, DraftRejected } from "@/lib/plan-service";
import { financialSummary } from "@/lib/finance/summary";
import { prisma } from "@/lib/db";
import { webResearch } from "@/lib/research/web";
import { marketSnapshot } from "@/lib/research/market";
import { searchNaics, validateNaics } from "@/lib/research/sba";
import { placesProvider } from "@/lib/research/places";
import { checkQuery } from "@/lib/research/guard";
import { SourceUnavailable } from "@/lib/research/http";

/**
 * Tools the advisor uses to change plan state. All arithmetic, validation and persistence
 * happens here in code; the model only proposes changes. Schemas are strict (all properties
 * required, nullable where optional) and re-validated with zod before running.
 */

const str = { type: "string" } as const;
const nstr = { type: ["string", "null"] } as const;
const nnum = { type: ["number", "null"] } as const;

type ToolDef = Anthropic.Beta.BetaTool;

export const TOOL_DEFS: ToolDef[] = [
  {
    name: "record_facts",
    description:
      "Save specific facts (names, figures, dates, terms, hours, prices) to the plan. Use status 'confirmed' only for what the owner stated in this conversation; use 'proposed' for anything you suggest, rephrase substantially, or calculate — the owner confirms those in the app.",
    strict: true,
    input_schema: {
      type: "object",
      additionalProperties: false,
      required: ["facts"],
      properties: {
        facts: {
          type: "array",
          items: {
            type: "object",
            additionalProperties: false,
            required: ["key", "label", "value", "unit", "status", "citation_id"],
            properties: {
              key: { type: "string", description: "Dotted key, e.g. lease.monthly_rent" },
              label: { type: "string", description: "Short human label, e.g. 'monthly rent'" },
              value: { type: "string", description: "Value as the owner gave it; bare number for amounts (e.g. '2400')" },
              unit: { ...nstr, description: "USD, %, sq ft, hours/week, months — or null" },
              status: { type: "string", enum: ["confirmed", "proposed"] },
              citation_id: { ...nstr, description: "For a figure taken from research: the source ID from research_web (the ID inside its {{cite:ID}} marker). Such facts are always 'proposed'. Null for what the owner told you." },
            },
          },
        },
      },
    },
  },
  {
    name: "request_owner_input",
    description:
      "Track something only the owner can provide that isn't known yet. It appears in their 'Needs your input' list and renders as [CONFIRM: label] in drafts until answered. Include a plain-language question and an example answer.",
    strict: true,
    input_schema: {
      type: "object",
      additionalProperties: false,
      required: ["items"],
      properties: {
        items: {
          type: "array",
          items: {
            type: "object",
            additionalProperties: false,
            required: ["key", "label", "question", "example", "unit"],
            properties: { key: str, label: str, question: str, example: nstr, unit: nstr },
          },
        },
      },
    },
  },
  {
    name: "save_people",
    description: "Save owners, managers, employees (current or planned hires) and advisors (attorney, accountant, banker…) exactly as the owner described them. Saving the same kind+name again updates that person.",
    // Not strict: with it, the combined tool grammar exceeds the API's size limit (400 "compiled
    // grammar is too large"). The input is still checked with zod (S.save_people below).
    strict: false,
    input_schema: {
      type: "object",
      additionalProperties: false,
      required: ["people"],
      properties: {
        people: {
          type: "array",
          items: {
            type: "object",
            additionalProperties: false,
            required: ["kind", "name", "title", "background", "responsibilities", "ownership_pct", "hourly_wage", "annual_salary", "hours_per_week"],
            properties: {
              kind: { type: "string", enum: ["OWNER", "MANAGER", "EMPLOYEE", "ADVISOR", "BOARD"] },
              name: { type: "string", description: "Person's name, or the role for an unnamed planned hire (e.g. 'Part-time barista (planned)')" },
              title: { ...nstr, description: "Title, or firm for advisors" },
              background: nstr,
              responsibilities: nstr,
              ownership_pct: nnum,
              hourly_wage: nnum,
              annual_salary: nnum,
              hours_per_week: nnum,
            },
          },
        },
      },
    },
  },
  {
    name: "update_section_draft",
    description:
      "Write or replace the draft for one section, in Markdown. Every figure, date, address, phone number and term must be a {{fact:key}} token for an existing fact (people's names may be written directly). Rejected drafts come back with the reason; fix and retry.",
    strict: true,
    eager_input_streaming: true,
    input_schema: {
      type: "object",
      additionalProperties: false,
      required: ["section_key", "markdown", "covers_items"],
      properties: {
        section_key: str,
        markdown: str,
        covers_items: { type: "array", items: str, description: "Rubric item keys this draft addresses" },
      },
    },
  },
  {
    name: "set_current_section",
    description: "Move the workspace to another section (when the owner is ready to move on or asks to jump).",
    strict: true,
    input_schema: { type: "object", additionalProperties: false, required: ["section_key"], properties: { section_key: str } },
  },
  {
    name: "mark_not_applicable",
    description: "Mark a rubric item as not applicable, only after the owner agrees, with their reason.",
    strict: true,
    input_schema: {
      type: "object",
      additionalProperties: false,
      required: ["section_key", "item_key", "reason"],
      properties: { section_key: str, item_key: str, reason: str },
    },
  },
  {
    name: "check_financials",
    description:
      "Run the app's financial engine on the plan's current figures and get sources vs uses, loan payments, yearly revenue, net income and ending cash (3 years, or 5 for investor plans), DSCR, break-even, sanity checks, and which inputs are still missing. On investor plans it also returns the deal terms: raise, pre- and post-money valuation, equity offered (derived in code), funding to date, and the months the business turns profitable and cash-flow positive. Use it whenever you'd otherwise do arithmetic about the business's money (totals, gaps, coverage, break-even); quote its figures instead of calculating. It changes nothing.",
    strict: true,
    input_schema: { type: "object", additionalProperties: false, required: [], properties: {} },
  },
  {
    name: "research_web",
    description:
      "Search the web for market facts: industry size and trends, local demand, regulations and licenses, nearby businesses and competitors. Returns a short cited answer whose sentences end in {{cite:ID}} markers, and the list of sources. Put those markers after the sentences you draft from it, and record any figure you use with record_facts (status 'proposed', citation_id set). Ask about industries, places and businesses only: queries naming people, or carrying emails, phone numbers, street addresses or tax IDs, are refused or stripped.",
    strict: true,
    input_schema: { type: "object", additionalProperties: false, required: ["question"], properties: { question: { type: "string", description: "One focused question, e.g. 'How many coffee shops are within a mile of Bethlehem PA South Side?'" } } },
  },
  {
    name: "market_data",
    description:
      "Pull official local figures from public data and save them as suggested facts the owner confirms: SBA size standard for the NAICS code, BLS county employment, establishments and pay for the industry, and Census demographics for the city and county (when configured). Each fact is linked to its source; use the facts' {{fact:key}} tokens in drafts and put the source's {{cite:ID}} after the sentence. Tells you what's missing (for example the county) or unavailable.",
    strict: true,
    input_schema: { type: "object", additionalProperties: false, required: [], properties: {} },
  },
  {
    name: "lookup_naics",
    description: "Check a NAICS code against the official list, or find candidate codes from words describing the business. Use it before recording business.naics_code.",
    strict: true,
    input_schema: { type: "object", additionalProperties: false, required: ["code_or_words"], properties: { code_or_words: { type: "string", description: "A 6-digit code, or words like 'coffee roasting'" } } },
  },
  {
    name: "find_places",
    description: "Look up nearby businesses of a category (for competitors or nearby anchors) with a places provider, if one is configured. Send only a category; the business's city is added. If it reports no provider, use research_web instead.",
    strict: true,
    input_schema: { type: "object", additionalProperties: false, required: ["category"], properties: { category: { type: "string", description: "e.g. 'coffee shop'" } } },
  },
  {
    name: "propose_competitors",
    description:
      "Propose the 3–4 closest competitors from your research for the owner to confirm in the app. Each needs a background, pros and cons, and the source IDs that back them. This replaces earlier unconfirmed proposals; competitors the owner already confirmed are kept. Never invent details: leave a field short rather than guess.",
    strict: true,
    input_schema: {
      type: "object",
      additionalProperties: false,
      required: ["competitors"],
      properties: {
        competitors: {
          type: "array",
          items: {
            type: "object",
            additionalProperties: false,
            required: ["name", "location", "background", "pros", "cons", "citation_ids"],
            properties: {
              name: str,
              location: nstr,
              background: { type: "string", description: "Two or three sentences from the sources" },
              pros: { type: "array", items: str, description: "Their strengths" },
              cons: { type: "array", items: str, description: "Their weaknesses or gaps the business can use" },
              citation_ids: { type: "array", items: str },
            },
          },
        },
      },
    },
  },
];

const S = {
  record_facts: z.object({
    facts: z.array(z.object({ key: z.string(), label: z.string(), value: z.string(), unit: z.string().nullable(), status: z.enum(["confirmed", "proposed"]), citation_id: z.string().nullable().optional() })).min(1),
  }),
  request_owner_input: z.object({
    items: z.array(z.object({ key: z.string(), label: z.string(), question: z.string(), example: z.string().nullable(), unit: z.string().nullable() })).min(1),
  }),
  save_people: z.object({
    people: z
      .array(
        z.object({
          kind: z.enum(["OWNER", "MANAGER", "EMPLOYEE", "ADVISOR", "BOARD"]),
          name: z.string().min(1),
          title: z.string().nullable(),
          background: z.string().nullable(),
          responsibilities: z.string().nullable(),
          ownership_pct: z.number().min(0).max(100).nullable(),
          hourly_wage: z.number().min(0).nullable(),
          annual_salary: z.number().min(0).nullable(),
          hours_per_week: z.number().min(0).max(168).nullable(),
        }),
      )
      .min(1),
  }),
  update_section_draft: z.object({ section_key: z.string(), markdown: z.string().min(1), covers_items: z.array(z.string()) }),
  set_current_section: z.object({ section_key: z.string() }),
  mark_not_applicable: z.object({ section_key: z.string(), item_key: z.string(), reason: z.string().min(3) }),
  research_web: z.object({ question: z.string().min(4).max(400) }),
  lookup_naics: z.object({ code_or_words: z.string().min(2).max(120) }),
  find_places: z.object({ category: z.string().min(2).max(80) }),
  propose_competitors: z.object({
    competitors: z
      .array(z.object({ name: z.string().min(1).max(120), location: z.string().max(200).nullable(), background: z.string().max(1500), pros: z.array(z.string().max(300)).max(6), cons: z.array(z.string().max(300)).max(6), citation_ids: z.array(z.string()).max(10) }))
      .min(1)
      .max(6),
  }),
};

export interface ToolOutcome {
  content: string;
  isError: boolean;
  /** One-line, owner-facing description of what changed (shown in the chat as activity). */
  activity?: string;
}

export async function runTool(planId: string, name: string, input: unknown): Promise<ToolOutcome> {
  try {
    switch (name) {
      case "record_facts": {
        const { facts } = S.record_facts.parse(input);
        const known = new Set((await prisma.citation.findMany({ where: { planId }, select: { id: true } })).map((c) => c.id));
        const bad = facts.filter((f) => f.citation_id && !known.has(f.citation_id));
        if (bad.length) return { content: `Unknown citation_id for ${bad.map((f) => f.key).join(", ")}. Use IDs from research_web.`, isError: true };
        const r = await upsertFacts(
          planId,
          facts.map(({ citation_id, ...f }) => (citation_id ? { ...f, status: "proposed" as const, source: "RESEARCH" as const, citationId: citation_id } : { ...f, source: "OWNER" as const })),
        );
        const c = facts.filter((f) => f.status === "confirmed").length;
        const p = facts.length - c;
        return { content: r.join("\n"), isError: false, activity: [c && `Saved ${c} detail${c > 1 ? "s" : ""}`, p && `${p} suggestion${p > 1 ? "s" : ""} for you to confirm`].filter(Boolean).join(" · ") };
      }
      case "request_owner_input": {
        const { items } = S.request_owner_input.parse(input);
        const r = await upsertFacts(planId, items.map((i) => ({ key: i.key, label: i.label, value: null, unit: i.unit, status: "needed" as const, prompt: i.question, example: i.example })));
        return { content: r.join("\n"), isError: false, activity: `Added ${items.length} item${items.length > 1 ? "s" : ""} to “Needs your input”` };
      }
      case "save_people": {
        const { people } = S.save_people.parse(input);
        const r = await savePeople(planId, people);
        return { content: r.join("\n"), isError: false, activity: `Saved ${people.map((p) => p.name).join(", ")}` };
      }
      case "update_section_draft": {
        const d = S.update_section_draft.parse(input);
        const r = await saveDraft(planId, d.section_key, d.markdown, d.covers_items, "advisor");
        return { content: `Draft saved. Items now drafted: ${r.covered.join(", ") || "(none)"}. The owner can edit or approve it in the draft panel.`, isError: false, activity: "Updated the draft" };
      }
      case "set_current_section": {
        const { section_key } = S.set_current_section.parse(input);
        await setCurrentSection(planId, section_key);
        return { content: `Current section is now ${section_key}. Its guide will appear in the next plan_state note.`, isError: false, activity: "Moved to the next section" };
      }
      case "mark_not_applicable": {
        const m = S.mark_not_applicable.parse(input);
        await markNotApplicable(planId, m.section_key, m.item_key, m.reason);
        return { content: `${m.section_key}.${m.item_key} marked not applicable.`, isError: false, activity: "Marked an item not applicable" };
      }
      case "check_financials": {
        const r = await financialSummary(planId);
        return { content: JSON.stringify(r), isError: false, activity: "Checked the numbers with the financial model" };
      }
      case "research_web": {
        const { question } = S.research_web.parse(input);
        const r = await webResearch(planId, question);
        if (!r.ok) return { content: r.error ?? "Search failed.", isError: true };
        return {
          content: JSON.stringify({ answer: r.answer, sources: r.sources, searched_for: r.query, removed_from_query: r.removed }),
          isError: false,
          activity: `Researched: ${r.query}${r.sources.length ? ` (${r.sources.length} source${r.sources.length > 1 ? "s" : ""})` : ""}`,
        };
      }
      case "market_data": {
        const r = await marketSnapshot(planId);
        const n = r.recorded.length;
        return { content: JSON.stringify(r), isError: false, activity: n ? `Added ${n} figure${n > 1 ? "s" : ""} from public data for you to confirm` : "Checked public data" };
      }
      case "lookup_naics": {
        const { code_or_words } = S.lookup_naics.parse(input);
        const q = code_or_words.trim();
        const r = /^\d{6}$/.test(q) ? await validateNaics(q) : { matches: await searchNaics(q) };
        return { content: JSON.stringify(r), isError: false };
      }
      case "find_places": {
        const { category } = S.find_places.parse(input);
        const plan = await prisma.plan.findUniqueOrThrow({ where: { id: planId }, include: { business: true } });
        const b = plan.business;
        if (!b.city) return { content: "The business's city isn't known yet.", isError: true };
        const check = checkQuery(category, []);
        if (!check.ok) return { content: check.reason ?? "Invalid category", isError: true };
        try {
          const places = await placesProvider().search(check.query, [b.city, b.state].filter(Boolean).join(", "));
          return { content: JSON.stringify(places), isError: false, activity: `Looked up nearby ${check.query}` };
        } catch (e) {
          if (e instanceof SourceUnavailable) return { content: e.message, isError: false };
          throw e;
        }
      }
      case "propose_competitors": {
        const { competitors } = S.propose_competitors.parse(input);
        const known = new Set((await prisma.citation.findMany({ where: { planId }, select: { id: true } })).map((c) => c.id));
        const confirmed = await prisma.competitor.findMany({ where: { planId, confirmed: true }, select: { name: true } });
        const keep = new Set(confirmed.map((c) => c.name.toLowerCase()));
        await prisma.competitor.deleteMany({ where: { planId, confirmed: false } });
        let order = confirmed.length;
        const added: string[] = [];
        for (const c of competitors) {
          if (keep.has(c.name.toLowerCase())) continue;
          await prisma.competitor.create({
            data: { planId, name: c.name, location: c.location, background: c.background, pros: c.pros, cons: c.cons, citationIds: c.citation_ids.filter((id) => known.has(id)), confirmed: false, order: order++ },
          });
          added.push(c.name);
        }
        return { content: `Proposed ${added.join(", ") || "nothing new"}. The owner confirms, edits or removes each on the Research page; only confirmed competitors count toward the rubric.`, isError: false, activity: `Proposed ${added.length} competitor${added.length === 1 ? "" : "s"} for you to confirm` };
      }
      default:
        return { content: `Unknown tool ${name}`, isError: true };
    }
  } catch (err) {
    if (err instanceof z.ZodError) return { content: `Invalid input: ${err.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ")}`, isError: true };
    if (err instanceof DraftRejected) return { content: err.message, isError: true };
    throw err;
  }
}
