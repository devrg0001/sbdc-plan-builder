import "server-only";
import { createHash } from "node:crypto";
import Anthropic from "@anthropic-ai/sdk";
import { prisma } from "@/lib/db";
import type { Prisma } from "@/generated/prisma/client";
import { loadPlanState } from "@/lib/plan-service";
import { maskIdentifiers } from "@/lib/redact";
import { systemPrompt } from "./prompts";
import { buildStateNote } from "./state-note";
import { TOOL_DEFS, runTool } from "./tools";

import { ADVISOR_MODEL } from "./model";
export { ADVISOR_MODEL };
const MAX_TOOL_ROUNDS = 10;

export type AdvisorEvent =
  | { type: "text"; delta: string }
  | { type: "break" }
  | { type: "activity"; text: string }
  | { type: "state" }
  | { type: "error"; message: string }
  | { type: "done" };

/** Stored in ChatMessage.content. `message` is replayed to the API byte-for-byte (append-only history). */
export interface StoredMessage {
  message: Anthropic.Beta.BetaMessageParam;
  meta: {
    kind: "owner" | "kickoff" | "state" | "assistant" | "tool_results";
    activities?: string[];
    masked?: number;
    /** Kickoff only: the owner's quick-start description it carried, shown as their first message. */
    intro?: string;
    /** Assistant turns: hash of model + system prompt + tools the turn was produced under. */
    binding?: string;
  };
}

let client: Anthropic | null = null;
function anthropic() {
  client ??= new Anthropic();
  return client;
}

export function advisorConfigured() {
  return Boolean(process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN);
}

const inFlight = new Set<string>();

async function append(planId: string, sectionKey: string | null, stored: StoredMessage) {
  await prisma.chatMessage.create({
    data: { planId, sectionKey, role: stored.message.role, content: stored as unknown as Prisma.InputJsonValue },
  });
}

/**
 * Thinking blocks are bound to the exact prefix that produced them (system prompt, tools,
 * earlier messages). Deploying a prompt or tool change would make every stored block invalid,
 * so each assistant turn records a binding hash of what it was produced under.
 */
function bindingOf(system: string): string {
  return createHash("sha256").update(ADVISOR_MODEL).update(system).update(JSON.stringify(TOOL_DEFS)).digest("hex").slice(0, 16);
}

/**
 * Replays the stored history. Assistant turns produced under a different binding (an earlier
 * deploy) have their thinking blocks removed. Removal is allowed only from the front of the
 * history, so everything up to the last stale turn is stripped, never a block in the middle.
 * The stored rows themselves are never changed.
 */
async function history(planId: string, binding: string): Promise<Anthropic.Beta.BetaMessageParam[]> {
  const rows = await prisma.chatMessage.findMany({ where: { planId }, orderBy: { createdAt: "asc" } });
  // A turn that failed before the advisor replied leaves a state note with no assistant message
  // after it, which the API rejects. Skip those notes. The rule is the same on every request,
  // so the replayed prefix stays stable.
  const all = rows.map((r) => r.content as unknown as StoredMessage);
  const stored = all.filter((s, i) => {
    if (s.meta.kind !== "state" || i === all.length - 1) return true;
    const next = all.slice(i + 1).find((n) => n.meta.kind !== "owner" && n.meta.kind !== "kickoff");
    return next?.message.role === "assistant";
  });
  let lastStale = -1;
  stored.forEach((s, i) => {
    if (s.meta.kind === "assistant" && s.meta.binding !== binding) lastStale = i;
  });
  return stored.map((s, i) => {
    if (i > lastStale || s.message.role !== "assistant" || !Array.isArray(s.message.content)) return s.message;
    const content = s.message.content.filter((b) => b.type !== "thinking" && b.type !== "redacted_thinking");
    return { role: "assistant", content: content.length ? content : [{ type: "text", text: "…" }] };
  });
}

/**
 * One owner turn: append the owner's message and a fresh plan_state note, then loop
 * model → tools → model until the advisor replies without tool calls.
 */
