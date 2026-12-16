/**
 * A small evaluator for the subset of Excel formulas the exporter writes: numbers, strings,
 * cell and range references (with sheet names and $), defined names, + - * / ^ &, comparisons,
 * and SUM, SUMIF, IF, AND, OR, MIN, MAX, PMT, ABS. It fills cached results into the workbook
 * (so previews show numbers before Excel recalculates) and lets tests prove the workbook's
 * formulas reproduce the engine. Anything outside the subset throws, which keeps the exporter
 * honest.
 */

export type Value = number | string | boolean;
export interface CellSource {
  /** Raw cell content: a constant, or a formula without the leading "=". */
  get(sheet: string, addr: string): { formula: string } | Value | null;
  name(name: string): { sheet: string; addr: string } | null;
}

type Tok = { t: "num"; v: number } | { t: "str"; v: string } | { t: "ref"; v: string } | { t: "id"; v: string } | { t: "op"; v: string };

const REF = /^(?:(?:'((?:[^']|'')+)'|([A-Za-z_][\w.]*))!)?(\$?[A-Z]{1,3}\$?\d+)(?::(\$?[A-Z]{1,3}\$?\d+))?/;

function tokenize(src: string): Tok[] {
  const out: Tok[] = [];
  let i = 0;
  while (i < src.length) {
    const c = src[i];
    if (c === " ") { i++; continue; }
    const rest = src.slice(i);
    let m: RegExpMatchArray | null;
    if ((m = rest.match(/^\d+(\.\d+)?([eE][+-]?\d+)?/))) { out.push({ t: "num", v: Number(m[0]) }); i += m[0].length; continue; }
    if (c === '"') {
      let j = i + 1, s = "";
      while (j < src.length) {
        if (src[j] === '"' && src[j + 1] === '"') { s += '"'; j += 2; continue; }
        if (src[j] === '"') break;
        s += src[j++];
      }
      out.push({ t: "str", v: s }); i = j + 1; continue;
    }
    // Defined names used by the exporter never look like A1 references (e.g. "DaysOpen").
    if ((m = rest.match(REF)) && !/^[\w.]/.test(rest.slice(m[0].length))) { out.push({ t: "ref", v: m[0] }); i += m[0].length; continue; }
    if ((m = rest.match(/^[A-Za-z_][\w.]*/))) { out.push({ t: "id", v: m[0] }); i += m[0].length; continue; }
    if ((m = rest.match(/^(<=|>=|<>|[-+*/^&=<>(),])/))) { out.push({ t: "op", v: m[0] }); i += m[0].length; continue; }
    throw new Error(`Unsupported character "${c}" in formula: ${src}`);
  }
  return out;
}

type Node =
  | { k: "num"; v: number } | { k: "str"; v: string } | { k: "bool"; v: boolean }
  | { k: "ref"; sheet: string | null; a: string; b: string | null }
  | { k: "name"; v: string }
  | { k: "un"; op: string; e: Node }
  | { k: "bin"; op: string; l: Node; r: Node }
  | { k: "call"; f: string; args: Node[] };

