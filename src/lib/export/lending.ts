/**
 * Builds the lending business plan and the one-page loan request summary from plan state.
 * Sections follow the rubric's order; financial statements come from the engine.
 */
import { formatFactValue } from "@/lib/facts";
import { DISCLAIMER, findPlaceholders, markdownToBlocks, placeholder, textRuns, type Block, type DocSection, type PlanDoc, type Run } from "./doc";
import type { ExportData } from "./load";
import { USE_CATEGORY_LABEL, type UseCategory } from "@/lib/finance/types";
import {
  annualCashTable,
  annualIncomeTable,
  assumptionsTable,
  breakEvenBlocks,
  debtServiceTable,
  keyFigures,
  loanTermsTable,
  money,
  monthlyCashTable,
  monthlyIncomeTable,
  openingBalanceTable,
  sourcesUsesTable,
  categoryTable,
} from "./statements";

export const DEFAULT_ACCENT = "1F4E79";

export interface ExportWarnings {
  placeholders: { section: string; text: string }[];
  notes: string[];
}

const SKIP = new Set(["cover_page", "table_of_contents"]);

export function monthYear(d: Date) {
  return d.toLocaleDateString("en-US", { month: "long", year: "numeric" });
}

export function ownersOf(data: ExportData) {
  return data.state.people.filter((p) => p.kind === "OWNER").map((p) => p.name);
}

export function fact(data: ExportData, key: string): Run {
  const f = data.facts.get(key);
  if (f?.status === "CONFIRMED") {
    const s = formatFactValue(f);
    if (s) return { text: s };
  }
  return placeholder(f?.label ?? key.split(".").pop()!.replace(/_/g, " "));
}

export function citeNumbers(data: ExportData) {
  return new Map(data.citations.map((c, i) => [c.id, i + 1]));
}

/** {{cite:ID}} tokens in drafts become numbered markers that point into the Sources appendix. */
export function withCites(markdown: string, nums: Map<string, number>) {
  return markdown.replace(/\{\{cite:([a-z0-9]+)\}\}/g, (_, id: string) => (nums.has(id) ? `[${nums.get(id)}]` : ""));
}

export function financialGate(data: ExportData): { ok: boolean; blocks: Block[] } {
  const f = data.financials;
  if (!f) return { ok: false, blocks: [{ t: "para", runs: [placeholder("financial projections — open the Financials page to build the model")] }] };
  if (f.resolved.missing.length)
    return {
      ok: false,
      blocks: [{ t: "para", runs: [placeholder(`${f.resolved.missing.length} financial ${f.resolved.missing.length === 1 ? "input is" : "inputs are"} still needed on the Financials page`)] }],
    };
  const blocks: Block[] = [];
  if (!f.approved) blocks.push({ t: "callout", runs: [placeholder("owner approval of the financial model"), { text: " The figures below have not been approved yet." }] });
  return { ok: true, blocks };
}

