/**
 * Two pheromone channels on the grid, with diffusion and decay.
 * Mirrors `python/sim/field.py` operation-for-operation so both produce the
 * same doubles (the Python side is vectorised, but the per-cell arithmetic and
 * its evaluation order are identical).
 */
import type { FieldParams, SimConfig } from './params';
import type { World } from './world';

export type Channel = 'food' | 'home';

export class PheromoneField {
  readonly width: number;
  readonly height: number;
  food: Float64Array;
  home: Float64Array;
  private scratch: Float64Array;

  constructor(width: number, height: number) {
    this.width = width;
    this.height = height;
    this.food = new Float64Array(width * height);
    this.home = new Float64Array(width * height);
    this.scratch = new Float64Array(width * height);
  }

  /** Add `amount` to one cell, saturating at the channel maximum. */
  deposit(channel: Channel, cell: number, amount: number, max: number): void {
    const f = channel === 'food' ? this.food : this.home;
    f[cell] = Math.min(max, f[cell]! + amount);
  }

  /** The nest continuously emits home scent from its cells. */
  emitNest(world: World, amount: number, max: number): void {
    const h = this.home;
    const cells = world.nestCells;
    for (let k = 0; k < cells.length; k++) {
      const i = cells[k]!;
      h[i] = Math.min(max, h[i]! + amount);
    }
  }

  /** One diffusion + decay step on both channels. */
  step(cfg: SimConfig, world: World): void {
    this.food = this.diffuse(this.food, cfg.fields.food, cfg.fields.zeroBelow, world);
    this.home = this.diffuse(this.home, cfg.fields.home, cfg.fields.zeroBelow, world);
  }

  /**
   * f' = decay * ((1 - D) * f + D * mean4(f)), with reflecting (zero-flux)
   * borders: a neighbour outside the grid is replaced by the cell itself.
   * Values below `zeroBelow` snap to 0 and obstacle cells are forced to 0.
   */
  private diffuse(f: Float64Array, p: FieldParams, zeroBelow: number, world: World): Float64Array {
    const W = this.width;
    const H = this.height;
    const out = this.scratch;
    const D = p.diffusion;
    const omd = 1 - D;
    const decay = p.decay;
    const obstacle = world.obstacle;
    for (let y = 0; y < H; y++) {
      const row = y * W;
      for (let x = 0; x < W; x++) {
        const i = row + x;
        const c = f[i]!;
        const up = y > 0 ? f[i - W]! : c;
        const down = y < H - 1 ? f[i + W]! : c;
        const left = x > 0 ? f[i - 1]! : c;
        const right = x < W - 1 ? f[i + 1]! : c;
        const avg = (up + down + left + right) * 0.25;
        let v = decay * (omd * c + D * avg);
        if (v < zeroBelow || obstacle[i]) v = 0;
        out[i] = v;
      }
    }
    this.scratch = f;
    return out;
  }
}
