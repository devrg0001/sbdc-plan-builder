/**
 * Builds the investor pitch deck from plan state: one slide per rubric topic, in the template's
 * order, each with a takeaway headline, a layout chosen for its content, native charts from the
 * financial model, and speaker notes. Figures come from facts and the engine, never from prose.
 */
import { markdownToBlocks, type Run } from "../doc";
import type { ExportData } from "../load";
import { citeNumbers, DEFAULT_ACCENT, financialGate, summaryUses, withCites } from "../lending";
import { imageSize, tint, usableAccent } from "../image";
import { formatFactValue } from "@/lib/facts";
import { breakEvenTiming, investorTerms } from "@/lib/finance/investor";
import {
  fit, plainText, SLIDE_H, SLIDE_W, textHeight,
  type Para, type Prim, type TextPrim, type TRun,
} from "./primitives";

export const DECK_DISCLAIMER = "Prepared with a planning aid. Not legal, tax, securities or investment advice. Projections are estimates, not guarantees.";

export interface Slide {
  key: string;
  title: string;
  prims: Prim[];
  notes: string;
  background: string;
}

export interface Deck {
  title: string;
  businessName: string;
  accent: string;
  slides: Slide[];
}

export interface DeckWarnings {
  placeholders: { section: string; text: string }[];
  notes: string[];
}

const INK = "1B2430", MUTED = "5B6676", LINE = "E3E1DA", PAPER = "FAF9F6", WHITE = "FFFFFF";
const PH_COLOR = "B45309";
const M = 0.65;
const CONTENT_TOP = 2.3, CONTENT_BOTTOM = 6.7;

interface Section {
  key: string;
  title: string;
  eyebrow: string;
  headline: TRun[];
  bullets: TRun[][];
  notes: string | null;
  drafted: boolean;
}

interface Ctx {
  data: ExportData;
  accent: string;
  soft: string; // light tint of the accent for cards
  warnings: DeckWarnings;
  slideNo: number;
  current: string;
}

// ——— Text helpers ———

function toTRuns(runs: Run[]): TRun[] {
  return runs.map((r) => ({ text: r.text, bold: r.bold, italic: r.italic, placeholder: r.placeholder, sup: r.cite }));
}

/** Split "[CONFIRM: …]" spans out of plain text so they render as placeholders. */
function splitPlaceholders(text: string): TRun[] {
  const out: TRun[] = [];
  let last = 0;
  for (const m of text.matchAll(/\[CONFIRM:[^\]]*\]/g)) {
    if (m.index! > last) out.push({ text: text.slice(last, m.index) });
    out.push({ text: m[0], placeholder: true });
    last = m.index! + m[0].length;
  }
  if (last < text.length) out.push({ text: text.slice(last) });
  return out.length ? out : [{ text }];
}

const ph = (what: string): TRun => ({ text: `[CONFIRM: ${what}]`, placeholder: true });

function moneyShort(n: number | null | undefined): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return "—";
  const a = Math.abs(n), sign = n < 0 ? "−" : "";
  if (a >= 1e9) return `${sign}$${(a / 1e9).toFixed(a >= 1e10 ? 0 : 1).replace(/\.0$/, "")}B`;
  if (a >= 1e6) return `${sign}$${(a / 1e6).toFixed(a >= 1e7 ? 1 : 2).replace(/\.?0+$/, "")}M`;
  if (a >= 1e4) return `${sign}$${Math.round(a / 1e3)}K`;
  return `${sign}$${Math.round(a).toLocaleString("en-US")}`;
}

function factRuns(ctx: Ctx, key: string, what?: string): TRun[] {
  const f = ctx.data.facts.get(key);
  if (f?.status === "CONFIRMED") {
    const s = formatFactValue(f);
    if (s) return [{ text: s }];
  }
  return [ph(what ?? f?.label ?? key.split(".").pop()!.replace(/_/g, " "))];
}

function monthLabel(m: number | null, years: number) {
  if (m === null) return `Beyond year ${years}`;
  return `Month ${m} (year ${Math.ceil(m / 12)})`;
}

// ——— Section parsing ———

function parseSection(ctx: Ctx, key: string, title: string): Section {
  const draft = ctx.data.drafts.get(key);
  const eyebrow = title.replace(/\s*[–-]\s*Your Solution$/, "").replace(/^Funding Sought.*$/, "Funding Sought").toUpperCase();
  if (!draft?.markdown?.trim()) {
    return { key, title, eyebrow, headline: [ph(`${title} slide not drafted yet`)], bullets: [], notes: null, drafted: false };
  }
  const nums = citeNumbers(ctx.data);
  const blocks = markdownToBlocks(withCites(draft.markdown, nums), ctx.data.facts);
  let headline: TRun[] | null = null;
  const bullets: TRun[][] = [];
  let notes: string | null = null;
  for (const b of blocks) {
    if (b.t === "heading" && !headline) headline = splitPlaceholders(b.text);
    else if (b.t === "list") bullets.push(...b.items.map(toTRuns));
    else if (b.t === "para") {
      const text = b.runs.map((r) => r.text).join("");
      const m = text.match(/^\s*(speaker\s+)?notes?\s*:\s*/i);
      if (m) notes = text.slice(m[0].length).trim();
      else if (!headline) headline = toTRuns(b.runs);
      else bullets.push(toTRuns(b.runs));
    } else if (b.t === "heading") bullets.push(splitPlaceholders(b.text));
  }
  return { key, title, eyebrow, headline: headline ?? [ph(`headline for ${title}`)], bullets: bullets.slice(0, 6), notes, drafted: true };
}

