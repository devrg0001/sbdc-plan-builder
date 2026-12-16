import PDFDocument from "pdfkit";
import { join } from "node:path";
import { FOOTER_NOTE, sanitizeLatin, type Block, type DocSection, type PlanDoc, type Run, type TableBlock } from "./doc";
import { tint } from "./image";

/**
 * PDF renderer (pdfkit) with Source Sans 3 embedded (SIL Open Font License). Laid out twice: the
 * first pass records the page each section starts on, the second writes the table of contents
 * with those numbers. Same words, tables and placeholders as the Word file.
 */

const FONT_DIR = join(process.cwd(), "node_modules", "@fontsource", "source-sans-3", "files");
const FONTS = {
  regular: join(FONT_DIR, "source-sans-3-latin-400-normal.woff"),
  italic: join(FONT_DIR, "source-sans-3-latin-400-italic.woff"),
  semibold: join(FONT_DIR, "source-sans-3-latin-600-normal.woff"),
  bold: join(FONT_DIR, "source-sans-3-latin-700-normal.woff"),
  boldItalic: join(FONT_DIR, "source-sans-3-latin-700-italic.woff"),
};

const M = 72; // 1" margins
const INK = "#1F2933";
const MUTED = "#5B6670";
const RULE = "#D5DAE0";
const PLACEHOLDER_INK = "#8A5300";
const PLACEHOLDER_FILL = "#FFF2A8";
const BODY = 11;

type Doc = InstanceType<typeof PDFDocument>;

interface Pass {
  tocPages: Map<string, number>; // section heading → page (1-based)
  record: Map<string, number>;
}

function fontFor(r: { bold?: boolean; italic?: boolean; placeholder?: boolean }) {
  if (r.bold || r.placeholder) return r.italic ? "boldItalic" : "bold";
  return r.italic ? "italic" : "regular";
}

class Renderer {
  doc: Doc;
  accent: string;
  landscape = false;
  constructor(
    private plan: PlanDoc,
    public pass: Pass,
  ) {
    this.accent = `#${plan.accent}`;
    this.doc = new PDFDocument({
      size: "LETTER",
      margins: { top: M, bottom: M, left: M, right: M },
      bufferPages: true,
      autoFirstPage: false,
      info: { Title: plan.title, Author: plan.businessName, Subject: plan.disclaimer, Creator: "SBDC Business Plan Builder" },
    });
    for (const [name, path] of Object.entries(FONTS)) this.doc.registerFont(name, path);
  }

  get width() {
    return this.doc.page.width - 2 * M;
  }
  get bottom() {
    return this.doc.page.height - M;
  }
  get page() {
    return this.doc.bufferedPageRange().count;
  }

  addPage(landscape = this.landscape) {
    this.landscape = landscape;
    this.doc.addPage({ size: "LETTER", layout: landscape ? "landscape" : "portrait", margins: { top: M, bottom: M, left: M, right: M } });
  }

  ensure(h: number) {
    if (this.doc.y + h > this.bottom) this.addPage();
  }

  text(s: string) {
    return sanitizeLatin(s);
  }

  /** A paragraph of mixed runs. Placeholders print bold in amber on a yellow band. */
  rich(runs: Run[], opts: { size?: number; color?: string; x?: number; width?: number; lineGap?: number; align?: "left" | "right" | "center"; bold?: boolean } = {}) {
    const d = this.doc;
    const size = opts.size ?? BODY;
    const x = opts.x ?? M;
    const width = opts.width ?? this.width - (x - M);
    const lineGap = opts.lineGap ?? size * 0.32;
    const rs = runs.filter((r) => r.text.length);
    if (!rs.length) return;
    // Measure, and keep short paragraphs on one page.
    d.font(opts.bold ? "bold" : "regular").fontSize(size);
    const plain = this.text(rs.map((r) => r.text).join(""));
    const h = d.heightOfString(plain, { width, lineGap });
    if (h < 120) this.ensure(h);
    else this.ensure(size * 3);
    const y0 = d.y;
    rs.forEach((r, i) => {
      d.font(fontFor({ ...r, bold: r.bold || opts.bold }))
        .fontSize(r.cite ? size * 0.7 : size)
        .fillColor(r.placeholder ? PLACEHOLDER_INK : (opts.color ?? INK));
      const t = this.text(r.text);
      const o = { width, lineGap, continued: i < rs.length - 1, align: opts.align, underline: false, rise: r.cite ? size * 0.3 : 0 } as PDFKit.Mixins.TextOptions;
      if (i === 0) d.text(t, x, y0, o);
      else d.text(t, o);
    });
    d.fillColor(INK);
  }

