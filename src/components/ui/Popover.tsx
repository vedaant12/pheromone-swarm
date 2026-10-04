import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useId, useState, type ReactNode } from 'react';
import { useMotionPreference } from '../../motion/useMotionPreference';

interface PopoverProps {
  /** Render prop for the trigger; spread `props` onto a focusable element. */
  trigger: (props: {
    'aria-describedby': string | undefined;
    'aria-expanded': boolean;
    onClick: () => void;
    onFocus: () => void;
    onBlur: () => void;
    onMouseEnter: () => void;
    onMouseLeave: () => void;
    onKeyDown: (e: React.KeyboardEvent) => void;
  }) => ReactNode;
  children: ReactNode;
  width?: number;
}

/**
 * Tooltip-style popover that opens on hover, focus or click (so it works for
 * keyboard and touch, not hover only) and closes on Escape or blur.
 */
export function Popover({ trigger, children, width = 280 }: PopoverProps) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [pinned, setPinned] = useState(false);
  const m = useMotionPreference();
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setPinned(false);
        setOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);
  return (
    <span className="relative inline-flex">
      {trigger({
        'aria-describedby': open ? id : undefined,
        'aria-expanded': open,
        onClick: () => {
          setPinned(!pinned);
          setOpen(!pinned);
        },
        onFocus: () => setOpen(true),
        onBlur: () => {
          setPinned(false);
          setOpen(false);
        },
        onMouseEnter: () => setOpen(true),
        onMouseLeave: () => {
          if (!pinned) setOpen(false);
        },
        onKeyDown: (e) => {
          if (e.key === 'Escape') setOpen(false);
        },
      })}
      <AnimatePresence>
        {open && (
          <motion.span
            id={id}
            role="tooltip"
            initial={{ opacity: 0, y: m.slide(4) }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, transition: { duration: 0.08 } }}
            transition={m.fade}
            style={{ width }}
            className="absolute left-1/2 top-full z-50 mt-2 -translate-x-1/2 rounded-[var(--radius-md)] border border-line bg-raised p-3 text-left text-sm font-normal normal-case leading-snug tracking-normal text-fg shadow-2"
          >
            {children}
          </motion.span>
        )}
      </AnimatePresence>
    </span>
  );
}
