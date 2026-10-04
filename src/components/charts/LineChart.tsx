import { motion } from 'motion/react';
import { memo, useId, useMemo, useState, type PointerEvent } from 'react';
import { useWidth } from '../../hooks/useWidth';
import { useMotionPreference } from '../../motion/useMotionPreference';

interface Series {
  name: string;
  /** CSS colour, always a token such as `var(--chart-1)`. */
  color: string;
  values: ArrayLike<number>;
  dashed?: boolean;
}

interface RefLine {
  label: string;
  value: number;
  color: string;
}

interface LineChartProps {
  series: Series[];
  /** Horizontal reference lines (e.g. a radio budget). */
  refs?: RefLine[];
  /** x value of each sample; defaults to 1, 2, 3, ... */
  xs?: ArrayLike<number>;
  height?: number;
  format?: (v: number) => string;
  xLabel?: string;
  label: string;
}

const PAD = { l: 52, r: 10, t: 10, b: 10 };

function downsample(v: ArrayLike<number>, maxPts: number): { i: number; v: number }[] {
  const n = v.length;
  if (n <= maxPts) return Array.from({ length: n }, (_, i) => ({ i, v: v[i]! }));
  const out: { i: number; v: number }[] = [];
  const bucket = n / maxPts;
  for (let b = 0; b < maxPts; b++) {
    // Keep each bucket's min and max so spikes survive downsampling.
    const s = Math.floor(b * bucket);
    const e = Math.min(n, Math.floor((b + 1) * bucket));
    let lo = s;
    let hi = s;
    for (let i = s; i < e; i++) {
      if (v[i]! < v[lo]!) lo = i;
      if (v[i]! > v[hi]!) hi = i;
    }
    if (lo < hi) out.push({ i: lo, v: v[lo]! }, { i: hi, v: v[hi]! });
    else out.push({ i: hi, v: v[hi]! }, { i: lo, v: v[lo]! });
  }
  return out;
}

function niceTop(v: number): number {
  if (v <= 0) return 1;
  const p = 10 ** Math.floor(Math.log10(v));
  const m = v / p;
  return (m <= 1 ? 1 : m <= 2 ? 2 : m <= 5 ? 5 : 10) * p;
}

/**
 * Line chart: one y-axis, legend with the current value printed (colour is
 * never the only cue: reference lines are dashed and labelled), a crosshair
 * with a value readout on hover, and a draw-on entrance.
 */
