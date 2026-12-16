"use client";

import { useEffect, useRef, useState } from "react";
import { pct } from "@/lib/format";
import type { Bucket } from "@/lib/track";

const HEIGHT = 270;
const PAD = { top: 18, right: 24, bottom: 42, left: 52 };

const range = (lo: number, hi: number, step: number) => {
  const out: number[] = [];
  for (let v = lo; v <= hi + 1e-9; v += step) out.push(Math.round(v * 1000) / 1000);
  return out;
};

/**
 * Calibration: for each band of the desk's chances, how often the favoured side
 * actually hit. Dots on the dashed diagonal mean the chances come true; dots
 * above the break-even line hit often enough to profit.
 */
export function CalibrationChart({ buckets, threshold }: { buckets: Bucket[]; threshold: number }) {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(720);
  const [active, setActive] = useState<number | null>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => setWidth(Math.max(300, entries[0]!.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const maxPred = Math.max(...buckets.map((b) => b.predicted), 0.6);
  const xMax = Math.min(1, Math.max(0.7, Math.ceil((maxPred + 0.015) * 20) / 20));
  const yMin = Math.max(0, Math.min(0.4, Math.floor(Math.min(...buckets.map((b) => b.low), 1) * 10) / 10));
  const yMax = Math.min(1, Math.max(0.8, Math.ceil(Math.max(...buckets.map((b) => b.high), 0) * 10) / 10));
  // On a phone the lines' names would sit on the dots, so they go under the chart.
  const narrow = width < 520;
  const plotW = width - PAD.left - PAD.right;
  const plotH = HEIGHT - PAD.top - PAD.bottom;
  const x = (v: number) => PAD.left + ((v - 0.5) / (xMax - 0.5)) * plotW;
  const y = (v: number) => PAD.top + (1 - (v - yMin) / (yMax - yMin)) * plotH;
  const xTicks = range(0.5, xMax, 0.05);
  const yTicks = range(yMin, yMax, 0.1);

  // The diagonal, clipped to the plot.
  const d0 = Math.max(0.5, yMin);
  const d1 = Math.min(xMax, yMax);
  const a = active != null ? buckets[active] : null;
  // Each line's name goes as far right as it fits without a dot or its range running through it.
  const dots = buckets.map((b) => x(b.predicted));
  const labelEnd = (last: number, w: number) =>
    [last, ...dots.map((px) => px - 10).sort((p, q) => q - p)].find(
      (end) => end <= last && end - w > PAD.left && !dots.some((px) => px > end - w - 6 && px < end + 6),
    ) ?? last;
  const diagonalEnd = labelEnd(x(d1) - 4, 118);
  const barEnd = labelEnd(width - PAD.right, 156);

  return (
    <div ref={ref} className="relative">
      <svg width={width} height={HEIGHT} className="block max-w-full" role="img" aria-label="How often the favoured side hit, by the chance the desk gave it">
        {yTicks.map((t) => (
          <g key={`y${t}`}>
            <line x1={PAD.left} x2={width - PAD.right} y1={y(t)} y2={y(t)} stroke="var(--grid)" strokeWidth={1} />
            <text x={PAD.left - 8} y={y(t) + 4} textAnchor="end" fontSize={12} fill="var(--fg-muted)" className="num">
              {Math.round(t * 100)}%
            </text>
          </g>
        ))}
        {xTicks.map((t) => (
          <text key={`x${t}`} x={x(t)} y={HEIGHT - PAD.bottom + 16} textAnchor="middle" fontSize={12} fill="var(--fg-muted)" className="num">
            {Math.round(t * 100)}%
          </text>
        ))}
        <line x1={PAD.left} x2={width - PAD.right} y1={HEIGHT - PAD.bottom} y2={HEIGHT - PAD.bottom} stroke="var(--axis)" strokeWidth={1} />
        <text x={PAD.left + plotW / 2} y={HEIGHT - 6} textAnchor="middle" fontSize={12} fill="var(--fg-muted)">
          The desk&apos;s counted chance for the side it favoured
        </text>
        <text transform={`translate(13 ${PAD.top + plotH / 2}) rotate(-90)`} textAnchor="middle" fontSize={12} fill="var(--fg-muted)">
          How often it hit
        </text>

        {/* Reference lines: under the data, named at their ends. */}
        <line x1={x(d0)} y1={y(d0)} x2={x(d1)} y2={y(d1)} stroke="var(--fg-muted)" strokeWidth={1.5} strokeDasharray="6 4" />
        {narrow ? null : (
          <text x={diagonalEnd} y={y(0.5 + ((diagonalEnd - PAD.left) / plotW) * (xMax - 0.5)) - 6} textAnchor="end" fontSize={12} fill="var(--fg-muted)">
            Hits as often as said
          </text>
        )}
        {threshold > yMin && threshold < yMax ? (
          <g>
            <line x1={PAD.left} x2={width - PAD.right} y1={y(threshold)} y2={y(threshold)} stroke="var(--fg-muted)" strokeWidth={1.5} strokeDasharray="6 4" />
            {narrow ? null : (
              <text x={barEnd} y={y(threshold) + 14} textAnchor="end" fontSize={12} fill="var(--fg-muted)">
                2-pick break-even <tspan className="num">{pct(threshold)}</tspan>
              </text>
            )}
          </g>
        ) : null}

        {buckets.map((b, i) => (
          <g key={b.lo} opacity={active == null || active === i ? 1 : 0.55}>
            <line x1={x(b.predicted)} x2={x(b.predicted)} y1={y(b.low)} y2={y(b.high)} stroke="var(--accent)" strokeWidth={2} strokeLinecap="round" opacity={0.5} />
            <line x1={x(b.predicted) - 4} x2={x(b.predicted) + 4} y1={y(b.low)} y2={y(b.low)} stroke="var(--accent)" strokeWidth={2} strokeLinecap="round" opacity={0.5} />
            <line x1={x(b.predicted) - 4} x2={x(b.predicted) + 4} y1={y(b.high)} y2={y(b.high)} stroke="var(--accent)" strokeWidth={2} strokeLinecap="round" opacity={0.5} />
            <circle cx={x(b.predicted)} cy={y(b.actual)} r={active === i ? 6 : 5} fill="var(--accent)" stroke="var(--panel)" strokeWidth={2} />
          </g>
        ))}
        {/* Hit areas bigger than the marks, reachable by keyboard too. */}
        {buckets.map((b, i) => (
          <rect
            key={`hit${b.lo}`}
            x={x(b.predicted) - 14}
            y={Math.min(y(b.high), y(b.actual)) - 14}
            width={28}
            height={Math.abs(y(b.low) - y(b.high)) + 28}
            fill="transparent"
            tabIndex={0}
            aria-label={`Counted ${pct(b.lo, 1)} to ${pct(b.hi, 1)}: hit ${pct(b.actual)} of ${b.n} lines, the desk said ${pct(b.predicted)}`}
            onPointerEnter={() => setActive(i)}
            onPointerLeave={() => setActive(null)}
            onFocus={() => setActive(i)}
            onBlur={() => setActive(null)}
            style={{ outline: "none" }}
          />
        ))}
      </svg>
      {narrow ? (
        <p className="px-2 pt-1 text-[13px] leading-snug text-[var(--fg-muted)]">
          Dashed lines: on the slope, picks hit as often as the desk said. The flat one is the 2-pick break-even, <span className="num">{pct(threshold)}</span>.
        </p>
      ) : null}
      {a ? (
        <div
          className="pointer-events-none absolute z-10 rounded-md border border-[var(--border)] bg-[var(--panel-2)] px-2.5 py-1.5 text-[12px] shadow-lg"
          style={{ left: Math.min(Math.max(8, x(a.predicted) + 14), width - 210), top: Math.max(4, y(a.actual) - 70) }}
        >
          <div className="text-[var(--fg-muted)]">
            Counted {pct(a.lo, 1)}–{a.hi >= 1 ? "100%" : pct(a.hi, 1)}
          </div>
          <div>
            <span className="num text-[14px] font-semibold text-[var(--fg)]">{pct(a.actual)}</span> <span className="text-[var(--fg-muted)]">hit</span>
          </div>
          <div className="text-[var(--fg-muted)]">
            Desk said <span className="num text-[var(--fg)]">{pct(a.predicted)}</span> · <span className="num">{a.n}</span> lines
          </div>
          <div className="text-[var(--fg-dim)]">
            95% range <span className="num">{pct(a.low, 0)}–{pct(a.high, 0)}</span>
          </div>
        </div>
      ) : null}
    </div>
  );
}
