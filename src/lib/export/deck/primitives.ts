/**
 * The deck's drawing vocabulary. Slide layouts are written once, as positioned primitives in
 * inches on a 13.333 × 7.5 in (16:9) slide; the PPTX renderer maps them to native PowerPoint
 * objects and the SVG renderer draws the same geometry for PNG previews and QA.
 *
 * Text is fitted here, with the same metrics both renderers use, so a headline that fits the
 * preview fits the slide. Pure: no Node or Next imports.
 */

export const SLIDE_W = 13.333;
export const SLIDE_H = 7.5;

export type FontRole = "head" | "body";
export const FONT_FACE: Record<FontRole, string> = { head: "Georgia", body: "Arial" };

export interface TRun {
  text: string;
  bold?: boolean;
  italic?: boolean;
  color?: string;
  /** Unresolved [CONFIRM: …] text: drawn highlighted so nobody misses it. */
  placeholder?: boolean;
  /** Citation marker, drawn small and raised. */
  sup?: boolean;
}

export interface Para {
  runs: TRun[];
  bullet?: boolean;
  /** Relative size (1 = the box's size). */
  scale?: number;
  color?: string;
  bold?: boolean;
  /** Space before this paragraph, in multiples of the font size. */
  gapBefore?: number;
}

export interface TextPrim {
  k: "text";
  x: number; y: number; w: number; h: number;
  paras: Para[];
  font: FontRole;
  size: number; // pt
  color: string;
  bold?: boolean;
  align?: "left" | "center" | "right";
  valign?: "top" | "middle" | "bottom";
  /** Line pitch in multiples of the font size. */
  pitch: number;
  charSpacing?: number; // pt
  bulletColor?: string;
}

export interface RectPrim { k: "rect"; x: number; y: number; w: number; h: number; fill: string; line?: string; radius?: number; }
export interface LinePrim { k: "line"; x1: number; y1: number; x2: number; y2: number; color: string; width: number; dash?: boolean; }
export interface ImagePrim { k: "image"; x: number; y: number; w: number; h: number; data: Buffer; mime: "image/png" | "image/jpeg"; }

export interface ComboChartPrim {
  k: "combo";
  x: number; y: number; w: number; h: number;
  categories: string[];
  bars: { name: string; values: number[]; color: string };
  line: { name: string; values: number[]; color: string };
}
export interface HBarChartPrim {
  k: "hbar";
  x: number; y: number; w: number; h: number;
  labels: string[];
  values: number[];
  color: string;
}
export interface TablePrim {
  k: "table";
  x: number; y: number; w: number;
  colW: number[];
  header: string[];
  rows: string[][];
  size: number;
  /** Row heights in inches, header first. */
  rowHs: number[];
  headFill: string;
  headColor: string;
  zebra: string;
  lineColor: string;
}

export type Prim = TextPrim | RectPrim | LinePrim | ImagePrim | ComboChartPrim | HBarChartPrim | TablePrim;

// ——— Text metrics ———
// Advance widths in em for Arial; Georgia runs about 8% wider. Close enough to wrap the same
// way PowerPoint does, with a safety margin in fit().
const NARROW = new Set("il.,:;'|!()[]{}`’‘ ".split(""));
const SEMI = new Set("fjrtI-\"/".split(""));
const WIDE = new Set("mwMW@%".split(""));

function charEm(c: string, bold: boolean) {
  let w: number;
  if (c === " ") w = 0.278;
  else if (NARROW.has(c)) w = 0.26;
  else if (SEMI.has(c)) w = 0.34;
  else if (WIDE.has(c)) w = 0.86;
  else if (/[A-Z]/.test(c)) w = 0.68;
  else if (/[0-9$]/.test(c)) w = 0.556;
  else if (c === "—" || c === "–") w = c === "—" ? 1 : 0.556;
  else w = 0.53;
  return bold ? w * 1.06 : w;
}

export function textWidth(s: string, font: FontRole, size: number, bold = false) {
  let em = 0;
  for (const c of s) em += charEm(c, bold);
  return (em * (font === "head" ? 1.08 : 1) * size) / 72;
}

export interface Word { text: string; run: TRun; space: boolean }
export type Line = { words: Word[]; width: number };

const BULLET_INDENT = 0.3; // in

/** Greedy word wrap, keeping each word's run style. */
export function wrapPara(p: Para, font: FontRole, size: number, w: number, boxBold = false): Line[] {
  const s = size * (p.scale ?? 1);
  const avail = w - (p.bullet ? BULLET_INDENT : 0);
  const words: Word[] = [];
  for (const r of p.runs) {
    const parts = r.text.split(/(\s+)/);
    for (const part of parts) {
      if (!part) continue;
      if (/^\s+$/.test(part)) { if (words.length) words[words.length - 1].space = true; continue; }
      words.push({ text: part, run: r, space: false });
    }
  }
  const lines: Line[] = [];
  let cur: Word[] = [];
  let width = 0;
  const wOf = (wd: Word) => textWidth(wd.text, font, wd.run.sup ? s * 0.6 : s, !!(wd.run.bold || p.bold || boxBold));
  const spaceW = textWidth(" ", font, s);
  for (const wd of words) {
    const ww = wOf(wd);
    const prevSpace = cur.length && cur[cur.length - 1].space ? spaceW : 0;
    if (cur.length && width + prevSpace + ww > avail) {
      lines.push({ words: cur, width });
      cur = [wd];
      width = ww;
    } else {
      width += prevSpace + ww;
      cur.push(wd);
    }
  }
  if (cur.length || !lines.length) lines.push({ words: cur, width });
  return lines;
}

export function textHeight(paras: Para[], font: FontRole, size: number, w: number, pitch: number, boxBold = false) {
  let h = 0;
  paras.forEach((p, i) => {
    const s = size * (p.scale ?? 1);
    if (i > 0) h += ((p.gapBefore ?? 0.45) * s) / 72;
    h += (wrapPara(p, font, size, w, boxBold).length * s * pitch) / 72;
  });
  return h;
}

/** Largest size from max down to min (0.5 pt steps) at which the paragraphs fit the box. */
export function fit(paras: Para[], font: FontRole, w: number, h: number, max: number, min: number, pitch: number, boxBold = false) {
  // 4% width margin: PowerPoint's own wrapping must never take an extra line we didn't plan for.
  const wSafe = w * 0.96;
  for (let s = max; s >= min; s -= 0.5) {
    if (textHeight(paras, font, s, wSafe, pitch, boxBold) <= h) return { size: s, overflow: false };
  }
  return { size: min, overflow: textHeight(paras, font, min, wSafe, pitch, boxBold) > h };
}

export const plainText = (runs: TRun[]) => runs.map((r) => r.text).join("");
