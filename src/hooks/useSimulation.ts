import { useCallback, useEffect, useRef, useState } from 'react';
import { SwarmEngine, type SimEvent, type Stats } from '../sim/engine';
import { makeConfig, type ConfigOverrides } from '../sim/params';
import { Recorder, type Keyframe, type RecordedEvent } from '../sim/store';

export interface History {
  /** Delivered bytes per tick, one-second running mean. */
  rxSmooth: number[];
  /** What the same deliveries would cost as float32, one-second mean. */
  fp32Smooth: number[];
  /** Transmitted kbit/s per robot, one-second mean (the model's demand). */
  demandKbps: number[];
  collected: number[];
  coverage: number[];
}

function emptyHistory(): History {
  return { rxSmooth: [], fp32Smooth: [], demandKbps: [], collected: [], coverage: [] };
}

const MAX_HISTORY = 30000;
/** Warm-up ticks per frame: 900 ticks take about half a second. */
const WARMUP_PER_FRAME = 30;

export interface SimHooks {
  afterStep?: (engine: SwarmEngine, stats: Stats, keyframe: Keyframe | null) => void;
  onEvent?: (e: RecordedEvent, engine: SwarmEngine) => void;
}

interface Options {
  preset: string;
  seed: number;
  overrides: ConfigOverrides;
  ticksPerFrame: number;
  running: boolean;
  keepHistory?: boolean;
  /** Ticks to simulate before the first frame (so trails already exist). */
  warmup?: number;
  hooks?: SimHooks;
}

interface Run {
  engine: SwarmEngine;
  recorder: Recorder;
}

/**
 * Owns a SwarmEngine and its animation loop. The engine object is held in
 * state but stepped in place outside React; React only sees throttled stats
 * (about 8 Hz), so the canvas runs at display rate without re-rendering the
 * page every frame. Every arena change goes through `apply`, which records it,
 * so runs stay replayable.
 */
export function useSimulation({ preset, seed, overrides, ticksPerFrame, running, keepHistory = true, warmup = 0, hooks }: Options) {
  const create = useCallback((): Run => {
    const engine = new SwarmEngine(makeConfig(preset, overrides), seed);
    return { engine, recorder: new Recorder(preset, seed, overrides) };
  }, [preset, seed, overrides]);

  const [run, setRun] = useState<Run>(create);
  const [builtFrom, setBuiltFrom] = useState(() => create);
  const [stats, setStats] = useState<Stats>(() => run.engine.stats);
  const [history, setHistory] = useState<History>(emptyHistory);
  const historyRef = useRef<History>(emptyHistory());
  const sumsRef = useRef({ rx: [0] as number[], fp: [0] as number[], tx: [0] as number[] });
  const listeners = useRef(new Set<() => void>());
  const hooksRef = useRef(hooks);
  useEffect(() => {
    hooksRef.current = hooks;
  });

  // Rebuild when the run's inputs change (derived during render, no effect).
  if (builtFrom !== create) {
    const next = create();
    setBuiltFrom(() => create);
    setRun(next);
    setStats(next.engine.stats);
    setHistory(emptyHistory());
  }

  const engine = run.engine;

  const notify = useCallback(() => {
    for (const fn of listeners.current) fn();
  }, []);

  const publish = useCallback(() => {
    setStats({ ...engine.stats });
    if (keepHistory) {
      const h = historyRef.current;
      setHistory({
        rxSmooth: h.rxSmooth.slice(),
        fp32Smooth: h.fp32Smooth.slice(),
        demandKbps: h.demandKbps.slice(),
        collected: h.collected.slice(),
        coverage: h.coverage.slice(),
      });
    }
  }, [engine, keepHistory]);

  const record = useCallback(
    (s: Stats) => {
      if (!keepHistory) return;
      const h = historyRef.current;
      const sums = sumsRef.current;
      const win = Math.max(1, engine.cfg.units.tickHz);
      sums.rx.push(sums.rx[sums.rx.length - 1]! + s.rxBytes);
      sums.fp.push(sums.fp[sums.fp.length - 1]! + s.fp32RxBytes);
      sums.tx.push(sums.tx[sums.tx.length - 1]! + s.txBytes);
      const k = sums.rx.length - 1;
      const w = Math.min(win, k);
      h.rxSmooth.push((sums.rx[k]! - sums.rx[k - w]!) / w);
      h.fp32Smooth.push((sums.fp[k]! - sums.fp[k - w]!) / w);
      const n = Math.max(1, engine.robots.length);
      // bytes per tick per robot -> kbit/s per robot
      h.demandKbps.push((((sums.tx[k]! - sums.tx[k - w]!) / w / n) * 8 * engine.cfg.units.tickHz) / 1000);
      h.collected.push(s.collected);
      h.coverage.push(s.coverage * 100);
      const extra = h.rxSmooth.length - MAX_HISTORY;
      if (extra > 0) {
        for (const key of Object.keys(h) as (keyof History)[]) h[key].splice(0, extra);
        sums.rx.splice(0, extra);
        sums.fp.splice(0, extra);
        sums.tx.splice(0, extra);
      }
    },
    [engine, keepHistory],
  );

  // New engine: start a fresh history.
  useEffect(() => {
    historyRef.current = emptyHistory();
    sumsRef.current = { rx: [0], fp: [0], tx: [0] };
    notify();
  }, [engine, notify]);

  const stepN = useCallback(
    (n: number) => {
      for (let i = 0; i < n; i++) {
        const s = engine.step();
        record(s);
        const k = run.recorder.afterStep(engine);
        hooksRef.current?.afterStep?.(engine, s, k);
      }
      notify();
    },
    [engine, notify, record, run],
  );

  const reset = useCallback(() => {
    const next = create();
    setRun(next);
    setStats(next.engine.stats);
    setHistory(emptyHistory());
  }, [create]);

  useEffect(() => {
    if (!running) return;
    let raf = 0;
    let last = 0;
    const loop = (t: number) => {
      stepN(ticksPerFrame);
      if (t - last > 120) {
        last = t;
        publish();
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(raf);
      publish();
    };
  }, [running, ticksPerFrame, stepN, publish]);

  // Display-only warm-up (the Overview hero): fast-forward in slices across
  // frames rather than blocking the first render. These ticks are not recorded,
  // so only use `warmup` for simulations that are never saved or replayed.
  useEffect(() => {
    if (warmup <= 0) return;
    let left = warmup;
    let raf = 0;
    const slice = () => {
      const n = Math.min(left, WARMUP_PER_FRAME);
      for (let i = 0; i < n; i++) engine.step();
      left -= n;
      notify();
      if (left > 0) raf = requestAnimationFrame(slice);
      else publish();
    };
    raf = requestAnimationFrame(slice);
    return () => cancelAnimationFrame(raf);
  }, [engine, warmup, notify, publish]);

  /** Apply and record an arena event (edit or live setting change). */
  const apply = useCallback(
    (event: SimEvent) => {
      const rec = run.recorder.apply(engine, event);
      hooksRef.current?.onEvent?.(rec, engine);
      notify();
      publish();
    },
    [engine, run, notify, publish],
  );

  const step = useCallback(
    (n: number) => {
      stepN(n);
      publish();
    },
    [stepN, publish],
  );

  const subscribe = useCallback((fn: () => void) => {
    listeners.current.add(fn);
    return () => {
      listeners.current.delete(fn);
    };
  }, []);

  return { engine, recorder: run.recorder, stats, history, step, reset, apply, subscribe, redraw: notify };
}
