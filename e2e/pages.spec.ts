/**
 * Every page loads in both themes, with real data, no console errors and no
 * leftover loading states. Also writes the screenshots `npm run verify` keeps
 * as evidence.
 */
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, open, PAGES, test } from './fixtures';
import { ROOT } from './harness';

const SHOTS = join(ROOT, 'docs', 'evidence', 'phase-7', 'screenshots');

for (const theme of ['dark', 'light'] as const) {
  test.describe(`${theme} theme`, () => {
    test.use({ theme });
    for (const p of PAGES) {
      test(`${p.name} loads cleanly`, async ({ page, consoleProblems }) => {
        await open(page, p.path);
        await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
        await expect(page.locator('h1')).toHaveCount(1);
        await expect(page.locator('main')).toHaveCount(1);
        // Nothing on screen may claim to be mock or placeholder data.
        await expect(page.locator('body')).not.toContainText(/lorem ipsum|mock data|placeholder data|TODO/i);
        await page.waitForTimeout(800);
        mkdirSync(SHOTS, { recursive: true });
        await page.screenshot({ path: join(SHOTS, `${p.name.toLowerCase()}.${theme}.png`) });
        expect(consoleProblems, consoleProblems.join('\n')).toEqual([]);
      });
    }
  });
}

test('unknown routes show a helpful not-found page', async ({ page }) => {
  await page.goto('/no-such-page');
  await expect(page.locator('h1')).toContainText(/not found|no page/i);
  await expect(page.getByRole('link', { name: /overview|home/i }).first()).toBeVisible();
});

test('the connection indicator shows the backend is live', async ({ page }) => {
  await open(page, '/');
  await expect(page.locator('header').getByText('Live', { exact: true }).first()).toBeVisible();
});

test.describe('phone width', () => {
  test.use({ viewport: { width: 375, height: 812 } });
  test('no page scrolls sideways at 375px', async ({ page }) => {
    const wide: string[] = [];
    for (const p of PAGES) {
      await open(page, p.path);
      await expect(page.locator('h1')).toBeVisible();
      const { doc, vw } = await page.evaluate(() => ({ doc: document.documentElement.scrollWidth, vw: window.innerWidth }));
      if (doc > vw) wide.push(`${p.name}: ${doc}px`);
    }
    expect(wide, `pages wider than the screen: ${wide.join(', ')}`).toEqual([]);
  });
});
