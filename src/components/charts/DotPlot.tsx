import { memo, useState } from 'react';
import { useWidth } from '../../hooks/useWidth';

export interface DotGroup {
  /** Category label on the x axis. */
  x: string;
  /** One or more series per category, each with one dot per run. */
  series: { name: string; color: string; values: number[] }[];
}

interface DotPlotProps {
  groups: DotGroup[];
  label: string;
  xLabel: string;
  format?: (v: number) => string;
  height?: number;
  refs?: { label: string; value: number; color: string }[];
  /** Fixed top of the y axis (for bounded measures such as a percentage of 100). */
  max?: number;
}

const PAD = { l: 56, r: 12, t: 12, b: 34 };

function niceTop(v: number): number {
  if (v <= 0) return 1;
  const p = 10 ** Math.floor(Math.log10(v));
  const m = v / p;
  // Steps whose halves are round too, since gridlines sit at 0, half and top.
  const step = [1, 1.2, 1.6, 2, 3, 4, 5, 6, 8, 10].find((k) => m <= k) ?? 10;
  return step * p;
}

/**
 * One dot per run, a bar at each series mean, categories on x. Shows the
 * spread across seeds instead of hiding it behind an average. Every dot has a
 * hover/focus readout.
 */
export const DotPlot = memo(function DotPlot({ groups, label, xLabel, format = (v) => v.toFixed(0), height = 210, refs = [], max }: DotPlotProps) {
  const [wrapRef, W] = useWidth<HTMLDivElement>(420);
  const [tip, setTip] = useState<{ x: number; y: number; text: string } | null>(null);
  const H = height;
  const all = [...groups.flatMap((g) => g.series.flatMap((s) => s.values)), ...refs.map((r) => r.value)];
  const top = max ?? niceTop(Math.max(0, ...all) * 1.05);
  const iy = (v: number) => PAD.t + (1 - v / top) * (H - PAD.t - PAD.b);
  const band = (W - PAD.l - PAD.r) / Math.max(1, groups.length);
  const nSeries = Math.max(1, ...groups.map((g) => g.series.length));
  return (
    <div ref={wrapRef} className="relative min-w-0">
      <svg viewBox={`0 0 ${W} ${H}`} className="block h-auto w-full" role="img" aria-label={label}>
        {[0, 0.5, 1].map((f) => {
          const v = top * (1 - f);
          return (
            <g key={f}>
              <line x1={PAD.l} x2={W - PAD.r} y1={iy(v)} y2={iy(v)} stroke="var(--grid-line)" />
              <text x={PAD.l - 8} y={iy(v) + 4} textAnchor="end" fontSize="11" className="num" fill="var(--text-muted)">
                {format(v)}
              </text>
            </g>
          );
        })}
        {refs.map((r) => (
          <g key={r.label}>
            <line x1={PAD.l} x2={W - PAD.r} y1={iy(r.value)} y2={iy(r.value)} stroke={r.color} strokeWidth="1.75" strokeDasharray="1 4" strokeLinecap="round" />
            <text x={W - PAD.r} y={iy(r.value) - 5} textAnchor="end" fontSize="11" fill="var(--text-muted)">
              {r.label}
            </text>
          </g>
        ))}
        {groups.map((g, gi) => {
          const cx = PAD.l + band * (gi + 0.5);
          return (
            <g key={g.x}>
              {g.series.map((s, si) => {
                const sub = band / (nSeries + 1);
                const sx = cx + (si - (g.series.length - 1) / 2) * Math.min(sub, 34);
                const mean = s.values.length ? s.values.reduce((a, b) => a + b, 0) / s.values.length : 0;
                return (
                  <g key={s.name}>
                    {s.values.map((v, k) => {
                      const x = sx + (s.values.length > 1 ? (k / (s.values.length - 1) - 0.5) * Math.min(14, sub * 0.5) : 0);
                      const text = `${g.x} ${xLabel}, ${s.name}, run ${k + 1}: ${format(v)}`;
                      return (
                        <g key={k}>
                          <circle cx={x} cy={iy(v)} r="4.5" fill="var(--surface)" stroke={s.color} strokeWidth="2" />
                          <circle
                            cx={x}
                            cy={iy(v)}
                            r="11"
                            fill="transparent"
                            tabIndex={0}
                            role="img"
                            aria-label={text}
                            onPointerEnter={() => setTip({ x, y: iy(v), text })}
                            onPointerLeave={() => setTip(null)}
                            onFocus={() => setTip({ x, y: iy(v), text })}
                            onBlur={() => setTip(null)}
                          />
                        </g>
                      );
                    })}
                    {s.values.length > 0 && <line x1={sx - 9} x2={sx + 9} y1={iy(mean)} y2={iy(mean)} stroke={s.color} strokeWidth="3" strokeLinecap="round" />}
                  </g>
                );
              })}
              <text x={cx} y={H - PAD.b + 18} textAnchor="middle" fontSize="12" className="num" fill="var(--text)">
                {g.x}
              </text>
            </g>
          );
        })}
        <text x={(PAD.l + W - PAD.r) / 2} y={H - 2} textAnchor="middle" fontSize="11" fill="var(--text-muted)">
          {xLabel}
        </text>
      </svg>
      {tip && (
        <div
          className="num pointer-events-none absolute z-10 -translate-x-1/2 -translate-y-full rounded-[var(--radius-md)] border border-line bg-raised px-2.5 py-1.5 text-xs text-fg shadow-2"
          style={{ left: `${(tip.x / W) * 100}%`, top: `calc(${(tip.y / H) * 100}% - 10px)` }}
          role="status"
        >
          {tip.text}
        </div>
      )}
    </div>
  );
});
