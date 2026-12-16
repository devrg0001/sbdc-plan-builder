/**
 * Deck → PowerPoint with pptxgenjs: native text boxes, shapes, tables and charts (editable in
 * PowerPoint and Keynote), speaker notes, 16:9.
 */
import PptxGenJS from "pptxgenjs";
import { DECK_COLORS, DECK_DISCLAIMER, type Deck } from "./build";
import { FONT_FACE, type Prim, type TextPrim } from "./primitives";

const PH_HIGHLIGHT = "FEF3C7";

function textObjects(p: TextPrim): PptxGenJS.TextProps[] {
  const out: PptxGenJS.TextProps[] = [];
  p.paras.forEach((para, pi) => {
    const size = p.size * (para.scale ?? 1);
    const runs = para.runs.length ? para.runs : [{ text: " " }];
    runs.forEach((r, ri) => {
      const last = ri === runs.length - 1;
      out.push({
        text: r.text,
        options: {
          bold: r.bold || para.bold || p.bold,
          italic: r.italic,
          color: r.placeholder ? DECK_COLORS.PH_COLOR : (r.color ?? para.color ?? p.color),
          highlight: r.placeholder ? PH_HIGHLIGHT : undefined,
          fontSize: r.sup ? size * 0.6 : size,
          superscript: r.sup || undefined,
          bullet: para.bullet ? { indent: 0.3 * 72 } : undefined,
          paraSpaceBefore: pi > 0 ? (para.gapBefore ?? 0.45) * size : 0,
          lineSpacing: size * p.pitch,
          breakLine: last && pi < p.paras.length - 1,
        },
      });
    });
  });
  return out;
}

/** pptxgenjs 4 reads rectRadius in inches (adj = r × EMU × 100000 ÷ the shorter side), despite its typings. */
function radiusInches(r: number, w: number, h: number) {
  return Math.min(r, Math.min(w, h) / 2);
}

function moneyFormat(max: number) {
  return Math.abs(max) >= 1e6 ? '$#,##0.0,,"M"' : '$#,##0,"K"';
}

function draw(pptx: PptxGenJS, slide: PptxGenJS.Slide, p: Prim) {
  switch (p.k) {
    case "rect":
      slide.addShape(p.radius ? pptx.ShapeType.roundRect : pptx.ShapeType.rect, {
        x: p.x, y: p.y, w: p.w, h: p.h,
        fill: { color: p.fill },
        line: p.line ? { color: p.line, width: 0.75 } : { type: "none" },
        rectRadius: p.radius ? radiusInches(p.radius, p.w, p.h) : undefined,
      });
      break;
    case "line":
      slide.addShape(pptx.ShapeType.line, {
        x: Math.min(p.x1, p.x2), y: Math.min(p.y1, p.y2), w: Math.abs(p.x2 - p.x1) || 0.0001, h: Math.abs(p.y2 - p.y1) || 0.0001,
        line: { color: p.color, width: p.width, dashType: p.dash ? "dash" : "solid" },
      });
      break;
    case "image":
      slide.addImage({ data: `${p.mime};base64,${p.data.toString("base64")}`, x: p.x, y: p.y, w: p.w, h: p.h });
      break;
    case "text":
      slide.addText(textObjects(p), {
        x: p.x, y: p.y, w: p.w, h: p.h,
        fontFace: FONT_FACE[p.font],
        fontSize: p.size,
        color: p.color,
        align: p.align ?? "left",
        valign: p.valign ?? "top",
        margin: 0,
        charSpacing: p.charSpacing,
        fit: "none",
        wrap: true,
      });
      break;
    case "table": {
      const head = p.header.map((h) => ({ text: h, options: { bold: true, color: p.headColor, fill: { color: p.headFill }, valign: "middle" as const } }));
      const body = p.rows.map((r, i) => r.map((c, j) => ({ text: c, options: { bold: j === 0, color: DECK_COLORS.INK, fill: { color: i % 2 ? p.zebra : "FFFFFF" } } })));
      slide.addTable([head, ...body], {
        x: p.x, y: p.y, w: p.w, colW: p.colW, rowH: p.rowHs,
        fontFace: FONT_FACE.body, fontSize: p.size, valign: "top",
        border: { type: "solid", color: p.lineColor, pt: 0.75 },
        margin: [0.08, 0.12, 0.08, 0.12],
        autoPage: false,
      });
      break;
    }
    case "combo": {
      const max = Math.max(...p.bars.values.map(Math.abs), ...p.line.values.map(Math.abs));
      const fmt = moneyFormat(max);
      // Combo charts take (types, options); the typings only describe the single-type form.
      (slide.addChart as unknown as (t: PptxGenJS.IChartMulti[], o: PptxGenJS.IChartOpts) => void)(
        [
          { type: pptx.ChartType.bar, data: [{ name: p.bars.name, labels: p.categories, values: p.bars.values }], options: { chartColors: [p.bars.color], barGapWidthPct: 70 } },
          { type: pptx.ChartType.line, data: [{ name: p.line.name, labels: p.categories, values: p.line.values }], options: { chartColors: [p.line.color], lineSize: 2, lineDataSymbol: "circle", lineDataSymbolSize: 8 } },
        ],
        {
          x: p.x, y: p.y, w: p.w, h: p.h,
          showLegend: true, legendPos: "t", legendFontSize: 11, legendFontFace: FONT_FACE.body, legendColor: DECK_COLORS.INK,
          catAxisLabelFontSize: 11, catAxisLabelColor: DECK_COLORS.MUTED, catAxisLabelFontFace: FONT_FACE.body, catAxisLineShow: true, catAxisLineColor: DECK_COLORS.LINE,
          valAxisLabelFontSize: 10, valAxisLabelColor: DECK_COLORS.MUTED, valAxisLabelFontFace: FONT_FACE.body, valAxisLineShow: false, valAxisLabelFormatCode: fmt,
          valGridLine: { color: DECK_COLORS.LINE, size: 0.75 },
        },
      );
      break;
    }
    case "hbar": {
      // Horizontal bars plot the first category at the bottom: reverse so the largest use is on top.
      slide.addChart(pptx.ChartType.bar, [{ name: "Amount", labels: [...p.labels].reverse(), values: [...p.values].reverse() }], {
        x: p.x, y: p.y, w: p.w, h: p.h,
        barDir: "bar", chartColors: [p.color], barGapWidthPct: 45,
        showValue: true, dataLabelFormatCode: "$#,##0", dataLabelPosition: "outEnd", dataLabelFontSize: 10, dataLabelColor: DECK_COLORS.INK, dataLabelFontFace: FONT_FACE.body,
        catAxisLabelFontSize: 11, catAxisLabelColor: DECK_COLORS.INK, catAxisLabelFontFace: FONT_FACE.body, catAxisLineShow: false,
        valAxisHidden: true, valGridLine: { style: "none" }, showLegend: false,
      });
      break;
    }
  }
}

export async function renderPptx(deck: Deck): Promise<Buffer> {
  const pptx = new PptxGenJS();
  pptx.layout = "LAYOUT_WIDE";
  pptx.title = deck.title;
  pptx.company = deck.businessName;
  pptx.author = "SBDC Business Plan Builder";
  pptx.subject = DECK_DISCLAIMER;
  for (const s of deck.slides) {
    const slide = pptx.addSlide();
    slide.background = { color: s.background };
    for (const p of s.prims) draw(pptx, slide, p);
    slide.addNotes(`${s.notes}\n\n${DECK_DISCLAIMER}`);
  }
  const out = await pptx.write({ outputType: "nodebuffer" });
  return out as Buffer;
}
