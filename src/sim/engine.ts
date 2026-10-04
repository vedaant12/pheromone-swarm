/**
 * SwarmEngine: one deterministic simulation of a foraging swarm that
 * coordinates through two pheromone fields.
 *
 * Tick order (identical in `python/sim/engine.py`):
 *   0. apply queued arena events for this tick (edits, live setting changes)
 *   1. neighbour discovery on current positions
 *   2. communication: build frames, share the radio channel, deliver
 *   3. robots sense, steer (using what they received), move, pick up /
 *      deliver / deposit, in id order
 *   4. nest emits home scent
 *   5. both fields diffuse and decay
 *   6. stats
 *
 * A run is fully reproduced by (sim_params.json, overrides, seed, event log).
 */
import { commsTick, emptyCommsTick, type CommsTick } from './baseline';
import { crc32 } from './crc32';
import { PheromoneField } from './field';
import { SpatialHash } from './neighbours';
import { makeConfig, type ConfigOverrides, type SimConfig } from './params';
import { Mulberry32 } from './rng';
import { spawnRobots, stepRobot, type Robot } from './robots';
import { buildWorld, discCells, type World } from './world';

/** Seed offset for the channel RNG, so radio losses never perturb behaviour draws. */
const CHANNEL_SEED_XOR = 0x9e3779b9;

/** Settings that may change during a run (recorded as `set` events). */
export const LIVE_SETTINGS = [
  'comms.commsRadius',
  'comms.quantBits',
  'comms.msgHz',
  'comms.patchSize',
  'robot.speed',
  'radio.bitrateKbps',
] as const;
type LiveSetting = (typeof LIVE_SETTINGS)[number];

/** Arena events. Applied at the start of the tick they are recorded on. */
export type SimEvent =
  | { kind: 'set'; path: LiveSetting; value: number | null }
  | { kind: 'food'; x: number; y: number; radius: number; units: number }
  | { kind: 'obstacle'; x: number; y: number; radius: number }
  | { kind: 'clear'; x: number; y: number; radius: number }
  | { kind: 'spawn'; x: number; y: number; heading: number };

export interface Stats {
  tick: number;
  collected: number;
  trips: number;
  /** Mean round-trip length in ticks over completed trips. */
  avgTrip: number;
  /** Fraction of free cells visited by at least one robot. */
  coverage: number;
  /** Total food-channel pheromone on the grid. */
  trailMass: number;
  /** Total home-channel pheromone on the grid. */
  homeMass: number;
  foodRemaining: number;
  /** Food delivered per robot per 1000 ticks. */
  efficiency: number;
  returning: number;
  /** Searching robots that turned toward a neighbour's food report this tick. */
  recruited: number;
  // Measured communication, this tick.
  msgs: number;
  txBytes: number;
  rxBytes: number;
  droppedBytes: number;
  fp32RxBytes: number;
  /** Mean neighbours per robot. */
  avgDegree: number;
  /** Delivered kilobits per second at the configured tick rate. */
  kbps: number;
  cumTxBytes: number;
  cumRxBytes: number;
  cumDroppedBytes: number;
  digest: number;
}

export interface EngineSnapshot {
  tick: number;
  cfg: SimConfig;
  rngState: number;
  channelRngState: number;
  food: Float64Array;
  home: Float64Array;
  foodStock: Int32Array;
  obstacle: Uint8Array;
  freeCells: number;
  visited: Uint8Array;
  robots: Robot[];
  counters: [number, number, number, number, number, number];
}

export class SwarmEngine {
  cfg: SimConfig;
  readonly seed: number;
  readonly world: World;
  field: PheromoneField;
  robots: Robot[];
  visited: Uint8Array;
  tick = 0;
  stats: Stats;
  comms: CommsTick = emptyCommsTick();
  neighbours: number[][] = [];
  /** Last message each robot put on the air, by robot id (for inspection). */
  lastMessage: (Uint8Array | null)[] = [];

  private rng: Mulberry32;
  private channelRng: Mulberry32;
  private hash: SpatialHash;
  private collected = 0;
  private trips = 0;
  private tripTicks = 0;
  private cumTx = 0;
  private cumRx = 0;
  private cumDropped = 0;
  private recruitedNow = 0;

