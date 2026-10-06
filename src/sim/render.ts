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
 *   overlay    selected robot's sensor and comms radius, patch window, and the
 *              arena-tool target: a pin standing where Apply will act.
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
  /** Where the arena tool will act, shown as a pin before Apply; null hides it. */
  target?: ArenaTarget | null;
}

/** A previewed arena edit: grid position, affected radius (cells) and a short label. */
export interface ArenaTarget {
  x: number;
  y: number;
  radius: number;
  kind: 'food' | 'obstacle' | 'clear' | 'spawn';
  label: string;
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
  /** Body text colour, readable on the field background in both themes. */
  ink: string;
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
    ink: v('--text'),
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

    if (opt.target) this.drawTarget(ctx, opt.target, X(opt.target.x), Y(opt.target.y), s, { x: fx, y: fy, w: fw, h: fh }, pal, opt.reducedMotion ? 0 : now);
    ctx.restore();
  }

  /**
   * The arena-tool target: crosshair guides with the x and y read out at the
   * arena edges, the footprint the edit will cover, and a shaded pin standing
   * on the spot (shadow, stem, lit sphere) so the position reads at a glance.
   * `now` is 0 under reduced motion, which freezes the pulse and the bob.
   */
  private drawTarget(
    ctx: CanvasRenderingContext2D,
    t: ArenaTarget,
    cx: number,
    cy: number,
    s: number,
    arena: { x: number; y: number; w: number; h: number },
    pal: Palette,
    now: number,
  ): void {
    const tone =
      t.kind === 'food' ? pal.foodCss : t.kind === 'obstacle' ? `rgb(${pal.obstacle.join(',')})` : t.kind === 'spawn' ? pal.homeCss : pal.ink;
    const mono = "600 11px 'JetBrains Mono Variable', ui-monospace, Menlo, monospace";
    ctx.save();

    // Crosshair guides, clipped to the arena.
    ctx.save();
    ctx.beginPath();
    ctx.rect(arena.x, arena.y, arena.w, arena.h);
    ctx.clip();
    ctx.strokeStyle = pal.ink;
    ctx.globalAlpha = 0.45;
    ctx.lineWidth = 1;
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.moveTo(arena.x, cy);
    ctx.lineTo(arena.x + arena.w, cy);
    ctx.moveTo(cx, arena.y);
    ctx.lineTo(cx, arena.y + arena.h);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();

    // Edge read-outs: x on the top edge, y on the left edge.
    const pill = (text: string, px: number, py: number, align: 'center' | 'left') => {
      ctx.font = mono;
      const w = ctx.measureText(text).width + 10;
      const left = align === 'center' ? px - w / 2 : px;
      ctx.globalAlpha = 0.92;
      ctx.fillStyle = pal.bgCss;
      ctx.strokeStyle = tone;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.roundRect(left, py - 9, w, 18, 9);
      ctx.fill();
      ctx.stroke();
      ctx.globalAlpha = 1;
      ctx.fillStyle = pal.ink;
      ctx.textBaseline = 'middle';
      ctx.textAlign = 'left';
      ctx.fillText(text, left + 5, py + 0.5);
    };
    const xLabel = `x ${Math.floor(t.x)}`;
    const yLabel = `y ${Math.floor(t.y)}`;
    pill(xLabel, Math.min(Math.max(cx, arena.x + 26), arena.x + arena.w - 26), Math.max(arena.y, 0) + 13, 'center');
    pill(yLabel, Math.max(arena.x, 0) + 4, Math.min(Math.max(cy, arena.y + 13), arena.y + arena.h - 13), 'left');

    // Footprint on the floor, with a slow pulse ring.
    const r = Math.max(5, t.radius * s);
    ctx.fillStyle = tone;
    ctx.globalAlpha = 0.16;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 0.9;
    ctx.strokeStyle = tone;
    ctx.lineWidth = 1.5;
    ctx.setLineDash([5, 4]);
    ctx.stroke();
    ctx.setLineDash([]);
    if (now > 0) {
      const phase = (now % 1600) / 1600;
      ctx.globalAlpha = 0.6 * (1 - phase);
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(cx, cy, r + 4 + phase * 14, 0, Math.PI * 2);
      ctx.stroke();
    }

    // The pin: ground shadow, stem, lit sphere. It points down when its head would
    // reach the top edge, where the x read-out sits.
    const dir = cy - Math.max(arena.y, 0) < 70 ? 1 : -1;
    const bob = now > 0 ? Math.sin(now / 420) * 2 : 0;
    const stem = 30 + bob;
    const hx = cx;
    const hy = cy + dir * stem;
    const hr = 8;
    ctx.globalAlpha = 0.28;
    ctx.fillStyle = pal.robotStroke;
    ctx.beginPath();
    ctx.ellipse(cx + 4, cy + 1.5, 7 - bob * 0.6, 2.8, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;
    ctx.strokeStyle = pal.ink;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(hx, hy - dir * hr * 0.6);
    ctx.stroke();
    ctx.fillStyle = pal.ink;
    ctx.beginPath();
    ctx.arc(cx, cy, 2.2, 0, Math.PI * 2);
    ctx.fill();
    const g = ctx.createRadialGradient(hx - hr * 0.35, hy - hr * 0.4, hr * 0.1, hx, hy, hr);
    g.addColorStop(0, pal.robotFill);
    g.addColorStop(0.35, tone);
    g.addColorStop(1, pal.robotStroke);
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(hx, hy, hr, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = pal.ink;
    ctx.lineWidth = 1.25;
    ctx.stroke();

    // Label beside the pin head, kept inside the canvas.
    ctx.font = mono;
    const lw = ctx.measureText(t.label).width + 12;
    const right = hx + hr + 6 + lw <= arena.x + arena.w;
    const lx = right ? hx + hr + 6 : hx - hr - 6 - lw;
    ctx.globalAlpha = 0.94;
    ctx.fillStyle = pal.bgCss;
    ctx.strokeStyle = tone;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(lx, hy - 10, lw, 20, 6);
    ctx.fill();
    ctx.stroke();
    ctx.globalAlpha = 1;
    ctx.fillStyle = pal.ink;
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    ctx.fillText(t.label, lx + 6, hy + 0.5);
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