  gap(n: number) {
    this.doc.y += n;
  }

  heading1(s: DocSection) {
    const d = this.doc;
    if (this.plan.kind !== "plan") {
      d.font("bold").fontSize(19).fillColor(this.accent).text(this.text(s.heading), M, d.y, { width: this.width });
      const y = d.y + 4;
      d.moveTo(M, y).lineTo(M + this.width, y).lineWidth(1.5).strokeColor(this.accent).stroke();
      d.y = y + 12;
      return;
    }
    this.pass.record.set(s.heading, this.page);
    const dest = `s${this.pass.record.size}`;
    d.font("bold").fontSize(20).fillColor(this.accent).text(this.text(s.heading), M, d.y, { width: this.width, destination: dest } as PDFKit.Mixins.TextOptions);
    d.outline.addItem(this.text(s.heading));
    const y = d.y + 4;
    d.moveTo(M, y).lineTo(M + 48, y).lineWidth(2.5).strokeColor(this.accent).stroke();
    d.y = y + 16;
    d.fillColor(INK);
  }

  heading(level: 2 | 3, text: string, keepWith = 0) {
    const d = this.doc;
    this.ensure((level === 2 ? 70 : 50) + keepWith);
    this.gap(level === 2 ? 10 : 6);
    d.font(level === 2 ? "bold" : "semibold").fontSize(level === 2 ? 13.5 : 11.5).fillColor(level === 2 ? INK : MUTED).text(this.text(text), M, d.y, { width: this.width });
    this.gap(level === 2 ? 5 : 3);
    d.fillColor(INK);
  }

  list(ordered: boolean, items: Run[][]) {
    const d = this.doc;
    items.forEach((item, i) => {
      const marker = ordered ? `${i + 1}.` : "•";
      d.font("regular").fontSize(BODY);
      const h = d.heightOfString(this.text(item.map((r) => r.text).join("")), { width: this.width - 22 });
      this.ensure(Math.min(h, 60));
      const y = d.y;
      d.fillColor(ordered ? MUTED : this.accent).text(marker, M + 2, y, { width: 18, lineBreak: false });
      d.y = y;
      const dense = this.plan.kind !== "plan";
      this.rich(item, dense ? { x: M + 18, size: this.plan.kind === "profile" ? 9.5 : 10, lineGap: 2 } : { x: M + 22 });
      this.gap(dense ? 2 : 3);
    });
    this.gap(this.plan.kind !== "plan" ? 4 : 6);
  }

  callout(runs: Run[]) {
    const d = this.doc;
    d.font("regular").fontSize(BODY);
    const h = d.heightOfString(this.text(runs.map((r) => r.text).join("")), { width: this.width - 24, lineGap: 3.5 }) + 16;
    this.ensure(h + 8);
    const y = d.y;
    d.rect(M, y, this.width, h).fill("#FFF8E1");
    d.rect(M, y, 3, h).fill("#E0A800");
    d.y = y + 8;
    this.rich(runs, { x: M + 14, width: this.width - 24 });
    d.y = y + h + 10;
  }

  keyFigures(items: { label: string; value: string }[]) {
    const d = this.doc;
    const gapX = 8;
    const w = (this.width - gapX * (items.length - 1)) / items.length;
    const h = 52;
    this.ensure(h + 14);
    const y = d.y;
    items.forEach((it, i) => {
      const x = M + i * (w + gapX);
      d.rect(x, y, w, h).fill(`#${tint(this.plan.accent, 0.92)}`);
      d.rect(x, y, w, 2.5).fill(this.accent);
      d.font("semibold").fontSize(7.5).fillColor(MUTED).text(this.text(it.label.toUpperCase()), x + 9, y + 10, { width: w - 18, characterSpacing: 0.5, lineBreak: false });
      d.font("bold").fontSize(16).fillColor(it.value.startsWith("[CONFIRM") ? PLACEHOLDER_INK : INK).text(this.text(it.value), x + 9, y + 24, { width: w - 18, lineBreak: false });
    });
    d.y = y + h + 14;
    d.fillColor(INK);
  }

