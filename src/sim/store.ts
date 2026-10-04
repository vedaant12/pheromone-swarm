/**
 * Recording and replay.
 *
 * The engine is deterministic, so a recording does not store frames. It
 * stores the inputs (preset, seed, overrides) and an event log (arena edits
 * and live setting changes with the tick they were applied on), plus periodic
 * checkpoints: the CRC-32 of the full state every `KEYFRAME_EVERY` ticks.
 * Replay re-simulates from the inputs and checks every checkpoint, so a
 * replay is verified exact rather than assumed exact.
 *
 * Persistence lives in the backend (`POST /api/runs`, telemetry over the
 * WebSocket); this module is pure and also runs under Node.
 */
import { SwarmEngine, type EngineSnapshot, type SimEvent, type Stats } from './engine';
import { makeConfig, type ConfigOverrides } from './params';

const KEYFRAME_EVERY = 500;

export interface RecordedEvent {
  seq: number;
  tick: number;
  event: SimEvent;
}

export interface Keyframe {
  tick: number;
  crc: number;
  collected: number;
}

export interface RunInputs {
  preset: string;
  seed: number;
  overrides: ConfigOverrides;
  ticks: number;
  events: RecordedEvent[];
  keyframes: Keyframe[];
}

/** Records the event log and checkpoints of a live run. */
export class Recorder {
  readonly preset: string;
  readonly seed: number;
  readonly overrides: ConfigOverrides;
  readonly events: RecordedEvent[] = [];
  readonly keyframes: Keyframe[] = [];
  private seq = 0;

  constructor(preset: string, seed: number, overrides: ConfigOverrides) {
    this.preset = preset;
    this.seed = seed;
    this.overrides = JSON.parse(JSON.stringify(overrides)) as ConfigOverrides;
  }

  /** Apply an event to the engine and log it against the current tick. */
  apply(engine: SwarmEngine, event: SimEvent): RecordedEvent {
    engine.apply(event);
    const rec = { seq: this.seq++, tick: engine.tick, event };
    this.events.push(rec);
    return rec;
  }

  /** Call after every step; returns a checkpoint when one is due. */
  afterStep(engine: SwarmEngine): Keyframe | null {
    if (engine.tick % KEYFRAME_EVERY !== 0) return null;
    const k = { tick: engine.tick, crc: engine.stateDigest(), collected: engine.stats.collected };
    this.keyframes.push(k);
    return k;
  }

  inputs(engine: SwarmEngine): RunInputs {
    return {
      preset: this.preset,
      seed: this.seed,
      overrides: this.overrides,
      ticks: engine.tick,
      events: [...this.events],
      keyframes: [...this.keyframes],
    };
  }
}

export interface Verification {
  checked: number;
  mismatches: { tick: number; expected: number; got: number }[];
}

/** Seekable, verified deterministic replay. */
export class ReplayController {
  readonly run: RunInputs;
  readonly engine: SwarmEngine;
  readonly history: Stats[] = [];
  readonly verification: Verification = { checked: 0, mismatches: [] };
  private snapshots = new Map<number, EngineSnapshot>();
  private readonly every: number;
  private preparing: Promise<void> | null = null;
  private onProgress?: (fraction: number) => void;

  constructor(run: RunInputs, snapshotEvery = 250) {
    this.run = run;
    this.every = snapshotEvery;
    this.engine = new SwarmEngine(makeConfig(run.preset, run.overrides), run.seed);
  }

  /**
   * Simulate the whole run once, collecting stats, snapshots and checkpoint
   * verdicts. Idempotent: a second call (e.g. React StrictMode re-running an
   * effect) returns the same promise instead of simulating twice.
   */
  prepare(onProgress?: (fraction: number) => void): Promise<void> {
    if (onProgress) this.onProgress = onProgress;
    this.preparing ??= this.simulateAll();
    return this.preparing;
  }

  private async simulateAll(): Promise<void> {
    const e = this.engine;
    const expected = new Map(this.run.keyframes.map((k) => [k.tick, k.crc]));
    this.snapshots.set(0, e.snapshot());
    const slice = 400;
    while (e.tick < this.run.ticks) {
      const end = Math.min(this.run.ticks, e.tick + slice);
      while (e.tick < end) {
        this.applyEvents(e.tick);
        this.history.push(e.step());
        if (e.tick % this.every === 0) this.snapshots.set(e.tick, e.snapshot());
        const want = expected.get(e.tick);
        if (want !== undefined) {
          const got = e.stateDigest();
          this.verification.checked++;
          if (got !== want) this.verification.mismatches.push({ tick: e.tick, expected: want, got });
        }
      }
      this.onProgress?.(e.tick / Math.max(1, this.run.ticks));
      await new Promise((r) => setTimeout(r, 0));
    }
  }

  private applyEvents(tick: number): void {
    for (const ev of this.run.events) if (ev.tick === tick) this.engine.apply(ev.event);
  }

  /** Put the engine in the state it had after `tick` steps. */
  seek(tick: number): void {
    const target = Math.max(0, Math.min(this.run.ticks, Math.round(tick)));
    const e = this.engine;
    if (target < e.tick || target - e.tick > this.every) {
      let k = Math.floor(target / this.every) * this.every;
      while (k > 0 && !this.snapshots.has(k)) k -= this.every;
      const snap = this.snapshots.get(k);
      if (!snap) throw new Error(`No snapshot at or before tick ${target}`);
      e.restore(snap);
    }
    while (e.tick < target) {
      this.applyEvents(e.tick);
      e.step();
    }
  }
}
