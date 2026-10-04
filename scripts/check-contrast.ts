/**
 * Contrast gate: WCAG 2.x contrast for every token pair the UI uses together,
 * in both themes, read from src/styles/tokens.css. Exits non-zero if any pair is
 * under its threshold (4.5:1 text, 3:1 large text, UI components and graphics).
 *
 * Translucent tokens (rgba borders and tints, the header bar) are composited over
 * the background they sit on before measuring. Gradients are checked stop by stop.
 * `color-mix(in oklab, ...)` cells (stat tints) are approximated by an sRGB mix of
 * the same proportions.
 *
 *   npx tsx scripts/check-contrast.ts                       # table + exit code
 *   npx tsx scripts/check-contrast.ts --md docs/evidence/contrast.md
 */
import { readFileSync, writeFileSync } from 'node:fs';

const css = readFileSync(new URL('../src/styles/tokens.css', import.meta.url), 'utf8');

/** Merge every block whose selector list matches `sel` (declaration order wins). */
function blocks(sel: RegExp): Record<string, string> {
  const out: Record<string, string> = {};
  const re = /([^{}]+)\{([^{}]*)\}/g;
  for (const m of css.matchAll(re)) {
    const selector = m[1]!.replace(/\/\*[\s\S]*?\*\//g, '').trim();
    if (!sel.test(selector)) continue;
    for (const d of m[2]!.matchAll(/--([a-z0-9-]+):\s*([^;]+);/g)) out[d[1]!] = d[2]!.replace(/\s+/g, ' ').trim();
  }
  return out;
}

const dark = blocks(/^:root,\s*\[data-theme="dark"\]$/);
const light = { ...dark, ...blocks(/^\[data-theme="light"\]$/) };

type RGBA = [number, number, number, number];

function parse(c: string): RGBA {
  const s = c.trim();
  const hex = s.match(/^#([0-9a-f]{6})$/i);
  if (hex) {
    const h = hex[1]!;
    return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16), 1];
  }
  const rgba = s.match(/^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*(?:,\s*([\d.]+))?\s*\)$/i);
  if (rgba) return [Number(rgba[1]), Number(rgba[2]), Number(rgba[3]), rgba[4] === undefined ? 1 : Number(rgba[4])];
  throw new Error(`not a colour: ${c}`);
}

/** Alpha-composite `top` over an opaque `under`. */
function over(top: RGBA, under: RGBA): RGBA {
  const a = top[3];
  return [top[0] * a + under[0] * (1 - a), top[1] * a + under[1] * (1 - a), top[2] * a + under[2] * (1 - a), 1];
}

function mix(a: RGBA, b: RGBA, pa: number): RGBA {
  return [a[0] * pa + b[0] * (1 - pa), a[1] * pa + b[1] * (1 - pa), a[2] * pa + b[2] * (1 - pa), 1];
}

