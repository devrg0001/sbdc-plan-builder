/**
 * Deck → SVG, one per slide, from the same primitives the PPTX renderer uses. Converted to PNG
 * (sharp) for the in-app preview and for automated QA. Charts are drawn as simple, faithful
 * stand-ins for PowerPoint's native ones: same data, colors, order and labels.
 */
import { DECK_COLORS, type Deck, type Slide } from "./build";
import { FONT_FACE, SLIDE_H, SLIDE_W, textWidth, wrapPara, type Prim, type TextPrim } from "./primitives";

const DPI = 96;
const px = (inch: number) => +(inch * DPI).toFixed(2);
const ptPx = (pt: number) => +((pt * DPI) / 72).toFixed(2);
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

function textSvg(p: TextPrim): string {
  const out: string[] = [];
  const wrapW = p.w * 0.96;
  const laid = p.paras.map((para) => {
    const s = p.size * (para.scale ?? 1);
    return { para, s, lines: wrapPara(para, p.font, p.size, wrapW, p.bold) };
  });
  let total = 0;
  laid.forEach((l, i) => {
    if (i > 0) total += ((l.para.gapBefore ?? 0.45) * l.s) / 72;
    total += (l.lines.length * l.s * p.pitch) / 72;
  });
  let y = p.y + (p.valign === "middle" ? (p.h - total) / 2 : p.valign === "bottom" ? p.h - total : 0);
  const family = FONT_FACE[p.font];
  const ls = p.charSpacing ? ` letter-spacing="${ptPx(p.charSpacing)}"` : "";
  laid.forEach((l, i) => {
    if (i > 0) y += ((l.para.gapBefore ?? 0.45) * l.s) / 72;
    const pitch = (l.s * p.pitch) / 72;
    const indent = l.para.bullet ? 0.3 : 0;
    l.lines.forEach((line, li) => {
      const base = y + pitch * 0.78;
      const lineW = line.width + (p.charSpacing ? (line.words.reduce((n, w) => n + w.text.length + 1, 0) * p.charSpacing) / 72 : 0);
      const left = p.x + indent;
      const anchorX = p.align === "center" ? left + (p.w - indent) / 2 : p.align === "right" ? p.x + p.w : left;
      const anchor = p.align === "center" ? "middle" : p.align === "right" ? "end" : "start";
      if (l.para.bullet && li === 0) {
        out.push(`<text x="${px(p.x)}" y="${px(base)}" font-family="${family}" font-size="${ptPx(l.s)}" fill="#${l.para.color ?? p.color}">•</text>`);
      }
      // Placeholder highlights, positioned from the estimated word widths.
      let hx = p.align === "center" ? left + (p.w - indent - lineW) / 2 : p.align === "right" ? p.x + p.w - lineW : left;
      for (const w of line.words) {
        const size = w.run.sup ? l.s * 0.6 : l.s;
        const ww = textWidth(w.text, p.font, size, !!(w.run.bold || l.para.bold || p.bold)) + (w.space ? textWidth(" ", p.font, l.s) : 0);
        if (w.run.placeholder) out.push(`<rect x="${px(hx - 0.02)}" y="${px(base - (l.s * 0.8) / 72)}" width="${px(ww + 0.04)}" height="${px(l.s / 72)}" fill="#FEF3C7"/>`);
        hx += ww;
      }
      // One text element per line, so the rasterizer spaces the words itself.
      const spans = line.words.map((w, wi) => {
        const r = w.run;
        const size = r.sup ? l.s * 0.6 : l.s;
        const bold = !!(r.bold || l.para.bold || p.bold);
        const color = r.placeholder ? DECK_COLORS.PH_COLOR : (r.color ?? l.para.color ?? p.color);
        const sup = r.sup ? ` baseline-shift="super"` : "";
        return `<tspan font-size="${ptPx(size)}"${bold ? ' font-weight="700"' : ' font-weight="400"'}${r.italic ? ' font-style="italic"' : ""} fill="#${color}"${sup}>${esc(w.text)}${w.space && wi < line.words.length - 1 ? " " : ""}</tspan>`;
      });
      out.push(`<text x="${px(anchorX)}" y="${px(base)}" text-anchor="${anchor}" font-family="${family}"${ls} xml:space="preserve">${spans.join("")}</text>`);
      y += pitch;
    });
  });
  return out.join("");
}