  /** Sizes of a table as table() will draw it, so headings can be kept with the table that follows. */
  tableMetrics(t: TableBlock) {
    const d = this.doc;
    const dense = this.plan.kind !== "plan";
    const size = t.compact ? 7.4 : dense ? 9.2 : 9.6;
    const padY = t.compact ? 2.4 : dense ? 3 : 4.5;
    const padX = t.compact ? 3.5 : 6;
    const weights = t.columns.map((c) => c.weight ?? 1);
    const total = weights.reduce((a, b) => a + b, 0);
    const widths = weights.map((w) => (w / total) * this.width);
    const xs = widths.map((_, i) => M + widths.slice(0, i).reduce((a, b) => a + b, 0));
    const hasSections = t.rows.some((r) => r.style === "section");
    const cell = (c: string | Run[]): Run[] => (typeof c === "string" ? [{ text: c }] : c);

    const headerH = () => {
      d.font("bold").fontSize(size);
      return Math.max(...t.columns.map((c, i) => d.heightOfString(this.text(c.label || " "), { width: widths[i] - 2 * padX }))) + 2 * padY;
    };
    const rowH = (r: TableBlock["rows"][number]) => {
      return (
        Math.max(
          ...r.cells.map((c, i) => {
            const runs = cell(c);
            d.font(r.style && r.style !== "normal" ? "bold" : runs.some((x) => x.placeholder || x.bold) ? "bold" : "regular").fontSize(size);
            const indent = i === 0 && hasSections && (r.style ?? "normal") === "normal" ? 8 : 0;
            return d.heightOfString(this.text(runs.map((x) => x.text).join("") || " "), { width: widths[i] - 2 * padX - indent });
          }),
        ) +
        2 * padY
      );
    };
    const totalH = (t.caption ? 28 : 0) + headerH() + t.rows.reduce((a, r) => a + rowH(r), 0) + (t.note ? 14 : 0);
    return { d, size, padY, padX, widths, xs, hasSections, cell, headerH, rowH, totalH };
  }

  table(t: TableBlock) {
    const { d, size, padY, padX, widths, xs, hasSections, cell, headerH, rowH, totalH } = this.tableMetrics(t);
    const drawHeader = () => {
      const h = headerH();
      const y = d.y;
      d.rect(M, y, this.width, h).fill(this.accent);
      t.columns.forEach((c, i) => {
        d.font("bold").fontSize(size).fillColor("#FFFFFF").text(this.text(c.label), xs[i] + padX, y + padY, { width: widths[i] - 2 * padX, align: c.align ?? "left" });
      });
      d.y = y + h;
    };
    // Keep a table that fits on one page together rather than splitting a few rows off.
    if (totalH <= this.bottom - M - 4 && d.y + totalH + 6 > this.bottom) this.addPage();
    if (t.caption) {
      this.ensure(size * 2 + headerH() + rowH(t.rows[0] ?? { cells: [""] }) * 2);
      this.gap(4);
      d.font("bold").fontSize(10).fillColor(this.accent).text(this.text(t.caption), M, d.y, { width: this.width });
      this.gap(4);
    } else this.ensure(headerH() + rowH(t.rows[0] ?? { cells: [""] }) * 2);
    drawHeader();
    t.rows.forEach((r, ri) => {
      const h = rowH(r);
      if (d.y + h > this.bottom) {
        this.addPage();
        if (t.caption) {
          d.font("italic").fontSize(8.5).fillColor(MUTED).text(this.text(`${t.caption} (continued)`), M, d.y, { width: this.width });
          this.gap(3);
        }
        drawHeader();
      }
      const style = r.style ?? "normal";
      const y = d.y;
      const fill = style === "section" ? `#${tint(this.plan.accent, 0.88)}` : style === "total" ? "#EEF1F4" : ri % 2 ? "#F8F9FA" : "#FFFFFF";
      d.rect(M, y, this.width, h).fill(fill);
      if (style === "total" || style === "subtotal")
        d.moveTo(M, y).lineTo(M + this.width, y).lineWidth(style === "total" ? 1 : 0.6).strokeColor("#8A949E").stroke();
      d.moveTo(M, y + h).lineTo(M + this.width, y + h).lineWidth(0.4).strokeColor(RULE).stroke();
      r.cells.forEach((c, i) => {
        const runs = cell(c);
        const indent = i === 0 && hasSections && style === "normal" ? 8 : 0;
        const align = t.columns[i]?.align ?? "left";
        const ph = runs.some((x) => x.placeholder);
        d.font(style !== "normal" || ph || runs.some((x) => x.bold) ? "bold" : "regular")
          .fontSize(size)
          .fillColor(ph ? PLACEHOLDER_INK : style === "section" ? this.accent : INK);
        if (ph) {
          const tw = Math.min(d.widthOfString(this.text(runs.map((x) => x.text).join(""))), widths[i] - 2 * padX);
          const tx = align === "right" ? xs[i] + widths[i] - padX - tw : xs[i] + padX + indent;
          d.rect(tx - 1.5, y + padY - 1, tw + 3, size + 2.5).fill(PLACEHOLDER_FILL);
          d.fillColor(PLACEHOLDER_INK);
        }
        d.text(this.text(runs.map((x) => x.text).join("")), xs[i] + padX + indent, y + padY, { width: widths[i] - 2 * padX - indent, align });
      });
      d.y = y + h;
    });
    d.fillColor(INK);
    if (t.note) {
      this.gap(4);
      d.font("italic").fontSize(8.5).fillColor(MUTED).text(this.text(t.note), M, d.y, { width: this.width });
    }
    this.gap(12);
  }