export async function runTurn(opts: { planId: string; ownerText: string | null; emit: (e: AdvisorEvent) => void }) {
  const { planId, emit } = opts;
  if (!advisorConfigured()) {
    emit({ type: "error", message: "The AI advisor isn't configured yet: ANTHROPIC_API_KEY is missing on the server." });
    emit({ type: "done" });
    return;
  }
  if (inFlight.has(planId)) {
    emit({ type: "error", message: "The advisor is still working on your last message." });
    emit({ type: "done" });
    return;
  }
  inFlight.add(planId);
  try {
    let state = await loadPlanState(planId);
    const section = state.currentSectionKey;

    if (opts.ownerText === null) {
      // The first time the workspace opens, the owner's own description from the quick start
      // (typed or dictated) goes in with the kickoff, so the advisor starts from what they said.
      const first = (await prisma.chatMessage.count({ where: { planId } })) === 0;
      const intro = first && state.intro ? state.intro : null;
      const content = intro
        ? `(The owner just opened the plan workspace. On the start screen they described the business in their own words, typed or spoken; it is quoted below and may be a rambling speech transcript with recognition slips. First record, with your tools, every name, figure, date and term it plainly states as confirmed facts (they are the owner's own words), and the people it mentions. Don't record what it only hints at, or anything the transcript may have misheard; ask about those instead. Then greet them briefly, say in a sentence or two what you took from it, and start on the current section without re-asking what they already told you.)\n\n<owner_intro>\n${intro}\n</owner_intro>`
        : "(The owner just opened the plan workspace. Greet them briefly, explain in one or two sentences how this works, then start on the current section.)";
      await append(planId, section, { message: { role: "user", content }, meta: { kind: "kickoff", ...(intro ? { intro } : {}) } });
    } else {
      const { text, masked } = maskIdentifiers(opts.ownerText.slice(0, 8000));
      await append(planId, section, { message: { role: "user", content: text }, meta: { kind: "owner", masked } });
      if (masked) emit({ type: "activity", text: "Masked an ID number in your message; the plan doesn't need it" });
    }
    await append(planId, section, { message: { role: "system", content: buildStateNote(state) }, meta: { kind: "state" } });

    const system = systemPrompt(state.track);
    const binding = bindingOf(system);
    let jsonRetries = 0;

    for (let round = 0; round < MAX_TOOL_ROUNDS; round++) {
      const messages = await history(planId, binding);
      const stream = anthropic().beta.messages.stream({
        model: ADVISOR_MODEL,
        max_tokens: 16000,
        system: [{ type: "text", text: system }],
        tools: TOOL_DEFS,
        messages,
        // drop_block is a safety net: if a stored block still fails the prefix check (e.g. after
        // a server-side fallback switched models), the API drops it instead of failing the turn.
        thinking: { type: "adaptive", block_binding: { prefix_mismatch_behavior: "drop_block" } },
        output_config: { effort: "medium" },
        cache_control: { type: "ephemeral" },
        betas: ["server-side-fallback-2026-07-01", "thinking-binding-controls-2026-08-01"],
        fallbacks: "default",
      });
      if (round > 0) emit({ type: "break" });
      stream.on("text", (delta) => emit({ type: "text", delta }));

      let message: Anthropic.Beta.BetaMessage;
      try {
        message = await stream.finalMessage();
        jsonRetries = 0;
      } catch (err) {
        if (err instanceof Anthropic.APIError || jsonRetries++ >= 2) throw err;
        round--; // unparseable streamed tool input or dropped connection: re-issue this round
        continue;
      }

      const dropped = (message.input_transformations ?? []).filter((t) => t.type === "thinking_dropped");
      if (dropped.length) console.warn("[advisor] thinking blocks dropped", planId, JSON.stringify(dropped));

      const toolUses = message.content.filter((b): b is Anthropic.Beta.BetaToolUseBlock => b.type === "tool_use");
      await append(planId, section, {
        message: { role: "assistant", content: message.content as Anthropic.Beta.BetaContentBlockParam[] },
        meta: { kind: "assistant", binding },
      });

      if (message.stop_reason === "refusal") {
        emit({ type: "error", message: "The advisor couldn't respond to that. Try rephrasing, or ask your counselor." });
        break;
      }
      if (message.stop_reason === "pause_turn") continue;
      if (toolUses.length === 0) break;
      if (message.stop_reason === "max_tokens") {
        emit({ type: "error", message: "The advisor's response was cut off. Please ask it to continue." });
        break;
      }

      const results: Anthropic.Beta.BetaToolResultBlockParam[] = [];
      const activities: string[] = [];
      for (const tu of toolUses) {
        const out = await runTool(planId, tu.name, tu.input);
        results.push({ type: "tool_result", tool_use_id: tu.id, content: out.content, is_error: out.isError || undefined });
        if (out.activity && !out.isError) {
          activities.push(out.activity);
          emit({ type: "activity", text: out.activity });
        }
      }
      await append(planId, section, { message: { role: "user", content: results }, meta: { kind: "tool_results", activities } });
      emit({ type: "state" });
      state = await loadPlanState(planId);
    }
  } catch (err) {
    console.error("[advisor]", err);
    let message = "Something went wrong talking to the advisor. Please try again.";
    if (err instanceof Anthropic.AuthenticationError) message = "The AI advisor's API key was rejected. Ask an administrator to check ANTHROPIC_API_KEY.";
    else if (err instanceof Anthropic.RateLimitError) message = "The advisor is busy right now. Please wait a moment and try again.";
    else if (err instanceof Anthropic.BadRequestError) message = "The advisor couldn't process this conversation. Your plan is saved; please try again, and tell your counselor if it keeps happening.";
    emit({ type: "error", message });
  } finally {
    inFlight.delete(planId);
    emit({ type: "state" });
    emit({ type: "done" });
  }
}

/** Owner-facing transcript: owner messages, advisor text, and activity lines. Hidden/system/tool rows are skipped. */
export async function transcript(planId: string) {
  const rows = await prisma.chatMessage.findMany({ where: { planId }, orderBy: { createdAt: "asc" } });
  const out: { id: string; who: "owner" | "advisor"; text: string; activities: string[] }[] = [];
  for (const r of rows) {
    const s = r.content as unknown as StoredMessage;
    if (s.meta.kind === "kickoff" && s.meta.intro) out.push({ id: r.id, who: "owner", text: s.meta.intro, activities: [] });
    if (s.meta.kind === "owner") out.push({ id: r.id, who: "owner", text: String(s.message.content), activities: [] });
    if (s.meta.kind === "assistant" && Array.isArray(s.message.content)) {
      const text = s.message.content.filter((b) => b.type === "text").map((b) => (b as { text: string }).text).join("\n\n").trim();
      const last = out.at(-1);
      if (last?.who === "advisor") last.text = [last.text, text].filter(Boolean).join("\n\n");
      else if (text) out.push({ id: r.id, who: "advisor", text, activities: [] });
    }
    if (s.meta.kind === "tool_results" && s.meta.activities?.length) {
      const last = out.at(-1);
      if (last?.who === "advisor") last.activities.push(...s.meta.activities);
      else out.push({ id: r.id, who: "advisor", text: "", activities: [...s.meta.activities] });
    }
  }
  return out;
}