export const LineChart = memo(function LineChart({ series, refs = [], xs, height = 150, format = (v) => v.toFixed(0), xLabel = 'tick', label }: LineChartProps) {
  const id = useId();
  const m = useMotionPreference();
  const [wrapRef, W] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const n = Math.max(0, ...series.map((s) => s.values.length));
  const H = height;
  const empty = n === 0;

  const { top, paths, iy } = useMemo(() => {
    let hi = 0;
    for (const s of series) for (let i = 0; i < s.values.length; i++) hi = Math.max(hi, s.values[i]!);
    for (const r of refs) hi = Math.max(hi, r.value);
    const t = niceTop(hi * 1.05);
    const ix = (i: number) => PAD.l + (n <= 1 ? 0 : (i / (n - 1)) * (W - PAD.l - PAD.r));
    const y = (v: number) => PAD.t + (1 - v / t) * (H - PAD.t - PAD.b);
    const ps = series.map((s) =>
      downsample(s.values, Math.max(60, Math.floor((W - PAD.l - PAD.r) / 2)))
        .map((p, k) => `${k ? 'L' : 'M'}${ix(p.i).toFixed(1)} ${y(p.v).toFixed(1)}`)
        .join(''),
    );
    return { top: t, paths: ps, iy: y };
  }, [series, refs, n, H, W]);

  const at = hover ?? n - 1;
  const xAt = (i: number) => PAD.l + (n <= 1 ? 0 : (i / (n - 1)) * (W - PAD.l - PAD.r));
  const xValue = (i: number) => (xs ? (xs[i] ?? i + 1) : i + 1);

  function onMove(e: PointerEvent<SVGSVGElement>) {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / rect.width) * W;
    const t = (x - PAD.l) / (W - PAD.l - PAD.r);
    if (t < 0 || t > 1 || n < 2) return setHover(null);
    setHover(Math.round(t * (n - 1)));
  }

  return (
    <figure className="m-0">
      <figcaption className="sr-only" id={id}>
        {label}
      </figcaption>
      <div className="mb-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
        {series.map((s) => (
          <span key={s.name} className="inline-flex items-center gap-1.5">
            <svg width="18" height="6" aria-hidden="true">
              <line x1="0" y1="3" x2="18" y2="3" stroke={s.color} strokeWidth="2" strokeDasharray={s.dashed ? '4 2' : undefined} />
            </svg>
            <span className="text-muted">{s.name}</span>
            <span className="num font-medium">{empty ? '-' : format(s.values[Math.min(at, s.values.length - 1)] ?? 0)}</span>
          </span>
        ))}
        {refs.map((r) => (
          <span key={r.label} className="inline-flex items-center gap-1.5">
            <svg width="18" height="6" aria-hidden="true">
              <line x1="0" y1="3" x2="18" y2="3" stroke={r.color} strokeWidth="2" strokeDasharray="1 3" strokeLinecap="round" />
            </svg>
            <span className="text-muted">{r.label}</span>
            <span className="num font-medium">{format(r.value)}</span>
          </span>
        ))}
        {!empty && (
          <span className="num ml-auto text-xs text-muted">
            {xLabel} {Math.round(xValue(at)).toLocaleString()}
          </span>
        )}
      </div>
      <div ref={wrapRef} className="min-w-0">
        <svg
          viewBox={`0 0 ${W} ${H}`}
          className="block h-auto w-full touch-none select-none overflow-visible"
          role="img"
          aria-labelledby={id}
          onPointerMove={onMove}
          onPointerLeave={() => setHover(null)}
        >
          {[0, 0.5, 1].map((f) => {
            const y = PAD.t + f * (H - PAD.t - PAD.b);
            return (
              <g key={f}>
                <line x1={PAD.l} x2={W - PAD.r} y1={y} y2={y} stroke="var(--grid-line)" strokeWidth="1" />
                {!empty && (
                  <text x={PAD.l - 8} y={y + 4} textAnchor="end" className="num" fontSize="11" fill="var(--text-muted)">
                    {format(top * (1 - f))}
                  </text>
                )}
              </g>
            );
          })}
          {refs.map((r) => (
            <line key={r.label} x1={PAD.l} x2={W - PAD.r} y1={iy(r.value)} y2={iy(r.value)} stroke={r.color} strokeWidth="1.75" strokeDasharray="1 4" strokeLinecap="round" />
          ))}
          {paths.map((d, k) => (
            <motion.path
              key={series[k]!.name}
              d={d}
              fill="none"
              stroke={series[k]!.color}
              strokeWidth="2"
              strokeLinejoin="round"
              strokeDasharray={series[k]!.dashed ? '6 3' : undefined}
              initial={m.reduced ? false : { pathLength: 0 }}
              animate={{ pathLength: 1 }}
              transition={{ duration: 0.6, ease: [0.16, 1, 0.3, 1] }}
            />
          ))}
          {hover !== null && (
            <g>
              <line x1={xAt(hover)} x2={xAt(hover)} y1={PAD.t} y2={H - PAD.b} stroke="var(--text-muted)" strokeWidth="1" strokeDasharray="2 3" />
              {series.map((s) => {
                const v = s.values[Math.min(hover, s.values.length - 1)];
                return v === undefined ? null : <circle key={s.name} cx={xAt(hover)} cy={iy(v)} r="4" fill={s.color} stroke="var(--surface)" strokeWidth="2" />;
              })}
            </g>
          )}
          {empty && (
            <text x={W / 2} y={H / 2 + 4} textAnchor="middle" fontSize="13" fill="var(--text-muted)">
              Press Run to start measuring
            </text>
          )}
        </svg>
      </div>
    </figure>
  );
});
