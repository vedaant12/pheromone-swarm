import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { track } from '../../api/track';
import { useMotionPreference } from '../../motion/useMotionPreference';
import { Button } from './Button';

export interface TourStep {
  /** Matches an element with data-tour="<target>". */
  target: string;
  title: string;
  body: string;
}

interface TourProps {
  steps: TourStep[];
  open: boolean;
  onClose: (completed: boolean) => void;
}

/**
 * A short guided tour that points at real controls. Keyboard: arrow keys or
 * the buttons move between steps; Esc closes. It can be replayed at any time.
 */
export function Tour({ steps, open, onClose }: TourProps) {
  const [i, setI] = useState(0);
  const [measured, setMeasured] = useState<{ key: string; r: DOMRect } | null>(null);
  const m = useMotionPreference();
  const boxRef = useRef<HTMLDivElement>(null);
  const step = steps[i];
  const rect = measured && step && measured.key === `${step.target}` ? measured.r : null;

  const close = (completed: boolean) => {
    track.click(completed ? 'Tour finished' : 'Tour closed', { step: i + 1 });
    setI(0);
    onClose(completed);
  };
  const next = () => (i + 1 >= steps.length ? close(true) : setI(i + 1));
  const keys = useRef({ close, next });
  useEffect(() => {
    keys.current = { close, next };
  });

  useLayoutEffect(() => {
    if (!open || !step) return;
    const el = document.querySelector<HTMLElement>(`[data-tour="${step.target}"]`);
    if (!el) return;
    el.scrollIntoView({ block: 'center', behavior: m.reduced ? 'auto' : 'smooth' });
    const update = () => setMeasured({ key: step.target, r: el.getBoundingClientRect() });
    const raf = requestAnimationFrame(update);
    const t = setTimeout(update, 350);
    window.addEventListener('resize', update);
    window.addEventListener('scroll', update, true);
    return () => {
      cancelAnimationFrame(raf);
      clearTimeout(t);
      window.removeEventListener('resize', update);
      window.removeEventListener('scroll', update, true);
    };
  }, [open, step, m.reduced]);

  useEffect(() => {
    if (!open) return;
    boxRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') keys.current.close(false);
      else if (e.key === 'ArrowRight') keys.current.next();
      else if (e.key === 'ArrowLeft') setI((x) => Math.max(0, x - 1));
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, i]);

  const vw = typeof window === 'undefined' ? 1200 : window.innerWidth;
  const vh = typeof window === 'undefined' ? 800 : window.innerHeight;
  const below = rect ? rect.bottom + 230 < vh : true;
  const top = rect ? (below ? rect.bottom + 12 : Math.max(12, rect.top - 12 - 200)) : vh / 2 - 100;
  const left = rect ? Math.min(Math.max(12, rect.left), vw - 372) : vw / 2 - 180;

  return (
    <AnimatePresence>
      {open && step && (
        <div className="fixed inset-0 z-[65]" aria-live="polite">
          {rect && (
            <div
              className="pointer-events-none fixed rounded-[var(--radius-lg)] ring-2 ring-focus"
              style={{ boxShadow: '0 0 0 9999px var(--scrim)', left: rect.left - 6, top: rect.top - 6, width: rect.width + 12, height: rect.height + 12 }}
            />
          )}
          <motion.div
            ref={boxRef}
            tabIndex={-1}
            role="dialog"
            aria-modal="false"
            aria-label={`Tour step ${i + 1} of ${steps.length}: ${step.title}`}
            key={i}
            initial={{ opacity: 0, y: m.slide(6) }}
            animate={{ opacity: 1, y: 0 }}
            transition={m.snappy}
            className="fixed w-[360px] max-w-[calc(100vw-24px)] rounded-[var(--radius-xl)] border border-line bg-raised p-5 shadow-3 outline-none"
            style={{ top, left }}
          >
            <p className="micro text-accent">
              {i + 1} of {steps.length}
            </p>
            <h2 className="mt-1.5 text-h3 font-semibold">{step.title}</h2>
            <p className="mt-1.5 text-sm text-muted">{step.body}</p>
            <div className="mt-4 flex items-center justify-between gap-2">
              <Button variant="ghost" size="sm" onClick={() => close(false)}>
                Skip tour
              </Button>
              <div className="flex gap-2">
                {i > 0 && (
                  <Button size="sm" onClick={() => setI(i - 1)}>
                    Back
                  </Button>
                )}
                <Button size="sm" variant="primary" onClick={next}>
                  {i + 1 >= steps.length ? 'Done' : 'Next'}
                </Button>
              </div>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
