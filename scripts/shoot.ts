/**
 * Screenshot every page in light and/or dark theme.
 *
 *   npm run shots                                   # docs/screenshots, 1440 wide, full page
 *   npm run shots -- --sizes 1920x1080,1280x720 --out docs/screenshots/after --format jpeg
 *
 * With --sizes, each shot is the viewport at that size (what a person sees on
 * load) and is named <page>.<theme>.<width>.<ext>; without it, full-page shots
 * at --width are named <page>.<theme>.<ext>.
 */
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from '@playwright/test';

function arg(name: string, fallback: string): string {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1]! : fallback;
}

const base = arg('base', 'http://localhost:5174');
const out = arg('out', 'docs/screenshots');
const themes = arg('themes', 'light,dark').split(',');
const pages = arg('pages', '/,/simulator,/experiments,/replay,/robots,/method,/glossary,/design').split(',');
const sizes = arg('sizes', '')
  .split(',')
  .filter(Boolean)
  .map((s) => s.split('x').map(Number) as [number, number]);
const format = arg('format', 'png') === 'jpeg' ? 'jpeg' : 'png';
const settle = Number(arg('settle', '2500'));

async function main(): Promise<void> {
  mkdirSync(out, { recursive: true });
  const browser = await chromium.launch();
  const runs: { w: number; h: number; full: boolean }[] = sizes.length ? sizes.map(([w, h]) => ({ w, h, full: false })) : [{ w: Number(arg('width', '1440')), h: 900, full: true }];
  for (const theme of themes) {
    for (const r of runs) {
      const ctx = await browser.newContext({ viewport: { width: r.w, height: r.h }, colorScheme: theme === 'dark' ? 'dark' : 'light' });
      await ctx.addInitScript((t) => {
        try {
          localStorage.setItem('pheromone-swarm.theme', t);
          localStorage.setItem('pheromone-swarm.tour', 'seen');
          localStorage.setItem('pheromone-swarm.hint.canvas', 'seen');
        } catch {
          /* ignore */
        }
      }, theme);
      const page = await ctx.newPage();
      for (const p of pages) {
        await page.goto(base + p, { waitUntil: 'domcontentloaded' });
        await page.locator('h1').first().waitFor({ timeout: 20000 });
        await page.waitForTimeout(settle);
        const slug = p === '/' ? 'overview' : p.slice(1).replace(/\//g, '-');
        const ext = format === 'jpeg' ? 'jpg' : 'png';
        const name = r.full ? `${slug}.${theme}.${ext}` : `${slug}.${theme}.${r.w}.${ext}`;
        await page.screenshot({ path: join(out, name), fullPage: r.full, type: format, ...(format === 'jpeg' ? { quality: 82 } : {}) });
        console.log('shot', name);
      }
      await ctx.close();
    }
  }
  await browser.close();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