// ——— Primitive builders ———

function text(x: number, y: number, w: number, h: number, paras: Para[], o: Partial<TextPrim> & { max: number; min: number; ctx?: Ctx }): TextPrim {
  const font = o.font ?? "body";
  const pitch = o.pitch ?? 1.22;
  const f = fit(paras, font, w, h, o.max, o.min, pitch, o.bold);
  if (f.overflow && o.ctx) o.ctx.warnings.notes.push(`Slide ${o.ctx.slideNo} (${o.ctx.current}): some text is too long to fit; shorten it.`);
  return { k: "text", x, y, w, h, paras, font, size: f.size, color: o.color ?? INK, bold: o.bold, align: o.align, valign: o.valign ?? "top", pitch, charSpacing: o.charSpacing, bulletColor: o.bulletColor };
}

const P = (runs: TRun[] | string, extra: Partial<Para> = {}): Para => ({ runs: typeof runs === "string" ? [{ text: runs }] : runs, ...extra });

function chrome(ctx: Ctx, s: { eyebrow: string; headline: TRun[] }, opts: { dark?: boolean } = {}): Prim[] {
  const fg = opts.dark ? WHITE : INK;
  const sub = opts.dark ? WHITE : MUTED;
  const prims: Prim[] = [
    text(M, 0.42, 9, 0.3, [P(s.eyebrow)], { max: 11, min: 11, bold: true, color: opts.dark ? WHITE : ctx.accent, charSpacing: 1.5 }),
    text(M, 0.78, SLIDE_W - 2 * M, 1.3, [P(s.headline)], { font: "head", max: 30, min: 20, pitch: 1.12, color: fg, ctx }),
    { k: "line", x1: M, y1: 6.95, x2: SLIDE_W - M, y2: 6.95, color: opts.dark ? tint(ctx.accent, 0.35) : LINE, width: 0.75 },
    text(M, 7.03, 7, 0.28, [P(ctx.data.state.business.name)], { max: 9, min: 9, color: sub }),
    text(SLIDE_W - M - 1.2, 7.03, 1.2, 0.28, [P(String(ctx.slideNo))], { max: 9, min: 9, color: sub, align: "right" }),
  ];
  return prims;
}

function bulletBox(ctx: Ctx, x: number, y: number, w: number, h: number, bullets: TRun[][], o: { max?: number; min?: number; color?: string } = {}): Prim[] {
  if (!bullets.length) return [];
  return [text(x, y, w, h, bullets.map((b) => P(b, { bullet: true, gapBefore: 0.7 })), { max: o.max ?? 20, min: o.min ?? 12, pitch: 1.28, color: o.color ?? INK, bulletColor: ctx.accent, ctx })];
}

function card(x: number, y: number, w: number, h: number, fill: string, line?: string): Prim {
  return { k: "rect", x, y, w, h, fill, line, radius: 0.08 };
}

function figureCard(ctx: Ctx, x: number, y: number, w: number, h: number, value: TRun[], label: string): Prim[] {
  return [
    card(x, y, w, h, ctx.soft),
    { k: "rect", x, y: y + 0.18, w: 0.06, h: h - 0.36, fill: ctx.accent },
    text(x + 0.3, y + 0.16, w - 0.5, h * 0.56, [P(value)], { font: "body", max: 28, min: 15, bold: true, color: ctx.accent, valign: "bottom", pitch: 1.1, ctx }),
    text(x + 0.3, y + 0.2 + h * 0.56, w - 0.5, h * 0.36 - 0.2, [P(label.toUpperCase())], { max: 10.5, min: 8, bold: true, color: MUTED, charSpacing: 1 }),
  ];
}

// ——— Layouts ———

function layoutStatement(ctx: Ctx, s: Section, figures: { value: TRun[]; label: string }[] = []): Prim[] {
  const prims = chrome(ctx, s);
  const figs = figures.slice(0, 3);
  const bw = figs.length ? 7.5 : SLIDE_W - 2 * M;
  prims.push(...bulletBox(ctx, M, CONTENT_TOP + 0.1, bw, CONTENT_BOTTOM - CONTENT_TOP - 0.1, s.bullets));
  if (figs.length) {
    const x = 8.75, w = SLIDE_W - M - x, gap = 0.22;
    const h = Math.min(1.35, (CONTENT_BOTTOM - CONTENT_TOP - gap * (figs.length - 1)) / figs.length);
    figs.forEach((f, i) => prims.push(...figureCard(ctx, x, CONTENT_TOP + i * (h + gap), w, h, f.value, f.label)));
  }
  return prims;
}