function parse(src: string): Node {
  const toks = tokenize(src);
  let p = 0;
  const peek = () => toks[p];
  const isOp = (v: string) => peek()?.t === "op" && peek()!.v === v;
  const eat = (v: string) => { if (!isOp(v)) throw new Error(`Expected "${v}" in ${src}`); p++; };
  const cmp = (): Node => {
    let l = additive();
    while (peek()?.t === "op" && ["=", "<>", "<", ">", "<=", ">="].includes(String(peek()!.v))) { const op = String(toks[p++].v); l = { k: "bin", op, l, r: additive() }; }
    return l;
  };
  const additive = (): Node => {
    let l = term();
    while (peek()?.t === "op" && ["+", "-", "&"].includes(String(peek()!.v))) { const op = String(toks[p++].v); l = { k: "bin", op, l, r: term() }; }
    return l;
  };
  const term = (): Node => {
    let l = power();
    while (peek()?.t === "op" && ["*", "/"].includes(String(peek()!.v))) { const op = String(toks[p++].v); l = { k: "bin", op, l, r: power() }; }
    return l;
  };
  const power = (): Node => {
    let l = unary();
    while (isOp("^")) { p++; l = { k: "bin", op: "^", l, r: unary() }; }
    return l;
  };
  const unary = (): Node => {
    if (isOp("-") || isOp("+")) { const op = String(toks[p++].v); return { k: "un", op, e: unary() }; }
    return primary();
  };
  const primary = (): Node => {
    const t = toks[p++];
    if (!t) throw new Error(`Unexpected end of formula: ${src}`);
    if (t.t === "num") return { k: "num", v: t.v };
    if (t.t === "str") return { k: "str", v: t.v };
    if (t.t === "ref") {
      const m = t.v.match(REF)!;
      return { k: "ref", sheet: m[1] !== undefined ? m[1].replace(/''/g, "'") : (m[2] ?? null), a: m[3].replace(/\$/g, ""), b: m[4] ? m[4].replace(/\$/g, "") : null };
    }
    if (t.t === "id") {
      const up = t.v.toUpperCase();
      if (isOp("(")) {
        p++;
        const args: Node[] = [];
        if (!isOp(")")) { args.push(cmp()); while (isOp(",")) { p++; args.push(cmp()); } }
        eat(")");
        return { k: "call", f: up, args };
      }
      if (up === "TRUE" || up === "FALSE") return { k: "bool", v: up === "TRUE" };
      return { k: "name", v: t.v };
    }
    if (t.v === "(") { const e = cmp(); eat(")"); return e; }
    throw new Error(`Unexpected "${t.v}" in ${src}`);
  };
  const n = cmp();
  if (p !== toks.length) throw new Error(`Trailing input in formula: ${src}`);
  return n;
}

const colNum = (s: string) => s.split("").reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0);
export const colName = (n: number): string => (n <= 0 ? "" : colName(Math.floor((n - 1) / 26)) + String.fromCharCode(65 + ((n - 1) % 26)));
const splitAddr = (a: string) => { const m = a.match(/^([A-Z]+)(\d+)$/)!; return { c: colNum(m[1]), r: Number(m[2]) }; };

export class Evaluator {
  private memo = new Map<string, Value>();
  private stack = new Set<string>();
  private parsed = new Map<string, Node>();
  constructor(private src: CellSource) {}

  cell(sheet: string, addr: string): Value {
    const id = `${sheet}!${addr}`;
    if (this.memo.has(id)) return this.memo.get(id)!;
    if (this.stack.has(id)) throw new Error(`Circular reference at ${id}`);
    const raw = this.src.get(sheet, addr);
    let v: Value;
    if (raw === null) v = 0;
    else if (typeof raw === "object") {
      this.stack.add(id);
      let node = this.parsed.get(raw.formula);
      if (!node) { node = parse(raw.formula); this.parsed.set(raw.formula, node); }
      v = this.scalar(this.eval(node, sheet));
      this.stack.delete(id);
    } else v = raw;
    this.memo.set(id, v);
    return v;
  }

  private range(sheet: string, a: string, b: string): Value[] {
    const A = splitAddr(a), B = splitAddr(b), out: Value[] = [];
    for (let r = Math.min(A.r, B.r); r <= Math.max(A.r, B.r); r++)
      for (let c = Math.min(A.c, B.c); c <= Math.max(A.c, B.c); c++) out.push(this.cell(sheet, `${colName(c)}${r}`));
    return out;
  }

  private scalar(v: Value | Value[]): Value {
    if (Array.isArray(v)) { if (v.length !== 1) throw new Error("Range used where a single value is expected"); return v[0]; }
    return v;
  }
  private num(v: Value | Value[]): number {
    const s = this.scalar(v);
    if (typeof s === "number") return s;
    if (typeof s === "boolean") return s ? 1 : 0;
    if (s === "") return 0;
    const n = Number(s);
    if (Number.isNaN(n)) throw new Error(`#VALUE!: "${s}" is not a number`);
    return n;
  }

