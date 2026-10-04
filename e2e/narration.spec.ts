/**
 * Terminal narration: what a person does in the browser shows up, in order and
 * in plain English, in the backend's terminal.
 */
import { expect, newInteractions, open, PAGES, sessionId, test } from './fixtures';
import { interactions, records, terminalLines } from './harness';

/** Index of the first terminal line matching each pattern, in order; -1 when missing. */
function positions(lines: string[], patterns: RegExp[]): number[] {
  let from = 0;
  return patterns.map((re) => {
    const i = lines.findIndex((l, k) => k >= from && re.test(l));
    if (i >= 0) from = i + 1;
    return i;
  });
}

test('Simulator controls are narrated in the order they were pressed', async ({ page }) => {
  await open(page, '/simulator');
  const sid = await sessionId(page);
  const run = page.locator('[data-tour="run"]');
  await run.click();
  await page.waitForTimeout(700);
  await run.click();
  await page.getByRole('button', { name: /^Step/ }).click();
  await page.getByRole('button', { name: /^Restart/ }).click();

  const expected = [/^NAV\s+Opened page "Simulator"/, /^CLICK\s+Simulator -> "Run"/, /^CLICK\s+Simulator -> "Pause"/, /^CLICK\s+Simulator -> "Step"/, /^CLICK\s+Simulator -> "Restart"/];
  await expect.poll(() => positions(terminalLines(), expected).every((i) => i >= 0), { timeout: 5_000 }).toBe(true);
  const at = positions(terminalLines(), expected);
  expect([...at].sort((a, b) => a - b)).toEqual(at);

  // The same lines carry this browser session's id in the machine log.
  const mine = records(sid).filter((r) => r.cat === 'NAV' || r.cat === 'CLICK').map((r) => `${r.cat} ${r.msg}`);
  expect(mine.slice(0, 5).map((l) => l.split('  (')[0])).toEqual([
    'NAV Opened page "Simulator"',
    'CLICK Simulator -> "Run"',
    'CLICK Simulator -> "Pause"',
    'CLICK Simulator -> "Step"',
    'CLICK Simulator -> "Restart"',
  ]);
  // A run was registered with the backend and narrated as SIM, after the click that caused it.
  await expect.poll(() => terminalLines().some((l) => /^SIM\s+run_\w+ started/.test(l))).toBe(true);
  const lines = terminalLines();
  const clicked = lines.findIndex((l, i) => i >= at[0]! && /^CLICK\s+Simulator -> "Run"/.test(l));
  const started = lines.findIndex((l, i) => i >= at[0]! && /^SIM\s+run_\w+ started/.test(l));
  expect(clicked).toBeGreaterThanOrEqual(0);
  expect(clicked, 'CLICK "Run" is printed before the run it starts').toBeLessThan(started);
});

test('dragging a slider for 3 seconds prints exactly one SET line', async ({ page }) => {
  await open(page, '/simulator');
  const sid = await sessionId(page);
  const slider = page.getByRole('slider', { name: 'Robots' });
  const before = Number(await slider.inputValue());
  const box = (await slider.boundingBox())!;
  const min = Number(await slider.getAttribute('min'));
  const max = Number(await slider.getAttribute('max'));
  const xFor = (v: number) => box.x + 8 + ((v - min) / (max - min)) * (box.width - 16);
  const y = box.y + box.height / 2;
  const n0 = interactions(sid).length;

  await page.mouse.move(xFor(before), y);
  await page.mouse.down();
  // 30 moves over 3 s, wandering right then partly back.
  for (let k = 1; k <= 30; k++) {
    const v = before + Math.round(Math.sin((k / 30) * Math.PI * 0.8) * 30);
    await page.mouse.move(xFor(Math.min(max, v)), y, { steps: 2 });
    await page.waitForTimeout(100);
  }
  await page.mouse.up();
  const after = Number(await slider.inputValue());
  expect(after).not.toBe(before);

  const lines = await newInteractions(sid, n0);
  await page.waitForTimeout(1200); // any straggling batch would land by now
  const sets = interactions(sid)
    .slice(n0)
    .filter((r) => r.cat === 'SET' && r.msg.startsWith('Robots:'));
  expect(lines.length).toBeGreaterThan(0);
  expect(sets.map((r) => r.msg)).toEqual([`Robots: ${before} -> ${after}`]);
  expect(terminalLines()).toContain(`SET     Robots: ${before} -> ${after} | page=Simulator`);
});