function layoutPairs(ctx: Ctx, s: Section, pairs: { label: string; value: TRun[] }[]): Prim[] {
  const prims = chrome(ctx, s);
  const x = M, w = 5.7;
  const rowH = Math.min(0.82, (CONTENT_BOTTOM - CONTENT_TOP) / Math.max(1, pairs.length));
  pairs.forEach((p, i) => {
    const y = CONTENT_TOP + i * rowH;
    prims.push(text(x, y, w, 0.26, [P(p.label.toUpperCase())], { max: 9.5, min: 9.5, bold: true, color: MUTED, charSpacing: 1 }));
    prims.push(text(x, y + 0.27, w, rowH - 0.36, [P(p.value)], { max: 15, min: 10, color: INK, ctx }));
    if (i < pairs.length - 1) prims.push({ k: "line", x1: x, y1: y + rowH - 0.06, x2: x + w, y2: y + rowH - 0.06, color: LINE, width: 0.75 });
  });
  prims.push({ k: "rect", x: 6.85, y: CONTENT_TOP, w: 0.03, h: CONTENT_BOTTOM - CONTENT_TOP, fill: ctx.soft });
  prims.push(...bulletBox(ctx, 7.25, CONTENT_TOP + 0.05, SLIDE_W - M - 7.25, CONTENT_BOTTOM - CONTENT_TOP, s.bullets, { max: 18 }));
  return prims;
}

function initials(name: string) {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join("");
}

function personCard(ctx: Ctx, p: ExportData["state"]["people"][number], x: number, y: number, cw: number, ch: number): Prim[] {
  const out: Prim[] = [card(x, y, cw, ch, WHITE, LINE)];
  const d = Math.min(0.72, ch * 0.32);
  out.push({ k: "rect", x: x + 0.25, y: y + 0.25, w: d, h: d, fill: ctx.soft, radius: 1 });
  out.push(text(x + 0.25, y + 0.25, d, d, [P(initials(p.name))], { font: "head", max: 18, min: 11, bold: true, color: ctx.accent, align: "center", valign: "middle", pitch: 1 }));
  out.push(text(x + 0.25 + d + 0.2, y + 0.2, cw - d - 0.7, d + 0.12, [P(p.name, { bold: true }), P([{ text: p.title ?? "" }], { scale: 0.72, color: ctx.accent, gapBefore: 0.25 })], { font: "body", max: 16, min: 10, valign: "middle", pitch: 1.15 }));
  const bg = (p.background ?? "").trim();
  out.push(text(x + 0.25, y + 0.25 + d + 0.2, cw - 0.5, ch - d - 0.65, [P(bg ? bg : [ph("one line of relevant experience")])], { max: 12.5, min: 9, color: MUTED, pitch: 1.25, ctx }));
  return out;
}

function layoutTeam(ctx: Ctx, s: Section): Prim[] {
  const people = ctx.data.state.people.filter((p) => p.kind === "OWNER" || p.kind === "MANAGER").slice(0, 6);
  if (!people.length) return layoutStatement(ctx, { ...s, bullets: s.bullets.length ? s.bullets : [[ph("key managers: names, titles and experience")]] });
  const prims = chrome(ctx, s);
  const gap = 0.25;
  if (people.length === 4 && s.bullets.length) {
    const leftW = 4.3;
    prims.push(...bulletBox(ctx, M, CONTENT_TOP + 0.05, leftW, CONTENT_BOTTOM - CONTENT_TOP, s.bullets, { max: 17 }));
    const gx = M + leftW + 0.45, gw = SLIDE_W - M - gx;
    const cw = (gw - gap) / 2, ch = (CONTENT_BOTTOM - CONTENT_TOP - gap) / 2;
    people.forEach((p, i) => prims.push(...personCard(ctx, p, gx + (i % 2) * (cw + gap), CONTENT_TOP + Math.floor(i / 2) * (ch + gap), cw, ch)));
    return prims;
  }
  const cols = people.length <= 3 ? people.length : 3;
  const rows = Math.ceil(people.length / cols);
  const bulletsBelow = rows === 1 && s.bullets.length > 0;
  const gridH = bulletsBelow ? 2.2 : CONTENT_BOTTOM - CONTENT_TOP;
  const cw = (SLIDE_W - 2 * M - gap * (cols - 1)) / cols;
  const ch = (gridH - gap * (rows - 1)) / rows;
  people.forEach((p, i) => prims.push(...personCard(ctx, p, M + (i % cols) * (cw + gap), CONTENT_TOP + Math.floor(i / cols) * (ch + gap), cw, ch)));
  if (bulletsBelow) {
    const y = CONTENT_TOP + gridH + 0.35;
    const n = Math.min(3, s.bullets.length);
    const bw = (SLIDE_W - 2 * M - gap * (n - 1)) / n;
    s.bullets.slice(0, n).forEach((b, i) => {
      const x = M + i * (bw + gap);
      prims.push({ k: "line", x1: x, y1: y, x2: x + 0.6, y2: y, color: ctx.accent, width: 1.5 });
      prims.push(text(x, y + 0.15, bw, CONTENT_BOTTOM - y - 0.15, [P(b)], { max: 15, min: 10, pitch: 1.28, ctx }));
    });
  }
  return prims;
}

