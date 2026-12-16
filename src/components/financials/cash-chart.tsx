"use client";

import { useState } from "react";
import { usd, usdShort } from "./format";

/**
 * Cash on hand at the end of each month: one series, so no legend (the title names it).
 * Recessive grid, a zero baseline, 2px line, and a crosshair tooltip on hover.
 * The monthly table on the same tab is its table view.
 */
export function CashChart({ values }: { values: number[] }) {
  const [hover, setHover] = useState<number | null>(null);
  const W = 900, H = 230, L = 56, R = 12, T = 14, B = 28;
  const lo = Math.min(0, ...values), hi = Math.max(0, ...values);
  const span = hi - lo || 1;
  const step = niceStep(span / 4);
  const yMin = Math.floor(lo / step) * step, yMax = Math.ceil(hi / step) * step;
  const x = (i: number) => L + (i * (W - L - R)) / (values.length - 1);
  const y = (v: number) => T + ((yMax - v) * (H - T - B)) / (yMax - yMin || 1);
  const line = values.map((v, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join("");
  const area = `${line}L${x(values.length - 1).toFixed(1)},${y(0).toFixed(1)}L${x(0).toFixed(1)},${y(0).toFixed(1)}Z`;
  const ticks: number[] = [];
  for (let v = yMin; v <= yMax + step / 2; v += step) ticks.push(v);
  const negative = values.findIndex((v) => v < 0);

  return (
    <figure className="relative">
      <figcaption className="mb-2 flex items-baseline justify-between">
        <span className="text-sm font-semibold">Cash on hand, end of each month</span>
        {negative >= 0 ? (
          <span className="text-xs font-medium text-warn">▲ Runs below $0 in month {negative + 1}</span>
        ) : (
          <span className="text-xs text-muted">Stays above $0 for all {values.length} months</span>
        )}
      </figcaption>
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label={`Cash on hand by month, from ${usd(values[0])} in month 1 to ${usd(values[values.length - 1])} in month ${values.length}`} onMouseLeave={() => setHover(null)}>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={L} x2={W - R} y1={y(t)} y2={y(t)} stroke={t === 0 ? "var(--color-ink-soft)" : "var(--color-line)"} strokeWidth={t === 0 ? 1 : 1} />
            <text x={L - 8} y={y(t) + 4} textAnchor="end" className="fill-muted text-[11px] tabular-nums">{usdShort(t)}</text>
          </g>
        ))}
        {Array.from({ length: values.length / 12 - 1 }, (_, k) => (k + 1) * 12).map((m) => (
          <line key={m} x1={(x(m - 1) + x(m)) / 2} x2={(x(m - 1) + x(m)) / 2} y1={T} y2={H - B} stroke="var(--color-line)" strokeDasharray="3 3" />
        ))}
        {Array.from({ length: Math.ceil(values.length / 12) }, (_, k) => k + 1).map((yr) => (
          <text key={yr} x={x((yr - 1) * 12 + 5.5)} y={H - 8} textAnchor="middle" className="fill-muted text-[11px]">Year {yr}</text>
        ))}
        <path d={area} fill="var(--color-ink)" opacity={0.06} />
        <path d={line} fill="none" stroke="var(--color-ink)" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
        {hover !== null && (
          <g pointerEvents="none">
            <line x1={x(hover)} x2={x(hover)} y1={T} y2={H - B} stroke="var(--color-ink-soft)" strokeWidth={1} />
            <circle cx={x(hover)} cy={y(values[hover])} r={4.5} fill="var(--color-ink)" stroke="var(--color-surface)" strokeWidth={2} />
          </g>
        )}
        {values.map((_, i) => (
          <rect key={i} x={x(i) - (W - L - R) / (values.length - 1) / 2} y={T} width={(W - L - R) / (values.length - 1)} height={H - T - B} fill="transparent" onMouseEnter={() => setHover(i)} />
        ))}
      </svg>
      {hover !== null && (
        <div
          className="pointer-events-none absolute top-8 rounded-lg border border-line bg-surface px-3 py-2 text-xs shadow-sm"
          style={{ left: `calc(${(x(hover) / W) * 100}% + ${hover > values.length / 2 ? "-150px" : "12px"})` }}
        >
          <p className="text-muted">Month {hover + 1} · year {Math.floor(hover / 12) + 1}</p>
          <p className="mt-0.5 font-semibold tabular-nums">{usd(values[hover])}</p>
        </div>
      )}
    </figure>
  );
}

function niceStep(raw: number) {
  const p = Math.pow(10, Math.floor(Math.log10(raw || 1)));
  const n = raw / p;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * p;
}
