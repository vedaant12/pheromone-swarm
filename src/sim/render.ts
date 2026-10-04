/**
 * Arena renderer. Pure drawing: it reads the engine and never mutates it.
 *
 * Layers, back to front:
 *   field      both pheromone channels rasterised at grid resolution and
 *              bilinearly upscaled; a blurred copy adds glow (additive on dark,
 *              multiply on light). Optional wipe: left of the divider shows the
 *              true (float) field, right of it the field as neighbours would
 *              hear it at the chosen bit depth.
 *   effects    deposit ripples, food pickup bursts (amber), nest delivery
 *              pulses (blue), comms pulse rings and travelling message dots
 *              sized by bits sent.
 *   robots     short fading trails, glyphs with eased (shortest-arc) headings.
 *   overlay    selected robot's sensor and comms radius, patch window.
 *
 * Every colour comes from CSS custom properties (see readPalette), so theme
 * switches never desync. Quality tiers trade effects for frame time.
 */
import type { SwarmEngine } from './engine';
import { levels } from './patches';

export interface RenderOptions {
  showFood: boolean;
  showHome: boolean;
  showLinks: boolean;
  showRobots: boolean;
  showRadius: boolean;
  showTrails: boolean;
  selected: number | null;
  /** Divider position (0..1) for the precision wipe, or null when off. */
  wipe: number | null;
  /** Bit depth shown right of the wipe divider. */
  wipeBits: number;
  reducedMotion: boolean;
}

export const DEFAULT_RENDER: RenderOptions = {
  showFood: true,
  showHome: true,
  showLinks: true,
  showRobots: true,
  showRadius: true,
  showTrails: true,
  selected: null,
  wipe: null,
  wipeBits: 8,
  reducedMotion: false,
};

export type Tier = 0 | 1 | 2;
export const TIER_LABEL: Record<Tier, string> = { 0: 'High', 1: 'Medium', 2: 'Low' };
const TIER_PARTICLES: Record<Tier, number> = { 0: 420, 1: 160, 2: 0 };

export interface Palette {
  bg: [number, number, number];
  bgCss: string;
  food: [number, number, number];
  home: [number, number, number];
  obstacle: [number, number, number];
  robotFill: string;
  robotStroke: string;
  robotCarry: string;
  link: string;
  nest: string;
  muted: string;
  foodCss: string;
  homeCss: string;
  /** Hairline grid colour (may be translucent). */
  grid: string;
  /** How the field glow combines with the field: screen on dark, multiply on light. */
  blend: GlobalCompositeOperation;
  dark: boolean;
}