  blocks(bs: Block[]) {
    const summary = this.plan.kind !== "plan";
    for (const b of bs) {
      switch (b.t) {
        case "heading": {
          // Keep a heading on the same page as the table under it: the whole table if it fits on a page, else its first rows.
          const next = bs[bs.indexOf(b) + 1];
          let keep = 0;
          if (next?.t === "table") {
            const m = this.tableMetrics(next);
            const first = (next.caption ? 28 : 0) + m.headerH() + next.rows.slice(0, 3).reduce((a, r) => a + m.rowH(r), 0);
            keep = m.totalH <= this.bottom - M - 90 ? m.totalH : first;
          }
          this.heading(b.level, b.text, keep);
          break;
        }
        case "para":
          if (b.style === "small") {
            this.gap(10);
            this.rich(b.runs, { size: 7.5, color: MUTED, lineGap: 1.5 });
          } else if (b.style === "note") this.rich(b.runs, { size: summary ? 9.5 : 10, color: MUTED });
          else if (b.style === "lead") this.rich(b.runs, { size: 12.5 });
          else this.rich(b.runs, this.plan.kind === "profile" ? { size: 9.5, lineGap: 2 } : summary ? { size: 10, lineGap: 2.5 } : {});
          this.gap(this.plan.kind === "profile" ? 5 : summary ? 6 : 8);
          break;
        case "list":
          this.list(b.ordered, b.items);
          break;
        case "table":
          this.table(b);
          break;
        case "callout":
          this.callout(b.runs);
          break;
        case "keyFigures":
          this.keyFigures(b.items);
          break;
      }
    }
  }