  private eval(n: Node, sheet: string): Value | Value[] {
    switch (n.k) {
      case "num": case "str": case "bool": return n.v;
      case "ref": { const s = n.sheet ?? sheet; return n.b ? this.range(s, n.a, n.b) : this.cell(s, n.a); }
      case "name": { const d = this.src.name(n.v); if (!d) throw new Error(`#NAME?: ${n.v}`); return this.cell(d.sheet, d.addr); }
      case "un": { const v = this.num(this.eval(n.e, sheet)); return n.op === "-" ? -v : v; }
      case "bin": {
        const l = this.scalar(this.eval(n.l, sheet)), r = this.scalar(this.eval(n.r, sheet));
        switch (n.op) {
          case "+": return this.num(l) + this.num(r);
          case "-": return this.num(l) - this.num(r);
          case "*": return this.num(l) * this.num(r);
          case "/": { const d = this.num(r); if (d === 0) throw new Error("#DIV/0!"); return this.num(l) / d; }
          case "^": return Math.pow(this.num(l), this.num(r));
          case "&": return `${l}${r}`;
          default: return compare(n.op, l, r);
        }
      }
      case "call": return this.call(n.f, n.args, sheet);
    }
  }

  private call(f: string, args: Node[], sheet: string): Value {
    const flat = (ns: Node[]) => ns.flatMap((a) => { const v = this.eval(a, sheet); return Array.isArray(v) ? v : [v]; });
    const nums = (ns: Node[]) => flat(ns).filter((v): v is number => typeof v === "number");
    switch (f) {
      case "SUM": return nums(args).reduce((a, b) => a + b, 0);
      case "MIN": { const v = nums(args); return v.length ? Math.min(...v) : 0; }
      case "MAX": { const v = nums(args); return v.length ? Math.max(...v) : 0; }
      case "ABS": return Math.abs(this.num(this.eval(args[0], sheet)));
      case "AND": return flat(args).every((v) => truthy(v));
      case "OR": return flat(args).some((v) => truthy(v));
      case "IF": {
        const c = truthy(this.scalar(this.eval(args[0], sheet)));
        const pick = c ? args[1] : args[2];
        return pick ? this.scalar(this.eval(pick, sheet)) : false;
      }
      case "SUMIF": {
        const crit = this.eval(args[0], sheet), test = this.scalar(this.eval(args[1], sheet)), sumR = args[2] ? this.eval(args[2], sheet) : crit;
        const cs = Array.isArray(crit) ? crit : [crit], ss = Array.isArray(sumR) ? sumR : [sumR];
        if (cs.length !== ss.length) throw new Error("SUMIF ranges differ in size");
        return cs.reduce<number>((t, c, i) => (compare("=", c, test) && typeof ss[i] === "number" ? t + (ss[i] as number) : t), 0);
      }
      case "PMT": {
        const [rate, nper, pv] = args.map((a) => this.num(this.eval(a, sheet)));
        if (nper === 0) throw new Error("#NUM!");
        return rate === 0 ? -pv / nper : (-pv * rate) / (1 - Math.pow(1 + rate, -nper));
      }
      default: throw new Error(`Unsupported function ${f}`);
    }
  }
}

function truthy(v: Value) {
  return typeof v === "boolean" ? v : typeof v === "number" ? v !== 0 : v.toUpperCase() === "TRUE";
}

function compare(op: string, l: Value, r: Value): boolean {
  let a: number | string, b: number | string;
  if (typeof l === "string" || typeof r === "string") { a = String(l).toLowerCase(); b = String(r).toLowerCase(); }
  else { a = Number(l); b = Number(r); }
  switch (op) {
    case "=": return a === b;
    case "<>": return a !== b;
    case "<": return a < b;
    case ">": return a > b;
    case "<=": return a <= b;
    case ">=": return a >= b;
  }
  throw new Error(`Unknown operator ${op}`);
}
