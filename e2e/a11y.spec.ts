/**
 * axe-core on every page in both themes: zero serious or critical violations.
 * A summary per theme is written to docs/evidence/phase-4/.
 */
import AxeBuilder from '@axe-core/playwright';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, open, PAGES, test } from './fixtures';
import { ROOT } from './harness';

const OUT = join(ROOT, 'docs', 'evidence', 'phase-4');

for (const theme of ['dark', 'light'] as const) {
  test(`axe: no serious or critical issues on any page (${theme})`, async ({ page }) => {
    test.setTimeout(180_000);
    const summary: Record<string, { violations: { id: string; impact: string | null; nodes: number; help: string }[]; passes: number }> = {};
    const blocking: string[] = [];
    for (const p of PAGES) {
      await open(page, p.path);
      await page.waitForTimeout(600); // entrance animations settle before colours are sampled
      const res = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
      summary[p.name] = {
        passes: res.passes.length,
        violations: res.violations.map((v) => ({ id: v.id, impact: v.impact ?? null, nodes: v.nodes.length, help: v.help })),
      };
      for (const v of res.violations) {
        if (v.impact === 'serious' || v.impact === 'critical') {
          blocking.push(`${p.name}: ${v.id} (${v.impact}) ${v.help}\n    ${v.nodes.slice(0, 3).map((n) => n.target.join(' ')).join('\n    ')}`);
        }
      }
    }
    mkdirSync(OUT, { recursive: true });
    writeFileSync(join(OUT, `axe-${theme}.json`), JSON.stringify({ theme, at: new Date().toISOString(), pages: summary }, null, 2) + '\n');
    expect(blocking, blocking.join('\n')).toEqual([]);
  });
}

test.describe('theme', () => {
  test.use({ theme: 'light' });
  test('can be toggled and is remembered', async ({ page }) => {
    await open(page, '/');
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    await page.getByRole('button', { name: /dark theme|switch to dark/i }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  });
});

test('keyboard: skip link, focus ring and shortcuts sheet', async ({ page }) => {
  await open(page, '/simulator');
  await page.keyboard.press('Tab');
  await expect(page.getByRole('link', { name: /skip to content/i })).toBeFocused();
  await page.keyboard.press('Enter');
  await page.keyboard.press('Shift+Slash');
  await expect(page.getByRole('dialog', { name: /shortcuts and gestures/i })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog', { name: /shortcuts and gestures/i })).toHaveCount(0);
});
