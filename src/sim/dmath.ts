/**
 * Deterministic trigonometry.
 *
 * `Math.sin`/`Math.cos` in V8 and `math.sin` in CPython come from different
 * libm implementations and can differ in the last bit. A one-ulp difference in
 * a heading is enough to flip a whisker comparison a few hundred ticks later
 * and make the two simulations diverge. These functions use only +, -, *, /
 * and floor (all exactly rounded under IEEE 754), evaluated in the same order
 * as `python/sim/dmath.py`, so both sides produce identical doubles.
 *
 * Accuracy is about 1e-11 absolute, which is far below anything the physics
 * cares about.
 */

export const PI = Math.PI;
export const TWO_PI = 2 * Math.PI;
export const HALF_PI = Math.PI / 2;

const S3 = -1 / 6;
const S5 = 1 / 120;
const S7 = -1 / 5040;
const S9 = 1 / 362880;
const S11 = -1 / 39916800;
const S13 = 1 / 6227020800;
const S15 = -1 / 1307674368000;

/** Wrap an angle to [-pi, pi). */
export function wrapAngle(x: number): number {
  return x - TWO_PI * Math.floor((x + PI) / TWO_PI);
}

export function dsin(x: number): number {
  let r = wrapAngle(x);
  if (r > HALF_PI) r = PI - r;
  else if (r < -HALF_PI) r = -PI - r;
  const r2 = r * r;
  return r * (1 + r2 * (S3 + r2 * (S5 + r2 * (S7 + r2 * (S9 + r2 * (S11 + r2 * (S13 + r2 * S15)))))));
}

export function dcos(x: number): number {
  return dsin(x + HALF_PI);
}
