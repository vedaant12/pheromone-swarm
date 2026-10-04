/**
 * Run the TypeScript SwarmEngine headless and export per-tick JSON traces
 * that `python/tests/test_parity.py` replays against the Python port.
 *
 *   npx tsx scripts/export-trace.ts --all
 *   npx tsx scripts/export-trace.ts --preset corridor --seed 11 --ticks 2000 --out /tmp/t.json
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { BANDWIDTH_CASES, evaluateBandwidth } from '../src/sim/bandwidth';
import { SwarmEngine, type SimEvent } from '../src/sim/engine';
import { makeConfig, type ConfigOverrides } from '../src/sim/params';
import { loadParamsFromDisk, paramsSha256, REPO_ROOT } from '../src/sim/paramsNode';

const FIXTURES = join(REPO_ROOT, 'python', 'tests', 'fixtures');

export interface TraceCase {
  name: string;
  preset: string;
  seed: number;
  ticks: number;
  overrides: ConfigOverrides;
  /** Arena events, applied at the start of the given tick. */
  script?: { tick: number; event: SimEvent }[];
}

/** The cases the parity test expects. Keep in sync with python/tests/conftest.py. */
export const PARITY_CASES: TraceCase[] = [
  { name: 'foraging', preset: 'foraging', seed: 7, ticks: 3000, overrides: {} },
  { name: 'corridor', preset: 'corridor', seed: 11, ticks: 2000, overrides: {} },
  { name: 'scattered_q4', preset: 'scattered', seed: 3, ticks: 2000, overrides: { comms: { quantBits: 4, msgHz: 5 } } },
  { name: 'crowd', preset: 'crowd', seed: 5, ticks: 1500, overrides: {} },
  // Float32 frames over a congested 250 kbit/s radio: exercises drops and recruitment.
  { name: 'radio_f32', preset: 'crowd', seed: 9, ticks: 1500, overrides: { comms: { quantBits: 32 }, radio: { bitrateKbps: 250 } } },
  {
    name: 'events',
    preset: 'foraging',
    seed: 13,
    ticks: 2400,
    overrides: { radio: { bitrateKbps: 500 } },
    script: [
      { tick: 300, event: { kind: 'set', path: 'comms.quantBits', value: 4 } },
      { tick: 500, event: { kind: 'food', x: 60.5, y: 20.5, radius: 3, units: 2 } },
      { tick: 700, event: { kind: 'obstacle', x: 55, y: 40, radius: 4 } },
      { tick: 900, event: { kind: 'clear', x: 90, y: 30, radius: 10 } },
      { tick: 1100, event: { kind: 'spawn', x: 30.25, y: 60.75, heading: 1.25 } },
      { tick: 1300, event: { kind: 'set', path: 'radio.bitrateKbps', value: 100 } },
      { tick: 1600, event: { kind: 'set', path: 'comms.commsRadius', value: 25 } },
      { tick: 1800, event: { kind: 'set', path: 'comms.patchSize', value: 7 } },
      { tick: 2000, event: { kind: 'set', path: 'robot.speed', value: 0.3 } },
      { tick: 2200, event: { kind: 'set', path: 'radio.bitrateKbps', value: null } },
    ],
  },
];

/** The brief's headline parity check: 3 seeds x 2 swarm sizes. */
export const HEADLINE = { preset: 'foraging', seeds: [1, 2, 3], sizes: [10, 40], ticks: 2000 };

export function buildTrace(c: TraceCase) {
  const cfg = makeConfig(c.preset, c.overrides);
  const engine = new SwarmEngine(cfg, c.seed);
  const cells = cfg.grid.width * cfg.grid.height;
  const events = (c.script ?? []).map((s, seq) => ({ seq, tick: s.tick, event: s.event }));
  const ticks = [];
  for (let i = 0; i < c.ticks; i++) {
    for (const e of events) if (e.tick === engine.tick) engine.apply(e.event);
    const s = engine.step();
    let foodSum = 0;
    let homeSum = 0;
    for (let k = 0; k < cells; k++) {
      foodSum += engine.field.food[k]!;
      homeSum += engine.field.home[k]!;
    }
    ticks.push({
      tick: s.tick,
      foodSum,
      homeSum,
      foodMean: foodSum / cells,
      homeMean: homeSum / cells,
      collected: s.collected,
      trips: s.trips,
      coverage: s.coverage,
      foodRemaining: s.foodRemaining,
      msgs: s.msgs,
      txBytes: s.txBytes,
      rxBytes: s.rxBytes,
      droppedBytes: s.droppedBytes,
      recruited: s.recruited,
      digest: s.digest,
      crc: s.tick % 100 === 0 ? engine.stateDigest() : null,
      robots: engine.robots.map((r) => [r.x, r.y, r.heading, r.state === 'RETURN' ? 1 : 0]),
    });
  }
  return {
    meta: {
      name: c.name,
      preset: c.preset,
      seed: c.seed,
      ticks: c.ticks,
      overrides: c.overrides,
      events,
      paramsSha256: paramsSha256(),
      generator: 'ts',
      node: process.version,
    },
    ticks,
  };
}

export function buildHeadline() {
  const rows = [];
  for (const robots of HEADLINE.sizes) {
    for (const seed of HEADLINE.seeds) {
      const e = new SwarmEngine(makeConfig(HEADLINE.preset, { robots }), seed);
      for (let i = 0; i < HEADLINE.ticks; i++) e.step();
      rows.push({ robots, seed, coverage: e.stats.coverage, collected: e.stats.collected, bitsSent: e.stats.cumTxBytes * 8 });
    }
  }
  return { meta: { ...HEADLINE, paramsSha256: paramsSha256(), generator: 'ts' }, rows };
}

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

function main(): void {
  loadParamsFromDisk();
  mkdirSync(FIXTURES, { recursive: true });
  if (process.argv.includes('--all')) {
    for (const c of PARITY_CASES) {
      const t0 = performance.now();
      const out = join(FIXTURES, `trace_${c.name}.json`);
      writeFileSync(out, JSON.stringify(buildTrace(c)));
      console.log(`${c.name.padEnd(14)} ${c.ticks} ticks  ${(performance.now() - t0).toFixed(0)} ms`);
    }
    writeFileSync(join(FIXTURES, 'headline.json'), JSON.stringify(buildHeadline()));
    console.log('headline       3 seeds x 2 sizes');
    const bw = BANDWIDTH_CASES.map((input) => ({ input, output: evaluateBandwidth(input) }));
    writeFileSync(join(FIXTURES, 'bandwidth.json'), JSON.stringify({ meta: { paramsSha256: paramsSha256() }, cases: bw }));
    console.log(`bandwidth      ${bw.length} model cases`);
    return;
  }
  const overrides = arg('overrides');
  const c: TraceCase = {
    name: arg('name') ?? 'custom',
    preset: arg('preset') ?? 'foraging',
    seed: Number(arg('seed') ?? 1),
    ticks: Number(arg('ticks') ?? 1000),
    overrides: overrides ? (JSON.parse(overrides) as ConfigOverrides) : {},
  };
  const out = arg('out') ?? join(FIXTURES, `trace_${c.name}.json`);
  writeFileSync(out, JSON.stringify(buildTrace(c)));
  console.log(`wrote ${out}`);
}

main();
