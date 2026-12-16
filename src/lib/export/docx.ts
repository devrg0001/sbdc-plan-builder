import {
  AlignmentType,
  BorderStyle,
  Document,
  Footer,
  HeadingLevel,
  ImageRun,
  LevelFormat,
  Packer,
  PageNumber,
  PageOrientation,
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableLayoutType,
  TableOfContents,
  TableRow,
  TabStopType,
  TextRun,
  WidthType,
  type ISectionOptions,
} from "docx";
import { estimatePageNumbers } from "docx/layout";
import { FOOTER_NOTE, type Block, type DocSection, type PlanDoc, type Run, type TableBlock } from "./doc";
import { imageSize, tint } from "./image";

/**
 * Word renderer: Calibri 11pt body, real Word tables with repeating header rows, a table of
 * contents whose page numbers are worked out when the file is written (docx/layout), landscape
 * pages for the monthly statements, and the planning-aid notice in every footer.
 */

const PAGE = { w: 12240, h: 15840, margin: 1440 }; // US Letter, 1" margins (twips)
const FONT = "Calibri";
const INK = "1F2933";
const MUTED = "5B6670";
const PLACEHOLDER_FILL = "FFF2A8";

function runs(rs: Run[], opts: { size?: number; color?: string; bold?: boolean } = {}): TextRun[] {
  const out: TextRun[] = [];
  for (const r of rs) {
    const parts = r.text.split("\n");
    parts.forEach((p, i) =>
      out.push(
        new TextRun({
          text: p,
          break: i > 0 ? 1 : undefined,
          bold: r.bold || r.placeholder || opts.bold,
          italics: r.italic,
          size: opts.size,
          color: r.placeholder ? "7A4B00" : opts.color,
          shading: r.placeholder ? { type: ShadingType.CLEAR, color: "auto", fill: PLACEHOLDER_FILL } : undefined,
          superScript: r.cite,
        }),
      ),
    );
  }
  return out;
}

const cellText = (c: string | Run[]): Run[] => (typeof c === "string" ? [{ text: c }] : c);

function table(t: TableBlock, width: number, accent: string): (Paragraph | Table)[] {
  const out: (Paragraph | Table)[] = [];
  if (t.caption) out.push(new Paragraph({ children: [new TextRun({ text: t.caption, bold: true, color: accent, size: 20 })], spacing: { before: 200, after: 80 }, keepNext: true }));
  const weights = t.columns.map((c) => c.weight ?? 1);
  const total = weights.reduce((a, b) => a + b, 0);
  const widths = weights.map((w) => Math.floor((w / total) * width));
  const size = t.compact ? 15 : 19;
  const pad = t.compact ? 40 : 80;
  const thin = { style: BorderStyle.SINGLE, size: 4, color: "D5DAE0" };
  const none = { style: BorderStyle.NONE, size: 0, color: "FFFFFF" };
  const align = (a?: string) => (a === "right" ? AlignmentType.RIGHT : a === "center" ? AlignmentType.CENTER : AlignmentType.LEFT);
  const header = new TableRow({
    tableHeader: true,
    cantSplit: true,
    children: t.columns.map(
      (c, i) =>
        new TableCell({
          width: { size: widths[i], type: WidthType.DXA },
          shading: { type: ShadingType.CLEAR, color: "auto", fill: accent },
          margins: { top: pad, bottom: pad, left: 80, right: 80 },
          borders: { top: none, bottom: none, left: none, right: none },
          children: [new Paragraph({ alignment: align(c.align), children: [new TextRun({ text: c.label, bold: true, color: "FFFFFF", size })] })],
        }),
    ),
  });
  const body = t.rows.map((r, ri) => {
    const style = r.style ?? "normal";
    const fill = style === "section" ? tint(accent, 0.88) : style === "total" ? "EEF1F4" : ri % 2 ? "F8F9FA" : "FFFFFF";
    return new TableRow({
      cantSplit: true,
      children: r.cells.map(
        (c, i) =>
          new TableCell({
            width: { size: widths[i], type: WidthType.DXA },
            shading: { type: ShadingType.CLEAR, color: "auto", fill },
            margins: { top: pad, bottom: pad, left: i === 0 && style === "normal" && t.rows.some((x) => x.style === "section") ? 200 : 80, right: 80 },
            borders: {
              top: style === "total" || style === "subtotal" ? { style: BorderStyle.SINGLE, size: style === "total" ? 8 : 4, color: "8A949E" } : none,
              bottom: thin,
              left: none,
              right: none,
            },
            children: [
              new Paragraph({
                alignment: align(t.columns[i]?.align),
                children: runs(cellText(c), { size, bold: style !== "normal", color: style === "section" ? accent : INK }),
              }),
            ],
          }),
      ),
    });
  });
  out.push(new Table({ width: { size: width, type: WidthType.DXA }, columnWidths: widths, layout: TableLayoutType.FIXED, rows: [header, ...body] }));
  if (t.note) out.push(new Paragraph({ children: [new TextRun({ text: t.note, italics: true, size: 17, color: MUTED })], spacing: { before: 60, after: 120 } }));
  else out.push(new Paragraph({ children: [], spacing: { after: 80 } }));
  return out;
}

