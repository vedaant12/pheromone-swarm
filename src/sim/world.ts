/**
 * World layout: obstacle mask, food stock, nest cells. Mostly static, but the
 * arena editor (drop food, add obstacle) can change it through recorded events.
 * Mirrors `python/sim/world.py`. Cells are indexed `y * width + x`.
 */
import type { SimConfig } from './params';

export interface World {
  width: number;
  height: number;
  obstacle: Uint8Array;
  /** Units of food left in each cell. */
  foodStock: Int32Array;
  /** Indices of cells inside the nest disc (pheromone emitters). */
  nestCells: Int32Array;
  freeCells: number;
}

/** Cell (ix, iy) is inside a disc when its centre is within `radius`. */
function inDisc(ix: number, iy: number, cx: number, cy: number, radius: number): boolean {
  const dx = ix + 0.5 - cx;
  const dy = iy + 0.5 - cy;
  return dx * dx + dy * dy <= radius * radius;
}

/** Cells of a disc clipped to the grid, row-major ascending. */
export function discCells(W: number, H: number, cx: number, cy: number, radius: number): number[] {
  const out: number[] = [];
  const y0 = Math.max(0, Math.floor(cy - radius - 1));
  const y1 = Math.min(H - 1, Math.ceil(cy + radius + 1));
  const x0 = Math.max(0, Math.floor(cx - radius - 1));
  const x1 = Math.min(W - 1, Math.ceil(cx + radius + 1));
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) if (inDisc(x, y, cx, cy, radius)) out.push(y * W + x);
  return out;
}

export function buildWorld(cfg: SimConfig): World {
  const { width: W, height: H } = cfg.grid;
  const obstacle = new Uint8Array(W * H);
  for (const r of cfg.world.obstacles) {
    for (let y = Math.max(0, r.y); y < Math.min(H, r.y + r.h); y++) {
      for (let x = Math.max(0, r.x); x < Math.min(W, r.x + r.w); x++) obstacle[y * W + x] = 1;
    }
  }

  const foodStock = new Int32Array(W * H);
  for (const f of cfg.world.food) {
    for (const i of discCells(W, H, f.x, f.y, f.radius)) if (!obstacle[i]) foodStock[i]! += f.perCell;
  }

  const n = cfg.world.nest;
  const nest = discCells(W, H, n.x, n.y, n.radius).filter((i) => !obstacle[i]);

  let free = 0;
  for (let i = 0; i < W * H; i++) if (!obstacle[i]) free++;

  return { width: W, height: H, obstacle, foodStock, nestCells: Int32Array.from(nest), freeCells: free };
}
