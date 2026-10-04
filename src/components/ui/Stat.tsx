import type { ReactNode } from 'react';
import { Tween } from './Tween';

type StatTone = 1 | 2 | 3 | 4 | 'neutral';

interface StatProps {
  label: ReactNode;
  value: number;
  format?: (v: number) => string;
  unit?: string;
  /** How the number is measured, shown under it. */
  how?: ReactNode;
  /** Stat colour (--stat-1 … --stat-4): the value, a 2 px top bar and a faint cell tint. */
  tone?: StatTone;
  testId?: string;
}

const VAR: Record<StatTone, string> = { 1: '--stat-1', 2: '--stat-2', 3: '--stat-3', 4: '--stat-4', neutral: '--text-muted' };

/** One cell of a stat strip. Values are mono with tabular digits so they never jitter. */
export function Stat({ label, value, format = (v) => v.toFixed(0), unit, how, tone = 'neutral', testId }: StatProps) {
  const c = `var(${VAR[tone]})`;
  return (
    <div
      className="relative min-w-0 overflow-hidden rounded-[var(--radius-md)] border border-line px-4 pb-3 pt-3.5"
      style={{ background: `color-mix(in oklab, ${c} 7%, var(--surface))` }}
      data-testid={testId}
    >
      <span className="absolute inset-x-0 top-0 h-0.5" style={{ background: c }} aria-hidden="true" />
      <dt className="micro truncate text-muted">{label}</dt>
      <dd className="m-0 mt-2">
        <span className="flex items-baseline gap-1.5">
          <Tween value={value} format={format} className="num text-[22px] font-semibold leading-none" style={{ color: tone === 'neutral' ? 'var(--text)' : c }} />
          {unit && <span className="num text-xs text-muted">{unit}</span>}
        </span>
        {how && <span className="mt-1.5 block text-xs leading-snug text-muted">{how}</span>}
      </dd>
    </div>
  );
}

/** A row of stat cells: two columns on phones, up to six on wide screens. */
export function StatStrip({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <dl className={`m-0 grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6 ${className}`}>{children}</dl>;
}