function layoutCards(ctx: Ctx, s: Section): Prim[] {
  const items = s.bullets.length ? s.bullets : [[ph(`points for ${s.title}`)]];
  const prims = chrome(ctx, s);
  const n = Math.min(6, items.length);
  const cols = n <= 3 ? n : n === 4 ? 2 : 3;
  const rows = Math.ceil(n / cols);
  const gap = 0.28;
  const cw = (SLIDE_W - 2 * M - gap * (cols - 1)) / cols;
  const ch = (CONTENT_BOTTOM - CONTENT_TOP - gap * (rows - 1)) / rows;
  items.slice(0, n).forEach((b, i) => {
    const x = M + (i % cols) * (cw + gap), y = CONTENT_TOP + Math.floor(i / cols) * (ch + gap);
    prims.push(card(x, y, cw, ch, ctx.soft));
    prims.push(text(x + 0.3, y + 0.25, 1, 0.45, [P(String(i + 1).padStart(2, "0"))], { font: "head", max: 18, min: 18, bold: true, color: ctx.accent }));
    prims.push({ k: "line", x1: x + 0.3, y1: y + 0.78, x2: x + 0.9, y2: y + 0.78, color: ctx.accent, width: 1.5 });
    prims.push(text(x + 0.3, y + 0.95, cw - 0.6, ch - 1.15, [P(b)], { max: rows === 1 ? 19 : 16, min: 10.5, pitch: 1.28, ctx }));
  });
  return prims;
}

function layoutStats(ctx: Ctx, s: Section, stats: { value: TRun[]; label: string }[]): Prim[] {
  if (stats.length < 2) return layoutStatement(ctx, s, stats);
  const prims = chrome(ctx, s);
  const n = Math.min(3, stats.length);
  const gap = 0.3;
  const w = (SLIDE_W - 2 * M - gap * (n - 1)) / n;
  stats.slice(0, n).forEach((st, i) => {
    const x = M + i * (w + gap);
    prims.push({ k: "line", x1: x, y1: CONTENT_TOP, x2: x + w, y2: CONTENT_TOP, color: ctx.accent, width: 2 });
    prims.push(text(x, CONTENT_TOP + 0.15, w, 0.85, [P(st.value)], { font: "body", max: 32, min: 17, bold: true, color: ctx.accent, valign: "bottom", pitch: 1.05, ctx }));
    prims.push(text(x, CONTENT_TOP + 1.05, w, 0.6, [P(st.label)], { max: 12, min: 9, color: MUTED, pitch: 1.2 }));
  });
  prims.push(...bulletBox(ctx, M, CONTENT_TOP + 1.95, SLIDE_W - 2 * M, CONTENT_BOTTOM - CONTENT_TOP - 1.95, s.bullets, { max: 17 }));
  return prims;
}

function clip(s: string, n: number) {
  return s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s;
}

function layoutCompetition(ctx: Ctx, s: Section): Prim[] {
  const comps = ctx.data.state.competitors.filter((c) => c.confirmed).sort((a, b) => a.order - b.order).slice(0, 4);
  if (!comps.length) return layoutCards(ctx, { ...s, bullets: s.bullets.length ? s.bullets : [[ph("confirm 3–4 competitors on the Research page")]] });
  const prims = chrome(ctx, s);
  const tw = s.bullets.length ? 8.1 : SLIDE_W - 2 * M;
  const colW = [tw * 0.26, tw * 0.37, tw * 0.37];
  const size = 10.5;
  const header = ["Competitor", "Their advantage", "Their vulnerability"];
  const rows = comps.map((c) => [c.name, clip(c.pros.join("; ") || "—", 150), clip(c.cons.join("; ") || "—", 150)]);
  const rowHs = [0.42, ...rows.map((r) => Math.max(0.55, Math.max(...r.map((cell, j) => textHeight([P(cell)], "body", size, (colW[j] - 0.24) * 0.96, 1.25))) + 0.22))];
  prims.push({ k: "table", x: M, y: CONTENT_TOP, w: tw, colW, header, rows, size, rowHs, headFill: ctx.accent, headColor: WHITE, zebra: PAPER, lineColor: LINE });
  if (s.bullets.length) prims.push(...bulletBox(ctx, M + tw + 0.4, CONTENT_TOP + 0.05, SLIDE_W - M - (M + tw + 0.4), CONTENT_BOTTOM - CONTENT_TOP, s.bullets, { max: 16 }));
  const total = rowHs.reduce((a, b) => a + b, 0);
  if (total > CONTENT_BOTTOM - CONTENT_TOP) ctx.warnings.notes.push(`Slide ${ctx.slideNo} (${ctx.current}): the competitor table is long; shorten the strengths and weaknesses on the Research page.`);
  return prims;
}

function kpi(ctx: Ctx, x: number, y: number, w: number, value: string, label: string): Prim[] {
  return [
    text(x, y, w, 0.5, [P(value)], { font: "body", max: 22, min: 13, bold: true, color: INK, pitch: 1.05, ctx }),
    text(x, y + 0.5, w, 0.3, [P(label.toUpperCase())], { max: 9.5, min: 8, bold: true, color: MUTED, charSpacing: 1 }),
  ];
}

