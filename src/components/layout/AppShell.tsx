import { CircleHelp, Command as CommandIcon, Menu, Moon, Sun, X } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { NavLink, useLocation } from 'react-router';
import { track } from '../../api/track';
import { useMotionPreference } from '../../motion/useMotionPreference';
import { CommandPalette } from './CommandPalette';
import { isTyping } from './commands';
import { ConnectionIndicator } from './ConnectionIndicator';
import { ShortcutSheet } from './ShortcutSheet';
import { applyTheme, initialTheme, type Theme } from './theme';

const NAV = [
  { to: '/', label: 'Overview', end: true },
  { to: '/simulator', label: 'Simulator' },
  { to: '/experiments', label: 'Experiments' },
  { to: '/replay', label: 'Replay' },
  { to: '/robots', label: 'Robots' },
  { to: '/method', label: 'Method' },
] as const;

const PAGE_NAMES: Record<string, string> = {
  '/': 'Overview',
  '/simulator': 'Simulator',
  '/experiments': 'Experiments',
  '/replay': 'Replay',
  '/robots': 'Robots',
  '/method': 'Method',
  '/glossary': 'Glossary',
  '/design': 'Design system',
};

/** The mark: a gradient tile with two scent fields and a message hop between them. */
function Mark() {
  return (
    <span className="relative grid h-9 w-9 shrink-0 place-items-center overflow-hidden rounded-[10px] bg-[image:var(--accent-gradient)] shadow-glow" aria-hidden="true">
      <svg viewBox="0 0 24 24" className="h-5 w-5 text-on-accent" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round">
        <circle cx="6.5" cy="15.5" r="3" />
        <circle cx="17.5" cy="8.5" r="3" />
        <path d="M9.2 13.6 14.8 10.4" strokeDasharray="1.6 2.2" />
      </svg>
    </span>
  );
}

function Wordmark() {
  return (
    <span className="flex flex-col leading-none">
      <span className="font-display text-[15px] font-semibold tracking-[-0.01em] text-fg">Pheromone Swarm</span>
      <span className="micro mt-1 text-[9.5px] tracking-[0.18em] text-subtle">Swarm radio lab</span>
    </span>
  );
}

const linkClass = (active: boolean) =>
  `relative whitespace-nowrap rounded-[var(--radius-pill)] px-3.5 py-1.5 text-sm transition-colors ${active ? 'font-medium text-accent' : 'text-muted hover:text-fg'}`;

