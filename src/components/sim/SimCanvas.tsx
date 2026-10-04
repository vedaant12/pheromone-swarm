import { Maximize2, X, ZoomIn, ZoomOut } from 'lucide-react';
import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { track } from '../../api/track';
import type { SimEvent, SwarmEngine } from '../../sim/engine';
import { ArenaRenderer, pickRobot, readPalette, TIER_LABEL, type Camera, type Palette, type RenderOptions, type Tier, type WipeStats } from '../../sim/render';

export type Brush = 'food' | 'obstacle';

interface SimCanvasProps {
  engine: SwarmEngine;
  options: RenderOptions;
  label: string;
  /** Enables selection, editing and the context menu. */
  interactive?: boolean;
  onSelect?: (robot: number | null) => void;
  onEvent?: (e: SimEvent) => void;
  brush?: Brush;
  onWipe?: (fraction: number) => void;
  onTier?: (tier: Tier) => void;
  onWipeStats?: (s: WipeStats | null) => void;
  /** Allow pan and zoom (on by default when interactive). */
  zoomable?: boolean;
}

const MIN_ZOOM = 1;
const MAX_ZOOM = 6;
const LONG_PRESS_MS = 500;
const BRUSH_RADIUS = 1.6;

interface Menu {
  sx: number;
  sy: number;
  gx: number;
  gy: number;
  /** Clamped on-screen position, computed when the menu opens. */
  left: number;
  top: number;
}

/**
 * The arena. Drawn every animation frame by ArenaRenderer (so effects keep
 * moving while paused); interaction state lives in refs, not React state.
 */