function layoutFinancials(ctx: Ctx, s: Section): Prim[] {
  const prims = chrome(ctx, s);
  const gate = financialGate(ctx.data);
  const f = ctx.data.financials;
  if (!gate.ok || !f) {
    prims.push(card(M, CONTENT_TOP, SLIDE_W - 2 * M, CONTENT_BOTTOM - CONTENT_TOP, PAPER, LINE));
    prims.push(text(M + 0.5, CONTENT_TOP, SLIDE_W - 2 * M - 1, CONTENT_BOTTOM - CONTENT_TOP, [P([ph("complete the five-year forecast on the Financials page")])], { max: 18, min: 12, align: "center", valign: "middle" }));
    return prims;
  }
  const o = f.outputs;
  const years = o.annual.length;
  const cw = 8.0;
  prims.push({
    k: "combo", x: M - 0.1, y: CONTENT_TOP - 0.05, w: cw, h: CONTENT_BOTTOM - CONTENT_TOP + 0.1,
    categories: o.annual.map((a) => `Year ${a.year}`),
    bars: { name: "Revenue", values: o.annual.map((a) => Math.round(a.revenue)), color: ctx.accent },
    line: { name: "Net income", values: o.annual.map((a) => Math.round(a.netIncome)), color: INK },
  });
  const be = breakEvenTiming(o);
  const x = M + cw + 0.35, w = SLIDE_W - M - x;
  prims.push({ k: "rect", x: x - 0.2, y: CONTENT_TOP, w: 0.03, h: CONTENT_BOTTOM - CONTENT_TOP, fill: ctx.soft });
  const last = o.annual[years - 1];
  prims.push(...kpi(ctx, x, CONTENT_TOP, w, moneyShort(last.revenue), `Year ${years} revenue`));
  prims.push(...kpi(ctx, x, CONTENT_TOP + 0.95, w, monthLabel(be.profitMonth, years), "Profitable from"));
  prims.push(...kpi(ctx, x, CONTENT_TOP + 1.9, w, monthLabel(be.cashFlowMonth, years), "Cash-flow positive from"));
  if (s.bullets.length) prims.push(...bulletBox(ctx, x, CONTENT_TOP + 2.9, w, CONTENT_BOTTOM - CONTENT_TOP - 2.9, s.bullets.slice(0, 3), { max: 12.5, min: 9.5 }));
  if (!f.approved) ctx.warnings.notes.push("The financial model has not been approved; the deck's charts use unapproved figures.");
  return prims;
}

function layoutFunding(ctx: Ctx, s: Section): Prim[] {
  const prims = chrome(ctx, s);
  const t = investorTerms(ctx.data.facts);
  const f = ctx.data.financials;
  const gate = financialGate(ctx.data);
  const leftW = 7.3;
  if (gate.ok && f) {
    const uses = [...summaryUses(f.outputs)].sort((a, b) => b.amount - a.amount);
    prims.push(text(M, CONTENT_TOP - 0.02, leftW, 0.3, [P("USE OF PROCEEDS")], { max: 10, min: 10, bold: true, color: MUTED, charSpacing: 1 }));
    prims.push({ k: "hbar", x: M, y: CONTENT_TOP + 0.35, w: leftW, h: s.bullets.length ? 2.75 : 4.0, labels: uses.map((u) => u.label), values: uses.map((u) => Math.round(u.amount)), color: ctx.accent });
  } else {
    prims.push(card(M, CONTENT_TOP, leftW, 2.9, PAPER, LINE));
    prims.push(text(M + 0.4, CONTENT_TOP, leftW - 0.8, 2.9, [P([ph("use of proceeds: add startup costs on the Financials page")])], { max: 16, min: 11, align: "center", valign: "middle" }));
  }
  if (s.bullets.length) prims.push(...bulletBox(ctx, M, CONTENT_TOP + 3.3, leftW, CONTENT_BOTTOM - CONTENT_TOP - 3.3, s.bullets.slice(0, 3), { max: 14, min: 10 }));
  const x = M + leftW + 0.45, w = SLIDE_W - M - x;
  const raiseRuns: TRun[] = t.raise !== null ? [{ text: moneyShort(t.raise) }] : [ph("amount")];
  prims.push(card(x, CONTENT_TOP, w, 1.45, ctx.accent));
  prims.push(text(x + 0.3, CONTENT_TOP + 0.15, w - 0.6, 0.3, [P("RAISING")], { max: 10, min: 10, bold: true, color: WHITE, charSpacing: 1.5 }));
  prims.push(text(x + 0.3, CONTENT_TOP + 0.45, w - 0.6, 0.65, [P(raiseRuns)], { font: "body", max: 32, min: 17, bold: true, color: WHITE, pitch: 1.05 }));
  prims.push(text(x + 0.3, CONTENT_TOP + 1.07, w - 0.6, 0.3, [P(t.instrument ? [{ text: t.instrument }] : [ph("instrument")])], { max: 12, min: 8.5, color: WHITE }));
  const cells: { label: string; value: TRun[] }[] = [
    { label: "Pre-money valuation", value: t.preMoney !== null ? [{ text: moneyShort(t.preMoney) }] : [ph("pre-money")] },
    { label: "Post-money valuation", value: t.postMoney !== null ? [{ text: moneyShort(t.postMoney) }] : [ph("post-money")] },
    { label: "Equity offered", value: t.equityPct !== null ? [{ text: `${t.equityPct.toFixed(t.equityPct % 1 ? 1 : 0)}%` }] : [ph("equity %")] },
    { label: "Funding to date", value: t.fundingToDate !== null ? [{ text: moneyShort(t.fundingToDate) }] : [ph("to date")] },
  ];
  const gw = (w - 0.2) / 2, gh = 1.08;
  cells.forEach((c, i) => {
    const cx = x + (i % 2) * (gw + 0.2), cy = CONTENT_TOP + 1.7 + Math.floor(i / 2) * (gh + 0.2);
    prims.push(card(cx, cy, gw, gh, ctx.soft));
    prims.push(text(cx + 0.22, cy + 0.12, gw - 0.4, 0.52, [P(c.value)], { font: "body", max: 21, min: 12, bold: true, color: ctx.accent, valign: "bottom", pitch: 1.05 }));
    prims.push(text(cx + 0.22, cy + 0.68, gw - 0.4, 0.34, [P(c.label.toUpperCase())], { max: 8.5, min: 7, bold: true, color: MUTED, charSpacing: 0.8 }));
  });
  prims.push(text(x, CONTENT_TOP + 1.7 + 2 * gh + 0.32, w, 0.3, [P("Post-money = pre-money + raise; equity = raise ÷ post-money. Calculated by the app.")], { max: 8.5, min: 7, color: MUTED }));
  for (const p of t.problems) ctx.warnings.notes.push(`Deal terms: ${p}`);
  return prims;
}

