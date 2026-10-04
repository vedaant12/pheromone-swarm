/**
 * Local patch extraction, scalar quantisation and payload encoding.
 *
 * A patch is the real `food` and `home` values in a `patchSize x patchSize`
 * window centred on the robot's cell, channel-major then row-major:
 * [food(row0..rowP-1), home(row0..rowP-1)]. Cells outside the grid read 0.
 * This is the communication payload and is independent of the whisker sensor.
 * Mirrors `python/sim/patches.py`.
 */
import type { PheromoneField } from './field';
import { FLOAT32_BITS } from './messages';

export function patchLength(patchSize: number): number {
  return 2 * patchSize * patchSize;
}

/** Payload size in bytes for a patch at a bit depth (32 = float32). */
export function payloadBytes(patchSize: number, bits: number): number {
  const n = patchLength(patchSize);
  return bits === FLOAT32_BITS ? 4 * n : Math.ceil((n * bits) / 8);
}

export function extractPatch(field: PheromoneField, x: number, y: number, patchSize: number, out?: Float64Array): Float64Array {
  const W = field.width;
  const H = field.height;
  const half = Math.floor(patchSize / 2);
  const cx = Math.floor(x);
  const cy = Math.floor(y);
  const n = patchSize * patchSize;
  const patch = out ?? new Float64Array(2 * n);
  let k = 0;
  for (let dy = -half; dy <= half; dy++) {
    const yy = cy + dy;
    for (let dx = -half; dx <= half; dx++) {
      const xx = cx + dx;
      const inside = xx >= 0 && xx < W && yy >= 0 && yy < H;
      const i = yy * W + xx;
      patch[k] = inside ? field.food[i]! : 0;
      patch[k + n] = inside ? field.home[i]! : 0;
      k++;
    }
  }
  return patch;
}

/** Number of quantisation levels minus one, e.g. 255 for 8 bits. */
export function levels(bits: number): number {
  return 2 ** bits - 1;
}

/**
 * Normalise by the fixed `normScale`, clamp to [0, 1] and round to the nearest
 * of 2^bits levels. Rounding is floor(v + 0.5) on both sides (JS Math.round
 * and Python round() disagree on halves).
 */
export function quantize(values: Float64Array, normScale: number, bits: number): Uint16Array {
  const L = levels(bits);
  const q = new Uint16Array(values.length);
  for (let i = 0; i < values.length; i++) {
    let v = values[i]! / normScale;
    if (v < 0) v = 0;
    else if (v > 1) v = 1;
    q[i] = Math.floor(v * L + 0.5);
  }
  return q;
}

function dequantize(q: Uint16Array, normScale: number, bits: number): Float64Array {
  const L = levels(bits);
  const out = new Float64Array(q.length);
  for (let i = 0; i < q.length; i++) out[i] = (q[i]! / L) * normScale;
  return out;
}

/** Pack unsigned codes MSB-first into ceil(n * bits / 8) bytes. */
export function packBits(codes: Uint16Array, bits: number): Uint8Array {
  const out = new Uint8Array(Math.ceil((codes.length * bits) / 8));
  let bitPos = 0;
  for (let i = 0; i < codes.length; i++) {
    const c = codes[i]!;
    for (let b = bits - 1; b >= 0; b--) {
      if ((c >> b) & 1) out[bitPos >> 3]! |= 0x80 >> (bitPos & 7);
      bitPos++;
    }
  }
  return out;
}

export function unpackBits(bytes: Uint8Array, count: number, bits: number): Uint16Array {
  const out = new Uint16Array(count);
  let bitPos = 0;
  for (let i = 0; i < count; i++) {
    let c = 0;
    for (let b = 0; b < bits; b++) {
      c = (c << 1) | ((bytes[bitPos >> 3]! >> (7 - (bitPos & 7))) & 1);
      bitPos++;
    }
    out[i] = c;
  }
  return out;
}

/** Encode a patch as a payload: bit-packed codes, or float32 LE values when bits = 32. */
export function encodePayload(patch: Float64Array, normScale: number, bits: number): Uint8Array {
  if (bits === FLOAT32_BITS) {
    const out = new Uint8Array(4 * patch.length);
    const dv = new DataView(out.buffer);
    for (let i = 0; i < patch.length; i++) dv.setFloat32(4 * i, patch[i]!, true);
    return out;
  }
  return packBits(quantize(patch, normScale, bits), bits);
}

/** What a receiver reconstructs from a payload, in field units. */
export function decodePayload(payload: Uint8Array, count: number, normScale: number, bits: number): Float64Array {
  if (bits === FLOAT32_BITS) {
    const dv = new DataView(payload.buffer, payload.byteOffset, payload.byteLength);
    const out = new Float64Array(count);
    for (let i = 0; i < count; i++) out[i] = dv.getFloat32(4 * i, true);
    return out;
  }
  return dequantize(unpackBits(payload, count, bits), normScale, bits);
}

/**
 * Mean normalised food level of a payload's food channel, as a receiver sees
 * it. Summed sequentially (and from integer codes when quantised) so that the
 * Python side reproduces the exact same double.
 */
export function payloadFoodMean(payload: Uint8Array, patchSize: number, normScale: number, bits: number): number {
  const n = patchSize * patchSize;
  if (bits === FLOAT32_BITS) {
    const dv = new DataView(payload.buffer, payload.byteOffset, payload.byteLength);
    let sum = 0;
    for (let i = 0; i < n; i++) sum += dv.getFloat32(4 * i, true);
    return sum / n / normScale;
  }
  const codes = unpackBits(payload, n, bits);
  let codeSum = 0;
  for (let i = 0; i < n; i++) codeSum += codes[i]!;
  return codeSum / (n * levels(bits));
}
