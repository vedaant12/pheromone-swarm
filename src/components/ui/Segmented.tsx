import { motion } from 'motion/react';
import { useId, useRef, type KeyboardEvent } from 'react';
import { track } from '../../api/track';
import { useMotionPreference } from '../../motion/useMotionPreference';
import { InfoTip } from './InfoTip';

interface Option<T extends string | number> {
  value: T;
  label: string;
}

interface SegmentedProps<T extends string | number> {
  label: string;
  options: Option<T>[];
  value: T;
  onChange: (v: T) => void;
  hideLabel?: boolean;
  help?: string;
}

/** Radio group with roving focus (arrow keys) and a thumb that slides to the choice. */
export function Segmented<T extends string | number>({ label, options, value, onChange, hideLabel, help }: SegmentedProps<T>) {
  const id = useId();
  const m = useMotionPreference();
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const idx = Math.max(0, options.findIndex((o) => o.value === value));
  const pick = (i: number) => {
    const o = options[i];
    if (!o || o.value === value) return;
    track.set(label, options[idx]?.label ?? String(value), o.label);
    onChange(o.value);
  };
  function onKey(e: KeyboardEvent<HTMLDivElement>) {
    const d = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
    if (!d) return;
    e.preventDefault();
    const next = (idx + d + options.length) % options.length;
    pick(next);
    refs.current[next]?.focus();
  }
  return (
    <div>
      <span className={hideLabel ? 'sr-only' : 'mb-1.5 flex items-center gap-1.5 text-sm font-medium text-fg'}>
        <span id={`${id}-l`}>{label}</span>
        {help && !hideLabel && <InfoTip label={label} text={help} />}
      </span>
      <div
        role="radiogroup"
        aria-labelledby={`${id}-l`}
        onKeyDown={onKey}
        className="relative grid h-10 items-stretch rounded-[var(--radius-md)] border border-line bg-sunken p-1"
        style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}
      >
        {options.map((o, i) => {
          const active = i === idx;
          return (
            <button
              key={String(o.value)}
              ref={(el) => {
                refs.current[i] = el;
              }}
              type="button"
              role="radio"
              aria-checked={active}
              tabIndex={active ? 0 : -1}
              onClick={() => pick(i)}
              className={`relative z-0 rounded-[7px] px-1.5 text-sm transition-colors ${active ? 'font-medium text-fg' : 'text-muted hover:text-fg'}`}
            >
              {active && (
                <motion.span
                  layoutId={`${id}-thumb`}
                  className="absolute inset-0 -z-10 rounded-[7px] bg-raised shadow-1 ring-1 ring-[color-mix(in_oklab,var(--accent-primary)_45%,transparent)]"
                  transition={m.snappy}
                />
              )}
              <span className="num whitespace-nowrap text-[13px]">{o.label}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
