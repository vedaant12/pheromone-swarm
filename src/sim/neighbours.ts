/**
 * Neighbour discovery with a uniform spatial hash.
 *
 * Bucket size equals `commsRadius`, so every neighbour of a robot lies in its
 * own bucket or one of the eight around it. Expected cost is O(N * k) where k
 * is the mean bucket occupancy, close to O(N) for the swarm sizes we run
 * (up to 50). Mirrors `python/sim/neighbours.py`.
 */

export interface Positioned {
  id: number;
  x: number;
  y: number;
}

export class SpatialHash {
  private readonly cell: number;
  private readonly cols: number;
  private readonly rows: number;
  private buckets: number[][];

  constructor(width: number, height: number, cellSize: number) {
    this.cell = cellSize;
    this.cols = Math.max(1, Math.ceil(width / cellSize));
    this.rows = Math.max(1, Math.ceil(height / cellSize));
    this.buckets = Array.from({ length: this.cols * this.rows }, () => []);
  }

  private key(x: number, y: number): [number, number] {
    const cx = Math.min(this.cols - 1, Math.max(0, Math.floor(x / this.cell)));
    const cy = Math.min(this.rows - 1, Math.max(0, Math.floor(y / this.cell)));
    return [cx, cy];
  }

  /**
   * Neighbour lists for every robot, indexed by position in `robots`.
   * Each list holds robot indices in ascending order. The relation is
   * symmetric and excludes the robot itself.
   */
  neighbours(robots: readonly Positioned[], radius: number): number[][] {
    for (const b of this.buckets) b.length = 0;
    for (let i = 0; i < robots.length; i++) {
      const r = robots[i]!;
      const [cx, cy] = this.key(r.x, r.y);
      this.buckets[cy * this.cols + cx]!.push(i);
    }
    const r2 = radius * radius;
    const out: number[][] = [];
    for (let i = 0; i < robots.length; i++) {
      const a = robots[i]!;
      const [cx, cy] = this.key(a.x, a.y);
      const list: number[] = [];
      for (let by = cy - 1; by <= cy + 1; by++) {
        if (by < 0 || by >= this.rows) continue;
        for (let bx = cx - 1; bx <= cx + 1; bx++) {
          if (bx < 0 || bx >= this.cols) continue;
          for (const j of this.buckets[by * this.cols + bx]!) {
            if (j === i) continue;
            const b = robots[j]!;
            const dx = b.x - a.x;
            const dy = b.y - a.y;
            if (dx * dx + dy * dy <= r2) list.push(j);
          }
        }
      }
      list.sort((p, q) => p - q);
      out.push(list);
    }
    return out;
  }
}

/** O(N^2) reference used by tests to check the spatial hash. */
export function bruteForceNeighbours(robots: readonly Positioned[], radius: number): number[][] {
  const r2 = radius * radius;
  return robots.map((a, i) => {
    const list: number[] = [];
    robots.forEach((b, j) => {
      if (i === j) return;
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      if (dx * dx + dy * dy <= r2) list.push(j);
    });
    return list;
  });
}
