import { test as base, expect, type Page } from '@playwright/test';
import { interactions, type LogRecord } from './harness';

export const PAGES = [
  { path: '/', name: 'Overview' },
  { path: '/simulator', name: 'Simulator' },
  { path: '/experiments', name: 'Experiments' },
  { path: '/replay', name: 'Replay' },
  { path: '/robots', name: 'Robots' },
  { path: '/method', name: 'Method' },
  { path: '/glossary', name: 'Glossary' },
  { path: '/design', name: 'Design' },
] as const;

interface Fixtures {
  /** Console errors and warnings plus uncaught page errors seen during the test. */
  consoleProblems: string[];
  /** Theme for the test (default dark). */
  theme: 'light' | 'dark';
}

export const test = base.extend<Fixtures>({
  theme: ['dark', { option: true }],
  consoleProblems: async ({ page }, provide) => {
    const problems: string[] = [];
    page.on('console', (m) => {
      if (m.type() === 'error' || m.type() === 'warning') problems.push(`${m.type()}: ${m.text()}`);
    });
    page.on('pageerror', (e) => problems.push(`pageerror: ${e.message}`));
    await provide(problems);
  },
  page: async ({ page, theme }, provide) => {
    await page.addInitScript((t) => {
      try {
        // Only on first load, so a theme changed during the test survives reloads.
        if (!localStorage.getItem('pheromone-swarm.theme')) localStorage.setItem('pheromone-swarm.theme', t);
        localStorage.setItem('pheromone-swarm.tour', 'seen');
        localStorage.setItem('pheromone-swarm.hint.canvas', 'seen');
      } catch {
        /* storage blocked */
      }
    }, theme);
    await provide(page);
  },
});

export { expect };

export async function sessionId(page: Page): Promise<string> {
  const id = await page.evaluate(() => sessionStorage.getItem('pheromone-swarm.session'));
  if (!id) throw new Error('no session id in sessionStorage');
  return id;
}

/** Open a page and wait until its heading and data have rendered. */
export async function open(page: Page, path: string): Promise<void> {
  await page.goto(path);
  await page.locator('h1').first().waitFor();
  await expect(page.locator('[aria-busy="true"]')).toHaveCount(0, { timeout: 15_000 });
}

/** Wait until the session has more than `n` interaction lines; return the new ones. */
export async function newInteractions(sid: string, n: number, timeout = 3_000): Promise<LogRecord[]> {
  await expect.poll(() => interactions(sid).length, { timeout }).toBeGreaterThan(n);
  // Let a batch that is still arriving land, so callers see whole batches.
  await new Promise((r) => setTimeout(r, 150));
  return interactions(sid).slice(n);
}