function layoutTitle(ctx: Ctx, tagline: TRun[]): Prim[] {
  const b = ctx.data.state.business;
  const t = investorTerms(ctx.data.facts);
  const panelW = 4.9;
  const prims: Prim[] = [{ k: "rect", x: 0, y: 0, w: panelW, h: SLIDE_H, fill: ctx.accent }];
  if (ctx.data.logo) {
    prims.push(card(M, 0.7, 2.9, 1.5, WHITE));
    const box = { x: M + 0.2, y: 0.85, w: 2.5, h: 1.2 };
    const { width, height } = imageSize(ctx.data.logo.data);
    const scale = Math.min(box.w / (width || 1), box.h / (height || 1));
    const w = (width || 1) * scale, h = (height || 1) * scale;
    prims.push({ k: "image", x: box.x + (box.w - w) / 2, y: box.y + (box.h - h) / 2, w, h, data: ctx.data.logo.data, mime: ctx.data.logo.mime });
  }
  prims.push(text(M, 5.75, panelW - 2 * M, 0.3, [P("INVESTOR PRESENTATION")], { max: 11, min: 11, bold: true, color: WHITE, charSpacing: 2 }));
  const when = new Date().toLocaleDateString("en-US", { month: "long", year: "numeric" });
  prims.push(text(M, 6.1, panelW - 2 * M, 0.6, [P([b.city, b.state].filter(Boolean).join(", ") || " "), P(when, { gapBefore: 0.2 })], { max: 12, min: 10, color: WHITE }));
  const x = panelW + 0.85, w = SLIDE_W - x - M;
  prims.push(text(x, 1.6, w, 2.2, [P(b.name)], { font: "head", max: 48, min: 28, bold: true, valign: "bottom", pitch: 1.05, ctx }));
  prims.push({ k: "line", x1: x, y1: 4.05, x2: x + 1.2, y2: 4.05, color: ctx.accent, width: 3 });
  prims.push(text(x, 4.3, w, 1.25, [P(tagline)], { max: 20, min: 13, color: MUTED, pitch: 1.3, ctx }));
  if (t.raise !== null) {
    const label = `Raising ${moneyShort(t.raise)}${t.instrument ? ` · ${t.instrument}` : ""}`;
    prims.push(card(x, 5.75, Math.min(w, 0.9 + label.length * 0.115), 0.55, ctx.soft));
    prims.push(text(x + 0.25, 5.75, w, 0.55, [P(label)], { max: 14, min: 10, bold: true, color: ctx.accent, valign: "middle" }));
  }
  prims.push(text(x, 6.95, w, 0.4, [P(DECK_DISCLAIMER)], { max: 8, min: 7, color: MUTED }));
  return prims;
}

