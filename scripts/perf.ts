/**
 * Performance report:
 *   - browser frame rate on the Simulator at 20, 50 and 100 robots
 *   - headless simulation throughput at the same sizes
 *   - JavaScript each route downloads before it is usable (raw and gzip)
 *   - time to first meaningful data (real numbers from the API on screen)
 *
 *   npm run build && npx vite preview      # production build on :4173
 *   npm run perf -- --base http://localhost:4173
 *
 * Needs the backend running. Writes docs/evidence/phase-6/perf.json and perf.md.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { cpus } from 'node:os';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { chromium, type Browser } from '@playwright/test';
import { runHeadless } from '../src/sim/engine';
import { makeConfig } from '../src/sim/params';
import { loadParamsFromDisk, REPO_ROOT } from '../src/sim/paramsNode';

function arg(name: string, fallback: string): string {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1]! : fallback;
}

const base = arg('base', 'http://localhost:4173');
const seconds = Number(arg('seconds', '6'));
const SIZES = [20, 50, 100];
const OUT = join(REPO_ROOT, 'docs', 'evidence', 'phase-6');

interface FrameReport {
  robots: number;
  frames: number;
  meanFps: number;
  p50Ms: number;
  p95Ms: number;
  worstMs: number;
  longFrames: number;
  ticksAdvanced: number;
}

const pctile = (xs: number[], p: number) => {
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))] ?? 0;
};

async function browserFrames(browser: Browser): Promise<FrameReport[]> {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: 'dark' });
  await ctx.addInitScript(() => {
    localStorage.setItem('pheromone-swarm.tour', 'seen');
    localStorage.setItem('pheromone-swarm.hint.canvas', 'seen');
  });
  const page = await ctx.newPage();
  const out: FrameReport[] = [];
  for (const n of SIZES) {
    await page.goto(`${base}/simulator`);
    await page.locator('[data-tour="run"]').waitFor();
    await page.getByRole('slider', { name: 'Robots' }).fill(String(n));
    await page.getByRole('slider', { name: 'Robots' }).blur();
    await page.waitForTimeout(500);
    // Guard: the arena must really hold n robots before we measure.
    const label = (await page.locator('canvas[aria-label^="Swarm arena"]').getAttribute('aria-label')) ?? '';
    if (!label.includes(`with ${n} robots`)) throw new Error(`expected ${n} robots, arena says: ${label.slice(0, 60)}`);
    const tick0 = Number((await page.getByTestId('stat-tick').innerText()).replace(/\D/g, ''));
    await page.locator('[data-tour="run"]').click();
    await page.waitForTimeout(1500); // warm up: JIT, first layout, tier settle
    // Passed as a string: tsx would otherwise inject helpers the page does not have.
    const deltas: number[] = await page.evaluate(`new Promise((resolve) => {
      const d = [];
      let last = performance.now();
      const end = last + ${seconds * 1000};
      const f = (t) => {
        d.push(t - last);
        last = t;
        if (t < end) requestAnimationFrame(f);
        else resolve(d);
      };
      requestAnimationFrame(f);
    })`);
    await page.locator('[data-tour="run"]').click();
    const tick1 = Number((await page.getByTestId('stat-tick').innerText()).replace(/\D/g, ''));
    const total = deltas.reduce((a, b) => a + b, 0);
    out.push({
      robots: n,
      frames: deltas.length,
      meanFps: +(deltas.length / (total / 1000)).toFixed(1),
      p50Ms: +pctile(deltas, 50).toFixed(1),
      p95Ms: +pctile(deltas, 95).toFixed(1),
      worstMs: +Math.max(...deltas).toFixed(1),
      longFrames: deltas.filter((x) => x > 33.4).length,
      ticksAdvanced: tick1 - tick0,
    });
    console.log(`browser  ${n} robots: ${out.at(-1)!.meanFps} fps, p95 ${out.at(-1)!.p95Ms} ms`);
  }
  await ctx.close();
  return out;
}

interface RouteReport {
  route: string;
  /** What "meaningful data" means on this page. */
  waitsFor: string;
  firstDataMs: number[];
  medianFirstDataMs: number;
  jsFiles: number;
  jsRawKb: number;
  jsGzipKb: number;
}

const ROUTES = [
  { route: '/', waitsFor: 'byte counts and the Crazyflie radio-use figure from /api/presets', ready: 'main >> text=/Crazyflie 2.1 radio: \\d/' },
  { route: '/simulator', waitsFor: 'the platform list from /api/presets and the radio-use headline', ready: '#platform' },
] as const;