function financialExtras(key: string, data: ExportData): { blocks: Block[]; extraSections: DocSection[] } {
  const f = data.financials;
  const gate = financialGate(data);
  if (key === "competitor_analysis") {
    const confirmed = data.state.competitors.filter((c) => c.confirmed).sort((a, b) => a.order - b.order);
    if (!confirmed.length) return { blocks: [], extraSections: [] };
    const nums = citeNumbers(data);
    return {
      blocks: [
        {
          t: "table",
          caption: "Competitor overview",
          columns: [{ label: "Competitor", weight: 1.6 }, { label: "Strengths", weight: 2.2 }, { label: "Weaknesses", weight: 2.2 }],
          rows: confirmed.map((c) => {
            const refs = c.citationIds.filter((id) => nums.has(id)).map((id) => `[${nums.get(id)}]`).join("");
            return { cells: [`${c.name}${c.location ? `\n${c.location}` : ""}${refs ? ` ${refs}` : ""}`, c.pros.join("; ") || "—", c.cons.join("; ") || "—"] };
          }),
        },
      ],
      extraSections: [],
    };
  }
  if (key === "financial_section") {
    if (!gate.ok || !f) return { blocks: gate.blocks, extraSections: [] };
    const blocks: Block[] = [...gate.blocks, sourcesUsesTable(f.outputs)];
    const cat = categoryTable(f.outputs);
    if (cat) blocks.push(cat);
    const lt = loanTermsTable(f.resolved.assumptions, f.outputs);
    if (lt) blocks.push(lt);
    return { blocks, extraSections: [] };
  }
  if (key === "financial_projections") {
    if (!gate.ok || !f) return { blocks: gate.blocks, extraSections: [] };
    return {
      blocks: [...gate.blocks, { t: "keyFigures", items: keyFigures(f.outputs) }, annualIncomeTable(f.resolved.assumptions, f.outputs), assumptionsTable(f.resolved)],
      extraSections: [
        {
          heading: "Year 1 Monthly Projections",
          landscape: true,
          blocks: [monthlyIncomeTable(f.resolved.assumptions, f.outputs), monthlyCashTable(f.outputs)],
        },
      ],
    };
  }
  if (key === "financial_statements") {
    if (!gate.ok || !f) return { blocks: gate.blocks, extraSections: [] };
    const blocks: Block[] = [
      ...gate.blocks,
      { t: "heading", level: 2, text: "Opening Day Balance Sheet" },
      openingBalanceTable(f.outputs),
      { t: "heading", level: 2, text: "Projected Income Statement" },
      annualIncomeTable(f.resolved.assumptions, f.outputs),
      { t: "heading", level: 2, text: "Projected Cash Flow" },
      annualCashTable(f.outputs),
      { t: "heading", level: 2, text: "Break-even Analysis" },
      ...breakEvenBlocks(f.outputs),
    ];
    const ds = debtServiceTable(f.outputs);
    if (ds) blocks.push({ t: "heading", level: 2, text: "Debt Service" }, ds);
    const history = [...data.facts.values()].filter((x) => x.key.startsWith("history.") && x.status === "CONFIRMED");
    if (history.length)
      blocks.push(
        { t: "heading", level: 2, text: "Historical Financials" },
        { t: "table", caption: "Historical figures from the owner's records", columns: [{ label: "Item", weight: 3 }, { label: "Amount", align: "right" }], rows: history.map((h) => ({ cells: [h.label, formatFactValue(h)] })) },
      );
    return { blocks, extraSections: [] };
  }
  return { blocks: [], extraSections: [] };
}

export function appendix(data: ExportData): DocSection {
  const blocks: Block[] = [{ t: "heading", level: 2, text: "Supporting Documents" }];
  if (data.documents.length)
    blocks.push({
      t: "table",
      columns: [{ label: "Document", weight: 3 }, { label: "Type", weight: 1.6 }, { label: "Pages", align: "right", weight: 0.7 }, { label: "Status", weight: 1.2 }],
      rows: data.documents.map((d) => ({ cells: [d.filename, d.typeLabel, d.pageCount ? String(d.pageCount) : "—", d.status === "REVIEWED" ? "Reviewed" : "Awaiting review"] })),
    });
  else blocks.push({ t: "para", style: "note", runs: [{ text: "No supporting documents were uploaded. Lenders usually ask for quotes, the lease or letter of intent, résumés and personal financial statements." }] });
  blocks.push({ t: "heading", level: 2, text: "Sources" });
  if (data.citations.length)
    blocks.push({
      t: "list",
      ordered: true,
      items: data.citations.map((c) => {
        const tidy = (t: string | null) => t?.replace(/\s*(\.{3}|…)\s*$/, "").replace(/[.\s]+$/, "").trim() || null;
        const parts = [tidy(c.title), tidy(c.publisher)].filter(Boolean).join(". ");
        return textRuns(`${parts ? parts + ". " : ""}${c.url} (retrieved ${c.retrievedAt.toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" })})`);
      }),
    });
  else blocks.push({ t: "para", style: "note", runs: [{ text: "No outside sources were cited." }] });
  return { heading: "Appendix", blocks };
}

