/**
 * A neutral document model shared by the DOCX and PDF renderers, so both formats carry exactly
 * the same words, tables and placeholders. Builders (lending.ts, summary.ts) produce a PlanDoc;
 * renderers (docx.ts, pdf.ts) only lay it out.
 */
import { unified } from "unified";
import remarkParse from "remark-parse";
import remarkGfm from "remark-gfm";
import { resolveTokens, type FactLite } from "@/lib/facts";

export interface Run {
  text: string;
  bold?: boolean;
  italic?: boolean;
  /** An unresolved [CONFIRM: …] placeholder: highlighted, and counted in the export warnings. */
  placeholder?: boolean;
  /** A footnote-style citation marker, e.g. [3]. */
  cite?: boolean;
}

export type Align = "left" | "right" | "center";

export interface TableColumn {
  label: string;
  align?: Align;
  /** Relative width; columns without one share the rest equally. */
  weight?: number;
}

export type RowStyle = "normal" | "subtotal" | "total" | "section";

export interface TableBlock {
  t: "table";
  columns: TableColumn[];
  rows: { cells: (string | Run[])[]; style?: RowStyle }[];
  caption?: string;
  /** Smaller type for wide statements (the 12-month table). */
  compact?: boolean;
  note?: string;
}

export type Block =
  | { t: "heading"; level: 2 | 3; text: string }
  | { t: "para"; runs: Run[]; style?: "body" | "lead" | "small" | "note" }
  | { t: "list"; ordered: boolean; items: Run[][] }
  | TableBlock
  | { t: "callout"; runs: Run[] }
  | { t: "keyFigures"; items: { label: string; value: string }[] };

export interface DocSection {
  /** Level-1 heading; shown in the table of contents. */
  heading: string;
  blocks: Block[];
  /** Lay the section out on landscape pages (wide monthly statements). */
  landscape?: boolean;
  /** Start on a new page (default true). */
  newPage?: boolean;
}

export interface PlanDoc {
  kind: "plan" | "summary" | "profile";
  title: string;
  businessName: string;
  cover?: {
    subtitle: string;
    owners: string[];
    date: string;
    location?: string;
    logo?: { data: Buffer; mime: "image/png" | "image/jpeg" };
    lines?: string[];
  };
  toc: boolean;
  sections: DocSection[];
  /** Shown on the cover and in every footer. */
  disclaimer: string;
  accent: string; // hex without #
}

export const DISCLAIMER =
  "This document was prepared with a planning aid. It is not legal, tax or financial advice. Review it with your SBDC counselor and, where needed, a licensed professional.";
export const FOOTER_NOTE = "Planning aid, not legal, tax or financial advice";

// ───────────── Placeholders ─────────────

const PLACEHOLDER_RE = /\[CONFIRM:[^\]]*\]/g;

/** Splits plain text into runs, flagging literal [CONFIRM: …] placeholders. */
export function textRuns(text: string, base: Omit<Run, "text"> = {}): Run[] {
  const out: Run[] = [];
  let last = 0;
  for (const m of text.matchAll(PLACEHOLDER_RE)) {
    if (m.index! > last) out.push({ ...base, text: text.slice(last, m.index) });
    out.push({ ...base, text: m[0], placeholder: true });
    last = m.index! + m[0].length;
  }
  if (last < text.length) out.push({ ...base, text: text.slice(last) });
  return out;
}

export function placeholder(label: string): Run {
  return { text: `[CONFIRM: ${label}]`, placeholder: true };
}

function runsOf(b: Block): Run[][] {
  switch (b.t) {
    case "para":
    case "callout":
      return [b.runs];
    case "list":
      return b.items;
    case "table":
      return b.rows.flatMap((r) => r.cells.map((c) => (typeof c === "string" ? textRuns(c) : c)));
    case "heading":
      return [textRuns(b.text)];
    case "keyFigures":
      return b.items.map((i) => textRuns(i.value));
  }
}

/** Every placeholder left in the document, with the section it is in. */
export function findPlaceholders(doc: PlanDoc): { section: string; text: string }[] {
  const out: { section: string; text: string }[] = [];
  for (const s of doc.sections)
    for (const b of s.blocks) for (const runs of runsOf(b)) for (const r of runs) if (r.placeholder) out.push({ section: s.heading, text: r.text });
  return out;
}

// ───────────── Markdown → blocks ─────────────

// Private-use characters mark where a fact token stood, so the markdown parser can't split or mangle it.
const OPEN = "";
const CLOSE = "";
const MARK_RE = new RegExp(`${OPEN}(\\d+)${CLOSE}`, "g");

interface MdNode {
  type: string;
  value?: string;
  depth?: number;
  ordered?: boolean;
  url?: string;
  children?: MdNode[];
}

/**
 * Converts a section draft (markdown with {{fact:…}} tokens) to blocks. Confirmed facts print as
 * their values; suggested and missing ones become [CONFIRM: …] placeholders, as in renderPlain.
 */
