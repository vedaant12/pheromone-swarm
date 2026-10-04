/**
 * Mulberry32 seeded PRNG.
 *
 * Mirrored bit-for-bit by `python/sim/rng.py`. Both sides draw from the same
 * sequence for the same seed, which is what makes the TS <-> Python parity
 * test possible. Do not change this without changing the Python side.
 */
export class Mulberry32 {
  private state: number;

  constructor(seed: number) {
    this.state = seed >>> 0;
  }

  /** Uniform float in [0, 1), exactly k / 2^32 for some integer k. */
  next(): number {
    this.state = (this.state + 0x6d2b79f5) | 0;
    let t = Math.imul(this.state ^ (this.state >>> 15), 1 | this.state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  /** Internal state as an unsigned 32-bit integer (for snapshots). */
  getState(): number {
    return this.state >>> 0;
  }

  setState(state: number): void {
    this.state = state | 0;
  }
}