function niceStep(raw: number) {
  if (raw <= 0) return 1;
  const e = Math.pow(10, Math.floor(Math.log10(raw)));
  for (const m of [1, 2, 2.5, 5, 10]) if (m * e >= raw) return m * e;
  return 10 * e;
}

/** Matches the PPTX axis format: $#,##0.0,,"M" or $#,##0,"K" (negatives with a minus). */
function fmtAxis(v: number, max: number) {
  const sign = v < 0 ? "-" : "";
  const a = Math.abs(v);
  if (max >= 1e6) return `${sign}$${(a / 1e6).toFixed(1)}M`;
  return `${sign}$${Math.round(a / 1e3).toLocaleString("en-US")}K`;
}

function prim(p: Prim): string {
  switch (p.k) {
    case "rect": {
      const r = p.radius ? Math.min(px(p.radius), px(Math.min(p.w, p.h)) / 2) : 0;
      return `<rect x="${px(p.x)}" y="${px(p.y)}" width="${px(p.w)}" height="${px(p.h)}" rx="${r}" fill="#${p.fill}"${p.line ? ` stroke="#${p.line}" stroke-width="1"` : ""}/>`;
    }
    case "line":
      return `<line x1="${px(p.x1)}" y1="${px(p.y1)}" x2="${px(p.x2)}" y2="${px(p.y2)}" stroke="#${p.color}" stroke-width="${ptPx(p.width)}"${p.dash ? ' stroke-dasharray="6 4"' : ""}/>`;
    case "image":
      return `<image x="${px(p.x)}" y="${px(p.y)}" width="${px(p.w)}" height="${px(p.h)}" preserveAspectRatio="xMidYMid meet" href="data:${p.mime};base64,${p.data.toString("base64")}"/>`;
    case "text":
      return textSvg(p);
    case "table": {
      const out: string[] = [];
      let y = p.y;
      const rows = [p.header, ...p.rows];
      rows.forEach((r, i) => {
        const h = p.rowHs[i];
        let x = p.x;
        const fill = i === 0 ? p.headFill : i % 2 === 0 ? p.zebra : "FFFFFF";
        out.push(`<rect x="${px(p.x)}" y="${px(y)}" width="${px(p.w)}" height="${px(h)}" fill="#${fill}" stroke="#${p.lineColor}" stroke-width="1"/>`);
        r.forEach((cell, j) => {
          if (j > 0) out.push(`<line x1="${px(x)}" y1="${px(y)}" x2="${px(x)}" y2="${px(y + h)}" stroke="#${p.lineColor}" stroke-width="1"/>`);
          out.push(textSvg({ k: "text", x: x + 0.12, y: y + 0.08, w: p.colW[j] - 0.24, h: h - 0.16, paras: [{ runs: [{ text: cell, bold: i === 0 || j === 0 }] }], font: "body", size: p.size, color: i === 0 ? p.headColor : DECK_COLORS.INK, pitch: 1.25, valign: i === 0 ? "middle" : "top" }));
          x += p.colW[j];
        });
        y += h;
      });
      return out.join("");
    }
    case "combo": {
      const out: string[] = [];
      const all = [...p.bars.values, ...p.line.values];
      const hiV = Math.max(...all, 0), loV = Math.min(...all, 0);
      const step = niceStep((hiV - loV) / 5);
      const max = Math.ceil(hiV / step) * step || step;
      const min = Math.floor(loV / step) * step;
      const legendH = 0.45, axisW = 0.85, catH = 0.4;
      const L = p.x + axisW, R = p.x + p.w - 0.15, T = p.y + legendH + 0.1, B = p.y + p.h - catH;
      const y = (v: number) => B - ((v - min) / (max - min)) * (B - T);
      // Legend
      const lx = p.x + p.w / 2 - 1.3;
      out.push(`<rect x="${px(lx)}" y="${px(p.y + 0.14)}" width="${px(0.16)}" height="${px(0.16)}" fill="#${p.bars.color}"/>`);
      out.push(`<text x="${px(lx + 0.24)}" y="${px(p.y + 0.29)}" font-family="Arial" font-size="${ptPx(11)}" fill="#${DECK_COLORS.INK}">${esc(p.bars.name)}</text>`);
      out.push(`<line x1="${px(lx + 1.3)}" y1="${px(p.y + 0.22)}" x2="${px(lx + 1.6)}" y2="${px(p.y + 0.22)}" stroke="#${p.line.color}" stroke-width="2.5"/><circle cx="${px(lx + 1.45)}" cy="${px(p.y + 0.22)}" r="4" fill="#${p.line.color}"/>`);
      out.push(`<text x="${px(lx + 1.7)}" y="${px(p.y + 0.29)}" font-family="Arial" font-size="${ptPx(11)}" fill="#${DECK_COLORS.INK}">${esc(p.line.name)}</text>`);
      // Grid and axis labels
      for (let v = min; v <= max + step / 2; v += step) {
        out.push(`<line x1="${px(L)}" y1="${px(y(v))}" x2="${px(R)}" y2="${px(y(v))}" stroke="#${DECK_COLORS.LINE}" stroke-width="1"/>`);
        out.push(`<text x="${px(L - 0.1)}" y="${px(y(v) + 0.05)}" text-anchor="end" font-family="Arial" font-size="${ptPx(10)}" fill="#${DECK_COLORS.MUTED}">${fmtAxis(v, max)}</text>`);
      }
      const n = p.categories.length;
      const band = (R - L) / n;
      const bw = band / 1.7;
      p.bars.values.forEach((v, i) => {
        const cx = L + band * (i + 0.5);
        const top = Math.min(y(v), y(0)), h = Math.abs(y(v) - y(0));
        out.push(`<rect x="${px(cx - bw / 2)}" y="${px(top)}" width="${px(bw)}" height="${px(h)}" fill="#${p.bars.color}"/>`);
        out.push(`<text x="${px(cx)}" y="${px(B + 0.27)}" text-anchor="middle" font-family="Arial" font-size="${ptPx(11)}" fill="#${DECK_COLORS.MUTED}">${esc(p.categories[i])}</text>`);
      });
      out.push(`<line x1="${px(L)}" y1="${px(y(0))}" x2="${px(R)}" y2="${px(y(0))}" stroke="#${DECK_COLORS.MUTED}" stroke-width="1"/>`);
      const pts = p.line.values.map((v, i) => `${px(L + band * (i + 0.5))},${px(y(v))}`);
      out.push(`<polyline points="${pts.join(" ")}" fill="none" stroke="#${p.line.color}" stroke-width="2.7" stroke-linejoin="round"/>`);
      p.line.values.forEach((v, i) => out.push(`<circle cx="${px(L + band * (i + 0.5))}" cy="${px(y(v))}" r="5" fill="#${p.line.color}" stroke="#FFFFFF" stroke-width="2"/>`));
      return out.join("");
    }
    case "hbar": {
      const out: string[] = [];
      const n = p.values.length;
      const labelW = Math.min(2.9, p.w * 0.4);
      const valueW = 1.2;
      const L = p.x + labelW, R = p.x + p.w - valueW;
      const band = p.h / Math.max(n, 1);
      const bh = band / 1.45;
      const max = Math.max(...p.values, 1);
      p.values.forEach((v, i) => {
        const cy = p.y + band * (i + 0.5);
        const w = ((R - L) * v) / max;
        out.push(textSvg({ k: "text", x: p.x, y: cy - band / 2, w: labelW - 0.15, h: band, paras: [{ runs: [{ text: p.labels[i] }] }], font: "body", size: 11, color: DECK_COLORS.INK, align: "right", valign: "middle", pitch: 1.15 }));
        out.push(`<rect x="${px(L)}" y="${px(cy - bh / 2)}" width="${px(Math.max(w, 0.02))}" height="${px(bh)}" fill="#${p.color}"/>`);
        out.push(`<text x="${px(L + w + 0.08)}" y="${px(cy + 0.05)}" font-family="Arial" font-size="${ptPx(10)}" fill="#${DECK_COLORS.INK}">$${Math.round(v).toLocaleString("en-US")}</text>`);
      });
      return out.join("");
    }
  }
}

export function slideSvg(slide: Slide): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${px(SLIDE_W)}" height="${px(SLIDE_H)}" viewBox="0 0 ${px(SLIDE_W)} ${px(SLIDE_H)}"><rect width="100%" height="100%" fill="#${slide.background}"/>${slide.prims.map(prim).join("")}</svg>`;
}

export function deckSvgs(deck: Deck): string[] {
  return deck.slides.map(slideSvg);
}
