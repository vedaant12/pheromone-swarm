#!/usr/bin/env node
/**
 * Print the before/after screenshot tables for docs/ui-after-report.md.
 *
 *   node scripts/ui-compare.mjs > docs/ui-compare.md
 *
 * Pairs docs/screenshots/before/<page>.<theme>.<width>.jpg with
 * docs/screenshots/after/<page>.<theme>.<width>.jpg for every page, theme and
 * width present in the after set; a missing before shot is listed as missing.
 */
import { existsSync, readdirSync } from 'node:fs';

const AFTER = 'docs/screenshots/after';
const BEFORE = 'docs/screenshots/before';
const PAGES = ['overview', 'simulator', 'experiments', 'replay', 'robots', 'method', 'glossary', 'design'];
const files = new Set(readdirSync(AFTER));
const widths = [...new Set([...files].map((f) => Number(f.split('.')[2])).filter(Boolean))].sort((a, b) => b - a);

const out = ['# Before and after', '', 'Viewport screenshots (what a person sees on load), real data. Left: before the upgrade. Right: after.', ''];
for (const page of PAGES) {
  out.push(`## ${page[0].toUpperCase()}${page.slice(1)}`, '');
  out.push('| Theme · width | Before | After |', '|---|---|---|');
  for (const theme of ['light', 'dark']) {
    for (const w of widths) {
      const name = `${page}.${theme}.${w}.jpg`;
      if (!files.has(name)) continue;
      const before = existsSync(`${BEFORE}/${name}`) ? `![before](screenshots/before/${name})` : 'not captured';
      out.push(`| ${theme} · ${w} | ${before} | ![after](screenshots/after/${name}) |`);
    }
  }
  out.push('');
}
process.stdout.write(out.join('\n'));