export function SimCanvas({
  engine,
  options,
  label,
  interactive = false,
  onSelect,
  onEvent,
  brush = 'food',
  onWipe,
  onTier,
  onWipeStats,
  zoomable = interactive,
}: SimCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const cam = useRef<Camera>({ zoom: 1, ox: 0, oy: 0 });
  const size = useRef({ w: 0, h: 0 });
  const opts = useRef(options);
  const engineRef = useRef(engine);
  const cb = useRef({ onSelect, onEvent, onWipe, onTier, onWipeStats, brush });
  const [menu, setMenu] = useState<Menu | null>(null);
  const [zoomShown, setZoomShown] = useState(1);
  const [brushAt, setBrushAt] = useState<{ x: number; y: number; d: number } | null>(null);
  const [hint, setHint] = useState(() => {
    try {
      return interactive && localStorage.getItem('pheromone-swarm.hint.canvas') !== 'seen';
    } catch {
      return false;
    }
  });

  useEffect(() => {
    opts.current = options;
    cb.current = { onSelect, onEvent, onWipe, onTier, onWipeStats, brush };
    engineRef.current = engine;
  });

  // ---------------------------------------------------------------- render loop
  useEffect(() => {
    const canvas = canvasRef.current;
    const wrap = wrapRef.current;
    if (!canvas || !wrap) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const e0 = engineRef.current;
    const renderer = new ArenaRenderer(e0.world.width, e0.world.height);
    let pal: Palette = readPalette();
    let raf = 0;
    let lastEngine = e0;
    let slowSince = 0;
    let fastSince = 0;
    let lastT = performance.now();
    let lastStats: WipeStats | null = null;

    let resizeRaf = 0;
    const ro = new ResizeObserver(([entry]) => {
      if (!entry) return;
      const width = entry.contentRect.width;
      // Defer to the next frame: resizing here changes our own height, which would
      // otherwise re-trigger the observer in the same frame.
      cancelAnimationFrame(resizeRaf);
      resizeRaf = requestAnimationFrame(() => resize(width));
    });
    const resize = (width: number) => {
      const e = engineRef.current;
      const w = Math.max(1, Math.floor(width));
      if (w === size.current.w) return;
      const h = Math.max(1, Math.floor((w * e.world.height) / e.world.width));
      const dpr = window.devicePixelRatio || 1;
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      canvas.style.height = `${h}px`;
      const k = size.current.w ? w / size.current.w : 1;
      cam.current = { zoom: cam.current.zoom, ox: cam.current.ox * k, oy: cam.current.oy * k };
      size.current = { w, h };
    };
    ro.observe(wrap);
    let onScreen = false; // the observer reports within a frame; until then, treat as off-screen
    // Off-screen canvases still redraw about once a second, so one is never blank
    // or stale when scrolled to; on-screen ones draw every frame.
    // First off-screen refresh after ~1 s, staggered so several canvases on one page
    // never refresh in the same frame.
    let lastDraw = performance.now() + Math.random() * 600;
    const io = new IntersectionObserver(([entry]) => {
      onScreen = entry?.isIntersecting ?? true;
    });
    io.observe(wrap);
    const mo = new MutationObserver(() => {
      pal = readPalette();
    });
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    const mq = window.matchMedia('(prefers-color-scheme: light)');
    const onScheme = () => {
      pal = readPalette();
    };
    mq.addEventListener('change', onScheme);

    const frame = (t: number) => {
      const e = engineRef.current;
      if (e !== lastEngine) {
        renderer.reset();
        lastEngine = e;
      }
      const dt = t - lastT;
      lastT = t;
      // Quality tiers: degrade after 2 s above 20 ms per frame, recover after 8 s under 12 ms.
      if (dt > 20 && dt < 250) {
        slowSince ||= t;
        fastSince = 0;
        if (t - slowSince > 2000 && renderer.tier < 2) {
          const from = renderer.tier;
          renderer.tier = (renderer.tier + 1) as Tier;
          slowSince = 0;
          track.set('Render quality', TIER_LABEL[from], TIER_LABEL[renderer.tier]);
          cb.current.onTier?.(renderer.tier);
        }
      } else if (dt < 12) {
        fastSince ||= t;
        slowSince = 0;
        if (t - fastSince > 8000 && renderer.tier > 0) {
          const from = renderer.tier;
          renderer.tier = (renderer.tier - 1) as Tier;
          fastSince = 0;
          track.set('Render quality', TIER_LABEL[from], TIER_LABEL[renderer.tier]);
          cb.current.onTier?.(renderer.tier);
        }
      }
      const { w, h } = size.current;
      const visible = onScreen && document.visibilityState === 'visible';
      if (w && h && (visible || t - lastDraw > 1000)) {
        lastDraw = t;
        // Off-screen refreshes are cheap: no blurred glow, particles or grid (tier 2).
        const tier = renderer.tier;
        if (!visible) renderer.tier = 2;
        const dpr = window.devicePixelRatio || 1;
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        renderer.draw(ctx, e, w, h, cam.current, opts.current, pal, t);
        renderer.tier = tier;
        const st = renderer.wipeStats;
        if (st !== lastStats && (!st || !lastStats || st.meanAbs !== lastStats.meanAbs || st.bits !== lastStats.bits)) {
          lastStats = st;
          cb.current.onWipeStats?.(st);
        }
      }
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(raf);
      cancelAnimationFrame(resizeRaf);
      ro.disconnect();
      io.disconnect();
      mo.disconnect();
      mq.removeEventListener('change', onScheme);
    };
  }, []);

  // ---------------------------------------------------------------- camera helpers
  const clampCam = (c: Camera): Camera => {
    const { w, h } = size.current;
    const zoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, c.zoom));
    const minX = w - w * zoom;
    const minY = h - h * zoom;
    return { zoom, ox: Math.min(0, Math.max(minX, c.ox)), oy: Math.min(0, Math.max(minY, c.oy)) };
  };
  const zoomAt = (factor: number, sx: number, sy: number) => {
    const c = cam.current;
    const z = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, c.zoom * factor));
    const k = z / c.zoom;
    cam.current = clampCam({ zoom: z, ox: sx - (sx - c.ox) * k, oy: sy - (sy - c.oy) * k });
    setZoomShown(cam.current.zoom);
  };
  const toGrid = (sx: number, sy: number) => {
    const e = engineRef.current;
    const base = size.current.w / e.world.width;
    const s = base * cam.current.zoom;
    return { gx: (sx - cam.current.ox) / s, gy: (sy - cam.current.oy) / s };
  };
  const local = (ev: { clientX: number; clientY: number }) => {
    const r = canvasRef.current!.getBoundingClientRect();
    return { sx: ev.clientX - r.left, sy: ev.clientY - r.top };
  };
  const resetView = (via: string) => {
    const before = cam.current.zoom;
    cam.current = { zoom: 1, ox: 0, oy: 0 };
    setZoomShown(1);
    track.gesture('reset view', `reset the arena view (was ${before.toFixed(1)}x, via ${via})`);
  };
  const dismissHint = () => {
    setHint(false);
    try {
      localStorage.setItem('pheromone-swarm.hint.canvas', 'seen');
    } catch {
      /* not remembered */
    }
  };

  // ---------------------------------------------------------------- pointer gestures
  const pointers = useRef(new Map<number, { sx: number; sy: number }>());
  const g = useRef({
    mode: 'idle' as 'idle' | 'maybe' | 'pan' | 'pinch' | 'paint' | 'wipe',
    startSx: 0,
    startSy: 0,
    startCam: { zoom: 1, ox: 0, oy: 0 } as Camera,
    pinchDist: 0,
    pinchZoom: 1,
    vx: 0,
    vy: 0,
    lastMoveT: 0,
    longPress: 0 as ReturnType<typeof setTimeout> | 0,
    painted: new Set<number>(),
    lastTap: 0,
    zoomFrom: 1,
  });
  const wheelTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const wheelFrom = useRef(1);

  const menuAt = (sx: number, sy: number, gx: number, gy: number): Menu => ({
    sx,
    sy,
    gx,
    gy,
    left: Math.max(0, Math.min(sx, size.current.w - 200)),
    top: Math.max(0, Math.min(sy, size.current.h - 180)),
  });

  const brushPreview = (p: { sx: number; sy: number }) => ({
    x: p.sx,
    y: p.sy,
    d: BRUSH_RADIUS * 2 * (size.current.w / engineRef.current.world.width) * cam.current.zoom,
  });

  const nearDivider = (sx: number) => {
    const o = opts.current;
    if (o.wipe === null) return false;
    const e = engineRef.current;
    const split = cam.current.ox + e.world.width * (size.current.w / e.world.width) * cam.current.zoom * o.wipe;
    return Math.abs(sx - split) < 14;
  };

  const onPointerDown = (ev: React.PointerEvent<HTMLCanvasElement>) => {
    if (!interactive && !zoomable) return;
    ev.currentTarget.setPointerCapture(ev.pointerId);
    const p = local(ev);
    pointers.current.set(ev.pointerId, p);
    setMenu(null);
    const s = g.current;
    if (pointers.current.size === 2 && zoomable) {
      const [a, b] = [...pointers.current.values()] as [{ sx: number; sy: number }, { sx: number; sy: number }];
      s.mode = 'pinch';
      s.pinchDist = Math.hypot(a.sx - b.sx, a.sy - b.sy);
      s.pinchZoom = cam.current.zoom;
      s.zoomFrom = cam.current.zoom;
      if (s.longPress) clearTimeout(s.longPress);
      return;
    }
    s.startSx = p.sx;
    s.startSy = p.sy;
    s.startCam = { ...cam.current };
    s.vx = 0;
    s.vy = 0;
    s.lastMoveT = ev.timeStamp;
    if (interactive && nearDivider(p.sx)) {
      s.mode = 'wipe';
      return;
    }
    if (interactive && ev.shiftKey && cb.current.onEvent) {
      s.mode = 'paint';
      s.painted = new Set();
      paintAt(p.sx, p.sy);
      return;
    }
    s.mode = 'maybe';
    if (interactive && ev.pointerType !== 'mouse') {
      s.longPress = setTimeout(() => {
        if (g.current.mode === 'maybe') {
          const { gx, gy } = toGrid(p.sx, p.sy);
          g.current.mode = 'idle';
          setMenu(menuAt(p.sx, p.sy, gx, gy));
          track.gesture('long-press', `opened the arena menu at (${gx.toFixed(0)}, ${gy.toFixed(0)}) with a long press`);
          if (navigator.vibrate && localStorage.getItem('pheromone-swarm.haptics') === 'on') navigator.vibrate(12);
        }
      }, LONG_PRESS_MS);
    }
  };

  const paintAt = (sx: number, sy: number) => {
    const { gx, gy } = toGrid(sx, sy);
    const e = engineRef.current;
    if (gx < 0 || gy < 0 || gx >= e.world.width || gy >= e.world.height) return;
    const key = Math.floor(gy) * e.world.width + Math.floor(gx);
    if (g.current.painted.has(key)) return;
    g.current.painted.add(key);
    const x = Math.floor(gx) + 0.5;
    const y = Math.floor(gy) + 0.5;
    cb.current.onEvent?.(
      cb.current.brush === 'food' ? { kind: 'food', x, y, radius: BRUSH_RADIUS, units: 1 } : { kind: 'obstacle', x, y, radius: BRUSH_RADIUS },
    );
  };

  const onPointerMove = (ev: React.PointerEvent<HTMLCanvasElement>) => {
    const p = local(ev);
    if (interactive && ev.shiftKey && g.current.mode === 'idle') setBrushAt(brushPreview(p));
    else if (brushAt && !ev.shiftKey && g.current.mode !== 'paint') setBrushAt(null);
    if (!pointers.current.has(ev.pointerId)) return;
    pointers.current.set(ev.pointerId, p);
    const s = g.current;
    if (s.mode === 'pinch' && pointers.current.size >= 2) {
      const [a, b] = [...pointers.current.values()] as [{ sx: number; sy: number }, { sx: number; sy: number }];
      const d = Math.hypot(a.sx - b.sx, a.sy - b.sy);
      const target = (s.pinchZoom * d) / Math.max(1, s.pinchDist);
      zoomAt(target / cam.current.zoom, (a.sx + b.sx) / 2, (a.sy + b.sy) / 2);
      return;
    }
    if (s.mode === 'wipe') {
      const fw = size.current.w * cam.current.zoom;
      const f = Math.min(1, Math.max(0, (p.sx - cam.current.ox) / fw));
      cb.current.onWipe?.(f);
      return;
    }
    if (s.mode === 'paint') {
      setBrushAt(brushPreview(p));
      paintAt(p.sx, p.sy);
      return;
    }
    const dx = p.sx - s.startSx;
    const dy = p.sy - s.startSy;
    if (s.mode === 'maybe' && Math.hypot(dx, dy) > 5 && zoomable) {
      s.mode = 'pan';
      if (s.longPress) clearTimeout(s.longPress);
    }
    if (s.mode === 'pan') {
      const now = ev.timeStamp;
      const prev = { ...cam.current };
      cam.current = clampCam({ zoom: s.startCam.zoom, ox: s.startCam.ox + dx, oy: s.startCam.oy + dy });
      const dt = Math.max(1, now - s.lastMoveT);
      s.vx = ((cam.current.ox - prev.ox) / dt) * 16;
      s.vy = ((cam.current.oy - prev.oy) / dt) * 16;
      s.lastMoveT = now;
    }
  };

  const onPointerUp = (ev: React.PointerEvent<HTMLCanvasElement>) => {
    const p = local(ev);
    pointers.current.delete(ev.pointerId);
    const s = g.current;
    if (s.longPress) clearTimeout(s.longPress);
    if (s.mode === 'pinch') {
      if (pointers.current.size < 2) {
        track.gesture('pinch', `pinch-zoomed the arena ${s.zoomFrom.toFixed(1)}x -> ${cam.current.zoom.toFixed(1)}x`);
        s.mode = 'idle';
      }
      return;
    }
    if (s.mode === 'wipe') {
      track.gesture('wipe', `moved the precision divider to ${Math.round((opts.current.wipe ?? 0) * 100)}%`);
    } else if (s.mode === 'paint') {
      track.gesture('brush', `painted ${s.painted.size} ${cb.current.brush === 'food' ? 'food' : 'obstacle'} cells`);
      setBrushAt(null);
    } else if (s.mode === 'pan') {
      track.gesture('pan', `panned the arena (zoom ${cam.current.zoom.toFixed(1)}x)`);
      const reduce = opts.current.reducedMotion;
      if (!reduce && Math.hypot(s.vx, s.vy) > 1) {
        let vx = s.vx;
        let vy = s.vy;
        const glide = () => {
          vx *= 0.92;
          vy *= 0.92;
          cam.current = clampCam({ ...cam.current, ox: cam.current.ox + vx, oy: cam.current.oy + vy });
          if (Math.hypot(vx, vy) > 0.3 && g.current.mode === 'idle') requestAnimationFrame(glide);
        };
        s.mode = 'idle';
        requestAnimationFrame(glide);
      }
    } else if (s.mode === 'maybe' && interactive) {
      const now = ev.timeStamp;
      if (now - s.lastTap < 300 && zoomable) {
        resetView(ev.pointerType === 'mouse' ? 'double-click' : 'double-tap');
        s.lastTap = 0;
      } else {
        s.lastTap = now;
        const { gx, gy } = toGrid(p.sx, p.sy);
        const e = engineRef.current;
        const hit = pickRobot(e, gx, gy, 5 / cam.current.zoom + 1);
        cb.current.onSelect?.(hit);
        if (hit !== null) {
          const r = e.robots[hit];
          track.gesture('select', `selected robot #${hit}${r?.state === 'RETURN' ? ' (carrying food)' : ' (searching)'}`);
        }
      }
    }
    s.mode = 'idle';
  };

  const onWheel = (ev: WheelEvent) => {
    if (!zoomable) return;
    ev.preventDefault();
    if (!wheelTimer.current) wheelFrom.current = cam.current.zoom;
    const p = local(ev);
    zoomAt(Math.exp(-ev.deltaY * 0.0015), p.sx, p.sy);
    if (wheelTimer.current) clearTimeout(wheelTimer.current);
    wheelTimer.current = setTimeout(() => {
      wheelTimer.current = null;
      if (cam.current.zoom !== wheelFrom.current) track.gesture('zoom', `zoomed the arena ${wheelFrom.current.toFixed(1)}x -> ${cam.current.zoom.toFixed(1)}x (wheel)`);
    }, 400);
  };

  useEffect(() => {
    const c = canvasRef.current;
    if (!c) return;
    c.addEventListener('wheel', onWheel, { passive: false });
    return () => c.removeEventListener('wheel', onWheel);
  });

  const onKeyDown = (ev: ReactKeyboardEvent<HTMLCanvasElement>) => {
    const { w, h } = size.current;
    const step = 40;
    const before = cam.current.zoom;
    if (ev.key === 'Escape') {
      setMenu(null);
      cb.current.onSelect?.(null);
      return;
    }
    if (!zoomable) return;
    if (ev.key === '+' || ev.key === '=') zoomAt(1.25, w / 2, h / 2);
    else if (ev.key === '-' || ev.key === '_') zoomAt(0.8, w / 2, h / 2);
    else if (ev.key === '0') resetView('keyboard');
    else if (ev.key.startsWith('Arrow')) {
      const dx = ev.key === 'ArrowLeft' ? step : ev.key === 'ArrowRight' ? -step : 0;
      const dy = ev.key === 'ArrowUp' ? step : ev.key === 'ArrowDown' ? -step : 0;
      cam.current = clampCam({ ...cam.current, ox: cam.current.ox + dx, oy: cam.current.oy + dy });
    } else return;
    ev.preventDefault();
    if (cam.current.zoom !== before) track.gesture('zoom', `zoomed the arena ${before.toFixed(1)}x -> ${cam.current.zoom.toFixed(1)}x (keyboard)`);
  };

  const menuAction = (kind: 'food' | 'obstacle' | 'clear' | 'spawn') => {
    if (!menu) return;
    const { gx, gy } = menu;
    const ev: SimEvent =
      kind === 'food'
        ? { kind: 'food', x: gx, y: gy, radius: 2.5, units: 3 }
        : kind === 'obstacle'
          ? { kind: 'obstacle', x: gx, y: gy, radius: 2.5 }
          : kind === 'clear'
            ? { kind: 'clear', x: gx, y: gy, radius: 6 }
            : { kind: 'spawn', x: gx, y: gy, heading: 0 };
    cb.current.onEvent?.(ev);
    const what = { food: 'dropped food', obstacle: 'added an obstacle', clear: 'cleared scent', spawn: 'spawned a robot' }[kind];
    track.gesture('arena menu', `${what} at (${gx.toFixed(0)}, ${gy.toFixed(0)})`);
    setMenu(null);
  };

  const zoomBtn = (factor: number, labelText: string) => {
    const before = cam.current.zoom;
    zoomAt(factor, size.current.w / 2, size.current.h / 2);
    if (cam.current.zoom !== before) track.gesture('zoom', `zoomed the arena ${before.toFixed(1)}x -> ${cam.current.zoom.toFixed(1)}x (${labelText} button)`);
  };

  return (
    <div ref={wrapRef} className="relative w-full select-none">
      <canvas
        ref={canvasRef}
        tabIndex={interactive || zoomable ? 0 : -1}
        role="img"
        aria-label={label}
        className={`block w-full rounded-[var(--radius-lg)] shadow-1 ring-1 ring-line ${interactive ? 'cursor-crosshair' : ''}`}
        // Reserve the arena's shape before the first resize so nothing below it jumps.
        style={{ touchAction: interactive || zoomable ? 'none' : 'auto', aspectRatio: `${engine.world.width} / ${engine.world.height}` }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onPointerLeave={() => setBrushAt(null)}
        onContextMenu={(ev) => {
          if (!interactive || !cb.current.onEvent) return;
          ev.preventDefault();
          const p = local(ev);
          const { gx, gy } = toGrid(p.sx, p.sy);
          setMenu(menuAt(p.sx, p.sy, gx, gy));
          track.gesture('right-click', `opened the arena menu at (${gx.toFixed(0)}, ${gy.toFixed(0)}) with a right-click`);
        }}
        onKeyDown={onKeyDown}
      />
      {brushAt && (
        <span
          className={`pointer-events-none absolute rounded-full border-2 ${brush === 'food' ? 'border-trail-food' : 'border-fg'}`}
          style={{
            left: brushAt.x,
            top: brushAt.y,
            width: brushAt.d,
            height: brushAt.d,
            transform: 'translate(-50%, -50%)',
          }}
          aria-hidden="true"
        />
      )}
      {zoomable && (
        <div className="absolute bottom-3 right-3 flex items-center gap-1 rounded-[var(--radius-md)] border border-line bg-[var(--header-bg)] p-1 text-muted shadow-2 backdrop-blur-md">
          <button type="button" onClick={() => zoomBtn(0.8, 'zoom out')} className="grid h-8 w-8 place-items-center rounded-[var(--radius-sm)] hover:bg-tint hover:text-fg" aria-label="Zoom out">
            <ZoomOut size={16} strokeWidth={1.5} aria-hidden="true" />
          </button>
          <span className="num w-11 text-center text-xs text-muted" aria-live="polite">
            {zoomShown.toFixed(1)}x
          </span>
          <button type="button" onClick={() => zoomBtn(1.25, 'zoom in')} className="grid h-8 w-8 place-items-center rounded-[var(--radius-sm)] hover:bg-tint hover:text-fg" aria-label="Zoom in">
            <ZoomIn size={16} strokeWidth={1.5} aria-hidden="true" />
          </button>
          <button type="button" onClick={() => resetView('button')} className="grid h-8 w-8 place-items-center rounded-[var(--radius-sm)] hover:bg-tint hover:text-fg" aria-label="Reset view">
            <Maximize2 size={15} strokeWidth={1.5} aria-hidden="true" />
          </button>
        </div>
      )}
      {hint && (
        <div className="absolute left-3 top-3 flex max-w-[calc(100%-1.5rem)] items-center gap-2 rounded-[var(--radius-pill)] border border-line bg-[var(--header-bg)] py-1 pl-3 pr-1 text-xs text-muted shadow-2 backdrop-blur-md">
          <span>Drag to pan, scroll or pinch to zoom, right-click or long-press for arena tools. Press ? for all shortcuts.</span>
          <button type="button" onClick={dismissHint} className="grid h-7 w-7 shrink-0 place-items-center rounded-full hover:bg-tint hover:text-fg" aria-label="Dismiss hint">
            <X size={13} strokeWidth={1.5} aria-hidden="true" />
          </button>
        </div>
      )}
      {menu && (
        <div
          role="menu"
          aria-label="Arena tools"
          className="absolute z-20 w-48 rounded-[var(--radius-md)] border border-line bg-raised p-1 shadow-2"
          style={{ left: menu.left, top: menu.top }}
          onKeyDown={(e) => {
            if (e.key === 'Escape') setMenu(null);
          }}
        >
          {(
            [
              ['food', 'Drop food here'],
              ['obstacle', 'Add an obstacle'],
              ['clear', 'Clear scent here'],
              ['spawn', 'Spawn a robot here'],
            ] as const
          ).map(([k, text], i) => (
            <button
              key={k}
              type="button"
              role="menuitem"
              autoFocus={i === 0}
              onClick={() => menuAction(k)}
              className="flex min-h-9 w-full items-center rounded-[var(--radius-sm)] px-2.5 text-left text-sm hover:bg-tint focus:bg-tint"
            >
              {text}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
