import { AnimatePresence, motion } from 'motion/react';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { CircleAlert, CircleCheck, Info, X } from 'lucide-react';
import { useMotionPreference } from '../../motion/useMotionPreference';

import { ToastContext as Ctx, type Tone } from './toastContext';

interface ToastItem {
  id: number;
  text: string;
  tone: Tone;
}

const LIFE_MS = 4200;

function ToastView({ t, onDone }: { t: ToastItem; onDone: () => void }) {
  const m = useMotionPreference();
  const [paused, setPaused] = useState(false);
  const left = useRef(LIFE_MS);
  useEffect(() => {
    if (paused) return;
    const started = performance.now();
    const timer = setTimeout(onDone, left.current);
    return () => {
      clearTimeout(timer);
      left.current -= performance.now() - started;
    };
  }, [paused, onDone]);
  const tone =
    t.tone === 'error'
      ? 'border-[color-mix(in_oklab,var(--danger)_45%,transparent)]'
      : t.tone === 'success'
        ? 'border-[color-mix(in_oklab,var(--success)_45%,transparent)]'
        : 'border-line-strong';
  const Icon = t.tone === 'error' ? CircleAlert : t.tone === 'success' ? CircleCheck : Info;
  const iconTone = t.tone === 'error' ? 'text-danger' : t.tone === 'success' ? 'text-ok' : 'text-accent';
  return (
    <motion.div
      layout={!m.reduced}
      role={t.tone === 'error' ? 'alert' : 'status'}
      initial={{ opacity: 0, y: m.slide(16), scale: m.reduced ? 1 : 0.98 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, x: m.reduced ? 0 : 40, transition: { duration: 0.15 } }}
      transition={m.snappy}
      drag={m.reduced ? false : 'x'}
      dragConstraints={{ left: 0, right: 0 }}
      dragElastic={0.6}
      onDragEnd={(_, info) => {
        if (Math.abs(info.offset.x) > 80) onDone();
      }}
      onPointerEnter={() => setPaused(true)}
      onPointerLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
      className={`pointer-events-auto relative w-[min(92vw,380px)] overflow-hidden rounded-[var(--radius-md)] border bg-raised px-4 py-3 text-sm text-fg shadow-2 ${tone}`}
    >
      <div className="flex items-start gap-3">
        <Icon size={18} strokeWidth={1.5} className={`mt-px shrink-0 ${iconTone}`} aria-hidden="true" />
        <span className="flex-1">{t.text}</span>
        <button type="button" onClick={onDone} className="-mr-1 grid h-6 w-6 place-items-center rounded-[var(--radius-sm)] text-muted hover:bg-tint hover:text-fg" aria-label="Dismiss notification">
          <X size={14} strokeWidth={1.5} aria-hidden="true" />
        </button>
      </div>
      {!m.reduced && (
        <span
          className="absolute inset-x-0 bottom-0 h-0.5 origin-left bg-[image:var(--accent-gradient)] opacity-70"
          style={{ animation: `toast-life ${LIFE_MS}ms linear forwards`, animationPlayState: paused ? 'paused' : 'running' }}
          aria-hidden="true"
        />
      )}
    </motion.div>
  );
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const next = useRef(1);
  const push = useCallback((text: string, tone: Tone = 'info') => {
    setItems((xs) => [...xs.slice(-3), { id: next.current++, text, tone }]);
  }, []);
  return (
    <Ctx.Provider value={push}>
      {children}
      <div className="pointer-events-none fixed bottom-4 left-1/2 z-[60] flex -translate-x-1/2 flex-col items-center gap-2" aria-live="polite">
        <AnimatePresence initial={false}>
          {items.map((t) => (
            <ToastView key={t.id} t={t} onDone={() => setItems((xs) => xs.filter((x) => x.id !== t.id))} />
          ))}
        </AnimatePresence>
      </div>
    </Ctx.Provider>
  );
}