export function AppShell({ children }: { children: ReactNode }) {
  const loc = useLocation();
  const m = useMotionPreference();
  const [theme, setTheme] = useState<Theme>(initialTheme);
  const [palette, setPalette] = useState(false);
  const [sheet, setSheet] = useState(false);
  const [menu, setMenu] = useState(false);
  const themeBtn = useRef<HTMLButtonElement>(null);
  const menuBtn = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    track.nav(PAGE_NAMES[loc.pathname] ?? `Not found (${loc.pathname})`);
  }, [loc.pathname]);

  const toggleTheme = useCallback(() => {
    const next: Theme = theme === 'dark' ? 'light' : 'dark';
    const r = themeBtn.current?.getBoundingClientRect();
    track.set('Theme', theme, next);
    applyTheme(next, r ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : null, setTheme);
  }, [theme]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPalette((p) => !p);
        if (!palette) track.click('Command palette', { via: 'keyboard' });
        return;
      }
      if (e.key === 'Escape' && menu) {
        setMenu(false);
        menuBtn.current?.focus();
        return;
      }
      if (isTyping(e.target) || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === '?') {
        e.preventDefault();
        setSheet(true);
        track.click('Shortcut sheet', { via: 'keyboard' });
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [palette, menu]);

  const iconBtn = 'grid h-10 w-10 place-items-center rounded-[var(--radius-md)] text-muted transition-colors hover:bg-tint hover:text-fg';

  return (
    <div className="flex min-h-[100dvh] flex-col">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-[80] focus:rounded-[var(--radius-md)] focus:bg-raised focus:px-3 focus:py-2 focus:text-fg focus:shadow-2"
      >
        Skip to content
      </a>
      <header className="sticky top-0 z-40 border-b border-line bg-[var(--header-bg)] backdrop-blur-md backdrop-saturate-150">
        <div className="mx-auto flex h-16 max-w-[1520px] items-center gap-3 px-4 sm:px-6 lg:gap-5 lg:px-10">
          <NavLink to="/" viewTransition className="flex items-center gap-2.5 rounded-[var(--radius-md)]" aria-label="Pheromone Swarm, overview">
            <Mark />
            <span className="hidden sm:inline-flex">
              <Wordmark />
            </span>
          </NavLink>
          <nav aria-label="Main" className="ml-2 hidden min-w-0 flex-1 items-center gap-1 lg:flex">
            {NAV.map((n) => (
              <NavLink key={n.to} to={n.to} end={'end' in n ? n.end : false} viewTransition className={({ isActive }) => linkClass(isActive)}>
                {({ isActive }) => (
                  <>
                    {isActive && (
                      <motion.span
                        layoutId="nav-indicator"
                        className="absolute inset-0 -z-10 rounded-[var(--radius-pill)] border border-[color-mix(in_oklab,var(--accent-primary)_35%,transparent)] bg-tint"
                        transition={m.snappy}
                      />
                    )}
                    {n.label}
                  </>
                )}
              </NavLink>
            ))}
          </nav>
          <div className="ml-auto flex items-center gap-1.5 sm:gap-2">
            <ConnectionIndicator />
            <button
              type="button"
              onClick={() => {
                setPalette(true);
                track.click('Command palette', { via: 'button' });
              }}
              className="hidden h-10 items-center gap-1.5 rounded-[var(--radius-md)] border border-line bg-[color-mix(in_oklab,var(--surface)_70%,transparent)] px-3 text-muted transition-colors hover:border-line-strong hover:text-fg md:inline-flex"
              aria-label="Open command palette (Ctrl or Cmd + K)"
            >
              <CommandIcon size={14} strokeWidth={1.5} aria-hidden="true" />
              <span className="num text-xs">K</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setSheet(true);
                track.click('Shortcut sheet', { via: 'button' });
              }}
              className={iconBtn}
              aria-label="Keyboard shortcuts and gestures"
              aria-keyshortcuts="?"
            >
              <CircleHelp size={19} strokeWidth={1.5} aria-hidden="true" />
            </button>
            <button ref={themeBtn} type="button" onClick={toggleTheme} className={iconBtn} aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}>
              {theme === 'dark' ? <Sun size={19} strokeWidth={1.5} aria-hidden="true" /> : <Moon size={19} strokeWidth={1.5} aria-hidden="true" />}
            </button>
            <button
              ref={menuBtn}
              type="button"
              onClick={() => setMenu((v) => !v)}
              className={`${iconBtn} lg:hidden`}
              aria-label={menu ? 'Close menu' : 'Open menu'}
              aria-expanded={menu}
              aria-controls="site-menu"
            >
              {menu ? <X size={20} strokeWidth={1.5} aria-hidden="true" /> : <Menu size={20} strokeWidth={1.5} aria-hidden="true" />}
            </button>
          </div>
        </div>
        <AnimatePresence>
          {menu && (
            <motion.nav
              id="site-menu"
              aria-label="Site menu"
              initial={{ opacity: 0, y: m.slide(-6) }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: m.slide(-6), transition: { duration: 0.12 } }}
              transition={m.fade}
              className="absolute inset-x-0 top-full border-b border-line bg-surface shadow-3 lg:hidden"
            >
              <ul className="mx-auto grid max-w-[1520px] gap-1 px-4 py-3 sm:grid-cols-2 sm:px-6">
                {[...NAV, { to: '/glossary', label: 'Glossary' }, { to: '/design', label: 'Design system' }].map((n) => (
                  <li key={n.to}>
                    <NavLink
                      to={n.to}
                      end={'end' in n ? n.end : false}
                      viewTransition
                      onClick={() => setMenu(false)}
                      className={({ isActive }) =>
                        `flex min-h-11 items-center rounded-[var(--radius-md)] px-3 text-[15px] ${isActive ? 'bg-tint font-medium text-accent' : 'text-fg hover:bg-tint'}`
                      }
                    >
                      {n.label}
                    </NavLink>
                  </li>
                ))}
              </ul>
            </motion.nav>
          )}
        </AnimatePresence>
      </header>
      {menu && <div className="fixed inset-0 z-30 bg-scrim lg:hidden" aria-hidden="true" onClick={() => setMenu(false)} />}
      <main id="main" className="min-h-[100svh] flex-1" style={{ viewTransitionName: 'page' }}>
        {children}
      </main>
      <footer className="border-t border-line bg-[color-mix(in_oklab,var(--bg-sunken)_70%,transparent)]">
        <div className="mx-auto flex max-w-[1520px] flex-wrap items-center justify-between gap-x-6 gap-y-3 px-4 py-6 text-sm text-muted sm:px-6 lg:px-10">
          <span className="flex items-center gap-3">
            <Mark />
            <span className="max-w-[52ch] leading-snug">Digital pheromone field compression for bandwidth-constrained swarm coordination</span>
          </span>
          <span className="flex gap-5">
            <NavLink to="/glossary" viewTransition className="hover:text-accent">
              Glossary
            </NavLink>
            <NavLink to="/design" viewTransition className="hover:text-accent">
              Design system
            </NavLink>
          </span>
        </div>
      </footer>
      <CommandPalette open={palette} onClose={() => setPalette(false)} onToggleTheme={toggleTheme} />
      <ShortcutSheet open={sheet} onClose={() => setSheet(false)} />
    </div>
  );
}
