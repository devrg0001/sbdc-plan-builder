import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { prisma } from "@/lib/db";
import { ADVISOR_MODEL } from "@/lib/advisor/model";
import { stateOf } from "./geo";
import { checkQuery } from "./guard";

/**
 * Cited web research with Anthropic's server-side web search tool. Runs as its own request, not
 * inside the advisor's conversation: only the (checked) question and the business's city and
 * industry go in, never the plan or anything personal. Every source the answer cites is stored
 * as a Citation, and the answer comes back with {{cite:ID}} markers the advisor can carry into
 * drafts, so the plan's appendix lists exactly what was used.
 */

const SYSTEM = `You research the market for a small business plan that will go to a bank or SBA lender.

Answer the question using what you find with web search. Rules:
- Every factual sentence must be backed by a source you found. Prefer government statistics, trade associations, established news outlets and the businesses' own sites, in that order.
- Give numbers with their year and geography ("in 2025, Pennsylvania had…"). Don't round in ways that change meaning.
- If the sources disagree, say so. If you can't find something, say you couldn't find it. Never estimate or guess.
- Under 250 words. Plain sentences, no headings, no marketing language.
- Never include information about private individuals.`;

let client: Anthropic | null = null;
const anthropic = () => (client ??= new Anthropic());

export interface WebAnswer {
  ok: boolean;
  answer: string;
  sources: { id: string; title: string | null; url: string }[];
  query?: string;
  removed?: string[];
  error?: string;
}

async function citationFor(planId: string, c: { url: string; title: string | null; cited_text: string }) {
  const existing = await prisma.citation.findFirst({ where: { planId, url: c.url, provider: "web_search" } });
  if (existing) return existing;
  let publisher: string | null = null;
  try {
    publisher = new URL(c.url).hostname.replace(/^www\./, "");
  } catch {
    return null;
  }
  return prisma.citation.create({ data: { planId, url: c.url, title: c.title?.slice(0, 300) ?? null, publisher, snippet: c.cited_text.slice(0, 600), provider: "web_search" } });
}

export async function webResearch(planId: string, question: string): Promise<WebAnswer> {
  const plan = await prisma.plan.findUniqueOrThrow({ where: { id: planId }, include: { business: true, people: { select: { name: true } } } });
  const check = checkQuery(question, plan.people.map((p) => p.name));
  if (!check.ok) return { ok: false, answer: "", sources: [], error: check.reason };
  const b = plan.business;
  const st = stateOf(b.state);
  const context = [b.industry && `Industry: ${b.industry}`, b.naicsCode && `NAICS: ${b.naicsCode}`, b.city && `Location: ${b.city}${st ? `, ${st.name}` : ""}`].filter(Boolean).join(". ");

  const messages: Anthropic.MessageParam[] = [{ role: "user", content: `${context}\n\nQuestion: ${check.query}` }];
  // The basic search tool, on purpose: with web_search_20260209 the model reads results through
  // its code sandbox (dynamic filtering) and the cited sentences come back with empty citation
  // lists. Every sentence here must carry its source, so citations win over filtering.
  const tools: Anthropic.ToolUnion[] = [
    { type: "web_search_20250305", name: "web_search", max_uses: 5, ...(b.city ? { user_location: { type: "approximate" as const, city: b.city, region: st?.name ?? b.state ?? undefined, country: "US" } } : {}) },
  ];
  let msg: Anthropic.Message | null = null;
  // A long server-side search can pause; send the turn back so the server continues it.
  for (let i = 0; i < 3; i++) {
    msg = await anthropic().messages.stream({ model: ADVISOR_MODEL, max_tokens: 6000, thinking: { type: "adaptive" }, system: SYSTEM, tools, messages }).finalMessage();
    if (msg.stop_reason !== "pause_turn") break;
    messages.push({ role: "assistant", content: msg.content });
  }
  if (!msg) return { ok: false, answer: "", sources: [], error: "No answer" };

  const sources = new Map<string, { id: string; title: string | null; url: string }>();
  let answer = "";
  for (const block of msg.content) {
    if (block.type !== "text") continue;
    answer += block.text;
    const ids: string[] = [];
    for (const c of block.citations ?? []) {
      if (c.type !== "web_search_result_location") continue;
      const row = await citationFor(planId, c);
      if (!row) continue;
      sources.set(row.id, { id: row.id, title: row.title, url: row.url });
      if (!ids.includes(row.id)) ids.push(row.id);
    }
    if (ids.length) answer += ids.map((id) => ` {{cite:${id}}}`).join("");
  }
  return { ok: true, answer: answer.trim(), sources: [...sources.values()], query: check.query, removed: check.removed.length ? check.removed : undefined };
}
