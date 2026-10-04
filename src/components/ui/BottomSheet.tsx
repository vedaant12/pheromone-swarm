import { motion, useMotionValue } from 'motion/react';
import { useEffect, useState, type ReactNode } from 'react';
import { track } from '../../api/track';
import { useMotionPreference } from '../../motion/useMotionPreference';

type Snap = 'peek' | 'half' | 'full';
const ORDER: Snap[] = ['peek', 'half', 'full'];

/**
 * Bottom sheet for tablet layouts: drag the handle (or press its buttons) to
 * move between peek, half and full; swipe down to collapse. Every snap point
 * has a button equivalent, so dragging is never required.
 */
export function BottomSheet({ title, children }: { title: string; children: ReactNode }) {
  const [snap, setSnap] = useState<Snap>('peek');
  const [vh, setVh] = useState(() => window.innerHeight);
  const m = useMotionPreference();
  useEffect(() => {
    const on = () => setVh(window.innerHeight);
    window.addEventListener('resize', on);
    return () => window.removeEventListener('resize', on);
  }, []);
  const heights: Record<Snap, number> = { peek: 64, half: Math.round(vh * 0.5), full: Math.round(vh * 0.88) };
  const y = useMotionValue(0);
  const go = (s: Snap) => {
    if (s !== snap) track.gesture('sheet', `moved the controls sheet to ${s}`);
    setSnap(s);
  };
  return (
    <motion.section
      aria-label={title}
      className="fixed inset-x-0 bottom-0 z-40 flex flex-col rounded-t-[var(--radius-xl)] border-t border-line bg-surface shadow-3"
      animate={{ height: heights[snap] }}
      transition={m.gentle}
      style={{ y }}
    >
      <motion.div
        className="flex shrink-0 cursor-grab touch-none items-center justify-between gap-2 px-4 py-2 active:cursor-grabbing"
        drag={m.reduced ? false : 'y'}
        dragConstraints={{ top: 0, bottom: 0 }}
        dragElastic={0.25}
        onDragEnd={(_, info) => {
          const i = ORDER.indexOf(snap);
          if (info.offset.y > 60 || info.velocity.y > 500) go(ORDER[Math.max(0, i - 1)]!);
          else if (info.offset.y < -60 || info.velocity.y < -500) go(ORDER[Math.min(ORDER.length - 1, i + 1)]!);
        }}
      >
        <span className="mx-auto h-1 w-10 rounded-full bg-line-strong" aria-hidden="true" />
      </motion.div>
      <div className="flex shrink-0 items-center justify-between px-4 pb-2">
        <h2 className="font-display text-[15px] font-semibold">{title}</h2>
        <div className="flex gap-1" role="group" aria-label="Sheet size">
          {ORDER.map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => go(s)}
              aria-pressed={snap === s}
              className={`h-8 min-w-11 rounded-[var(--radius-sm)] px-2 text-xs capitalize ${snap === s ? 'bg-tint font-medium text-accent ring-1 ring-[color-mix(in_oklab,var(--accent-primary)_35%,transparent)]' : 'text-muted hover:bg-tint'}`}
            >
              {s}
            </button>
          ))}
        </div>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-3 pb-6" hidden={snap === 'peek'}>
        {children}
      </div>
    </motion.section>
  );
}