let listInstance = 0;

function blocks(bs: Block[], width: number, accent: string): (Paragraph | Table)[] {
  const out: (Paragraph | Table)[] = [];
  for (const b of bs) {
    switch (b.t) {
      case "heading":
        out.push(new Paragraph({ heading: b.level === 2 ? HeadingLevel.HEADING_2 : HeadingLevel.HEADING_3, children: [new TextRun(b.text)], keepNext: true }));
        break;
      case "para":
        out.push(
          new Paragraph({
            children: runs(b.runs, b.style === "small" ? { size: 16, color: MUTED } : b.style === "note" ? { size: 19, color: MUTED } : b.style === "lead" ? { size: 24 } : {}),
            spacing: { after: b.style === "small" ? 0 : 160, before: b.style === "small" ? 240 : 0 },
          }),
        );
        break;
      case "list": {
        listInstance++;
        for (const item of b.items)
          out.push(
            new Paragraph({
              children: runs(item),
              numbering: b.ordered ? { reference: "ordered", level: 0, instance: listInstance } : undefined,
              bullet: b.ordered ? undefined : { level: 0 },
              spacing: { after: 80 },
            }),
          );
        out.push(new Paragraph({ children: [], spacing: { after: 60 } }));
        break;
      }
      case "table":
        out.push(...table(b, width, accent));
        break;
      case "callout":
        out.push(
          new Paragraph({
            children: runs(b.runs),
            shading: { type: ShadingType.CLEAR, color: "auto", fill: "FFF8E1" },
            border: { left: { style: BorderStyle.SINGLE, size: 18, color: "E0A800", space: 8 } },
            spacing: { before: 120, after: 200 },
            indent: { left: 160 },
          }),
        );
        break;
      case "keyFigures": {
        const w = Math.floor(width / b.items.length);
        const none = { style: BorderStyle.NONE, size: 0, color: "FFFFFF" };
        out.push(
          new Table({
            width: { size: width, type: WidthType.DXA },
            columnWidths: b.items.map(() => w),
            layout: TableLayoutType.FIXED,
            rows: [
              new TableRow({
                children: b.items.map(
                  (it) =>
                    new TableCell({
                      width: { size: w, type: WidthType.DXA },
                      shading: { type: ShadingType.CLEAR, color: "auto", fill: tint(accent, 0.92) },
                      borders: { top: { style: BorderStyle.SINGLE, size: 18, color: accent }, bottom: none, left: { style: BorderStyle.SINGLE, size: 24, color: "FFFFFF" }, right: { style: BorderStyle.SINGLE, size: 24, color: "FFFFFF" } },
                      margins: { top: 120, bottom: 120, left: 140, right: 140 },
                      children: [
                        new Paragraph({ children: [new TextRun({ text: it.label.toUpperCase(), size: 15, color: MUTED, bold: true })] }),
                        new Paragraph({ children: runs([{ text: it.value }], { size: 30, bold: true, color: INK }) }),
                      ],
                    }),
                ),
              }),
            ],
          }),
          new Paragraph({ children: [], spacing: { after: 120 } }),
        );
        break;
      }
    }
  }
  return out;
}

function footer(doc: PlanDoc, withPage: boolean) {
  return new Footer({
    children: [
      new Paragraph({
        tabStops: [{ type: TabStopType.RIGHT, position: 9360 }],
        border: { top: { style: BorderStyle.SINGLE, size: 4, color: "D5DAE0", space: 6 } },
        children: [
          new TextRun({ text: `${doc.businessName} · ${FOOTER_NOTE}`, size: 15, color: MUTED }),
          ...(withPage ? [new TextRun({ children: ["\tPage ", PageNumber.CURRENT], size: 15, color: MUTED })] : []),
        ],
      }),
    ],
  });
}

function landscapeFooter(doc: PlanDoc) {
  return new Footer({
    children: [
      new Paragraph({
        tabStops: [{ type: TabStopType.RIGHT, position: 12960 }],
        border: { top: { style: BorderStyle.SINGLE, size: 4, color: "D5DAE0", space: 6 } },
        children: [new TextRun({ text: `${doc.businessName} · ${FOOTER_NOTE}`, size: 15, color: MUTED }), new TextRun({ children: ["\tPage ", PageNumber.CURRENT], size: 15, color: MUTED })],
      }),
    ],
  });
}