function layoutClosing(ctx: Ctx, s: Section): Prim[] {
  const b = ctx.data.state.business;
  const prims: Prim[] = [...chrome(ctx, { eyebrow: "NEXT STEPS", headline: [] }, { dark: true }).slice(2)];
  prims.push(text(M, 1.5, SLIDE_W - 2 * M, 1.9, [P(s.headline)], { font: "head", max: 40, min: 24, bold: true, color: WHITE, valign: "bottom", pitch: 1.1, ctx }));
  prims.push({ k: "line", x1: M, y1: 3.65, x2: M + 1.2, y2: 3.65, color: WHITE, width: 3 });
  prims.push(...bulletBox(ctx, M, 3.95, 7.4, 2.3, s.bullets.slice(0, 3), { max: 18, min: 12, color: WHITE }).map((p) => (p.k === "text" ? { ...p, bulletColor: WHITE } : p)));
  const contact: Para[] = [P("CONTACT", { bold: true, scale: 0.8 })];
  const person = ctx.data.facts.get("business.contact_person");
  for (const k of ["business.contact_person", "business.email", "business.phone", "business.website"]) {
    const f = ctx.data.facts.get(k);
    if (f?.status === "CONFIRMED" && formatFactValue(f)) contact.push(P(formatFactValue(f), { gapBefore: 0.35 }));
  }
  if (contact.length === 1) contact.push(P(person ? factRuns(ctx, "business.contact_person") : [ph("contact name, email and phone")], { gapBefore: 0.35 }));
  prims.push(text(8.6, 3.95, SLIDE_W - M - 8.6, 2.3, contact, { max: 14, min: 10, color: WHITE, pitch: 1.25 }));
  prims.push(text(M, 6.45, SLIDE_W - 2 * M, 0.4, [P(`${b.name}. ${DECK_DISCLAIMER}`)], { max: 9, min: 7.5, color: WHITE }));
  return prims;
}

function layoutSources(ctx: Ctx, used: number[]): Prim[] {
  const prims = chrome(ctx, { eyebrow: "SOURCES", headline: [{ text: "Where the market figures come from" }] });
  const byNum = new Map(ctx.data.citations.map((c, i) => [i + 1, c]));
  const items = used.map((n) => {
    const c = byNum.get(n)!;
    const title = (c.title ?? c.publisher ?? "").replace(/\s*(\.{3}|…)\s*$/, "").trim();
    return P(`[${n}] ${title ? `${clip(title, 90)}. ` : ""}${clip(c.url, 80)}`, { gapBefore: 0.5 });
  });
  const half = Math.ceil(items.length / 2);
  const cols = items.length > 6 ? [items.slice(0, half), items.slice(half)] : [items];
  const w = (SLIDE_W - 2 * M - 0.4 * (cols.length - 1)) / cols.length;
  cols.forEach((col, i) => prims.push(text(M + i * (w + 0.4), CONTENT_TOP, w, CONTENT_BOTTOM - CONTENT_TOP, col, { max: 11, min: 7.5, color: MUTED, pitch: 1.25, ctx })));
  return prims;
}

// ——— Assembly ———

function notApplicable(data: ExportData, sectionKey: string) {
  const ps = data.state.sections.find((s) => s.section.key === sectionKey);
  if (!ps) return true;
  const ids = new Set(ps.section.items.map((i) => i.id));
  const items = data.state.items.filter((i) => ids.has(i.itemId));
  return items.length > 0 && items.every((i) => i.status === "NOT_APPLICABLE");
}

const OPTIONAL = new Set(["deck_partnerships", "deck_manufacturing", "deck_final_thoughts", "deck_optional_topics"]);

