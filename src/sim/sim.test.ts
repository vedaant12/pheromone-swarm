import { describe, expect, it } from 'vitest';
import { sendsThisTick } from './baseline';
import { dcos, dsin, wrapAngle } from './dmath';
import { SwarmEngine } from './engine';
import { crc16, decodeMessage, encodeMessage, MsgType, OVERHEAD_BYTES } from './messages';
import { bruteForceNeighbours, SpatialHash } from './neighbours';
import { makeConfig } from './params';
import { packBits, patchLength, quantize, unpackBits } from './patches';
import { Mulberry32 } from './rng';

// Reference vectors are duplicated in python/tests/test_primitives.py.

describe('Mulberry32', () => {
  it('matches the shared reference sequence', () => {
    const r = new Mulberry32(42);
    expect(Array.from({ length: 5 }, () => r.next())).toEqual([
      0.6011037519201636, 0.44829055899754167, 0.8524657934904099, 0.6697340414393693, 0.17481389874592423,
    ]);
  });
});

describe('dmath', () => {
  it('tracks Math.sin/cos to 1e-10', () => {
    for (let x = -50; x <= 50; x += 0.025) {
      expect(Math.abs(dsin(x) - Math.sin(x))).toBeLessThan(1e-10);
      expect(Math.abs(dcos(x) - Math.cos(x))).toBeLessThan(1e-10);
      const w = wrapAngle(x);
      expect(w).toBeGreaterThanOrEqual(-Math.PI);
      expect(w).toBeLessThan(Math.PI);
    }
  });
});

describe('messages', () => {
  it('CRC-16/CCITT-FALSE check value', () => {
    expect(crc16(new TextEncoder().encode('123456789'))).toBe(0x29b1);
  });
  it('encodes the documented layout', () => {
    const h = { robotId: 7, seq: 300, tick: 123456, type: MsgType.RAW, quantBits: 8, modelVersion: 2 };
    const msg = encodeMessage(h, new Uint8Array([1, 2, 3]));
    expect(Array.from(msg, (b) => b.toString(16).padStart(2, '0')).join('')).toBe('07002c01000040e20100700200010203e018');
    const d = decodeMessage(msg);
    expect(d.crcOk).toBe(true);
    expect({ ...d, payload: undefined, crcOk: undefined }).toMatchObject(h);
  });
});

describe('bit packing', () => {
  it('round-trips every width', () => {
    const rng = new Mulberry32(3);
    for (let bits = 1; bits <= 16; bits++) {
      const codes = Uint16Array.from({ length: 50 }, () => Math.floor(rng.next() * 2 ** bits));
      const packed = packBits(codes, bits);
      expect(packed.length).toBe(Math.ceil((50 * bits) / 8));
      expect(Array.from(unpackBits(packed, 50, bits))).toEqual(Array.from(codes));
    }
  });
  it('quantises with clamping', () => {
    expect(Array.from(quantize(Float64Array.from([-1, 0, 10, 25]), 10, 4))).toEqual([0, 0, 15, 15]);
  });
});

describe('neighbours', () => {
  it('spatial hash equals brute force', () => {
    const rng = new Mulberry32(11);
    for (let trial = 0; trial < 30; trial++) {
      const pts = Array.from({ length: 50 }, (_, id) => ({ id, x: rng.next() * 120, y: rng.next() * 80 }));
      expect(new SpatialHash(120, 80, 16).neighbours(pts, 16)).toEqual(bruteForceNeighbours(pts, 16));
    }
  });
});

describe('baseline comms', () => {
  it('msgHz schedule sends exactly msgHz per second', () => {
    for (const hz of [1, 5, 7, 10, 20]) {
      let n = 0;
      for (let t = 0; t < 20 * 50; t++) if (sendsThisTick(t, 3, hz, 20)) n++;
      expect(n).toBe(hz * 50);
    }
  });
  it('bandwidth is the measured size of real messages', () => {
    for (const quantBits of [2, 4, 8]) {
      const e = SwarmEngine.fromPreset('crowd', 3, { comms: { quantBits, msgHz: 20 } });
      const len = OVERHEAD_BYTES + Math.ceil((patchLength(5) * quantBits) / 8);
      for (let i = 0; i < 100; i++) {
        const s = e.step();
        const degree = e.neighbours.reduce((a, n) => a + n.length, 0);
        expect(s.txBytes).toBe(len * s.msgs);
        expect(s.rxBytes).toBe(len * degree);
      }
    }
  });
});