test('keyboard shortcuts and canvas gestures are narrated', async ({ page }) => {
  await open(page, '/simulator');
  const sid = await sessionId(page);
  const n0 = records(sid).length;
  await page.locator('main h1').click(); // focus the page, not a control
  await page.keyboard.press('Space');
  await page.waitForTimeout(800);
  await page.keyboard.press('Space');
  await page.keyboard.press('s');
  // Wheel to zoom in, then drag to pan, on the arena.
  const arena = page.locator('canvas[aria-label^="Swarm arena"]');
  await arena.scrollIntoViewIfNeeded();
  const box = (await arena.boundingBox())!;
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  await page.mouse.move(cx, cy);
  await page.mouse.wheel(0, -400);
  await page.waitForTimeout(700);
  await page.mouse.down();
  await page.mouse.move(cx - 120, cy - 40, { steps: 8 });
  await page.mouse.up();
  await page.locator('main h1').click();
  await page.keyboard.press('r');

  const expected = [/^CLICK Simulator -> "Run".*Space key/, /^CLICK Simulator -> "Pause".*Space key/, /^CLICK Simulator -> "Step".*S key/, /^GESTURE Simulator -> zoomed the arena 1\.0x -> \d\.\dx \(wheel\)/, /^GESTURE Simulator -> panned the arena/, /^CLICK Simulator -> "Restart".*R key/];
  const mine = () => records(sid).slice(n0).filter((r) => r.cat === 'CLICK' || r.cat === 'GESTURE').map((r) => `${r.cat} ${r.msg}`);
  await expect.poll(() => expected.every((re) => mine().some((l) => re.test(l))), { timeout: 5_000 }).toBe(true);
  const at = expected.map((re) => mine().findIndex((l) => re.test(l)));
  expect([...at].sort((a, b) => a - b), mine().join('\n')).toEqual(at);

  // Replay keys: K plays, L jumps forward.
  await open(page, '/replay');
  await expect(page.getByTestId('verification')).toBeVisible({ timeout: 30_000 });
  const n1 = records(sid).length;
  await page.locator('main h1').click();
  await page.keyboard.press('k');
  await page.keyboard.press('k');
  await page.keyboard.press('l');
  const replay = () => records(sid).slice(n1).map((r) => `${r.cat} ${r.msg}`);
  await expect.poll(() => replay().some((l) => /^CLICK Replay -> "Play replay".*k key/.test(l)) && replay().some((l) => /^GESTURE Replay -> jumped to tick \d+/.test(l))).toBe(true);
});

test('the browser never sends events outside the schema, and bad ones are rejected with a reason', async ({ request }) => {
  const r = await request.post('/api/events', {
    data: { session_id: 's-e2etest', events: [{ t: 1, kind: 'click', page: 'Overview', control: 'x', secret: 'should not print' }] },
  });
  expect(r.ok()).toBe(true);
  await expect.poll(() => terminalLines().some((l) => l.startsWith('WARN') && l.includes('rejected a client event'))).toBe(true);
  expect(terminalLines().join('\n')).not.toContain('should not print');
});

// ---------------------------------------------------------------- every button

const SKIP = /^(delete|remove)\b|^run sweep|^download csv/i;

for (const p of PAGES) {
  test(`every button on ${p.name} is narrated`, async ({ page }) => {
    test.setTimeout(180_000);
    await open(page, p.path);
    const sid = await sessionId(page);
    const handles = await page.locator('main button, header button, main [role="tab"], main summary').elementHandles();
    const clicked: string[] = [];
    const silent: string[] = [];
    for (const h of handles) {
      const ok = await h.evaluate((el) => {
        if (!(el instanceof HTMLElement)) return false;
        const r = el.getBoundingClientRect();
        const on = el.getAttribute('aria-pressed') === 'true' || el.getAttribute('aria-checked') === 'true' || el.getAttribute('aria-selected') === 'true' || el.getAttribute('aria-current') === 'true';
        return el.isConnected && r.width > 0 && r.height > 0 && !(el as HTMLButtonElement).disabled && el.getAttribute('aria-disabled') !== 'true' && !on;
      });
      if (!ok) continue;
      const name = ((await h.getAttribute('aria-label')) ?? (await h.evaluate((el) => (el as HTMLElement).innerText))).replace(/\s+/g, ' ').trim();
      if (SKIP.test(name)) continue;
      const n0 = interactions(sid).length;
      try {
        await h.click({ timeout: 1_500 });
      } catch {
        continue; // covered by an overlay that the previous click opened
      }
      clicked.push(name);
      try {
        await newInteractions(sid, n0, 2_500);
      } catch {
        silent.push(name);
      }
      await page.keyboard.press('Escape');
      if (new URL(page.url()).pathname !== p.path) await open(page, p.path);
    }
    expect(clicked.length, 'clicked at least one control').toBeGreaterThan(0);
    expect(silent, `controls that pressed without a terminal line: ${silent.join(', ')}`).toEqual([]);
  });
}