  constructor(cfg: SimConfig, seed: number) {
    this.cfg = cfg;
    this.seed = seed >>> 0;
    this.rng = new Mulberry32(this.seed);
    this.channelRng = new Mulberry32((this.seed ^ CHANNEL_SEED_XOR) >>> 0);
    this.world = buildWorld(cfg);
    this.field = new PheromoneField(cfg.grid.width, cfg.grid.height);
    this.visited = new Uint8Array(cfg.grid.width * cfg.grid.height);
    this.robots = spawnRobots(cfg, this.rng);
    this.hash = new SpatialHash(cfg.grid.width, cfg.grid.height, cfg.comms.commsRadius);
    for (const r of this.robots) this.visited[Math.floor(r.y) * this.world.width + Math.floor(r.x)] = 1;
    this.stats = this.computeStats();
  }

  static fromPreset(preset?: string, seed = 1, overrides: ConfigOverrides = {}): SwarmEngine {
    return new SwarmEngine(makeConfig(preset, overrides), seed);
  }

  /** Apply one arena event now (at the boundary before the next tick). */
  apply(ev: SimEvent): void {
    const W = this.world.width;
    const H = this.world.height;
    switch (ev.kind) {
      case 'set': {
        const [group, key] = ev.path.split('.') as [keyof SimConfig, string];
        const next = { ...(this.cfg[group] as Record<string, unknown>), [key]: ev.value };
        this.cfg = { ...this.cfg, [group]: next };
        if (ev.path === 'comms.commsRadius') this.hash = new SpatialHash(W, H, this.cfg.comms.commsRadius);
        break;
      }
      case 'food':
        for (const i of discCells(W, H, ev.x, ev.y, ev.radius)) if (!this.world.obstacle[i]) this.world.foodStock[i]! += ev.units;
        break;
      case 'obstacle': {
        const occupied = new Set(this.robots.map((r) => Math.floor(r.y) * W + Math.floor(r.x)));
        const nest = new Set(this.world.nestCells);
        for (const i of discCells(W, H, ev.x, ev.y, ev.radius)) {
          if (this.world.obstacle[i] || occupied.has(i) || nest.has(i)) continue;
          this.world.obstacle[i] = 1;
          this.world.foodStock[i] = 0;
          this.field.food[i] = 0;
          this.field.home[i] = 0;
          if (this.visited[i]) this.visited[i] = 0;
          this.world.freeCells -= 1;
        }
        break;
      }
      case 'clear':
        for (const i of discCells(W, H, ev.x, ev.y, ev.radius)) {
          this.field.food[i] = 0;
          this.field.home[i] = 0;
        }
        break;
      case 'spawn': {
        const x = Math.min(W - 1e-6, Math.max(0, ev.x));
        const y = Math.min(H - 1e-6, Math.max(0, ev.y));
        const cell = Math.floor(y) * W + Math.floor(x);
        if (this.world.obstacle[cell]) break;
        this.robots.push({
          id: this.robots.length,
          x,
          y,
          heading: ev.heading,
          state: 'SEARCH',
          trail: 0,
          pickupDist: 0,
          bestProgress: 0,
          detour: 0,
          seq: 0,
          tripStart: this.tick,
        });
        this.visited[cell] = 1;
        break;
      }
    }
    this.stats = this.computeStats();
  }

  step(): Stats {
    const cfg = this.cfg;
    const t = this.tick;

    this.neighbours = this.hash.neighbours(this.robots, cfg.comms.commsRadius);
    this.comms = commsTick(cfg, this.field, this.robots, this.neighbours, t, this.channelRng);
    this.cumTx += this.comms.txBytes;
    this.cumRx += this.comms.rxBytes;
    this.cumDropped += this.comms.droppedBytes;
    for (const m of this.comms.sent) this.lastMessage[m.id] = m.bytes;

    const c = this.comms;
    let recruited = 0;
    for (let i = 0; i < this.robots.length; i++) {
      const ev = stepRobot(this.robots[i]!, cfg, this.world, this.field, this.visited, this.rng, t, {
        mean: c.recruitMean[i]!,
        x: c.recruitX[i]!,
        y: c.recruitY[i]!,
      });
      recruited += ev.recruited;
      if (ev.delivered) {
        this.collected += ev.delivered;
        this.trips++;
        this.tripTicks += ev.tripTicks;
      }
    }
    this.recruitedNow = recruited;
    this.field.emitNest(this.world, cfg.deposit.nestEmit, cfg.fields.home.max);
    this.field.step(cfg, this.world);

    this.tick = t + 1;
    this.stats = this.computeStats();
    return this.stats;
  }

