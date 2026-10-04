#!/usr/bin/env node
/**
 * Design gate (part of `npm run check`). Fails on:
 *   1. raw colour values (hex, rgb(), hsl()) anywhere in src/ outside the token file;
 *   2. Tailwind's default palette utilities (bg-white, text-gray-500, border-slate-200, ...);
 *   3. literal font-family names outside the token and font files.
 * Components must use tokens, so both themes stay in sync and only three fonts exist.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const ROOT = new URL('..', import.meta.url).pathname;
const TOKEN_FILES = new Set(['src/styles/tokens.css', 'src/styles/font-fallbacks.css']);
const SKIP = new Set(['src/api/schema.gen.ts']);
const RAW = /#[0-9a-fA-F]{6}\b|#[0-9a-fA-F]{8}\b|#[0-9a-fA-F]{3}\b(?![-\w])|\brgba?\(\s*\d|\bhsla?\(\s*\d/g;
const PALETTE =
  /\b(?:bg|text|border|ring|fill|stroke|from|via|to|outline|divide|decoration|shadow|accent|caret|placeholder)-(?:white|black|slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)(?:-\d{2,3})?\b/g;
const FONT = /font-family:\s*(?!var\()['"]?[A-Za-z]/g;

function* walk(dir) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) yield* walk(p);
    else if (/\.(tsx?|css|mjs)$/.test(name)) yield p;
  }
}

const hits = [];
for (const file of walk(join(ROOT, 'src'))) {
  const rel = relative(ROOT, file);
  if (SKIP.has(rel) || TOKEN_FILES.has(rel)) continue;
  readFileSync(file, 'utf8')
    .split('\n')
    .forEach((line, i) => {
      for (const [re, what] of [
        [RAW, 'raw colour'],
        [PALETTE, 'default Tailwind colour'],
        [FONT, 'literal font family'],
      ]) {
        for (const m of line.matchAll(re)) hits.push(`${rel}:${i + 1}: ${what} ${m[0]}  ${line.trim().slice(0, 80)}`);
      }
    });
}
if (hits.length) {
  console.error(`Design gate failed (${hits.length}):\n${hits.join('\n')}`);
  process.exit(1);
}
console.log('design gate: no raw colours, no default Tailwind colours, no stray fonts outside the token files');
