import "server-only";
import type { PlanState, DraftDoc } from "@/lib/plan-service";
import { confirmedKeys, formatFactValue, type FactLite } from "@/lib/facts";
import { sectionGuide } from "./prompts";

const STAGE: Record<string, string> = { IDEA: "idea", STARTUP: "startup", EXISTING: "existing business", EXPANSION: "expansion", ACQUISITION: "acquisition" };

/**
 * The per-turn system note: a compact snapshot of plan state for the advisor.
 * Appended after each owner message (append-only history; never edited later).
 */
export function buildStateNote(state: PlanState): string {
  const b = state.business;
  const factsLite: FactLite[] = state.facts.map((f) => ({ key: f.key, label: f.label, value: f.value, unit: f.unit, status: f.status }));
  const confirmed = confirmedKeys(factsLite, state.people, state.competitors);
  const factByKey = new Map(state.facts.map((f) => [f.key, f]));
  const itemStatus = new Map(state.items.map((i) => [i.itemId, i]));

  const current = state.sections.find((s) => s.section.key === state.currentSectionKey) ?? state.sections[0];
  const lines: string[] = [];

  lines.push("<plan_state>");
  lines.push(`Business: ${b.name} — ${STAGE[b.stage]}; ${b.industry}${b.naicsCode ? ` (NAICS ${b.naicsCode} ${b.naicsTitle ?? ""})` : ""}; ${[b.city, b.state].filter(Boolean).join(", ") || "location not set"}; legal form: ${b.legalForm.replace(/_/g, " ").toLowerCase()}.`);
  lines.push(`Track: ${state.track === "LENDING" ? "bank/SBA loan plan" : "investor"}.`);
  lines.push("");

  lines.push("Sections (key — confirmed/drafted/total required; * = current):");
  for (const ps of state.sections) {
    if (ps.section.output === "review") continue;
    const req = ps.section.items.filter((i) => !i.optional);
    const st = req.map((i) => itemStatus.get(i.id)?.status);
    const c = st.filter((s) => s === "CONFIRMED").length;
    const d = st.filter((s) => s === "DRAFTED").length;
    lines.push(`${ps.section.key === current.section.key ? "*" : " "} ${ps.section.key} — ${c}/${d}/${req.length}${ps.approvedAt ? " (approved)" : ps.draft ? " (draft)" : ""}`);
  }
  lines.push("");

  lines.push(`Current section: ${current.section.key} — "${current.section.title}"`);
  lines.push("Rubric items:");
  for (const it of current.section.items) {
    const pi = itemStatus.get(it.id);
    const req = it.requiredFacts.map((k) => `${k}${confirmed.has(k) ? "✓" : factByKey.get(k)?.status === "PROPOSED" ? "(proposed)" : factByKey.has(k) ? "(needed)" : "(missing)"}`);
    lines.push(
      `- [${pi?.status ?? "MISSING"}] ${it.key}: "${it.text}"${it.optional ? " (optional)" : ""} | fills: ${it.satisfiedBy.join("/").toLowerCase()}${req.length ? ` | facts: ${req.join(", ")}` : ""}${it.guidance ? ` | guidance: ${it.guidance}` : ""}${it.example ? ` | e.g. ${it.example}` : ""}${pi?.naReason ? ` | N/A: ${pi.naReason}` : ""}`,
    );
  }
  const draft = current.draft as DraftDoc | null;
  if (draft) {
    lines.push("");
    lines.push(`Current draft (v${current.draftVersion}, last edited by ${draft.source}${current.approvedAt ? ", approved by owner" : ""}):`);
    lines.push(draft.markdown.length > 3000 ? draft.markdown.slice(0, 3000) + "\n…(truncated)" : draft.markdown);
  }
  lines.push("");

  const known = state.facts.filter((f) => f.status === "CONFIRMED" || f.status === "PROPOSED");
  lines.push("Known facts (key = value [status]):");
  if (!known.length) lines.push("(none yet)");
  for (const f of known) lines.push(`${f.key} = ${formatFactValue(f) || JSON.stringify(f.value)} [${f.status.toLowerCase()}${f.source === "DOCUMENT" ? ", from an uploaded document" : ""}]`);
  // Financial-model inputs (model.*) are collected on the Financials page, not in chat.
  const needed = state.facts.filter((f) => f.status === "NEEDED" && !f.key.startsWith("model."));
  if (needed.length) {
    lines.push("");
    lines.push("Waiting on the owner (needed):");
    for (const f of needed) lines.push(`${f.key} — ${f.label}`);
  }
  const modelNeeded = state.facts.filter((f) => f.status === "NEEDED" && f.key.startsWith("model.")).length;
  if (modelNeeded) {
    lines.push("");
    lines.push(`Financial model: ${modelNeeded} input(s) still blank on the Financials page. Call check_financials for figures and what's missing.`);
  }
  if (state.people.length) {
    lines.push("");
    lines.push("People:");
    for (const p of state.people) {
      const bits = [p.title, p.ownershipPct != null ? `${p.ownershipPct}% owner` : null, p.hourlyWage != null ? `$${p.hourlyWage}/hr` : null, p.annualSalary != null ? `$${p.annualSalary}/yr` : null, p.hoursPerWeek != null ? `${p.hoursPerWeek} h/wk` : null].filter(Boolean);
      lines.push(`- ${p.kind.toLowerCase()}: ${p.name}${bits.length ? ` (${bits.join(", ")})` : ""}${p.background ? ` — background: ${p.background}` : ""}${p.responsibilities ? ` — responsibilities: ${p.responsibilities}` : ""}`);
    }
  }
  lines.push("</plan_state>");

  const guide = sectionGuide(state.track, current.section.key, current.section.styleRef);
  if (guide) lines.push("", `<section_guide section="${current.section.key}">`, guide, "</section_guide>");
  return lines.join("\n");
}