  private computeStats(): Stats {
    const W = this.world;
    let visited = 0;
    for (let i = 0; i < this.visited.length; i++) visited += this.visited[i]!;
    let trail = 0;
    let home = 0;
    let stock = 0;
    for (let i = 0; i < this.field.food.length; i++) {
      trail += this.field.food[i]!;
      home += this.field.home[i]!;
      stock += W.foodStock[i]!;
    }
    let degree = 0;
    for (const n of this.neighbours) degree += n.length;
    const nR = this.robots.length;
    const c = this.comms;
    return {
      tick: this.tick,
      collected: this.collected,
      trips: this.trips,
      avgTrip: this.trips > 0 ? this.tripTicks / this.trips : 0,
      coverage: W.freeCells > 0 ? visited / W.freeCells : 0,
      trailMass: trail,
      homeMass: home,
      foodRemaining: stock,
      efficiency: this.tick > 0 && nR > 0 ? (this.collected / (nR * this.tick)) * 1000 : 0,
      returning: this.robots.reduce((a, r) => a + (r.state === 'RETURN' ? 1 : 0), 0),
      recruited: this.recruitedNow,
      msgs: c.msgs,
      txBytes: c.txBytes,
      rxBytes: c.rxBytes,
      droppedBytes: c.droppedBytes,
      fp32RxBytes: c.fp32RxBytes,
      avgDegree: nR > 0 ? degree / nR : 0,
      kbps: (c.rxBytes * this.cfg.units.tickHz * 8) / 1000,
      cumTxBytes: this.cumTx,
      cumRxBytes: this.cumRx,
      cumDroppedBytes: this.cumDropped,
      digest: c.digest,
    };
  }

  /**
   * CRC-32 of the complete simulation state: both fields, the food stock and
   * every robot (position, heading, state). Python computes the same number
   * with `zlib.crc32` over the same bytes, which is how replays are verified.
   */
  stateDigest(): number {
    let crc = crc32(new Uint8Array(this.field.food.buffer, this.field.food.byteOffset, this.field.food.byteLength));
    crc = crc32(new Uint8Array(this.field.home.buffer, this.field.home.byteOffset, this.field.home.byteLength), crc);
    crc = crc32(new Uint8Array(this.world.foodStock.buffer, this.world.foodStock.byteOffset, this.world.foodStock.byteLength), crc);
    const rb = new Uint8Array(this.robots.length * 25);
    const dv = new DataView(rb.buffer);
    this.robots.forEach((r, i) => {
      dv.setFloat64(i * 25, r.x, true);
      dv.setFloat64(i * 25 + 8, r.y, true);
      dv.setFloat64(i * 25 + 16, r.heading, true);
      dv.setUint8(i * 25 + 24, r.state === 'RETURN' ? 1 : 0);
    });
    return crc32(rb, crc);
  }

  snapshot(): EngineSnapshot {
    return {
      tick: this.tick,
      cfg: JSON.parse(JSON.stringify(this.cfg)) as SimConfig,
      rngState: this.rng.getState(),
      channelRngState: this.channelRng.getState(),
      food: this.field.food.slice(),
      home: this.field.home.slice(),
      foodStock: this.world.foodStock.slice(),
      obstacle: this.world.obstacle.slice(),
      freeCells: this.world.freeCells,
      visited: this.visited.slice(),
      robots: this.robots.map((r) => ({ ...r })),
      counters: [this.collected, this.trips, this.tripTicks, this.cumTx, this.cumRx, this.cumDropped],
    };
  }

  restore(s: EngineSnapshot): void {
    this.tick = s.tick;
    this.cfg = JSON.parse(JSON.stringify(s.cfg)) as SimConfig;
    this.hash = new SpatialHash(this.cfg.grid.width, this.cfg.grid.height, this.cfg.comms.commsRadius);
    this.rng.setState(s.rngState);
    this.channelRng.setState(s.channelRngState);
    this.field.food = s.food.slice();
    this.field.home = s.home.slice();
    this.world.foodStock.set(s.foodStock);
    this.world.obstacle.set(s.obstacle);
    this.world.freeCells = s.freeCells;
    this.visited = s.visited.slice();
    this.robots = s.robots.map((r) => ({ ...r }));
    [this.collected, this.trips, this.tripTicks, this.cumTx, this.cumRx, this.cumDropped] = s.counters;
    this.comms = emptyCommsTick(this.robots.length);
    this.neighbours = [];
    this.lastMessage = [];
    this.recruitedNow = 0;
    this.stats = this.computeStats();
  }
}

/** Run a simulation without rendering. Returns the per-tick stats history. */
export function runHeadless(
  cfg: SimConfig,
  seed: number,
  ticks: number,
  onTick?: (engine: SwarmEngine, stats: Stats) => void,
): Stats[] {
  const engine = new SwarmEngine(cfg, seed);
  const history: Stats[] = [];
  for (let i = 0; i < ticks; i++) {
    const s = engine.step();
    history.push(s);
    onTick?.(engine, s);
  }
  return history;
}