export function buildDeck(data: ExportData): { deck: Deck; warnings: DeckWarnings } {
  const accent = usableAccent(data.state.business.accentColor ?? DEFAULT_ACCENT);
  const warnings: DeckWarnings = { placeholders: [], notes: [] };
  const ctx: Ctx = { data, accent, soft: tint(accent, 0.9), warnings, slideNo: 0, current: "" };
  const slides: Slide[] = [];
  const b = data.state.business;
  const sections = data.state.sections.filter((ps) => ps.section.output === "deck").map((ps) => ps.section);
  const parsed = new Map(sections.map((s) => [s.key, parseSection(ctx, s.key, s.title)]));
  const terms = investorTerms(data.facts);
  const f = data.financials;
  const gateOk = financialGate(data).ok;

  const add = (key: string, title: string, make: () => Prim[], notes: string, background = WHITE) => {
    ctx.slideNo = slides.length + 1;
    ctx.current = title;
    slides.push({ key, title, prims: make(), notes, background });
  };
  const notesFor = (s: Section) =>
    s.notes ?? (s.drafted ? `${plainText(s.headline)}\n\n${s.bullets.map((x) => `• ${plainText(x)}`).join("\n")}` : `This slide hasn't been drafted yet. Work through "${s.title}" with the advisor.`);

  // 1. Title
  const exec = parsed.get("deck_executive_summary");
  const tagline = exec?.drafted ? exec.headline : [ph("one-line description of the company")];
  add("title", "Title", () => layoutTitle(ctx, tagline), `${b.name}. ${exec?.notes ?? "Introduce yourself, the company and what you are asking for."}`, WHITE);

  let usedCites = new Set<number>();
  for (const sec of sections) {
    const s = parsed.get(sec.key)!;
    if (notApplicable(data, sec.key)) continue;
    if (OPTIONAL.has(sec.key) && !s.drafted && sec.key !== "deck_final_thoughts") continue;
    for (const run of [...s.headline, ...s.bullets.flat()]) if (run.sup) { const n = Number(run.text.replace(/\D/g, "")); if (n) usedCites.add(n); }
    switch (sec.key) {
      case "deck_company_background": {
        const legal = b.legalForm === "UNDECIDED" ? [ph("legal entity")] : factRuns(ctx, "business.legal_form", "legal entity");
        const pairs = [
          { label: "Legal entity", value: legal },
          { label: "Incorporated", value: factRuns(ctx, "business.start_date", "date incorporated") },
          { label: "Website", value: factRuns(ctx, "business.website", "website") },
          { label: "Location", value: [{ text: [b.city, b.state].filter(Boolean).join(", ") || "—" }] },
          { label: "Key contact", value: factRuns(ctx, "business.contact_person", "key contact") },
        ];
        add(sec.key, s.title, () => layoutPairs(ctx, s, pairs), notesFor(s));
        break;
      }
      case "deck_executive_summary": {
        const figs: { value: TRun[]; label: string }[] = [{ value: terms.raise !== null ? [{ text: moneyShort(terms.raise) }] : [ph("amount")], label: "Funding sought" }];
        const stage = data.facts.get("offering.stage");
        if (stage?.status === "CONFIRMED") figs.push({ value: [{ text: formatFactValue(stage) }], label: "Stage" });
        if (gateOk && f) figs.push({ value: [{ text: moneyShort(f.outputs.annual[f.outputs.annual.length - 1].revenue) }], label: `Year ${f.outputs.annual.length} revenue (forecast)` });
        add(sec.key, s.title, () => layoutStatement(ctx, s, figs), notesFor(s));
        break;
      }
      case "deck_management_team":
        add(sec.key, s.title, () => layoutTeam(ctx, s), notesFor(s));
        break;
      case "deck_market_channels": {
        const stats = [...data.facts.values()]
          .filter((x) => x.key.startsWith("market.") && x.status === "CONFIRMED" && (x.unit === "USD" || x.unit === "%" || typeof x.value === "number" || /^\d[\d,.]*$/.test(String(x.value))))
          .slice(0, 3)
          .map((x) => {
            const cid = data.facts.get(x.key) && (data.state.facts.find((r) => r.key === x.key)?.citationId ?? null);
            const n = cid ? citeNumbers(data).get(cid) : undefined;
            if (n) usedCites.add(n);
            return { value: [{ text: formatFactValue(x) }] as TRun[], label: `${x.label.charAt(0).toUpperCase()}${x.label.slice(1)}${n ? ` [${n}]` : ""}` };
          });
        add(sec.key, s.title, () => layoutStats(ctx, s, stats), notesFor(s));
        break;
      }
      case "deck_customers_needs":
      case "deck_value_proposition":
      case "deck_risk_factors":
        add(sec.key, s.title, () => layoutCards(ctx, s), notesFor(s));
        break;
      case "deck_competition":
        for (const c of data.state.competitors.filter((x) => x.confirmed)) for (const id of c.citationIds) { const n = citeNumbers(data).get(id); if (n) usedCites.add(n); }
        add(sec.key, s.title, () => layoutCompetition(ctx, s), notesFor(s));
        break;
      case "deck_financial_overview":
        add(sec.key, s.title, () => layoutFinancials(ctx, s), notesFor(s));
        break;
      case "deck_funding_sought":
        add(sec.key, s.title, () => layoutFunding(ctx, s), notesFor(s));
        break;
      case "deck_final_thoughts":
        break; // becomes the closing slide below
      default:
        add(sec.key, s.title, () => layoutStatement(ctx, s), notesFor(s));
    }
  }

  const fin = parsed.get("deck_final_thoughts");
  const closing: Section = fin?.drafted
    ? fin
    : { key: "closing", title: "Closing", eyebrow: "NEXT STEPS", headline: terms.raise !== null ? [{ text: `Raising ${moneyShort(terms.raise)} to reach the next milestone` }] : [ph("closing headline: the ask and the next step")], bullets: [], notes: null, drafted: false };
  usedCites = new Set([...usedCites].filter((n) => n <= data.citations.length));
  if (usedCites.size) add("sources", "Sources", () => layoutSources(ctx, [...usedCites].sort((a, z) => a - z)), "Sources for the figures cited in this presentation.");
  add("closing", "Closing", () => layoutClosing(ctx, closing), closing.notes ?? "Thank the audience, restate the ask, and propose the next step.", accent);

  for (const sl of slides)
    for (const p of sl.prims)
      if (p.k === "text") for (const para of p.paras) for (const r of para.runs) if (r.placeholder) warnings.placeholders.push({ section: `Slide ${slides.indexOf(sl) + 1}: ${sl.title}`, text: r.text });
  if (!f) warnings.notes.push("The financial model has not been started; the forecast and use-of-proceeds charts are placeholders.");
  for (const sec of sections) {
    const s = parsed.get(sec.key)!;
    if (!s.drafted && !OPTIONAL.has(sec.key) && !notApplicable(data, sec.key)) warnings.notes.push(`${sec.title} has not been drafted.`);
  }
  warnings.notes = [...new Set(warnings.notes)];
  return { deck: { title: `${b.name}: Investor Presentation`, businessName: b.name, accent, slides }, warnings };
}

export const DECK_COLORS = { INK, MUTED, LINE, PAPER, WHITE, PH_COLOR };
