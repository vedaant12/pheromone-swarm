/**
 * Numbers used in plain-language prose. Every figure is computed here from the
 * loaded parameters, the robot catalogue, a real headless simulation, or a
 * saved sweep, so the words can never contradict the app.
 */
import { useEffect, useState } from 'react';
import type { CommsPreset, SweepDetail } from '../api/validators';
import { evaluateBandwidth } from '../sim/bandwidth';
import { SwarmEngine } from '../sim/engine';
import { OVERHEAD_BYTES } from '../sim/messages';
import { getParams, getPreset, makeConfig, unitsOf } from '../sim/params';
import { levels, patchLength, payloadBytes } from '../sim/patches';

export interface Facts {
  patchSize: number;
  values: number;
  bytes8: number;
  bytes32: number;
  /** Header and checksum bytes on every frame. */
  overhead: number;
  ratio: number;
  msgHz: number;
  tickSeconds: number;
  tickHz: number;
  cellSizeM: number;
  arenaW_m: number;
  arenaH_m: number;
  /** Worst-case 8-bit rounding error as a percentage of full scale. */
  err8pct: number;
  heroRobots: number;
}

let cachedNeighbours: number | null = null;
let pendingNeighbours: Promise<number> | null = null;

/**
 * Mean neighbours over a short headless run of the default arena (a real
 * simulation). Runs in small slices between frames so it never blocks the
 * page; the result is cached for the session.
 */
function measureNeighbours(): Promise<number> {
  if (cachedNeighbours !== null) return Promise.resolve(cachedNeighbours);
  pendingNeighbours ??= new Promise<number>((resolve) => {
    const P = getParams();
    const e = new SwarmEngine(makeConfig(P.defaultPreset), P.ui.defaultSeed);
    const ticks = 600;
    let done = 0;
    let sum = 0;
    const slice = () => {
      const n = Math.min(ticks - done, 50);
      for (let i = 0; i < n; i++) sum += e.step().avgDegree;
      done += n;
      if (done < ticks) setTimeout(slice, 0);
      else resolve((cachedNeighbours = sum / ticks));
    };
    setTimeout(slice, 0);
  });
  return pendingNeighbours;
}

/** The measured neighbour count, or null until `measureNeighbours` finishes. */
export function useMeasuredNeighbours(): number | null {
  const [n, setN] = useState<number | null>(cachedNeighbours);
  useEffect(() => {
    let live = true;
    void measureNeighbours().then((v) => live && setN(v));
    return () => {
      live = false;
    };
  }, []);
  return n;
}

export function computeFacts(): Facts {
  const P = getParams();
  const u = unitsOf(P);
  const ps = P.comms.patchSize;
  const bytes8 = OVERHEAD_BYTES + payloadBytes(ps, 8);
  const bytes32 = OVERHEAD_BYTES + payloadBytes(ps, 32);
  return {
    patchSize: ps,
    values: patchLength(ps),
    bytes8,
    bytes32,
    overhead: OVERHEAD_BYTES,
    ratio: bytes32 / bytes8,
    msgHz: P.comms.msgHz,
    tickSeconds: u.tickSeconds,
    tickHz: u.tickHz,
    cellSizeM: u.cellSizeM,
    arenaW_m: P.grid.width * u.cellSizeM,
    arenaH_m: P.grid.height * u.cellSizeM,
    err8pct: (0.5 / levels(8)) * 100,
    heroRobots: getPreset(P.ui.hero.preset) ? P.ui.hero.robots : 0,
  };
}

/** Radio use (%) for a platform at a bit depth, with the measured neighbour count. */
export function utilisation(p: CommsPreset, bits: number, neighbours: number): number | null {
  const P = getParams();
  const u = unitsOf(P);
  return evaluateBandwidth({
    patchSize: P.comms.patchSize,
    bitDepth: bits,
    msgHz: P.comms.msgHz,
    neighbours,
    nominalBitrateKbps: p.bitrate_kbps,
    channelEfficiency: u.channelEfficiency,
    headerBits: u.headerBits,
  }).utilisationPct;
}

export interface SweepEvidence {
  sweepId: string;
  platform: string | null;
  robots: number;
  runs: number;
  food8: number;
  food32: number;
  delivery8: number;
  delivery32: number;
  util8: number | null;
  util32: number | null;
  err8: number;
}

/** Summarise the latest finished sweep that compared 8-bit with float32. */
export function sweepEvidence(s: SweepDetail): SweepEvidence | null {
  const done = s.results.filter((r) => r.metrics);
  const sizes = [...new Set(done.map((r) => r.robots))].sort((a, b) => b - a);
  for (const n of sizes) {
    const a = done.filter((r) => r.robots === n && r.bit_depth === 8);
    const b = done.filter((r) => r.robots === n && r.bit_depth === 32);
    if (!a.length || !b.length) continue;
    const mean = (xs: number[]) => xs.reduce((x, y) => x + y, 0) / xs.length;
    const m = (rs: typeof a, f: (r: NonNullable<(typeof a)[number]['metrics']>) => number) => mean(rs.map((r) => f(r.metrics!)));
    const u8 = a.map((r) => r.metrics!.utilisation_pct).filter((v): v is number => v !== null);
    const u32 = b.map((r) => r.metrics!.utilisation_pct).filter((v): v is number => v !== null);
    return {
      sweepId: s.id,
      platform: s.request.platform_id ?? null,
      robots: n,
      runs: a.length + b.length,
      food8: m(a, (x) => x.collected),
      food32: m(b, (x) => x.collected),
      delivery8: m(a, (x) => x.delivery_ratio),
      delivery32: m(b, (x) => x.delivery_ratio),
      util8: u8.length ? mean(u8) : null,
      util32: u32.length ? mean(u32) : null,
      err8: m(a, (x) => x.field_error_mean),
    };
  }
  return null;
}

export function round(v: number, digits = 0): string {
  return v.toLocaleString(undefined, { maximumFractionDigits: digits, minimumFractionDigits: digits });
}