  cover() {
    const c = this.plan.cover!;
    const d = this.doc;
    this.addPage(false);
    d.rect(0, 0, 18, d.page.height).fill(this.accent);
    let y = 150;
    if (c.logo) {
      d.image(c.logo.data, M, y, { fit: [200, 100] });
      y += 130;
    }
    d.font("bold").fontSize(11).fillColor(this.accent).text(this.text(c.subtitle.toUpperCase()), M, y, { characterSpacing: 2 });
    d.font("bold").fontSize(34).fillColor(INK).text(this.text(this.plan.businessName), M, d.y + 8, { width: this.width });
    y = d.y + 10;
    d.moveTo(M, y).lineTo(M + 120, y).lineWidth(3).strokeColor(this.accent).stroke();
    d.y = y + 16;
    if (c.location) d.font("regular").fontSize(13).fillColor(MUTED).text(this.text(c.location), M, d.y);
    d.y += 40;
    d.font("regular").fontSize(9.5).fillColor(MUTED).text("Prepared by", M, d.y);
    for (const o of c.owners) d.font(o.startsWith("[CONFIRM") ? "bold" : "regular").fontSize(14).fillColor(o.startsWith("[CONFIRM") ? PLACEHOLDER_INK : INK).text(this.text(o), M, d.y + 2);
    d.font("regular").fontSize(11.5).fillColor(MUTED).text(this.text(c.date), M, d.y + 12);
    for (const l of c.lines ?? []) d.font("bold").fontSize(12.5).fillColor(INK).text(this.text(l), M, d.y + 14);
    d.font("italic").fontSize(8.5).fillColor(MUTED).text(this.text(this.plan.disclaimer), M, d.page.height - M - 30, { width: this.width });
  }

  toc(entries: string[]) {
    const d = this.doc;
    this.addPage(false);
    d.font("bold").fontSize(20).fillColor(this.accent).text("Table of Contents", M, M);
    d.y += 18;
    entries.forEach((e, i) => {
      const page = this.pass.tocPages.get(e);
      const y = d.y;
      const label = this.text(e);
      d.font("regular").fontSize(11.5).fillColor(INK);
      const lw = d.widthOfString(label);
      d.text(label, M, y, { width: lw + 2, lineBreak: false, goTo: `s${i + 1}` } as PDFKit.Mixins.TextOptions);
      const num = page ? String(page) : "";
      const nw = d.widthOfString(num);
      d.text(num, M + this.width - nw, y, { lineBreak: false });
      // dot leader
      const from = M + lw + 6, to = M + this.width - nw - 6;
      if (to > from) {
        d.fillColor("#A0A8B0");
        for (let x = from; x < to; x += 4.5) d.circle(x, y + 9, 0.55).fill();
        d.fillColor(INK);
      }
      d.y = y + 22;
    });
  }

  footers() {
    const d = this.doc;
    const range = d.bufferedPageRange();
    for (let i = range.start; i < range.start + range.count; i++) {
      d.switchToPage(i);
      const bottomMargin = d.page.margins.bottom;
      d.page.margins.bottom = 0;
      const w = d.page.width - 2 * M;
      const y = d.page.height - M + 26;
      d.moveTo(M, y - 6).lineTo(M + w, y - 6).lineWidth(0.4).strokeColor(RULE).stroke();
      d.font("regular").fontSize(7.5).fillColor(MUTED).text(this.text(`${this.plan.businessName} · ${FOOTER_NOTE}`), M, y, { lineBreak: false, width: w - 60 });
      if (!(this.plan.cover && i === 0)) d.text(`Page ${i + 1}`, M + w - 60, y, { width: 60, align: "right", lineBreak: false });
      d.page.margins.bottom = bottomMargin;
    }
  }

  render(): Promise<{ buffer: Buffer; pages: number }> {
    const d = this.doc;
    const chunks: Buffer[] = [];
    d.on("data", (c: Buffer) => chunks.push(c));
    const done = new Promise<Buffer>((res) => d.on("end", () => res(Buffer.concat(chunks))));
    if (this.plan.cover) this.cover();
    if (this.plan.toc) this.toc(this.plan.sections.map((s) => s.heading));
    this.plan.sections.forEach((s, i) => {
      const land = !!s.landscape;
      if (i === 0 || s.newPage !== false || land !== this.landscape) this.addPage(land);
      this.heading1(s);
      this.blocks(s.blocks);
    });
    const pages = this.page;
    this.footers();
    d.end();
    return done.then((buffer) => ({ buffer, pages }));
  }
}

export async function renderPdf(plan: PlanDoc): Promise<{ buffer: Buffer; pages: number }> {
  if (!plan.toc) return new Renderer(plan, { tocPages: new Map(), record: new Map() }).render();
  // Pass 1 finds the page each section starts on; pass 2 prints the contents with them.
  const first = new Renderer(plan, { tocPages: new Map(), record: new Map() });
  await first.render();
  const pass = { tocPages: first.pass.record, record: new Map<string, number>() };
  return new Renderer(plan, pass).render();
}
