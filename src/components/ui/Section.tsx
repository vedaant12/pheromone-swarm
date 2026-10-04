import { ChevronDown, RotateCcw } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useId, useState, type ReactNode } from 'react';
import { track } from '../../api/track';
import { useMotionPreference } from '../../motion/useMotionPreference';

function readOpen(key: string, fallback: boolean): boolean {
  try {
    const v = localStorage.getItem(`pheromone-swarm.section.${key}`);
    return v === null ? fallback : v === '1';
  } catch {
    return fallback;
  }
}

interface SectionProps {
  /** Stable key used to remember open/closed state. */
  id: string;
  title: string;
  hint?: ReactNode;
  defaultOpen?: boolean;
  onReset?: () => void;
  actions?: ReactNode;
  children: ReactNode;
}

/** A collapsible control group. Its open state is remembered per browser. */
export function Section({ id, title, hint, defaultOpen = true, onReset, actions, children }: SectionProps) {
  const [open, setOpen] = useState(() => readOpen(id, defaultOpen));
  const bodyId = useId();
  const m = useMotionPreference();
  const toggle = () => {
    const next = !open;
    setOpen(next);
    track.click(`${title} section`, { open: next });
    try {
      localStorage.setItem(`pheromone-swarm.section.${id}`, next ? '1' : '0');
    } catch {
      /* storage unavailable: state just isn't remembered */
    }
  };
  return (
    <section className="panel" aria-labelledby={`${bodyId}-h`}>
      <div className="flex items-center gap-1 pl-1 pr-2">
        <button
          type="button"
          onClick={toggle}
          aria-expanded={open}
          aria-controls={bodyId}
          className="flex min-h-12 flex-1 items-center gap-2.5 rounded-[var(--radius-md)] px-3 text-left"
        >
          <motion.span animate={{ rotate: open ? 0 : -90 }} transition={m.snappy} className="text-subtle" aria-hidden="true">
            <ChevronDown size={16} strokeWidth={1.5} />
          </motion.span>
          <h2 id={`${bodyId}-h`} className="font-display text-[15px] font-semibold tracking-[-0.01em]">
            {title}
          </h2>
        </button>
        {actions}
        {onReset && open && (
          <button
            type="button"
            onClick={() => {
              onReset();
              track.click(`Reset ${title}`);
            }}
            className="micro inline-flex h-8 items-center gap-1.5 rounded-[var(--radius-sm)] px-2 text-subtle hover:bg-tint hover:text-accent"
          >
            <RotateCcw size={12} strokeWidth={1.5} aria-hidden="true" /> Reset
          </button>
        )}
      </div>
      <AnimatePresence initial={false}>
        {open && (
          <motion.div
            id={bodyId}
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={m.gentle}
            className="overflow-hidden"
          >
            <div className="px-4 pb-4">
              {hint && <p className="-mt-1 mb-3 text-sm text-muted">{hint}</p>}
              {children}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </section>
  );
}
