/**
 * Real data, end to end: runs survive a backend restart and replay exactly,
 * the platform selector drives the model, and figures on screen match the API.
 */
import { expect, open, sessionId, test } from './fixtures';
import { api, restartBackend, terminalLines } from './harness';

interface CommsPreset {
  robot_id: string;
  label: string;
  comms_radius_cells: number;
  bitrate_kbps: number | null;
}
interface Bandwidth {
  patch_bits: number;
  utilisation_pct: number | null;
}
interface ParamsDoc {
  params: { comms: { patchSize: number; msgHz: number; quantBits: number } };
}

const pct = (v: number) => `${v.toFixed(v < 10 ? 2 : 1)}%`;

test('a recorded run survives a backend restart and replays exactly', async ({ page }) => {
  test.setTimeout(150_000);
  await open(page, '/simulator');
  // Run fast so the run crosses at least two 500-tick checkpoints.
  await page.getByRole('radio', { name: /64/ }).first().click();
  await page.locator('[data-tour="run"]').click();
  const status = page.getByTestId('run-status');
  await expect(status).toContainText(/recording to run_\w+/);
  const runId = (await status.innerText()).match(/run_\w+/)![0];
  await expect.poll(async () => Number((await page.getByTestId('stat-tick').innerText()).replace(/\D/g, '')), { timeout: 60_000 }).toBeGreaterThan(1200);
  await page.locator('[data-tour="run"]').click();
  // Milestones are narrated as plain sentences.
  await expect.poll(() => terminalLines().some((l) => new RegExp(`^STATS\\s+${runId} at tick 500: \\d+ of \\d+ food delivered, \\d+% of the arena explored`).test(l))).toBe(true);
  await page.getByRole('button', { name: /^Save run/ }).click();
  await expect(page.getByText(new RegExp(`Saved ${runId}`))).toBeVisible();
  // Leaving the page closes the run and flushes its telemetry.
  await page.getByRole('link', { name: 'Replay' }).first().click();
  await expect.poll(() => terminalLines().some((l) => l.includes(`${runId} finished`) || l.includes(`${runId} paused`))).toBe(true);
  const before = await api<{ ticks: number; saved: boolean }>(`/api/runs/${runId}`);
  expect(before.saved).toBe(true);

  await restartBackend();

  const after = await api<{ ticks: number; saved: boolean; keyframes: unknown[] }>(`/api/runs/${runId}`);
  expect(after.ticks).toBe(before.ticks);
  expect(after.saved).toBe(true);
  expect(after.keyframes.length).toBeGreaterThanOrEqual(2);

  await page.goto(`/replay?run=${runId}`);
  await expect(page.getByTestId('verification')).toContainText(/Verified: the replay matches the recording at all \d+ checkpoints/, { timeout: 60_000 });
});

test('the platform selector sets comms radius and the radio budget from the catalogue', async ({ page }) => {
  const { comms } = await api<{ comms: CommsPreset[] }>('/api/presets');
  const { params } = await api<ParamsDoc>('/api/params');
  const cf = comms.find((c) => c.robot_id === 'crazyflie-2-1')!;
  const other = comms.find((c) => c.bitrate_kbps !== null && c.comms_radius_cells !== cf.comms_radius_cells && c.bitrate_kbps !== cf.bitrate_kbps)!;
  const model = async (id: string) =>
    api<Bandwidth>(`/api/bandwidth?bit_depth=${params.comms.quantBits}&patch_size=${params.comms.patchSize}&msg_hz=${params.comms.msgHz}&neighbours=0&platform_id=${id}`);

  await open(page, '/simulator');
  const sid = await sessionId(page);
  const select = page.locator('#platform');

  for (const p of [cf, other]) {
    await select.selectOption(p.robot_id);
    await expect(page.getByTestId('platform-radius')).toHaveText(`${p.comms_radius_cells.toFixed(0)} cells`);
    await expect(page.getByRole('slider', { name: 'Comms radius' })).toHaveValue(String(p.comms_radius_cells));
    const m = await model(p.robot_id);
    const headline = page.getByTestId('headline');
    await expect(headline).toContainText(p.label);
    await expect(headline).toContainText(pct(m.utilisation_pct!));
  }
  await expect
    .poll(() => terminalLines().some((l) => l.startsWith(`SET     Robot platform: ${cf.label} -> ${other.label}  (comms radius ${other.comms_radius_cells} cells, budget ${other.bitrate_kbps} kbit/s nominal)`)))
    .toBe(true);
  // A run started now is labelled with the selected platform.
  await page.locator('[data-tour="run"]').click();
  await expect.poll(() => terminalLines().some((l) => /^SIM\s+run_\w+ started/.test(l) && l.endsWith(`platform=${other.label}`))).toBe(true);
  await page.locator('[data-tour="run"]').click();
  expect(sid).toMatch(/^s-/);
});

test('Overview figures match the backend bandwidth model', async ({ page }) => {
  const { params } = await api<ParamsDoc>('/api/params');
  const q = (bits: number) => `/api/bandwidth?bit_depth=${bits}&patch_size=${params.comms.patchSize}&msg_hz=${params.comms.msgHz}&neighbours=0`;
  const f32 = await api<Bandwidth>(q(32));
  const b8 = await api<Bandwidth>(q(8));
  await open(page, '/');
  const claim = page.getByRole('region', { name: 'The short answer' });
  await expect(claim).toContainText(`${f32.patch_bits / 8} bytes`);
  await expect(claim).toContainText(`${b8.patch_bits / 8} bytes`);
});

test('Robots page lists every catalogue robot with its sources', async ({ page }) => {
  const robots = await api<{ items: { id: string; name: string }[] } | { id: string; name: string }[]>('/api/robots');
  const list = Array.isArray(robots) ? robots : robots.items;
  await open(page, '/robots');
  const rows = page.locator('main table tbody tr');
  await expect(rows).toHaveCount(list.length);
  for (const r of list) await expect(page.locator('main table')).toContainText(r.name);
});

test('a sweep started in the UI runs on the server and its table matches the API', async ({ page }) => {
  test.setTimeout(150_000);
  await open(page, '/experiments');
  await page.getByRole('button', { name: /^Run sweep/ }).click();
  await expect.poll(() => terminalLines().some((l) => /^SWEEP\s+sweep_\w+ finished/.test(l)), { timeout: 120_000 }).toBe(true);
  const id = terminalLines()
    .filter((l) => /^SWEEP\s+sweep_\w+ finished/.test(l))
    .at(-1)!
    .match(/sweep_\w+/)![0];
  const sweep = await api<{ results: { robots: number; bit_depth: number; metrics: { collected: number } | null }[] }>(`/api/sweeps/${id}`);
  const table = page.locator('main table').first();
  await expect(table).toBeVisible({ timeout: 20_000 });
  const n = sweep.results[0]!.robots;
  const b = sweep.results[0]!.bit_depth;
  const group = sweep.results.filter((r) => r.robots === n && r.bit_depth === b).map((r) => r.metrics!.collected);
  const mean = group.reduce((a, x) => a + x, 0) / group.length;
  const row = table.locator('tbody tr').filter({ has: page.locator('td').first().getByText(String(n), { exact: true }) }).filter({ hasText: b === 32 ? 'float32' : `${b}-bit` });
  await expect(row).toContainText(mean.toFixed(1));
});
