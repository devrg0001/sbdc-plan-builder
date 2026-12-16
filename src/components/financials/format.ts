export function usd(n: number | null | undefined, decimals = 0) {
  if (n === null || n === undefined || !Number.isFinite(n)) return "—";
  const s = Math.abs(n).toLocaleString("en-US", { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
  return `${n < -0.0049 ? "−" : ""}$${s}`;
}

export function pct(n: number | null | undefined, decimals = 1) {
  if (n === null || n === undefined || !Number.isFinite(n)) return "—";
  return `${n.toFixed(decimals)}%`;
}

export function num(n: number | null | undefined, decimals = 0) {
  if (n === null || n === undefined || !Number.isFinite(n)) return "—";
  return n.toLocaleString("en-US", { maximumFractionDigits: decimals });
}

export function ratio(n: number | null | undefined) {
  return n === null || n === undefined ? "n/a" : `${n.toFixed(2)}×`;
}

/** Compact axis label: $12k, −$4k, $1.2M. */
export function usdShort(n: number) {
  const a = Math.abs(n), sign = n < 0 ? "−" : "";
  if (a >= 1e6) return `${sign}$${(a / 1e6).toFixed(1)}M`;
  if (a >= 1e3) return `${sign}$${Math.round(a / 1e3)}k`;
  return `${sign}$${Math.round(a)}`;
}
