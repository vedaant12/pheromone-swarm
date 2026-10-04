/**
 * Readability of the plain-language layer of Overview and Method.
 *
 * Scores body prose (paragraphs and list items). Expert detail inside a closed
 * <details> block, tables, code and figures are excluded: the brief asks that
 * the first reading is plain, with depth available on demand.
 * Targets: Flesch-Kincaid grade <= 9 and mean sentence length < 18 words.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, open, test } from './fixtures';
import { ROOT } from './harness';

const OUT = join(ROOT, 'docs', 'evidence', 'phase-5');

/** Syllables in one English word (heuristic, within about 1 per word of a dictionary). */
function syllables(word: string): number {
  const w = word.toLowerCase().replace(/[^a-z]/g, '');
  if (!w) return 0;
  if (w.length <= 3) return 1;
  const trimmed = w.replace(/(?:[^laeiouy]es|[^laeiouy]ed|[^laeiouy]e)$/, '').replace(/^y/, '');
  const groups = trimmed.match(/[aeiouy]{1,2}/g);
  return Math.max(1, groups ? groups.length : 1);
}

interface Score {
  page: string;
  sentences: number;
  words: number;
  wordsPerSentence: number;
  syllablesPerWord: number;
  fleschKincaidGrade: number;
  fleschReadingEase: number;
  longest: string[];
}

function score(page: string, blocks: string[]): Score {
  const sentences = blocks
    .flatMap((b) => b.replace(/\s+/g, ' ').split(/(?<=[.!?])\s+(?=[A-Z0-9"'“])/))
    .map((s) => s.trim())
    .filter((s) => s.split(' ').length >= 3);
  const words = sentences.flatMap((s) => s.split(/\s+/).filter((w) => /[a-z]/i.test(w)));
  const syl = words.reduce((a, w) => a + syllables(w), 0);
  const wps = words.length / sentences.length;
  const spw = syl / words.length;
  return {
    page,
    sentences: sentences.length,
    words: words.length,
    wordsPerSentence: +wps.toFixed(2),
    syllablesPerWord: +spw.toFixed(3),
    fleschKincaidGrade: +(0.39 * wps + 11.8 * spw - 15.59).toFixed(2),
    fleschReadingEase: +(206.835 - 1.015 * wps - 84.6 * spw).toFixed(1),
    longest: [...sentences].sort((a, b) => b.split(' ').length - a.split(' ').length).slice(0, 3),
  };
}

const results: Score[] = [];

for (const [path, name] of [
  ['/', 'Overview'],
  ['/method', 'Method'],
] as const) {
  test(`${name} reads at grade 9 or below`, async ({ page }) => {
    await open(page, path);
    const blocks = await page.evaluate(() => {
      const out: string[] = [];
      for (const el of document.querySelectorAll('main p, main li')) {
        if (el.closest('details:not([open]) > :not(summary)') || el.closest('table, figure, pre, code, [aria-hidden="true"], nav')) continue;
        if (el.querySelector('p, li')) continue; // only leaf blocks
        const t = (el as HTMLElement).innerText.trim();
        if (t.split(/\s+/).length >= 4) out.push(t);
      }
      return out;
    });
    const s = score(name, blocks);
    results.push(s);
    mkdirSync(OUT, { recursive: true });
    writeFileSync(join(OUT, `readability-${name.toLowerCase()}.json`), JSON.stringify(s, null, 2) + '\n');
    expect(s.sentences).toBeGreaterThan(10);
    expect(s.fleschKincaidGrade, JSON.stringify(s, null, 2)).toBeLessThanOrEqual(9);
    expect(s.wordsPerSentence, JSON.stringify(s, null, 2)).toBeLessThan(18);
  });
}
