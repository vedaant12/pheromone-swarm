import { Search } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { api } from '../../api/client';
import { track } from '../../api/track';
import { useMotionPreference } from '../../motion/useMotionPreference';
import { useFocusTrap } from '../ui/useFocusTrap';
import { dispatchCommand } from './commands';

interface Item {
  id: string;
  label: string;
  group: string;
  run: () => void;
}

export function CommandPalette({ open, onClose, onToggleTheme }: { open: boolean; onClose: () => void; onToggleTheme: () => void }) {
  const nav = useNavigate();
  const m = useMotionPreference();
  const [q, setQ] = useState('');
  const [sel, setSel] = useState(0);
  const [platforms, setPlatforms] = useState<{ id: string; name: string }[]>([]);
  const ref = useRef<HTMLDivElement>(null);
  useFocusTrap(ref, open);

  useEffect(() => {
    if (!open || platforms.length) return;
    api
      .presets()
      .then((p) => setPlatforms(p.comms.map((c) => ({ id: c.robot_id, name: c.label }))))
      .catch(() => setPlatforms([]));
  }, [open, platforms.length]);

  const items = useMemo<Item[]>(() => {
    const go = (path: string, label: string): Item => ({ id: `nav:${path}`, label, group: 'Go to', run: () => nav(path, { viewTransition: true }) });
    const sim = (label: string, run: () => void): Item => ({
      id: `sim:${label}`,
      label,
      group: 'Simulator',
      run: () => {
        nav('/simulator', { viewTransition: true });
        setTimeout(run, 50);
      },
    });
    return [
      go('/', 'Overview'),
      go('/simulator', 'Simulator'),
      go('/experiments', 'Experiments'),
      go('/replay', 'Replay'),
      go('/robots', 'Robots'),
      go('/method', 'Method'),
      go('/glossary', 'Glossary'),
      sim('Run or pause', () => dispatchCommand({ kind: 'run-toggle' })),
      sim('Step one tick', () => dispatchCommand({ kind: 'step' })),
      sim('Restart', () => dispatchCommand({ kind: 'restart' })),
      sim('Take the 30-second tour', () => dispatchCommand({ kind: 'tour' })),
      sim('Platform: ideal channel', () => dispatchCommand({ kind: 'platform', robotId: null })),
      ...platforms.map((p) => sim(`Platform: ${p.name}`, () => dispatchCommand({ kind: 'platform', robotId: p.id }))),
      { id: 'theme', label: 'Toggle light / dark theme', group: 'View', run: onToggleTheme },
    ];
  }, [nav, platforms, onToggleTheme]);

  const filtered = useMemo(() => {
    const t = q.trim().toLowerCase();
    return t ? items.filter((i) => `${i.group} ${i.label}`.toLowerCase().includes(t)) : items;
  }, [items, q]);

  const choose = (i: Item | undefined) => {
    if (!i) return;
    track.click('Command palette', { command: i.label });
    onClose();
    setQ('');
    setSel(0);
    i.run();
  };

  return (
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-[70] flex items-start justify-center px-4 pt-[12vh]">
          <motion.div className="absolute inset-0 bg-scrim" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={onClose} />
          <motion.div
            ref={ref}
            role="dialog"
            aria-modal="true"
            aria-label="Command palette"
            initial={{ opacity: 0, y: m.slide(-8), scale: m.reduced ? 1 : 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, transition: { duration: 0.1 } }}
            transition={m.snappy}
            className="relative w-full max-w-lg overflow-hidden rounded-[var(--radius-xl)] border border-line bg-surface shadow-3"
            onKeyDown={(e) => {
              if (e.key === 'Escape') onClose();
              else if (e.key === 'ArrowDown') {
                e.preventDefault();
                setSel((s) => Math.min(filtered.length - 1, s + 1));
              } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                setSel((s) => Math.max(0, s - 1));
              } else if (e.key === 'Enter') {
                e.preventDefault();
                choose(filtered[sel]);
              }
            }}
          >
            <div className="flex items-center gap-2 border-b border-line px-4">
              <Search size={16} strokeWidth={1.5} className="text-subtle" aria-hidden="true" />
              <input
                autoFocus
                value={q}
                onChange={(e) => {
                  setQ(e.currentTarget.value);
                  setSel(0);
                }}
                placeholder="Type a command or page"
                aria-label="Search commands"
                aria-controls="palette-list"
                aria-activedescendant={filtered[sel] ? `cmd-${sel}` : undefined}
                className="h-12 flex-1 bg-transparent text-base outline-none placeholder:text-muted"
              />
            </div>
            <ul id="palette-list" role="listbox" className="max-h-[50vh] overflow-y-auto p-2">
              {filtered.length === 0 && <li className="px-3 py-6 text-center text-sm text-muted">No command matches "{q}".</li>}
              {filtered.map((it, i) => (
                <li
                  key={it.id}
                  id={`cmd-${i}`}
                  role="option"
                  aria-selected={i === sel}
                  onMouseEnter={() => setSel(i)}
                  onClick={() => choose(it)}
                  className={`flex min-h-10 cursor-pointer items-center justify-between rounded-[var(--radius-md)] px-3 text-sm ${i === sel ? 'bg-tint text-fg' : 'text-muted'}`}
                >
                  <span>{it.label}</span>
                  <span className="micro text-subtle">{it.group}</span>
                </li>
              ))}
            </ul>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
