import { X } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useMotionPreference } from '../../motion/useMotionPreference';
import { useFocusTrap } from './useFocusTrap';

interface DrawerProps {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  width?: number;
}

/**
 * Side drawer (dialog): focus-trapped, Esc and scrim close it. Portalled to <body> because
 * <main> has a view-transition name, which makes it a stacking context under the sticky header.
 */
export function Drawer({ open, onClose, title, children, width = 520 }: DrawerProps) {
  const ref = useRef<HTMLDivElement>(null);
  const m = useMotionPreference();
  useFocusTrap(ref, open);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);
  return createPortal(
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-50">
          <motion.div className="absolute inset-0 bg-scrim" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={onClose} />
          <motion.div
            ref={ref}
            role="dialog"
            aria-modal="true"
            aria-label={title}
            initial={{ x: m.reduced ? 0 : 40, opacity: 0 }}
            animate={{ x: 0, opacity: 1 }}
            exit={{ x: m.reduced ? 0 : 40, opacity: 0, transition: { duration: 0.15 } }}
            transition={m.snappy}
            className="absolute inset-y-0 right-0 flex w-full flex-col border-l border-line bg-surface shadow-3"
            style={{ maxWidth: width }}
          >
            <div className="flex items-center justify-between gap-3 border-b border-line bg-sunken px-5 py-3.5">
              <h2 className="text-h3 font-semibold">{title}</h2>
              <button type="button" onClick={onClose} className="grid h-10 w-10 place-items-center rounded-[var(--radius-md)] text-muted hover:bg-tint hover:text-fg" aria-label="Close">
                <X size={18} strokeWidth={1.5} aria-hidden="true" />
              </button>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">{children}</div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>,
    document.body,
  );
}
