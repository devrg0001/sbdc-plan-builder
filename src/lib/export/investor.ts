/**
 * The Early Stage Firm Client Profile (templates/Sample Early Stage Profile Equity.doc): a header
 * with the company and its contact, then the template's labelled sections in order, each with the
 * owner's approved draft. Forecast, deal terms, funding to date and use of proceeds are tables
 * computed in code. Limited to three pages; the run reports it when it is longer.
 */
import { breakEvenTiming, investorTerms } from "@/lib/finance/investor";
import { DISCLAIMER, findPlaceholders, markdownToBlocks, placeholder, type Block, type PlanDoc, type Run, type TableBlock } from "./doc";
import type { ExportData } from "./load";
import { citeNumbers, DEFAULT_ACCENT, fact, financialGate, monthYear, summaryUses, withCites, type ExportWarnings } from "./lending";
import { money } from "./statements";

export const PROFILE_MAX_PAGES = 3;

function forecastTable(o: NonNullable<ExportData["financials"]>["outputs"]): TableBlock {
  const opex = o.annual.map((y) => y.payroll + y.payrollTax + y.expenses);
  return {
    t: "table",
    caption: `${o.annual.length}-year forecast (US dollars)`,
    columns: [{ label: "", weight: 2.2 }, ...o.annual.map((y) => ({ label: `Year ${y.year}`, align: "right" as const }))],
    rows: [
      { cells: ["Revenue", ...o.annual.map((y) => money(y.revenue))] },
      { cells: ["Cost of goods sold", ...o.annual.map((y) => money(y.cogs))] },
      { cells: ["Gross profit", ...o.annual.map((y) => money(y.grossProfit))], style: "subtotal" },
      { cells: ["Operating expenses", ...opex.map((v) => money(v))] },
      { cells: ["Depreciation and interest", ...o.annual.map((y) => money(y.depreciation + y.interest))] },
      { cells: ["Net income", ...o.annual.map((y) => money(y.netIncome))], style: "total" },
      { cells: ["Ending cash", ...o.annual.map((y) => money(y.endingCash))] },
    ],
  };
}

function monthText(m: number | null, years: number) {
  return m === null ? `not within the ${years}-year forecast` : `month ${m} (year ${Math.ceil(m / 12)})`;
}

/** Labelled fields from the deal arithmetic; anything unknown is a placeholder. */
function termsBlocks(data: ExportData): Block[] {
  const t = investorTerms(data.facts);
  const val = (n: number | null, what: string): string | Run[] => (n === null ? [placeholder(what)] : money(n));
  const rows: TableBlock["rows"] = [
    { cells: ["Amount sought", val(t.raise, "amount being raised")] },
    { cells: ["Instrument", t.instrument ?? [placeholder("instrument: equity, SAFE or convertible note")]] },
    { cells: [`Pre-money valuation${t.derived.preMoney ? " (calculated)" : ""}`, val(t.preMoney, "pre-money valuation")] },
    { cells: ["Post-money valuation (calculated)", val(t.postMoney, "post-money valuation")] },
    { cells: [`Equity offered${t.derived.equityPct ? " (calculated)" : ""}`, t.equityPct === null ? [placeholder("equity offered")] : `${t.equityPct.toFixed(2).replace(/\.?0+$/, "")}%`] },
  ];
  const blocks: Block[] = [{ t: "table", columns: [{ label: "Term", weight: 2.2 }, { label: "", align: "right", weight: 1.4 }], rows }];
  for (const p of t.problems) blocks.push({ t: "callout", runs: [placeholder("deal terms"), { text: ` ${p}` }] });
  return blocks;
}

function fundingToDateBlocks(data: ExportData, which: "founder" | "outside"): Block[] {
  const t = investorTerms(data.facts);
  if (which === "founder") {
    const rows: TableBlock["rows"] = [
      { cells: ["Founder cash", t.founderCash === null ? [placeholder("founder cash invested")] : money(t.founderCash)] },
      { cells: ["Founder non-cash (time, equipment, IP)", t.founderNonCash === null ? [placeholder("founder non-cash investment")] : money(t.founderNonCash)] },
    ];
    return [{ t: "table", columns: [{ label: "Founder investment to date", weight: 2.2 }, { label: "", align: "right", weight: 1.4 }], rows }];
  }
  if (t.fundingToDate === null) return [];
  return [{ t: "para", style: "note", runs: [{ text: `Total funding to date, founders and others: ${money(t.fundingToDate)} (calculated).` }] }];
}

