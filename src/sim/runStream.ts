/**
 * Streams one interactive run to the backend.
 *
 * `POST /api/runs` registers the run (preset, seed, overrides, platform) when
 * the first tick is simulated; per-tick rows, CRC checkpoints and arena events
 * are batched and sent over `/api/stream` every ~500 ms (queued by the stream
 * client if the socket is down); `finish()` closes the run.
 */
import { api, errorMessage } from '../api/client';
import { stream } from '../api/stream';
import type { Stats } from './engine';
import type { ConfigOverrides } from './params';
import type { Keyframe, RecordedEvent } from './store';

export interface RunMeta {
  preset: string;
  seed: number;
  robots: number;
  platformId: string | null;
  overrides: ConfigOverrides;
}

export type RunStreamState = 'idle' | 'registering' | 'live' | 'failed' | 'closed';

const FLUSH_MS = 500;
const FLUSH_ROWS = 4000;

export class RunStreamer {
  runId: string | null = null;
  state: RunStreamState = 'idle';
  error: string | null = null;
  lastTick = 0;
  private rows: number[][] = [];
  private keyframes: Keyframe[] = [];
  private events: RecordedEvent[] = [];
  private lastFlush = 0;
  /** Read when the run registers, so settings chosen before the first tick are included. */
  private readonly meta: () => RunMeta;
  private readonly onChange: () => void;

  constructor(meta: () => RunMeta, onChange: () => void) {
    this.meta = meta;
    this.onChange = onChange;
  }

  private set(state: RunStreamState, error: string | null = null): void {
    this.state = state;
    this.error = error;
    this.onChange();
  }

  /** Register the run (idempotent). Rows produced meanwhile are buffered. */
  register(): void {
    if (this.state !== 'idle') return;
    this.set('registering');
    const meta = this.meta();
    api
      .createRun({
        preset: meta.preset,
        seed: meta.seed,
        robots: meta.robots,
        platform_id: meta.platformId,
        // The swarm size travels as `robots`; overrides carry physics groups only.
        overrides: Object.fromEntries(Object.entries(meta.overrides).filter(([k]) => k !== 'robots')),
      })
      .then((r) => {
        if (this.state !== 'registering') return;
        this.runId = r.run_id;
        this.set('live');
        this.flush(true);
      })
      .catch((e: unknown) => this.set('failed', errorMessage(e)));
  }

  row(s: Stats): void {
    this.lastTick = s.tick;
    this.rows.push([s.tick, s.txBytes, s.rxBytes, s.droppedBytes, s.msgs, s.collected, s.coverage, s.avgDegree, s.recruited]);
    if (this.rows.length >= FLUSH_ROWS || performance.now() - this.lastFlush > FLUSH_MS) this.flush();
  }

  keyframe(k: Keyframe): void {
    this.keyframes.push(k);
  }

  event(e: RecordedEvent): void {
    this.events.push(e);
    this.flush(true);
  }

  flush(force = false): void {
    if (!this.runId || this.state !== 'live') return;
    if (!force && performance.now() - this.lastFlush < FLUSH_MS && this.rows.length < FLUSH_ROWS) return;
    this.lastFlush = performance.now();
    if (!this.rows.length && !this.keyframes.length && !this.events.length) return;
    const ok = stream.send({ type: 'telemetry', run_id: this.runId, rows: this.rows, keyframes: this.keyframes, events: this.events });
    if (!ok) this.set('failed', 'The connection queue is full; telemetry for this run is incomplete.');
    this.rows = [];
    this.keyframes = [];
    this.events = [];
  }

  /** Close the run: flush and send `run_state: finished`. */
  finish(): void {
    if (this.state === 'closed') return;
    if (this.state === 'live' && this.runId) {
      this.flush(true);
      stream.send({ type: 'run_state', run_id: this.runId, state: 'finished', tick: this.lastTick });
    }
    this.set('closed');
  }

  pause(): void {
    if (this.state === 'live' && this.runId) {
      this.flush(true);
      stream.send({ type: 'run_state', run_id: this.runId, state: 'paused', tick: this.lastTick });
    }
  }

  async save(name: string): Promise<void> {
    if (!this.runId) throw new Error('This run has not been registered with the backend yet.');
    this.flush(true);
    await api.patchRun(this.runId, { name, saved: true });
  }
}
