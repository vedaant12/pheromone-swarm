import { useEffect, useId, useRef, useState, type CSSProperties } from 'react';
import { track } from '../../api/track';
import { InfoTip } from './InfoTip';

interface SliderProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  onChange: (v: number) => void;
  format?: (v: number) => string;
  unit?: string;
  /** Plain-words explanation shown in the info tooltip. */
  help?: string;
  /** Values the thumb snaps to when dragged near them (e.g. 8-bit). */
  snaps?: number[];
  marks?: number[];
  disabled?: boolean;
}

/**
 * Instrument slider: native range input (keyboard, screen reader), a live
 * value bubble while dragging, mouse-wheel fine control, magnetic snapping,
 * and one narration line per drag (start -> end), not one per frame.
 */
export function Slider({ label, value, min, max, step = 1, onChange, format, unit, help, snaps = [], marks, disabled }: SliderProps) {
  const id = useId();
  const [dragging, setDragging] = useState(false);
  const start = useRef<number | null>(null);
  const latest = useRef(value);
  const inputRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    latest.current = value;
  }, [value]);

  const show = (v: number) => (format ? format(v) : String(v));
  const fill = ((value - min) / (max - min || 1)) * 100;
  const snapRange = (max - min) * 0.025;

  const commit = () => {
    if (start.current !== null && start.current !== latest.current) {
      track.set(label, `${show(start.current)}${unit ? ` ${unit}` : ''}`, `${show(latest.current)}${unit ? ` ${unit}` : ''}`);
    }
    start.current = null;
    setDragging(false);
  };
  const change = (raw: number) => {
    if (start.current === null) start.current = latest.current;
    let v = raw;
    for (const s of snaps) if (Math.abs(v - s) <= snapRange) v = s;
    v = Math.min(max, Math.max(min, v));
    latest.current = v;
    onChange(v);
  };

  // Wheel: one step per notch, committed after the wheel goes quiet.
  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    let t: ReturnType<typeof setTimeout> | null = null;
    const onWheel = (e: WheelEvent) => {
      if (disabled || document.activeElement !== el) return;
      e.preventDefault();
      change(latest.current + (e.deltaY < 0 ? step : -step));
      if (t) clearTimeout(t);
      t = setTimeout(commit, 400);
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  });

  const ticks = marks ?? [min, max];
  return (
    <div className={disabled ? 'opacity-50' : ''}>
      <div className="flex items-baseline justify-between gap-2">
        <span className="flex items-center gap-1.5">
          <label htmlFor={id} className="text-sm font-medium">
            {label}
          </label>
          {help && <InfoTip label={label} text={help} />}
        </span>
        <output htmlFor={id} className="num rounded-[var(--radius-sm)] bg-sunken px-1.5 py-0.5 text-[13px] font-medium text-fg">
          {show(value)}
          {unit && <span className="ml-1 text-[11px] font-normal text-muted">{unit}</span>}
        </output>
      </div>
      <div className="relative">
        {dragging && (
          <span
            className="num pointer-events-none absolute -top-7 z-10 -translate-x-1/2 rounded-[var(--radius-sm)] bg-[image:var(--button-primary)] px-1.5 py-0.5 text-xs font-medium text-on-accent shadow-2"
            style={{ left: `calc(${fill}% + ${8 - fill * 0.16}px)` }}
            aria-hidden="true"
          >
            {show(value)}
          </span>
        )}
        <input
          ref={inputRef}
          id={id}
          type="range"
          className="range mt-0.5"
          min={min}
          max={max}
          step={step}
          value={value}
          disabled={disabled}
          aria-valuetext={`${show(value)}${unit ? ` ${unit}` : ''}`}
          style={{ '--fill': `${fill}%` } as CSSProperties}
          onPointerDown={() => {
            start.current = latest.current;
            setDragging(true);
          }}
          onPointerUp={commit}
          onPointerCancel={commit}
          onKeyUp={commit}
          onBlur={() => start.current !== null && commit()}
          onChange={(e) => change(Number(e.currentTarget.value))}
        />
      </div>
      <div className="relative h-4" aria-hidden="true">
        {ticks.map((t, i) => {
          const left = ((t - min) / (max - min || 1)) * 100;
          // End labels hang inward from the track ends so they never overflow the panel.
          const edge = i === 0 && left <= 0 ? 'start' : i === ticks.length - 1 && left >= 100 ? 'end' : 'mid';
          const place =
            edge === 'start'
              ? 'translate-x-0 before:ml-[7px] before:mr-0'
              : edge === 'end'
                ? '-translate-x-full text-right before:ml-auto before:mr-[7px]'
                : '-translate-x-1/2 before:mx-auto';
          return (
            <span
              key={t}
              className={`num absolute top-0 whitespace-nowrap text-[11px] text-muted before:mb-0.5 before:block before:h-1 before:w-px before:bg-line-strong ${place}`}
              style={{ left: edge === 'start' ? '0' : edge === 'end' ? '100%' : `calc(${left}% + ${8 - left * 0.16}px)` }}
            >
              {show(t)}
            </span>
          );
        })}
      </div>
    </div>
  );
}
