import "server-only";
import type Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import { upsertFacts, savePeople, saveDraft, setCurrentSection, markNotApplicable, DraftRejected } from "@/lib/plan-service";
import { financialSummary } from "@/lib/finance/summary";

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
            required: ["key", "label", "value", "unit", "status"],
            properties: {
              key: { type: "string", description: "Dotted key, e.g. lease.monthly_rent" },
              label: { type: "string", description: "Short human label, e.g. 'monthly rent'" },
              value: { type: "string", description: "Value as the owner gave it; bare number for amounts (e.g. '2400')" },
              unit: { ...nstr, description: "USD, %, sq ft, hours/week, months — or null" },
              status: { type: "string", enum: ["confirmed", "proposed"] },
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
    strict: true,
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
      "Run the app's financial engine on the plan's current figures and get sources vs uses, loan payments, 3-year revenue, net income, ending cash, DSCR, break-even, sanity checks, and which inputs are still missing. Use it whenever you'd otherwise do arithmetic about the business's money (totals, gaps, coverage, break-even); quote its figures instead of calculating. It changes nothing.",
    strict: true,
    input_schema: { type: "object", additionalProperties: false, required: [], properties: {} },
  },
];

const S = {
  record_facts: z.object({
    facts: z.array(z.object({ key: z.string(), label: z.string(), value: z.string(), unit: z.string().nullable(), status: z.enum(["confirmed", "proposed"]) })).min(1),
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
        const r = await upsertFacts(planId, facts.map((f) => ({ ...f, source: "OWNER" as const })));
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
      default:
        return { content: `Unknown tool ${name}`, isError: true };
    }
  } catch (err) {
    if (err instanceof z.ZodError) return { content: `Invalid input: ${err.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ")}`, isError: true };
    if (err instanceof DraftRejected) return { content: err.message, isError: true };
    throw err;
  }
}
