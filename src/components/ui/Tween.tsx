import { animate, useMotionValue, useMotionValueEvent } from 'motion/react';
import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { prefersReducedMotion } from '../../motion/useMotionPreference';

interface TweenProps {
  value: number;
  format: (v: number) => string;
  /** Relative change that triggers the accent flash (default 10%). */
  flashAt?: number;
  className?: string;
  style?: CSSProperties;
}

/**
 * A number that eases to its new value (tabular mono, so no jitter) and
 * flashes briefly when it changes by more than `flashAt`.
 */
export function Tween({ value, format, flashAt = 0.1, className = '', style }: TweenProps) {
  const mv = useMotionValue(value);
  const [shown, setShown] = useState(() => format(value));
  const [flash, setFlash] = useState(0);
  const prev = useRef(value);
  useMotionValueEvent(mv, 'change', (v) => setShown(format(v)));
  useEffect(() => {
    const before = prev.current;
    prev.current = value;
    if (prefersReducedMotion()) {
      mv.set(value);
      return;
    }
    const controls = animate(mv, value, { duration: 0.35, ease: [0.16, 1, 0.3, 1] });
    if (Math.abs(value - before) > Math.max(1e-9, Math.abs(before) * flashAt)) setFlash((f) => f + 1);
    return () => controls.stop();
  }, [value, mv, flashAt]);
  return (
    <span className={`num relative ${className}`} style={style}>
      <span key={flash} className={flash ? 'animate-[flash_600ms_var(--ease-out)]' : ''}>
        {shown}
      </span>
    </span>
  );
}
