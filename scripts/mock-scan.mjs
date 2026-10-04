/**
 * Final mock sweep (the Phase 0 grep from AUDIT.md, made into a gate).
 *
 *   node scripts/mock-scan.mjs
 *
 * Searches source for words that signal mock or placeholder data. Exits 1 on
 * any hit outside tests and fixtures, unless the line matches an allow-list
 * entry below, each of which says why it is not mock data.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const DIRS = ['src', 'python/sim', 'python/api', 'scripts', 'e2e'];
const EXT = /\.(ts|tsx|py|mjs)$/;
const PATTERN = /mock|fake|dummy|placeholder|lorem|hardcod|sample data|TODO|FIXME/i;
// Tests, labelled fixtures and the two gate scripts (which list the words they look for) are skipped.
const SKIP_PATH = /\.test\.|\/tests?\/|\/fixtures?\/|scripts\/(mock-scan|check-colors)\.mjs$/;

const ALLOW = [
  { re: /\splaceholder="[^"]*"/, why: 'an input hint attribute, not data' },
  { re: /placeholder:text-/, why: 'Tailwind style for input hint text' },
  { re: /^e2e\/pages\.spec\.ts:.*(mock|placeholder)/i, why: 'the e2e check that asserts no mock text is shown' },
];

function* walk(dir) {
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules' || name === '__pycache__' || name.startsWith('.')) continue;
    const p = join(dir, name);
    if (statSync(p).isDirectory()) yield* walk(p);
    else if (EXT.test(name)) yield p;
  }
}

const hits = [];
const allowed = [];
for (const d of DIRS) {
  for (const file of walk(join(ROOT, d))) {
    const rel = relative(ROOT, file);
    if (SKIP_PATH.test(rel)) continue;
    readFileSync(file, 'utf8')
      .split('\n')
      .forEach((line, i) => {
        if (!PATTERN.test(line)) return;
        const where = `${rel}:${i + 1}: ${line.trim()}`;
        const ok = ALLOW.find((a) => a.re.test(line) || a.re.test(where));
        (ok ? allowed : hits).push(ok ? `${where}  [allowed: ${ok.why}]` : where);
      });
  }
}

for (const a of allowed) console.log(a);
if (hits.length) {
  console.error(`\nmock-scan: ${hits.length} unexplained hit(s):`);
  for (const h of hits) console.error(`  ${h}`);
  process.exit(1);
}
console.log(`mock-scan: no mock or placeholder data (${allowed.length} allowed hits, each explained above)`);
