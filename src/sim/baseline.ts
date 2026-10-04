/**
 * Communication for one tick: every robot whose send slot falls on this tick
 * serialises its real local patch into a real frame and broadcasts it to the
 * robots within `commsRadius`. Bandwidth is the measured length of those
 * frames, never a formula. Mirrors `python/sim/baseline.py`.
 *
 * Radio capacity (when `radio.bitrateKbps` is set): robots near each other
 * share one channel. Per tick, a neighbourhood can carry
 *   C = bitrate x channelEfficiency x tickSeconds   bits.
 * The load seen by receiver r is every bit sent this tick by r and its
 * neighbours. If that load exceeds C, each copy addressed to r gets through
 * with probability C / load, drawn from a dedicated channel RNG so the
 * behaviour RNG is untouched. With no bitrate set, the channel is ideal.
 */
import type { PheromoneField } from './field';
import { crc16, encodeMessage, MsgType, OVERHEAD_BYTES } from './messages';
import type { SimConfig } from './params';
import { encodePayload, extractPatch, patchLength, payloadBytes, payloadFoodMean } from './patches';
import type { Mulberry32 } from './rng';

/**
 * Whether robot `robotId` may transmit on `tick` given `msgHz` sends per
 * second at `tickHz` ticks per second. Robots are phase-staggered by id so
 * the channel load is spread across ticks instead of bunched on one.
 */
export function sendsThisTick(tick: number, robotId: number, msgHz: number, tickHz: number): boolean {
  if (msgHz <= 0) return false;
  if (msgHz >= tickHz) return true;
  const t = tick + robotId;
  return Math.floor(((t + 1) * msgHz) / tickHz) > Math.floor((t * msgHz) / tickHz);
}

/** Channel capacity in bits per tick, or Infinity for an ideal channel. */
function channelCapacityBits(cfg: SimConfig): number {
  const kbps = cfg.radio.bitrateKbps;
  if (kbps === null) return Infinity;
  return kbps * 1000 * cfg.units.channelEfficiency * cfg.units.tickSeconds;
}

export interface CommsSender {
  id: number;
  x: number;
  y: number;
  seq: number;
}

export interface CommsTick {
  /** Messages put on the air this tick. */
  msgs: number;
  /** Bytes transmitted, counting each broadcast once. */
  txBytes: number;
  /** Bytes delivered, one copy per neighbour that received it. Primary bandwidth metric. */
  rxBytes: number;
  /** Copies lost because the shared channel was over capacity. */
  droppedBytes: number;
  /** What rxBytes would be if the same deliveries carried float32 payloads. */
  fp32RxBytes: number;
  /** Delivered (sender, receiver) pairs, flattened. */
  edges: number[];
  /** CRC-16 chained over every message sent this tick, in sender order. */
  digest: number;
  /** The messages themselves, in sender order. */
  sent: { id: number; bytes: Uint8Array }[];
  /**
   * Strongest food signal each robot received this tick (by robot index):
   * mean normalised food in the sender's patch, and the sender's position.
   * -1 when nothing was received.
   */
  recruitMean: Float64Array;
  recruitX: Float64Array;
  recruitY: Float64Array;
}

export function emptyCommsTick(n = 0): CommsTick {
  return {
    msgs: 0,
    txBytes: 0,
    rxBytes: 0,
    droppedBytes: 0,
    fp32RxBytes: 0,
    edges: [],
    digest: 0xffff,
    sent: [],
    recruitMean: new Float64Array(n).fill(-1),
    recruitX: new Float64Array(n),
    recruitY: new Float64Array(n),
  };
}

export function commsTick(
  cfg: SimConfig,
  field: PheromoneField,
  robots: CommsSender[],
  neighbours: number[][],
  tick: number,
  channelRng: Mulberry32,
): CommsTick {
  const { patchSize, quantBits, msgHz, modelVersion } = cfg.comms;
  const normScale = cfg.fields.normScale;
  const n = robots.length;
  const out = emptyCommsTick(n);
  const fp32Len = OVERHEAD_BYTES + payloadBytes(patchSize, 32);
  const patch = new Float64Array(patchLength(patchSize));

  // 1. Build every frame for this tick.
  const senders: number[] = [];
  const frames: Uint8Array[] = [];
  const means: number[] = [];
  for (let i = 0; i < n; i++) {
    const r = robots[i]!;
    if (!sendsThisTick(tick, r.id, msgHz, cfg.units.tickHz)) continue;
    extractPatch(field, r.x, r.y, patchSize, patch);
    const payload = encodePayload(patch, normScale, quantBits);
    const msg = encodeMessage({ robotId: r.id, seq: r.seq, tick, type: MsgType.RAW, quantBits, modelVersion }, payload);
    r.seq = (r.seq + 1) >>> 0;
    senders.push(i);
    frames.push(msg);
    means.push(payloadFoodMean(payload, patchSize, normScale, quantBits));
    out.msgs++;
    out.txBytes += msg.length;
    out.digest = crc16(msg, out.digest);
    out.sent.push({ id: r.id, bytes: msg });
  }

  // 2. Load on each robot's local channel: its own frame plus its neighbours'.
  const capacity = channelCapacityBits(cfg);
  const load = new Float64Array(n);
  if (capacity !== Infinity) {
    for (let k = 0; k < senders.length; k++) {
      const s = senders[k]!;
      const bits = frames[k]!.length * 8;
      load[s]! += bits;
      for (const j of neighbours[s]!) load[j]! += bits;
    }
  }

  // 3. Deliver, sender by sender, receiver by receiver (ascending ids).
  for (let k = 0; k < senders.length; k++) {
    const s = senders[k]!;
    const len = frames[k]!.length;
    const m = means[k]!;
    const sx = robots[s]!.x;
    const sy = robots[s]!.y;
    for (const r of neighbours[s]!) {
      const D = load[r]!;
      const ok = D <= capacity || channelRng.next() < capacity / D;
      if (!ok) {
        out.droppedBytes += len;
        continue;
      }
      out.rxBytes += len;
      out.fp32RxBytes += fp32Len;
      out.edges.push(robots[s]!.id, robots[r]!.id);
      if (m > out.recruitMean[r]!) {
        out.recruitMean[r] = m;
        out.recruitX[r] = sx;
        out.recruitY[r] = sy;
      }
    }
  }
  return out;
}