export function markdownToBlocks(markdown: string, facts: Map<string, FactLite>): Block[] {
  const segs = resolveTokens(markdown, facts);
  const factRuns: Run[] = [];
  const src = segs
    .map((s) => {
      if (s.kind === "text") return s.text;
      factRuns.push(s.state === "confirmed" ? { text: s.text } : s.state === "proposed" ? placeholder(s.text) : { text: s.text, placeholder: true });
      return `${OPEN}${factRuns.length - 1}${CLOSE}`;
    })
    .join("");
  const tree = unified().use(remarkParse).use(remarkGfm).parse(src) as unknown as MdNode;

  const inline = (nodes: MdNode[] | undefined, fmt: { bold?: boolean; italic?: boolean } = {}): Run[] => {
    const out: Run[] = [];
    for (const n of nodes ?? []) {
      if (n.type === "text" || n.type === "inlineCode") {
        const v = n.value ?? "";
        let last = 0;
        for (const m of v.matchAll(MARK_RE)) {
          if (m.index! > last) out.push(...textRuns(v.slice(last, m.index), fmt));
          const fr = factRuns[Number(m[1])];
          if (fr) out.push({ ...fmt, ...fr });
          last = m.index! + m[0].length;
        }
        if (last < v.length) out.push(...textRuns(v.slice(last), fmt));
      } else if (n.type === "strong") out.push(...inline(n.children, { ...fmt, bold: true }));
      else if (n.type === "emphasis") out.push(...inline(n.children, { ...fmt, italic: true }));
      else if (n.type === "break") out.push({ text: "\n" });
      else if (n.children) out.push(...inline(n.children, fmt)); // links, deletes: keep the text
    }
    return merge(out);
  };
  const plainOf = (nodes: MdNode[] | undefined) => inline(nodes).map((r) => r.text).join("");

  const blocks: Block[] = [];
  const walk = (n: MdNode) => {
    switch (n.type) {
      case "heading":
        blocks.push({ t: "heading", level: (n.depth ?? 2) <= 2 ? 2 : 3, text: plainOf(n.children) });
        break;
      case "paragraph": {
        const runs = inline(n.children);
        if (runs.some((r) => r.text.trim())) blocks.push({ t: "para", runs });
        break;
      }
      case "list":
        blocks.push({
          t: "list",
          ordered: !!n.ordered,
          items: (n.children ?? []).map((li) => {
            const parts = (li.children ?? []).map((c) => (c.type === "paragraph" ? inline(c.children) : textRunsOfNested(c)));
            return merge(parts.flatMap((p, i) => (i ? [{ text: " " }, ...p] : p)));
          }),
        });
        break;
      case "table": {
        const [head, ...body] = n.children ?? [];
        const headCells = (head?.children ?? []).map((c) => plainOf(c.children));
        blocks.push({
          t: "table",
          columns: headCells.map((label) => ({ label })),
          rows: body.map((r) => ({ cells: (r.children ?? []).map((c) => inline(c.children)) })),
        });
        break;
      }
      case "blockquote":
        blocks.push({ t: "callout", runs: merge((n.children ?? []).flatMap((c) => inline(c.children))) });
        break;
      case "code":
        blocks.push({ t: "para", runs: textRuns(n.value ?? "") });
        break;
      default:
        (n.children ?? []).forEach(walk);
    }
  };
  const textRunsOfNested = (c: MdNode): Run[] => (c.type === "list" ? (c.children ?? []).flatMap((li, i) => [{ text: i ? "; " : " — " }, ...inline(li.children?.[0]?.children)]) : []);
  (tree.children ?? []).forEach(walk);
  return blocks;
}

function merge(runs: Run[]): Run[] {
  const out: Run[] = [];
  for (const r of runs) {
    const p = out[out.length - 1];
    if (p && !!p.bold === !!r.bold && !!p.italic === !!r.italic && !!p.placeholder === !!r.placeholder && !!p.cite === !!r.cite && !r.placeholder) p.text += r.text;
    else out.push({ ...r });
  }
  return out;
}

// ───────────── Character coverage ─────────────

/**
 * The PDF embeds Source Sans 3's latin subset. Characters outside it would print as boxes, so they
 * are replaced with the nearest plain equivalent (≥ → >=, ✓ → *, arrows → words).
 */
const REPLACE: Record<string, string> = {
  "≥": ">=", "≤": "<=", "≠": "!=", "×": "x", "÷": "/", "≈": "~", "✓": "*", "✔": "*", "✗": "x", "→": "->", "←": "<-",
  "▲": "+", "▼": "-", "★": "*", "☐": "[ ]", "☑": "[x]", "\u00A0": " ",
  "Ł": "L", "ł": "l", "Đ": "D", "đ": "d", "Ħ": "H", "ħ": "h", "Ŧ": "T", "ŧ": "t", "ĸ": "k",
};
export function sanitizeLatin(s: string): string {
  let out = "";
  for (const ch of s) {
    const cp = ch.codePointAt(0)!;
    if (REPLACE[ch] !== undefined) out += REPLACE[ch];
    else if (
      cp === 10 ||
      (cp >= 0x20 && cp <= 0x7e) ||
      (cp >= 0xa0 && cp <= 0xff) ||
      cp === 0x131 || cp === 0x152 || cp === 0x153 || cp === 0x2c6 || cp === 0x2da || cp === 0x2dc ||
      (cp >= 0x2000 && cp <= 0x206f) ||
      cp === 0x20ac || cp === 0x2122 || cp === 0x2212
    )
      out += ch;
    else if (cp >= 0x100 && cp <= 0x24f) {
      // Accented Latin letters: drop the accent; anything left over the font lacks becomes "?".
      const base = ch.normalize("NFKD").replace(/[\u0300-\u036f]/g, "");
      out += /^[\x20-\x7e]+$/.test(base) ? base : "?";
    }
    else out += "?";
  }
  return out;
}
