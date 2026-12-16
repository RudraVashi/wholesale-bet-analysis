"use client";

import { useEffect, useRef, useState } from "react";
import { money, signedMoney } from "@/lib/format";

type Point = { index: number; date: string; label: string; actual: number; expected: number };

const SERIES = [
  { key: "actual" as const, name: "Actual P/L", color: "var(--pos)" },
  { key: "expected" as const, name: "Expected P/L", color: "var(--series-2)" },
];

function niceTicks(min: number, max: number, count = 4): number[] {
  const span = max - min || 1;
  const raw = span / count;
  const mag = Math.pow(10, Math.floor(Math.log10(raw)));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => span / s <= count + 1) ?? raw;
  const start = Math.floor(min / step) * step;
  const ticks: number[] = [];
  for (let v = start; v <= max + step * 0.5; v += step) ticks.push(Math.round(v * 100) / 100);
  return ticks;
}

/**
 * Running actual vs expected profit. The gap between the lines is variance;
 * the expected line is what your prices earned.
 */
export function EquityChart({ points }: { points: Point[] }) {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(720);
  const [hover, setHover] = useState<number | null>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => setWidth(Math.max(320, entries[0]!.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const height = 240;
  // A phone has no room for names at the line ends: the legend above carries the numbers there.
  const narrow = width < 520;
  const pad = { top: 16, right: narrow ? 14 : 150, bottom: 28, left: narrow ? 52 : 64 };
  const data: Point[] = [{ index: 0, date: "", label: "Start", actual: 0, expected: 0 }, ...points];
  const values = data.flatMap((d) => [d.actual, d.expected]);
  const ticks = niceTicks(Math.min(0, ...values), Math.max(0, ...values));
  const yMin = ticks[0]!;
  const yMax = ticks[ticks.length - 1]!;
  const n = data.length - 1 || 1;
  const x = (i: number) => pad.left + (i / n) * (width - pad.left - pad.right);
  const y = (v: number) => pad.top + (1 - (v - yMin) / (yMax - yMin || 1)) * (height - pad.top - pad.bottom);
  const path = (key: "actual" | "expected") =>
    data.map((d, i) => `${i === 0 ? "M" : "L"}${x(i).toFixed(1)},${y(d[key]).toFixed(1)}`).join(" ");

  const last = data[data.length - 1]!;
  // Keep end labels apart when the lines finish close together.
  const endY = SERIES.map((s) => y(last[s.key]));
  if (Math.abs(endY[0]! - endY[1]!) < 14) {
    const mid = (endY[0]! + endY[1]!) / 2;
    const up = last.actual >= last.expected ? 0 : 1;
    endY[up] = mid - 8;
    endY[1 - up] = mid + 8;
  }

  function onMove(e: React.MouseEvent<SVGRectElement>) {
    const rect = e.currentTarget.getBoundingClientRect();
    const rel = (e.clientX - rect.left) / rect.width;
    setHover(Math.max(0, Math.min(n, Math.round(rel * n))));
  }

  const h = hover != null ? data[hover] : null;

  return (
    <div ref={ref} className="relative">
      <div className="mb-2 flex flex-wrap gap-x-4 gap-y-1 text-[13px] text-[var(--fg-muted)]" aria-hidden>
        {SERIES.map((s) => (
          <span key={s.key} className="inline-flex items-center gap-1.5">
            <span className="inline-block h-0.5 w-4 rounded" style={{ background: s.color }} />
            {s.name}
            {narrow ? <span className="num text-[var(--fg)]">{signedMoney(last[s.key])}</span> : null}
          </span>
        ))}
      </div>
      <svg width={width} height={height} className="block max-w-full" role="img" aria-label="Cumulative actual and expected profit by settled bet">
        {ticks.map((t) => (
          <g key={t}>
            <line x1={pad.left} x2={width - pad.right} y1={y(t)} y2={y(t)} stroke={t === 0 ? "var(--axis)" : "var(--grid)"} strokeWidth={1} />
            <text x={pad.left - 8} y={y(t) + 4} textAnchor="end" fontSize={12} fill="var(--fg-muted)" className="num">
              {money(t, Math.abs(yMax - yMin) < 20 ? 2 : 0)}
            </text>
          </g>
        ))}
        <text x={pad.left} y={height - 8} fontSize={12} fill="var(--fg-muted)">
          Settled bets, oldest first
        </text>
        <text x={width - pad.right} y={height - 8} textAnchor="end" fontSize={12} fill="var(--fg-muted)" className="num">
          {n}
        </text>
        {SERIES.map((s) => (
          <path key={s.key} d={path(s.key)} fill="none" stroke={s.color} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
        ))}
        {SERIES.map((s, i) => (
          <g key={`end-${s.key}`}>
            <circle cx={x(n)} cy={y(last[s.key])} r={4} fill={s.color} stroke="var(--panel)" strokeWidth={2} />
            {narrow ? null : (
              <text x={x(n) + 10} y={endY[i]! + 4} fontSize={12} fill="var(--fg)" className="num">
                {s.key === "actual" ? "Actual" : "Expected"} {signedMoney(last[s.key])}
              </text>
            )}
          </g>
        ))}
        {h ? (
          <g pointerEvents="none">
            <line x1={x(hover!)} x2={x(hover!)} y1={pad.top} y2={height - pad.bottom} stroke="var(--axis)" strokeWidth={1} />
            {SERIES.map((s) => (
              <circle key={s.key} cx={x(hover!)} cy={y(h[s.key])} r={4.5} fill={s.color} stroke="var(--panel)" strokeWidth={2} />
            ))}
          </g>
        ) : null}
        <rect
          x={pad.left}
          y={pad.top}
          width={Math.max(0, width - pad.left - pad.right)}
          height={height - pad.top - pad.bottom}
          fill="transparent"
          onMouseMove={onMove}
          onMouseLeave={() => setHover(null)}
        />
      </svg>
      {h ? (
        <div
          className="pointer-events-none absolute z-10 rounded-md border border-[var(--border)] bg-[var(--panel-2)] px-2.5 py-1.5 text-[12px] shadow-lg"
          style={{ left: Math.min(x(hover!) + 12, width - 200), top: 28 }}
        >
          <div className="text-[var(--fg-muted)]">
            {hover === 0 ? "Start" : `Bet ${hover}: ${h.label}`}
          </div>
          {SERIES.map((s) => (
            <div key={s.key} className="flex items-center gap-1.5">
              <span className="inline-block h-0.5 w-3 rounded" style={{ background: s.color }} />
              <span>{s.name}</span>
              <span className="num ml-auto pl-3">{signedMoney(h[s.key])}</span>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}