function coverChildren(doc: PlanDoc): Paragraph[] {
  const c = doc.cover!;
  const out: Paragraph[] = [new Paragraph({ children: [], spacing: { before: 1800 } })];
  if (c.logo) {
    const { width, height } = imageSize(c.logo.data);
    const scale = Math.min(200 / width, 110 / height, 1);
    out.push(
      new Paragraph({
        alignment: AlignmentType.LEFT,
        spacing: { after: 480 },
        children: [new ImageRun({ type: c.logo.mime === "image/png" ? "png" : "jpg", data: c.logo.data, transformation: { width: Math.round(width * scale), height: Math.round(height * scale) } })],
      }),
    );
  }
  out.push(
    new Paragraph({ children: [new TextRun({ text: c.subtitle.toUpperCase(), size: 22, bold: true, color: doc.accent, characterSpacing: 40 })], spacing: { after: 160 } }),
    new Paragraph({ children: [new TextRun({ text: doc.businessName, size: 60, bold: true, color: INK })], spacing: { after: 240 }, border: { bottom: { style: BorderStyle.SINGLE, size: 18, color: doc.accent, space: 12 } } }),
  );
  if (c.location) out.push(new Paragraph({ children: [new TextRun({ text: c.location, size: 24, color: MUTED })], spacing: { after: 480 } }));
  out.push(new Paragraph({ children: [new TextRun({ text: "Prepared by", size: 18, color: MUTED })], spacing: { before: 480 } }));
  for (const o of c.owners) out.push(new Paragraph({ children: runs([{ text: o, placeholder: o.startsWith("[CONFIRM") }], { size: 26 }) }));
  out.push(new Paragraph({ children: [new TextRun({ text: c.date, size: 22, color: MUTED })], spacing: { before: 240 } }));
  for (const l of c.lines ?? []) out.push(new Paragraph({ children: [new TextRun({ text: l, size: 24, bold: true, color: INK })], spacing: { before: 240 } }));
  out.push(new Paragraph({ children: [new TextRun({ text: doc.disclaimer, size: 16, color: MUTED, italics: true })], spacing: { before: 2400 } }));
  return out;
}

export async function renderDocx(doc: PlanDoc): Promise<Buffer> {
  listInstance = 0;
  const portraitWidth = PAGE.w - 2 * PAGE.margin;
  const landscapeWidth = PAGE.h - 2 * PAGE.margin;
  const portrait = { page: { size: { width: PAGE.w, height: PAGE.h }, margin: { top: PAGE.margin, bottom: PAGE.margin, left: PAGE.margin, right: PAGE.margin } } };
  const landscape = { page: { size: { width: PAGE.w, height: PAGE.h, orientation: PageOrientation.LANDSCAPE }, margin: { top: PAGE.margin, bottom: PAGE.margin, left: PAGE.margin, right: PAGE.margin } } };

  const sections: ISectionOptions[] = [];
  if (doc.cover) sections.push({ properties: portrait, footers: { default: footer(doc, false) }, children: coverChildren(doc) });
  if (doc.toc)
    sections.push({
      properties: portrait,
      footers: { default: footer(doc, true) },
      children: [
        new Paragraph({ children: [new TextRun({ text: "Table of Contents", bold: true, size: 32, color: doc.accent })], spacing: { after: 240 } }),
        new TableOfContents("Table of Contents", { hyperlink: true, headingStyleRange: "1-1" }),
      ],
    });

  // Consecutive portrait sections share one Word section; a landscape one gets its own.
  let current: { landscape: boolean; children: (Paragraph | Table)[] } | null = null;
  const flush = () => {
    if (!current) return;
    sections.push({ properties: current.landscape ? landscape : portrait, footers: { default: current.landscape ? landscapeFooter(doc) : footer(doc, true) }, children: current.children });
    current = null;
  };
  doc.sections.forEach((s: DocSection, i) => {
    const land = !!s.landscape;
    if (!current || current.landscape !== land) {
      flush();
      current = { landscape: land, children: [] };
    }
    const first = current.children.length === 0;
    const heading =
      doc.kind !== "plan"
        ? new Paragraph({ children: [new TextRun({ text: s.heading, bold: true, size: 34, color: doc.accent })], spacing: { after: 200 }, border: { bottom: { style: BorderStyle.SINGLE, size: 12, color: doc.accent, space: 6 } } })
        : new Paragraph({ heading: HeadingLevel.HEADING_1, children: [new TextRun(s.heading)], pageBreakBefore: !first && s.newPage !== false && i > 0 });
    current.children.push(heading, ...blocks(s.blocks, land ? landscapeWidth : portraitWidth, doc.accent));
  });
  flush();

  const d = new Document({
    title: doc.title,
    creator: "SBDC Business Plan Builder",
    description: doc.disclaimer,
    pageNumbers: doc.toc ? estimatePageNumbers : undefined,
    styles: {
      default: {
        document: { run: { font: FONT, size: 22, color: INK }, paragraph: { spacing: { line: 276 } } },
        heading1: { run: { font: FONT, size: 34, bold: true, color: doc.accent }, paragraph: { spacing: { before: 0, after: 200 } } },
        heading2: { run: { font: FONT, size: 26, bold: true, color: INK }, paragraph: { spacing: { before: 280, after: 120 } } },
        heading3: { run: { font: FONT, size: 22, bold: true, color: MUTED }, paragraph: { spacing: { before: 200, after: 80 } } },
      },
    },
    numbering: {
      config: [
        {
          reference: "ordered",
          levels: [{ level: 0, format: LevelFormat.DECIMAL, text: "%1.", alignment: AlignmentType.START, style: { paragraph: { indent: { left: 540, hanging: 360 } } } }],
        },
      ],
    },
    sections,
  });
  return Packer.toBuffer(d);
}