export function buildLendingPlan(data: ExportData, now = new Date()): { doc: PlanDoc; warnings: ExportWarnings } {
  const notes: string[] = [];
  const nums = citeNumbers(data);
  const b = data.state.business;
  const owners = ownersOf(data);
  const sections: DocSection[] = [];
  for (const ps of data.state.sections) {
    const s = ps.section;
    if (s.output !== "plan" || SKIP.has(s.key)) continue;
    const draft = data.drafts.get(s.key);
    const blocks: Block[] = draft?.markdown?.trim()
      ? markdownToBlocks(withCites(draft.markdown, nums), data.facts)
      : [{ t: "para", runs: [placeholder(`${s.exportHeading} — this section hasn't been drafted yet`)] }];
    if (!draft?.markdown?.trim()) notes.push(`${s.exportHeading} has not been drafted.`);
    else if (!ps.approvedAt) notes.push(`${s.exportHeading} has not been approved by the owner.`);
    const extra = financialExtras(s.key, data);
    sections.push({ heading: s.exportHeading, blocks: [...blocks, ...extra.blocks] });
    sections.push(...extra.extraSections);
  }
  sections.push(appendix(data));

  if (!data.financials) notes.push("The financial model has not been started.");
  else if (data.financials.resolved.missing.length) notes.push(`The financial model is missing ${data.financials.resolved.missing.length} inputs, so its statements are left out.`);
  else if (!data.financials.approved) notes.push("The financial model has not been approved.");
  if (!owners.length) notes.push("No owners are listed.");

  const loan = data.facts.get("funding.loan_amount");
  const coverLines: string[] = [];
  if (loan?.status === "CONFIRMED") coverLines.push(`Loan request: ${formatFactValue(loan)}`);
  const doc: PlanDoc = {
    kind: "plan",
    title: `${b.name} Business Plan`,
    businessName: b.name,
    cover: {
      subtitle: "Business Plan",
      owners: owners.length ? owners : ["[CONFIRM: owner names]"],
      date: monthYear(now),
      location: [b.city, b.state].filter(Boolean).join(", ") || undefined,
      logo: data.logo,
      lines: coverLines,
    },
    toc: true,
    sections,
    disclaimer: DISCLAIMER,
    accent: b.accentColor ?? DEFAULT_ACCENT,
  };
  const ph = findPlaceholders(doc);
  if (doc.cover!.owners[0].startsWith("[CONFIRM")) ph.unshift({ section: "Cover", text: "[CONFIRM: owner names]" });
  return { doc, warnings: { placeholders: ph, notes } };
}

/** First paragraph of a section's draft, as runs (used by the one-page summary). */
function firstParagraph(data: ExportData, key: string, nums: Map<string, number>): Run[] | null {
  const d = data.drafts.get(key);
  if (!d?.markdown) return null;
  // The first real paragraph: skip contact lines such as "Address: … · Phone: …".
  const p = markdownToBlocks(withCites(d.markdown, nums), data.facts).find((x) => x.t === "para" && x.runs.map((r) => r.text).join("").length > 140 && !/^\s*(address|phone|email|web)\b/i.test(x.runs[0]?.text ?? ""));
  return p && p.t === "para" ? p.runs : null;
}

/** Up to six lines: itemized when short, otherwise grouped by category so the summary stays on one page. */
export function summaryUses(o: NonNullable<ExportData["financials"]>["outputs"]) {
  const uses = o.sourcesUses.uses;
  if (uses.length <= 6) return uses;
  const byCat = new Map<string, number>();
  for (const u of uses) byCat.set(u.category, (byCat.get(u.category) ?? 0) + u.amount);
  return [...byCat].map(([c, amount]) => ({ label: USE_CATEGORY_LABEL[c as UseCategory] ?? c, amount }));
}