async function routes(browser: Browser): Promise<RouteReport[]> {
  const out: RouteReport[] = [];
  for (const r of ROUTES) {
    const times: number[] = [];
    let js = new Set<string>();
    for (let i = 0; i < 3; i++) {
      // A fresh context each time: cold cache, as on a first visit.
      const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
      await ctx.addInitScript(() => localStorage.setItem('pheromone-swarm.tour', 'seen'));
      const page = await ctx.newPage();
      const seen = new Set<string>();
      page.on('request', (q) => {
        const u = new URL(q.url());
        if (u.pathname.endsWith('.js')) seen.add(u.pathname);
      });
      await page.goto(base + r.route);
      await page.locator(r.ready).first().waitFor({ timeout: 30_000 });
      times.push(Math.round(await page.evaluate(() => performance.now())));
      js = seen;
      await ctx.close();
    }
    let raw = 0;
    let gz = 0;
    for (const path of js) {
      const buf = readFileSync(join(REPO_ROOT, 'dist', path));
      raw += buf.length;
      gz += gzipSync(buf, { level: 9 }).length;
    }
    const sorted = [...times].sort((a, b) => a - b);
    out.push({ route: r.route, waitsFor: r.waitsFor, firstDataMs: times, medianFirstDataMs: sorted[1]!, jsFiles: js.size, jsRawKb: +(raw / 1024).toFixed(1), jsGzipKb: +(gz / 1024).toFixed(1) });
    console.log(`route    ${r.route}: first data ${sorted[1]} ms, ${js.size} JS files, ${(gz / 1024).toFixed(1)} kB gzip`);
  }
  return out;
}

function simThroughput(): { robots: number; ticks: number; ms: number; ticksPerSecond: number }[] {
  loadParamsFromDisk();
  return SIZES.map((n) => {
    const cfg = makeConfig(undefined, { robots: n });
    runHeadless(cfg, 1, 200); // warm-up
    const ticks = 2000;
    const t0 = performance.now();
    runHeadless(cfg, 7, ticks);
    const ms = performance.now() - t0;
    const r = { robots: n, ticks, ms: +ms.toFixed(0), ticksPerSecond: +((ticks / ms) * 1000).toFixed(0) };
    console.log(`headless ${n} robots: ${r.ticksPerSecond} ticks/s`);
    return r;
  });
}

async function main(): Promise<void> {
  const sim = simThroughput();
  const browser = await chromium.launch();
  const frames = await browserFrames(browser);
  const pages = await routes(browser);
  await browser.close();
  const machine = `${cpus()[0]?.model ?? 'unknown CPU'}, ${cpus().length} cores, Node ${process.version}`;
  mkdirSync(OUT, { recursive: true });
  const at = new Date().toISOString();
  writeFileSync(join(OUT, 'perf.json'), JSON.stringify({ at, base, machine, seconds, frames, sim, pages }, null, 2) + '\n');
  const md = [
    '# Performance report',
    '',
    `Measured ${at} on ${machine}, headless Chromium, 1440×900, against \`${base}\`. Generated by \`npm run perf\`.`,
    '',
    '## Browser frame rate: Simulator page while running',
    '',
    '| Robots | Mean fps | p50 frame | p95 frame | Worst frame | Frames over 33 ms | Ticks advanced |',
    '|---:|---:|---:|---:|---:|---:|---:|',
    ...frames.map((f) => `| ${f.robots} | ${f.meanFps} | ${f.p50Ms} ms | ${f.p95Ms} ms | ${f.worstMs} ms | ${f.longFrames} / ${f.frames} | ${f.ticksAdvanced} |`),
    '',
    'Headless Chromium caps requestAnimationFrame at 60 Hz, so 60 fps is the ceiling here.',
    'There is no "before" column: the previous renderer was replaced rather than kept behind a flag, so a like-for-like comparison is not possible.',
    '',
    '## Headless simulation (Node, no rendering)',
    '',
    '| Robots | Ticks | Time | Ticks per second |',
    '|---:|---:|---:|---:|',
    ...sim.map((s) => `| ${s.robots} | ${s.ticks} | ${s.ms} ms | ${s.ticksPerSecond} |`),
    '',
    '## First visit: JavaScript and time to first meaningful data',
    '',
    'Cold cache, local network (no throttling), median of 3 loads. "First data" is the time from navigation start until real numbers from the API are on screen.',
    '',
    '| Route | JS files | JS raw | JS gzip | First data (median) | Waits for |',
    '|---|---:|---:|---:|---:|---|',
    ...pages.map((p) => `| \`${p.route}\` | ${p.jsFiles} | ${p.jsRawKb} kB | ${p.jsGzipKb} kB | ${p.medianFirstDataMs} ms | ${p.waitsFor} |`),
    '',
  ].join('\n');
  writeFileSync(join(OUT, 'perf.md'), md);
  console.log(`wrote ${join(OUT, 'perf.md')}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