describe('engine', () => {
  it('is deterministic for a seed and restores from snapshots', () => {
    const a = SwarmEngine.fromPreset('foraging', 5);
    const b = SwarmEngine.fromPreset('foraging', 5);
    for (let i = 0; i < 500; i++) {
      a.step();
      b.step();
    }
    expect(a.stats).toEqual(b.stats);
    const snap = a.snapshot();
    for (let i = 0; i < 300; i++) a.step();
    const ahead = a.stats;
    a.restore(snap);
    for (let i = 0; i < 300; i++) a.step();
    expect(a.stats).toEqual(ahead);
  });
  it('makeConfig applies overrides without touching the shared params', () => {
    const c = makeConfig('foraging', { robots: 5, comms: { quantBits: 4 } });
    expect(c.world.robots).toBe(5);
    expect(c.comms.quantBits).toBe(4);
    expect(makeConfig('foraging').comms.quantBits).toBe(8);
    expect(c.units.tickHz).toBe(20);
  });
  it('float32 frames carry raw values and are bigger than 8-bit frames', () => {
    const f32 = SwarmEngine.fromPreset('foraging', 1, { comms: { quantBits: 32, msgHz: 20 } });
    const q8 = SwarmEngine.fromPreset('foraging', 1, { comms: { quantBits: 8, msgHz: 20 } });
    f32.step();
    q8.step();
    expect(f32.stats.txBytes / f32.stats.msgs).toBe(OVERHEAD_BYTES + 4 * patchLength(5));
    expect(q8.stats.txBytes / q8.stats.msgs).toBe(OVERHEAD_BYTES + patchLength(5));
  });
  it('a capped radio drops traffic deterministically', () => {
    const run = () => {
      const e = SwarmEngine.fromPreset('crowd', 9, { comms: { quantBits: 32 }, radio: { bitrateKbps: 100 } });
      for (let i = 0; i < 200; i++) e.step();
      return e.stats;
    };
    const a = run();
    expect(a.cumDroppedBytes).toBeGreaterThan(0);
    expect(run()).toEqual(a);
  });
});

describe('replay', () => {
  it('re-simulates a recorded run exactly, including mid-run events, and verifies checkpoints', async () => {
    const { Recorder, ReplayController } = await import('./store');
    const live = SwarmEngine.fromPreset('corridor', 4, { robots: 12, radio: { bitrateKbps: 300 } });
    const rec = new Recorder('corridor', 4, { robots: 12, radio: { bitrateKbps: 300 } });
    const liveStats = [];
    for (let t = 0; t < 1100; t++) {
      if (t === 0) rec.apply(live, { kind: 'set', path: 'comms.quantBits', value: 32 });
      if (t === 300) rec.apply(live, { kind: 'set', path: 'comms.quantBits', value: 4 });
      if (t === 450) rec.apply(live, { kind: 'food', x: 70.5, y: 20.5, radius: 3, units: 2 });
      if (t === 610) rec.apply(live, { kind: 'set', path: 'comms.commsRadius', value: 30 });
      if (t === 800) rec.apply(live, { kind: 'spawn', x: 30, y: 60, heading: 0 });
      liveStats.push(live.step());
      rec.afterStep(live);
    }
    const inputs = rec.inputs(live);
    expect(inputs.keyframes.map((k) => k.tick)).toEqual([500, 1000]);
    const ctrl = new ReplayController(inputs, 100);
    // Calling prepare twice (StrictMode) must not simulate twice.
    await Promise.all([ctrl.prepare(), ctrl.prepare()]);
    expect(ctrl.history).toEqual(liveStats);
    expect(ctrl.verification).toEqual({ checked: 2, mismatches: [] });
    // Seeking backwards and forwards (through snapshots and events) lands on the live state.
    for (const t of [1100, 1, 455, 299, 301, 1099, 612, 611, 801]) {
      ctrl.seek(0);
      ctrl.seek(t - 1);
      ctrl.seek(t);
      expect(ctrl.engine.tick).toBe(t);
      expect(ctrl.engine.stats).toEqual(liveStats[t - 1]);
    }
  });

  it('flags a tampered checkpoint', async () => {
    const { Recorder, ReplayController } = await import('./store');
    const live = SwarmEngine.fromPreset('foraging', 2, { robots: 5 });
    const rec = new Recorder('foraging', 2, { robots: 5 });
    for (let t = 0; t < 600; t++) {
      live.step();
      rec.afterStep(live);
    }
    const inputs = rec.inputs(live);
    inputs.keyframes[0] = { ...inputs.keyframes[0]!, crc: (inputs.keyframes[0]!.crc + 1) >>> 0 };
    const ctrl = new ReplayController(inputs);
    await ctrl.prepare();
    expect(ctrl.verification.mismatches.map((m) => m.tick)).toEqual([500]);
  });
});