/** The one-page executive / loan request summary. */
export function buildLoanSummary(data: ExportData, now = new Date()): { doc: PlanDoc; warnings: ExportWarnings } {
  const b = data.state.business;
  const nums = citeNumbers(data);
  const owners = ownersOf(data);
  const blocks: Block[] = [];
  const req: Run[] = [{ text: "Loan requested: ", bold: true }, fact(data, "funding.loan_amount"), { text: "   Owner contribution: ", bold: true }, fact(data, "funding.owner_contribution")];
  blocks.push({ t: "para", style: "lead", runs: req });
  const purpose = data.facts.get("funding.purpose");
  blocks.push({ t: "para", runs: [{ text: "Purpose: ", bold: true }, ...(purpose?.status === "CONFIRMED" ? textRuns(formatFactValue(purpose)) : [placeholder("purpose of the loan")])] });
  const about = firstParagraph(data, "executive_summary", nums) ?? firstParagraph(data, "business_description", nums);
  blocks.push({ t: "heading", level: 2, text: "The business" }, { t: "para", runs: about ?? [placeholder("short description of the business")] });
  blocks.push({
    t: "para",
    runs: [
      { text: "Owners: ", bold: true },
      ...(owners.length ? [{ text: owners.join(", ") }] : [placeholder("owner names")]),
      { text: "   Location: ", bold: true },
      ...(b.city ? [{ text: [b.city, b.state].filter(Boolean).join(", ") }] : [placeholder("location")]),
      { text: "   Legal form: ", bold: true },
      { text: b.legalForm === "UNDECIDED" ? "To be decided" : b.legalForm.replace(/_/g, " ").toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase()).replace("Llc", "LLC") },
    ],
  });
  const gate = financialGate(data);
  const f = data.financials;
  if (gate.ok && f) {
    const o = f.outputs;
    blocks.push({ t: "heading", level: 2, text: "Use of funds" });
    blocks.push({
      t: "table",
      columns: [{ label: "Use", weight: 3 }, { label: "Amount", align: "right" }],
      rows: [...summaryUses(o).map((u) => ({ cells: [u.label, money(u.amount)] as string[] })), { cells: ["Total project", money(o.sourcesUses.totalUses)], style: "total" as const }],
    });
    blocks.push({ t: "heading", level: 2, text: "Projections" });
    blocks.push({
      t: "table",
      columns: [{ label: "", weight: 2.4 }, ...o.annual.map((y) => ({ label: `Year ${y.year}`, align: "right" as const }))],
      rows: [
        { cells: ["Revenue", ...o.annual.map((y) => money(y.revenue))] },
        { cells: ["Net income", ...o.annual.map((y) => money(y.netIncome))] },
        { cells: ["Ending cash", ...o.annual.map((y) => money(y.endingCash))] },
        ...(o.loans.length ? [{ cells: ["Debt service coverage", ...o.dscr.map((d) => (d === null ? "n/a" : `${d.toFixed(2)}x`))] }] : []),
      ],
    });
    if (o.breakEven.revenueMonthly !== null)
      blocks.push({ t: "para", style: "note", runs: [{ text: `Break-even sales: ${money(o.breakEven.revenueMonthly)} a month. Monthly loan payment: ${money(o.loans.reduce((s, l) => s + l.payment, 0))}.` }] });
    blocks.unshift(...gate.blocks);
  } else blocks.push({ t: "heading", level: 2, text: "Projections" }, ...gate.blocks);

  const doc: PlanDoc = {
    kind: "summary",
    title: `${b.name}: Loan Request Summary`,
    businessName: b.name,
    toc: false,
    sections: [{ heading: `${b.name}: Loan Request Summary`, blocks, newPage: false }],
    disclaimer: DISCLAIMER,
    accent: b.accentColor ?? DEFAULT_ACCENT,
  };
  const notes: string[] = [];
  if (!gate.ok) notes.push("Projections are left out until the financial model is complete.");
  doc.sections[0].blocks.push({ t: "para", style: "small", runs: [{ text: `Prepared ${monthYear(now)}. ${DISCLAIMER}` }] });
  return { doc, warnings: { placeholders: findPlaceholders(doc), notes } };
}