function luminance([r, g, b]: RGBA): number {
  const f = (c: number) => {
    const s = c / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
}

export function contrast(a: RGBA, b: RGBA): number {
  const [l1, l2] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (l1 + 0.05) / (l2 + 0.05);
}

const stops = (v: string) => [...v.matchAll(/#[0-9a-f]{6}/gi)].map((m) => m[0]);

const TEXT = 4.5;
const LARGE = 3;
const UI = 3;

interface Check {
  theme: 'dark' | 'light';
  fg: string;
  bg: string;
  ratio: number;
  min: number;
  use: string;
}

function run(theme: 'dark' | 'light', t: Record<string, string>): Check[] {
  const tok = (k: string): RGBA => {
    const v = t[k];
    if (v === undefined) throw new Error(`${theme}: --${k} is not defined`);
    return parse(v);
  };
  const solid = (k: string, under: RGBA) => over(tok(k), under);
  const out: Check[] = [];
  const add = (fg: string, bg: string, f: RGBA, b: RGBA, min: number, use: string) => out.push({ theme, fg, bg, ratio: contrast(f, b), min, use });

  const surfaces = ['bg-canvas', 'bg-sunken', 'surface', 'surface-raised'] as const;
  for (const s of surfaces) {
    const b = tok(s);
    for (const [k, min, use] of [
      ['text', TEXT, 'body text'],
      ['text-muted', TEXT, 'secondary text'],
      ['text-subtle', TEXT, 'tertiary text, micro-labels'],
      ['accent-primary', TEXT, 'links, active nav, eyebrows, key figures'],
      ['accent-hot', TEXT, 'rose accent text'],
      ['success', TEXT, 'success text'],
      ['warn', TEXT, 'warning text'],
      ['danger', TEXT, 'error text'],
      ['info', TEXT, 'info text'],
      ['stat-1', TEXT, 'stat value'],
      ['stat-2', TEXT, 'stat value'],
      ['stat-3', TEXT, 'stat value'],
      ['stat-4', TEXT, 'stat value'],
      ['focus-ring', UI, 'focus indicator'],
      ['border-input', UI, 'form control edge'],
    ] as const) {
      add(`--${k}`, `--${s}`, solid(k, b), b, min, use);
    }
  }
  for (const s of ['surface', 'surface-raised'] as const) {
    const b = tok(s);
    for (const k of ['chart-1', 'chart-2', 'chart-3', 'chart-4']) add(`--${k}`, `--${s}`, tok(k), b, UI, 'chart series');
    add('--text-subtle', `--${s}`, tok('text-subtle'), b, UI, 'chart reference line');
  }

  // Badges and chips: solid text on its own tint over a panel.
  const surf = tok('surface');
  for (const [txt, tint] of [
    ['accent-primary', 'tint-primary'],
    ['success', 'tint-success'],
    ['warn', 'tint-warn'],
    ['danger', 'tint-danger'],
    ['info', 'tint-info'],
    ['accent-hot', 'tint-hot'],
  ] as const) {
    const b = over(tok(tint), surf);
    add(`--${txt}`, `--${tint} on --surface`, tok(txt), b, TEXT, 'badge / chip / active pill');
    add('--text', `--${tint} on --surface`, tok('text'), b, TEXT, 'text on a tinted row or tile');
    add('--text-muted', `--${tint} on --surface`, tok('text-muted'), b, TEXT, 'secondary text on a tinted row or tile');
  }
  // Stat cells: value on a 7% tint of its own colour.
  for (const k of ['stat-1', 'stat-2', 'stat-3', 'stat-4']) {
    const b = mix(tok(k), surf, 0.07);
    add(`--${k}`, `7% --${k} on --surface`, tok(k), b, TEXT, 'stat value on its cell');
    add('--text-muted', `7% --${k} on --surface`, tok('text-muted'), b, TEXT, 'stat label on its cell');
  }
  // Primary button and slider bubble: label on every gradient stop.
  for (const c of stops(t['button-primary'] ?? '')) add('--accent-on', `--button-primary stop ${c}`, tok('accent-on'), parse(c), TEXT, 'primary button label');
  add('--accent-on', '--accent-primary', tok('accent-on'), tok('accent-primary'), TEXT, 'label on accent fill (toggle knob, slider bubble)');
  // Gradient headline: every stop against the canvas, as large text.
  for (const c of stops(t['accent-gradient'] ?? '')) add(`gradient stop ${c}`, '--bg-canvas', parse(c), tok('bg-canvas'), LARGE, 'gradient headline (large text)');
  // Header bar: translucent over the canvas.
  const header = over(tok('header-bg'), tok('bg-canvas'));
  add('--text-muted', '--header-bg on --bg-canvas', tok('text-muted'), header, TEXT, 'nav links');
  add('--accent-primary', '--tint-primary on header', tok('accent-primary'), over(tok('tint-primary'), header), TEXT, 'active nav pill');
  // Arena graphics on the field.
  const field = tok('field-bg');
  for (const [k, use] of [
    ['trail-food', 'food trail and food patches'],
    ['trail-home', 'home scent'],
    ['robot-carry', 'robot carrying food'],
    ['pulse', 'message pulses'],
    ['nest', 'nest ring'],
    ['obstacle', 'walls'],
  ] as const) {
    add(`--${k}`, '--field-bg', tok(k), field, UI, use);
  }
  // A robot glyph stands out if its fill or its outline does (light fill on the dark
  // field; dark outline on the cream one).
  const glyph = [tok('robot-fill'), tok('robot-stroke')].sort((x, y) => contrast(y, field) - contrast(x, field))[0]!;
  add('robot glyph (fill or outline)', '--field-bg', glyph, field, UI, 'robots on the arena');
  add('--robot-stroke', '--robot-fill', tok('robot-stroke'), tok('robot-fill'), UI, 'robot outline against its own fill');
  return out;
}

const checks = [...run('dark', dark), ...run('light', light)];
const fails = checks.filter((c) => c.ratio < c.min);

const md = process.argv.includes('--md') ? process.argv[process.argv.indexOf('--md') + 1] : undefined;
for (const c of checks) {
  console.log(`${c.ratio >= c.min ? 'ok  ' : 'FAIL'} ${c.theme.padEnd(5)} ${c.fg.padEnd(24)} on ${c.bg.padEnd(34)} ${c.ratio.toFixed(2).padStart(6)}:1 (min ${c.min}) ${c.use}`);
}
console.log(`\n${checks.length - fails.length}/${checks.length} pairs pass`);

if (md) {
  const rows = checks.map((c) => `| ${c.theme} | \`${c.fg}\` | \`${c.bg}\` | ${c.ratio.toFixed(2)}:1 | ${c.min}:1 | ${c.ratio >= c.min ? 'pass' : '**FAIL**'} | ${c.use} |`);
  const minBy = (theme: string) => Math.min(...checks.filter((c) => c.theme === theme && c.min === TEXT).map((c) => c.ratio));
  writeFileSync(
    md,
    [
      '# Contrast report',
      '',
      `Generated by \`npx tsx scripts/check-contrast.ts --md ${md}\` from \`src/styles/tokens.css\` (WCAG 2.x relative luminance).`,
      'Thresholds: 4.5:1 for text, 3:1 for large text, UI components and graphics. Translucent tokens are composited over',
      'the surface they sit on; stat cells (a 7% `color-mix` in oklab) are approximated by an sRGB mix.',
      '',
      `**${checks.length - fails.length} of ${checks.length} pairs pass.** Lowest text pair: dark ${minBy('dark').toFixed(2)}:1, light ${minBy('light').toFixed(2)}:1.`,
      '',
      '| Theme | Foreground | Background | Ratio | Minimum | Result | Used for |',
      '|---|---|---|---:|---:|---|---|',
      ...rows,
      '',
    ].join('\n'),
  );
  console.log(`wrote ${md}`);
}
if (fails.length) process.exit(1);
