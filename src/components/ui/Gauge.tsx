import { motion } from 'motion/react';
import { useMotionPreference } from '../../motion/useMotionPreference';

interface GaugeProps {
  /** Percent of capacity used; may exceed 100. */
  pct: number | null;
  label: string;
}

/**
 * Horizontal radio-use gauge. Sweeps to the new value, turns amber past 70%
 * and red past 100% (over budget = messages get lost). The value is also
 * printed as text, so colour is never the only signal.
 */
export function Gauge({ pct, label }: GaugeProps) {
  const m = useMotionPreference();
  const shown = pct === null ? 0 : Math.min(pct, 100);
  const tone = pct === null ? 'bg-line-strong' : pct > 100 ? 'bg-danger' : pct > 70 ? 'bg-warn' : 'bg-ok';
  const text = pct === null ? 'text-muted' : pct > 100 ? 'text-danger' : pct > 70 ? 'text-warn' : 'text-ok';
  const state = pct === null ? 'no radio limit' : pct > 100 ? 'over budget' : pct > 70 ? 'near the limit' : 'within budget';
  return (
    <div>
      <div
        className="relative h-2.5 overflow-hidden rounded-full bg-sunken ring-1 ring-line ring-inset"
        {...(pct === null
          ? { role: 'img', 'aria-label': `${label}: no radio limit` }
          : { role: 'meter', 'aria-label': label, 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-valuenow': Math.round(Math.min(pct, 100)), 'aria-valuetext': `${pct.toFixed(1)} percent, ${state}` })}
      >
        <motion.div
          className={`absolute inset-y-0 left-0 w-full origin-left rounded-full ${tone}`}
          initial={false}
          animate={{ scaleX: shown / 100 }}
          transition={m.gentle}
        />
        <span className="absolute inset-y-0 left-[70%] w-px bg-input" aria-hidden="true" />
      </div>
      <p className={`micro mt-1.5 ${text}`}>{state}</p>
    </div>
  );
}
