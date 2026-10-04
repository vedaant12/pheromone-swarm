import { flushSync } from 'react-dom';

export type Theme = 'light' | 'dark';
const KEY = 'pheromone-swarm.theme';

export function initialTheme(): Theme {
  const set = document.documentElement.dataset.theme;
  if (set === 'light' || set === 'dark') return set;
  return window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
}

/** Apply a theme, with a circular reveal from (x, y) when View Transitions are available. */
export function applyTheme(next: Theme, origin: { x: number; y: number } | null, update: (t: Theme) => void): void {
  const commit = () => {
    document.documentElement.dataset.theme = next;
    try {
      localStorage.setItem(KEY, next);
    } catch {
      /* not remembered */
    }
    flushSync(() => update(next));
  };
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const doc = document as Document & { startViewTransition?: (cb: () => void) => { finished: Promise<void> } };
  if (!doc.startViewTransition || reduce || !origin) {
    commit();
    return;
  }
  const root = document.documentElement;
  root.style.setProperty('--reveal-x', `${origin.x}px`);
  root.style.setProperty('--reveal-y', `${origin.y}px`);
  root.classList.add('theme-reveal');
  const vt = doc.startViewTransition(commit);
  void vt.finished.finally(() => root.classList.remove('theme-reveal'));
}