/** Channels of a #rrggbb token value, for per-cell field blending. */
function channels(c: string): [number, number, number] {
  const s = c.trim().replace('#', '');
  const n = parseInt(s.length === 3 ? s.replace(/(.)/g, '$1$1') : s.slice(0, 6), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** Read the palette from CSS custom properties (tokens.css). */
export function readPalette(el: Element = document.documentElement): Palette {
  const cs = getComputedStyle(el);
  const v = (name: string) => cs.getPropertyValue(name).trim();
  return {
    bg: channels(v('--field-bg')),
    bgCss: v('--field-bg'),
    food: channels(v('--trail-food')),
    home: channels(v('--trail-home')),
    obstacle: channels(v('--obstacle')),
    robotFill: v('--robot-fill'),
    robotStroke: v('--robot-stroke'),
    robotCarry: v('--robot-carry'),
    link: v('--pulse'),
    nest: v('--nest'),
    muted: v('--text-muted'),
    foodCss: v('--trail-food'),
    homeCss: v('--trail-home'),
    grid: v('--grid-line'),
    blend: v('--field-blend-mode') === 'multiply' ? 'multiply' : 'screen',
    dark: cs.colorScheme.includes('dark'),
  };
}

/** Camera: grid -> screen is screen = grid * base * zoom + offset. */
export interface Camera {
  zoom: number;
  ox: number;
  oy: number;
}

interface Particle {
  kind: 'pulse' | 'dot' | 'burst' | 'delivery' | 'ripple';
  x: number;
  y: number;
  tx: number;
  ty: number;
  r: number;
  born: number;
  life: number;
  size: number;
}

export interface WipeStats {
  bits: number;
  meanAbs: number;
  maxAbs: number;
}

const TRAIL_LEN = 14;

export class ArenaRenderer {
  private off: HTMLCanvasElement;
  private offCtx: CanvasRenderingContext2D;
  private img: ImageData;
  private off2: HTMLCanvasElement;
  private off2Ctx: CanvasRenderingContext2D;
  private img2: ImageData;
  private particles: Particle[] = [];
  private trails = new Map<number, number[]>();
  private headings = new Map<number, number>();
  private prevState = new Map<number, string>();
  private lastTick = -1;
  tier: Tier = 0;
  wipeStats: WipeStats | null = null;

  constructor(width: number, height: number) {
    const mk = () => {
      const c = document.createElement('canvas');
      c.width = width;
      c.height = height;
      const ctx = c.getContext('2d');
      if (!ctx) throw new Error('2D canvas is not supported in this browser');
      return [c, ctx, ctx.createImageData(width, height)] as const;
    };
    [this.off, this.offCtx, this.img] = mk();
    [this.off2, this.off2Ctx, this.img2] = mk();
  }

  reset(): void {
    this.particles = [];
    this.trails.clear();
    this.headings.clear();
    this.prevState.clear();
    this.lastTick = -1;
  }

  /** Draw a frame. `base` is the fit scale (CSS px per grid cell). */
  draw(ctx: CanvasRenderingContext2D, e: SwarmEngine, cssW: number, cssH: number, cam: Camera, opt: RenderOptions, pal: Palette, now: number): void {
    const { width: W, height: H } = e.world;
    const base = cssW / W;
    const s = base * cam.zoom;
    const X = (gx: number) => gx * s + cam.ox;
    const Y = (gy: number) => gy * s + cam.oy;

    ctx.save();
    ctx.fillStyle = pal.bgCss;
    ctx.fillRect(0, 0, cssW, cssH);

    // ---- field
    this.rasterise(e, opt, pal, this.img, this.offCtx, null);
    ctx.imageSmoothingEnabled = this.tier < 2;
    ctx.imageSmoothingQuality = 'high';
    const fx = cam.ox;
    const fy = cam.oy;
    const fw = W * s;
    const fh = H * s;
    if (opt.wipe !== null) {
      this.rasterise(e, opt, pal, this.img2, this.off2Ctx, opt.wipeBits);
      const split = fx + fw * opt.wipe;
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, Math.max(0, split), cssH);
      ctx.clip();
      ctx.drawImage(this.off, fx, fy, fw, fh);
      ctx.restore();
      ctx.save();
      ctx.beginPath();
      ctx.rect(split, 0, cssW - split, cssH);
      ctx.clip();
      ctx.drawImage(this.off2, fx, fy, fw, fh);
      ctx.restore();
    } else {
      ctx.drawImage(this.off, fx, fy, fw, fh);
      this.wipeStats = null;
    }
    if (this.tier === 0 && !opt.reducedMotion) {
      // Soft glow: a blurred copy, blended per theme (--field-blend-mode).
      ctx.save();
      ctx.globalCompositeOperation = pal.blend;
      ctx.globalAlpha = pal.dark ? 0.45 : 0.25;
      ctx.filter = `blur(${Math.max(2, s * 1.2)}px)`;
      ctx.drawImage(this.off, fx, fy, fw, fh);
      ctx.restore();
    }

    // ---- instrument grid: a hairline every 10 cells
    if (this.tier < 2 && pal.grid) {
      ctx.save();
      ctx.strokeStyle = pal.grid;
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let gx = 10; gx < W; gx += 10) {
        const x = Math.round(X(gx)) + 0.5;
        ctx.moveTo(x, Y(0));
        ctx.lineTo(x, Y(H));
      }
      for (let gy = 10; gy < H; gy += 10) {
        const y = Math.round(Y(gy)) + 0.5;
        ctx.moveTo(X(0), y);
        ctx.lineTo(X(W), y);
      }
      ctx.stroke();
      ctx.restore();
    }

    // ---- nest
    const n = e.cfg.world.nest;
    ctx.strokeStyle = pal.nest;
    ctx.lineWidth = 1.75;
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.arc(X(n.x), Y(n.y), n.radius * s, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);

    // ---- spawn effects from what happened since the last frame
    const robots = e.robots;
    const animate = !opt.reducedMotion && this.tier < 2;
    if (e.tick !== this.lastTick) {
      if (animate) this.spawnEffects(e, opt, now);
      this.lastTick = e.tick;
    }
    for (const r of robots) {
      const prev = this.prevState.get(r.id);
      if (animate && prev && prev !== r.state) {
        if (r.state === 'RETURN') this.push({ kind: 'burst', x: r.x, y: r.y, tx: r.x, ty: r.y, r: 2.5, born: now, life: 650, size: 1 });
        else this.push({ kind: 'delivery', x: n.x, y: n.y, tx: n.x, ty: n.y, r: n.radius * 2.2, born: now, life: 800, size: 1 });
      }
      this.prevState.set(r.id, r.state);
    }

    // ---- links (delivered this tick)
    if (opt.showLinks && e.comms.edges.length && (opt.reducedMotion || this.tier === 2)) {
      ctx.strokeStyle = pal.link;
      ctx.globalAlpha = 0.3;
      ctx.lineWidth = 1;
      ctx.beginPath();
      const ed = e.comms.edges;
      for (let k = 0; k < ed.length; k += 2) {
        const a = robots[ed[k]!];
        const b = robots[ed[k + 1]!];
        if (!a || !b || ed[k]! > ed[k + 1]!) continue;
        ctx.moveTo(X(a.x), Y(a.y));
        ctx.lineTo(X(b.x), Y(b.y));
      }
      ctx.stroke();
      ctx.globalAlpha = 1;
    }

    // ---- particles
    this.drawParticles(ctx, X, Y, s, pal, now, opt);

    // ---- trails and robots
    if (opt.showRobots) {
      const size = Math.max(3.5, Math.min(9, s * 1.6));
      for (const r of robots) {
        let tr = this.trails.get(r.id);
        if (!tr) {
          tr = [];
          this.trails.set(r.id, tr);
        }
        // A jump longer than a robot moves in a few frames (an off-screen canvas samples
        // about once a second, or a fast-forward) would draw a long straight streak: restart.
        const lx = tr[tr.length - 2];
        const ly = tr[tr.length - 1];
        if (lx !== undefined && ly !== undefined && Math.hypot(r.x - lx, r.y - ly) > 4) tr.length = 0;
        tr.push(r.x, r.y);
        if (tr.length > TRAIL_LEN * 2) tr.splice(0, tr.length - TRAIL_LEN * 2);
        if (opt.showTrails && this.tier < 2 && tr.length > 4) {
          const isSel = opt.selected === r.id;
          ctx.lineWidth = isSel ? 2.5 : 1.25;
          for (let k = 2; k < tr.length; k += 2) {
            ctx.strokeStyle = r.state === 'RETURN' ? pal.robotCarry : pal.robotStroke;
            ctx.globalAlpha = (k / tr.length) * (isSel ? 0.9 : 0.35);
            ctx.beginPath();
            ctx.moveTo(X(tr[k - 2]!), Y(tr[k - 1]!));
            ctx.lineTo(X(tr[k]!), Y(tr[k + 1]!));
            ctx.stroke();
          }
          ctx.globalAlpha = 1;
        }
        // Shortest-arc heading easing (display only).
        const shown = this.headings.get(r.id) ?? r.heading;
        let d = r.heading - shown;
        d = Math.atan2(Math.sin(d), Math.cos(d));
        const hd = opt.reducedMotion ? r.heading : shown + d * 0.35;
        this.headings.set(r.id, hd);
        const x = X(r.x);
        const y = Y(r.y);
        const c = Math.cos(hd);
        const sn = Math.sin(hd);
        ctx.beginPath();
        ctx.moveTo(x + c * size * 1.45, y + sn * size * 1.45);
        ctx.lineTo(x - c * size * 0.8 - sn * size * 0.78, y - sn * size * 0.8 + c * size * 0.78);
        ctx.lineTo(x - c * size * 0.8 + sn * size * 0.78, y - sn * size * 0.8 - c * size * 0.78);
        ctx.closePath();
        ctx.fillStyle = r.state === 'RETURN' ? pal.robotCarry : pal.robotFill;
        ctx.fill();
        ctx.lineWidth = 1.25;
        ctx.strokeStyle = pal.robotStroke;
        ctx.stroke();
      }
    }

    // ---- selected robot overlay
    const sel = opt.selected !== null ? robots[opt.selected] : undefined;
    if (sel) {
      const x = X(sel.x);
      const y = Y(sel.y);
      if (opt.showRadius) {
        ctx.strokeStyle = pal.homeCss;
        ctx.globalAlpha = 0.7;
        ctx.setLineDash([3, 5]);
        ctx.beginPath();
        ctx.arc(x, y, e.cfg.comms.commsRadius * s, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.strokeStyle = pal.robotStroke;
        ctx.globalAlpha = 0.5;
        ctx.beginPath();
        ctx.arc(x, y, e.cfg.robot.sensorDist * s, 0, Math.PI * 2);
        ctx.stroke();
        ctx.globalAlpha = 1;
      }
      const p = e.cfg.comms.patchSize;
      const half = Math.floor(p / 2);
      ctx.strokeStyle = pal.robotStroke;
      ctx.lineWidth = 1.5;
      ctx.strokeRect(X(Math.floor(sel.x) - half), Y(Math.floor(sel.y) - half), p * s, p * s);
      ctx.strokeStyle = pal.foodCss;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(x, y, Math.max(10, s * 3), 0, Math.PI * 2);
      ctx.stroke();
    }

    // ---- wipe divider (only when the map is actually split)
    if (opt.wipe !== null && opt.wipe > 0 && opt.wipe < 1) {
      const split = fx + fw * opt.wipe;
      ctx.strokeStyle = pal.robotStroke;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(split, 0);
      ctx.lineTo(split, cssH);
      ctx.stroke();
      ctx.fillStyle = pal.robotStroke;
      ctx.beginPath();
      ctx.arc(split, cssH / 2, 9, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  private push(p: Particle): void {
    if (this.particles.length >= TIER_PARTICLES[this.tier]) this.particles.shift();
    this.particles.push(p);
  }

  private spawnEffects(e: SwarmEngine, opt: RenderOptions, now: number): void {
    const robots = e.robots;
    const sent = e.comms.sent;
    const bitsBase = 520; // an 8-bit 5x5 frame: dots scale relative to it
    let budget = this.tier === 0 ? 70 : 25;
    for (const m of sent) {
      const r = robots[m.id];
      if (!r) continue;
      if (opt.showLinks && budget-- > 0) {
        this.push({ kind: 'pulse', x: r.x, y: r.y, tx: r.x, ty: r.y, r: e.cfg.comms.commsRadius, born: now, life: 700, size: 1 });
      }
    }
    if (opt.showLinks) {
      const ed = e.comms.edges;
      const bytesById = new Map(sent.map((m) => [m.id, m.bytes.length]));
      const step = Math.max(2, Math.floor(ed.length / 2 / Math.max(1, budget)) * 2);
      for (let k = 0; k < ed.length; k += step) {
        const a = robots[ed[k]!];
        const b = robots[ed[k + 1]!];
        if (!a || !b) continue;
        const bits = (bytesById.get(a.id) ?? 65) * 8;
        this.push({ kind: 'dot', x: a.x, y: a.y, tx: b.x, ty: b.y, r: 0, born: now, life: 450, size: Math.sqrt(bits / bitsBase) });
      }
    }
    // Deposit ripples: a few returning robots per frame mark where scent is being laid.
    let rip = 4;
    for (const r of robots) {
      if (r.state === 'RETURN' && rip > 0 && (r.id + e.tick) % 9 === 0) {
        rip--;
        this.push({ kind: 'ripple', x: r.x, y: r.y, tx: r.x, ty: r.y, r: 2, born: now, life: 900, size: 1 });
      }
    }
  }

  private drawParticles(
    ctx: CanvasRenderingContext2D,
    X: (g: number) => number,
    Y: (g: number) => number,
    s: number,
    pal: Palette,
    now: number,
    opt: RenderOptions,
  ): void {
    if (opt.reducedMotion || this.tier === 2) {
      this.particles = [];
      return;
    }
    const alive: Particle[] = [];
    for (const p of this.particles) {
      const t = (now - p.born) / p.life;
      if (t >= 1 || t < 0) continue;
      alive.push(p);
      const ease = 1 - (1 - t) ** 3;
      if (p.kind === 'pulse') {
        // Broadcast ring out to the comms radius: kept faint, since many robots send at once.
        ctx.strokeStyle = pal.link;
        ctx.globalAlpha = 0.12 * (1 - t);
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.arc(X(p.x), Y(p.y), p.r * s * ease, 0, Math.PI * 2);
        ctx.stroke();
      } else if (p.kind === 'dot') {
        const x = p.x + (p.tx - p.x) * ease;
        const y = p.y + (p.ty - p.y) * ease;
        ctx.fillStyle = pal.link;
        ctx.globalAlpha = 0.9 * (1 - t * 0.6);
        ctx.beginPath();
        ctx.arc(X(x), Y(y), Math.max(1.2, 2.2 * p.size), 0, Math.PI * 2);
        ctx.fill();
      } else if (p.kind === 'burst') {
        ctx.fillStyle = pal.foodCss;
        ctx.globalAlpha = 0.8 * (1 - t);
        for (let k = 0; k < 6; k++) {
          const a = (k / 6) * Math.PI * 2;
          ctx.beginPath();
          ctx.arc(X(p.x) + Math.cos(a) * p.r * s * ease * 2, Y(p.y) + Math.sin(a) * p.r * s * ease * 2, 2.2, 0, Math.PI * 2);
          ctx.fill();
        }
      } else if (p.kind === 'delivery') {
        ctx.strokeStyle = pal.nest;
        ctx.globalAlpha = 0.8 * (1 - t);
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.arc(X(p.x), Y(p.y), p.r * s * (0.5 + ease * 0.6), 0, Math.PI * 2);
        ctx.stroke();
      } else {
        ctx.strokeStyle = pal.foodCss;
        ctx.globalAlpha = 0.45 * (1 - t);
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.arc(X(p.x), Y(p.y), p.r * s * (0.3 + ease), 0, Math.PI * 2);
        ctx.stroke();
      }
    }
    ctx.globalAlpha = 1;
    this.particles = alive;
  }

  /**
   * Rasterise the field into `img`. With `bits`, values are quantised exactly
   * as a message at that bit depth would carry them (32 = float32).
   */
  private rasterise(e: SwarmEngine, opt: RenderOptions, pal: Palette, img: ImageData, octx: CanvasRenderingContext2D, bits: number | null): void {
    const { food, home } = e.field;
    const { obstacle, foodStock } = e.world;
    const norm = e.cfg.fields.normScale;
    const kF = e.cfg.fields.food.max * 0.12;
    const kH = e.cfg.fields.home.max * 0.12;
    const L = bits !== null && bits !== 32 ? levels(bits) : 0;
    const q = (v: number) => {
      if (!L) return bits === 32 ? Math.fround(v) : v;
      let x = v / norm;
      if (x < 0) x = 0;
      else if (x > 1) x = 1;
      return (Math.floor(x * L + 0.5) / L) * norm;
    };
    const d = img.data;
    const [br, bg, bb] = pal.bg;
    const [fr, fg, fb] = pal.food;
    const [hr, hg, hb] = pal.home;
    const [or, og, ob] = pal.obstacle;
    let errSum = 0;
    let errMax = 0;
    for (let i = 0, p = 0; i < food.length; i++, p += 4) {
      if (obstacle[i]) {
        d[p] = or;
        d[p + 1] = og;
        d[p + 2] = ob;
        d[p + 3] = 255;
        continue;
      }
      let fv = food[i]!;
      let hv = home[i]!;
      if (bits !== null) {
        const qf = q(fv);
        const qh = q(hv);
        const ef = Math.abs(qf - Math.min(fv, norm));
        const eh = Math.abs(qh - Math.min(hv, norm));
        errSum += ef + eh;
        if (ef > errMax) errMax = ef;
        if (eh > errMax) errMax = eh;
        fv = qf;
        hv = qh;
      }
      let r = br;
      let g = bg;
      let b = bb;
      if (opt.showHome) {
        const a = (1 - Math.exp(-hv / kH)) * 0.85;
        r += (hr - r) * a;
        g += (hg - g) * a;
        b += (hb - b) * a;
      }
      if (opt.showFood) {
        const a = (1 - Math.exp(-fv / kF)) * 0.95;
        r += (fr - r) * a;
        g += (fg - g) * a;
        b += (fb - b) * a;
      }
      if (foodStock[i]! > 0) {
        const a = Math.min(0.85, 0.35 + foodStock[i]! * 0.12);
        r += (fr - r) * a;
        g += (fg - g) * a;
        b += (fb - b) * a;
      }
      d[p] = r;
      d[p + 1] = g;
      d[p + 2] = b;
      d[p + 3] = 255;
    }
    octx.putImageData(img, 0, 0);
    if (bits !== null) this.wipeStats = { bits, meanAbs: errSum / (2 * food.length), maxAbs: errMax };
  }
}

/** Index of the robot nearest to a grid point, within `maxDist` cells. */
export function pickRobot(e: SwarmEngine, gx: number, gy: number, maxDist = 4): number | null {
  let best: number | null = null;
  let bestD = maxDist * maxDist;
  e.robots.forEach((r, i) => {
    const d = (r.x - gx) ** 2 + (r.y - gy) ** 2;
    if (d < bestD) {
      bestD = d;
      best = i;
    }
  });
  return best;
}