export function buildProfile(data: ExportData, now = new Date()): { doc: PlanDoc; warnings: ExportWarnings } {
  const b = data.state.business;
  const nums = citeNumbers(data);
  const notes: string[] = [];
  const blocks: Block[] = [];

  // Header: contact line as in the sample (name – email; city, state – phone).
  blocks.push({
    t: "para",
    style: "lead",
    runs: [fact(data, "business.contact_person"), { text: " – " }, fact(data, "business.email"), { text: "   " }, { text: [b.city, b.state].filter(Boolean).join(", ") || "" }, { text: " – " }, fact(data, "business.phone")],
  });

  const f = data.financials;
  const gate = financialGate(data);
  for (const ps of data.state.sections) {
    const s = ps.section;
    if (s.output !== "profile" || s.key === "profile_header") continue;
    const draft = data.drafts.get(s.key);
    const body: Block[] = draft?.markdown?.trim()
      ? markdownToBlocks(withCites(draft.markdown, nums), data.facts).map((x) => (x.t === "heading" ? { t: "para" as const, runs: [{ text: x.text, bold: true }] } : x))
      : [];
    if (!draft?.markdown?.trim()) notes.push(`${s.exportHeading} has not been drafted.`);
    else if (!ps.approvedAt) notes.push(`${s.exportHeading} has not been approved by the owner.`);

    const extra: Block[] = [];
    if (s.key === "forecast_results") {
      if (gate.ok && f) {
        const be = breakEvenTiming(f.outputs);
        const years = f.outputs.annual.length;
        extra.push(...gate.blocks, forecastTable(f.outputs), { t: "para", style: "note", runs: [{ text: `From the financial model: profitable from ${monthText(be.profitMonth, years)}; cash-flow positive from ${monthText(be.cashFlowMonth, years)}.` }] });
        if (years < 5) notes.push("The forecast covers fewer than five years.");
      } else extra.push(...gate.blocks);
    }
    if (s.key === "deal_structure") extra.push(...termsBlocks(data));
    if (s.key === "founder_funding") extra.push(...fundingToDateBlocks(data, "founder"));
    if (s.key === "non_founder_funding") {
      const t = investorTerms(data.facts);
      if (!body.length) body.push({ t: "para", runs: [{ text: "Funding from others to date: " }, t.outsideToDate === null ? placeholder("funding from others to date") : { text: money(t.outsideToDate) }] });
      extra.push(...fundingToDateBlocks(data, "outside"));
    }
    if (s.key === "use_of_proceeds" && gate.ok && f) {
      const uses = summaryUses(f.outputs);
      extra.push({
        t: "table",
        columns: [{ label: "Use of proceeds", weight: 3 }, { label: "Amount", align: "right" }],
        rows: [...uses.map((u) => ({ cells: [u.label, money(u.amount)] as string[] })), { cells: ["Total uses (this raise and other sources)", money(f.outputs.sourcesUses.totalUses)], style: "total" as const }],
      });
    }
    if (s.key === "competition" && !body.length) {
      const confirmed = data.state.competitors.filter((c) => c.confirmed).sort((a, z) => a.order - z.order);
      if (confirmed.length) body.push({ t: "list", ordered: false, items: confirmed.map((c) => [{ text: c.name, bold: true }, { text: c.background ? ` – ${c.background}` : "" }]) });
    }
    if (s.key === "company_team" && !body.length) {
      const team = data.state.people.filter((p) => p.kind !== "ADVISOR" && p.kind !== "EMPLOYEE");
      if (team.length) body.push({ t: "list", ordered: false, items: team.map((p) => [{ text: p.name, bold: true }, { text: `${p.title ? `, ${p.title}` : ""}${p.background ? `: ${p.background}` : ""}` }]) });
    }
    if (s.key === "outside_advisors" && !body.length) {
      const adv = data.state.people.filter((p) => p.kind === "ADVISOR");
      if (adv.length) body.push({ t: "list", ordered: false, items: adv.map((p) => [{ text: p.name, bold: true }, { text: p.title ? `, ${p.title}` : "" }]) });
    }
    if (!body.length && !extra.length) body.push({ t: "para", runs: [placeholder(`${s.exportHeading}: ${s.items[0]?.text ?? "not drafted yet"}`)] });
    // Run-in label, as on the SBDC form: "Venture Concept  The company…".
    const label: Run = { text: `${s.exportHeading}   `, bold: true };
    if (body[0]?.t === "para") body[0] = { ...body[0], runs: [label, ...body[0].runs] };
    else body.unshift({ t: "para", runs: [label] });
    blocks.push(...body, ...extra);
  }

  // Sources the profile cites, numbered as in the drafts.
  const cited = new Set<number>();
  for (const ps of data.state.sections) {
    const d = data.drafts.get(ps.section.key);
    if (ps.section.output !== "profile" || !d?.markdown) continue;
    for (const m of d.markdown.matchAll(/\{\{cite:([a-z0-9]+)\}\}/g)) if (nums.has(m[1])) cited.add(nums.get(m[1])!);
  }
  if (cited.size) {
    const byNum = new Map(data.citations.map((c, i) => [i + 1, c]));
    blocks.push({ t: "heading", level: 3, text: "Sources" });
    blocks.push({
      t: "para",
      style: "small",
      runs: [{ text: [...cited].sort((a, z) => a - z).map((n) => `[${n}] ${(byNum.get(n)!.title ?? "").replace(/\s*(\.{3}|…)\s*$/, "")} ${byNum.get(n)!.url}`).join("   ") }],
    });
  }
  blocks.push({ t: "para", style: "small", runs: [{ text: `Prepared ${monthYear(now)}. ${DISCLAIMER}` }] });

  if (!f) notes.push("The financial model has not been started, so the forecast is left out.");
  else if (f.resolved.missing.length) notes.push(`The financial model is missing ${f.resolved.missing.length} inputs, so the forecast is left out.`);
  for (const p of investorTerms(data.facts).problems) notes.push(`Deal terms: ${p}`);

  const doc: PlanDoc = {
    kind: "profile",
    title: `${b.name}: Early Stage Firm Client Profile`,
    businessName: b.name,
    toc: false,
    sections: [{ heading: b.name, blocks, newPage: false }],
    disclaimer: DISCLAIMER,
    accent: b.accentColor ?? DEFAULT_ACCENT,
  };
  return { doc, warnings: { placeholders: findPlaceholders(doc), notes } };
}

