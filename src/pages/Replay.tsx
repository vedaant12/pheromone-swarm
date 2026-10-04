import { CircleAlert, CircleCheck, Pause, Play, Trash2 } from 'lucide-react';
import { motion } from 'motion/react';
import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent as RPointerEvent } from 'react';
import { Link, useSearchParams } from 'react-router';
import { z } from 'zod';
import { api, errorMessage } from '../api/client';
import { track } from '../api/track';
import { useApi } from '../api/useApi';
import type { Run, RunDetail } from '../api/validators';
import { LineChart } from '../components/charts/LineChart';
import { isTyping } from '../components/layout/commands';
import { SimCanvas } from '../components/sim/SimCanvas';
import { Button } from '../components/ui/Button';
import { Kbd } from '../components/ui/Kbd';
import { Badge, Page, PageHeader, Panel } from '../components/ui/Page';
import { Segmented } from '../components/ui/Segmented';
import { EmptyState, ErrorState, Loading, Skeleton } from '../components/ui/States';
import { Stat, StatStrip } from '../components/ui/Stat';
import { useToast } from '../components/ui/toastContext';
import { Toggle } from '../components/ui/Toggle';
import { useMotionPreference } from '../motion/useMotionPreference';
import { LIVE_SETTINGS, type SimEvent } from '../sim/engine';
import { getPreset, type ConfigOverrides } from '../sim/params';
import { platformLabel } from '../sim/platform';
import { DEFAULT_RENDER } from '../sim/render';
import { ReplayController, type RecordedEvent } from '../sim/store';

const simEventSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('set'), path: z.enum(LIVE_SETTINGS), value: z.number().nullable() }),
  z.object({ kind: z.literal('food'), x: z.number(), y: z.number(), radius: z.number(), units: z.number() }),
  z.object({ kind: z.literal('obstacle'), x: z.number(), y: z.number(), radius: z.number() }),
  z.object({ kind: z.literal('clear'), x: z.number(), y: z.number(), radius: z.number() }),
  z.object({ kind: z.literal('spawn'), x: z.number(), y: z.number(), heading: z.number() }),
]) satisfies z.ZodType<SimEvent>;

function Timeline({ value, max, events, onSeek, onScrubEnd }: { value: number; max: number; events: RecordedEvent[]; onSeek: (t: number) => void; onScrubEnd: (from: number, to: number) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const m = useMotionPreference();
  const drag = useRef<{ from: number } | null>(null);
  const wheelFrom = useRef<number | null>(null);
  const wheelTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const at = (clientX: number) => {
    const r = ref.current!.getBoundingClientRect();
    return Math.round(Math.min(1, Math.max(0, (clientX - r.left) / r.width)) * max);
  };
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (Math.abs(e.deltaX) < Math.abs(e.deltaY)) return; // vertical wheel scrolls the page
      e.preventDefault();
      if (wheelFrom.current === null) wheelFrom.current = value;
      onSeek(Math.min(max, Math.max(0, value + Math.round(e.deltaX * (max / 800)))));
      if (wheelTimer.current) clearTimeout(wheelTimer.current);
      wheelTimer.current = setTimeout(() => {
        onScrubEnd(wheelFrom.current ?? 0, value);
        wheelFrom.current = null;
      }, 350);
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  });
  const frac = max ? value / max : 0;
  return (
    <div
      ref={ref}
      role="slider"
      tabIndex={0}
      aria-label="Replay position"
      aria-valuemin={0}
      aria-valuemax={max}
      aria-valuenow={value}
      aria-valuetext={`tick ${value} of ${max}`}
      className="relative h-11 cursor-pointer touch-none select-none rounded-[var(--radius-md)]"
      onPointerDown={(e: RPointerEvent<HTMLDivElement>) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        drag.current = { from: value };
        onSeek(at(e.clientX));
      }}
      onPointerMove={(e) => drag.current && onSeek(at(e.clientX))}
      onPointerUp={(e) => {
        if (drag.current) onScrubEnd(drag.current.from, at(e.clientX));
        drag.current = null;
      }}
      onKeyDown={(e: KeyboardEvent<HTMLDivElement>) => {
        const step = e.shiftKey ? 100 : 10;
        let t = value;
        if (e.key === 'ArrowRight') t += step;
        else if (e.key === 'ArrowLeft') t -= step;
        else if (e.key === 'Home') t = 0;
        else if (e.key === 'End') t = max;
        else return;
        e.preventDefault();
        onSeek(Math.min(max, Math.max(0, t)));
        onScrubEnd(value, Math.min(max, Math.max(0, t)));
      }}
    >
      <div className="absolute inset-x-0 top-1/2 h-1.5 -translate-y-1/2 rounded-full bg-sunken ring-1 ring-line" />
      <div className="absolute left-0 top-1/2 h-1.5 w-full origin-left -translate-y-1/2 rounded-full bg-[image:var(--accent-gradient)]" style={{ transform: `translateY(-50%) scaleX(${frac})` }} />
      {events.map((ev, i) => (
        <motion.span
          key={ev.seq}
          initial={m.reduced ? false : { scale: 0, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          transition={{ ...m.snappy, delay: m.reduced ? 0 : 0.03 * i }}
          className="absolute top-1 h-2.5 w-2.5 -translate-x-1/2 rounded-full bg-hot ring-2 ring-surface"
          style={{ left: `${(ev.tick / Math.max(1, max)) * 100}%` }}
          title={`tick ${ev.tick}: ${ev.event.kind}`}
        />
      ))}
      <motion.span
        className="absolute top-1/2 h-5 w-5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-accent bg-raised shadow-2"
        style={{ left: `${frac * 100}%` }}
        aria-hidden="true"
      />
    </div>
  );
}

function ReplayView({ run }: { run: RunDetail }) {
  const m = useMotionPreference();
  const inputs = useMemo(() => {
    const events: RecordedEvent[] = run.events.map((e) => ({ seq: e.seq, tick: e.tick, event: simEventSchema.parse(e.event) }));
    return {
      preset: run.preset,
      seed: run.seed,
      overrides: { ...(run.overrides as ConfigOverrides), robots: run.robots },
      ticks: run.ticks,
      events,
      keyframes: run.keyframes,
    };
  }, [run]);
  const [ctrl] = useState(() => new ReplayController(inputs));
  const [ready, setReady] = useState(0);
  const [tick, setTick] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(4);
  const [follow, setFollow] = useState(true);
  const shownSpeed = useRef(speed);

  useEffect(() => {
    let alive = true;
    ctrl
      .prepare((f) => alive && setReady(Math.min(0.999, f)))
      .then(() => {
        if (!alive) return;
        ctrl.seek(0);
        setReady(1);
      });
    return () => {
      alive = false;
    };
  }, [ctrl]);

  const seek = useCallback(
    (t: number) => {
      ctrl.seek(t);
      setTick(ctrl.engine.tick);
    },
    [ctrl],
  );

  // Playback with eased speed changes.
  useEffect(() => {
    if (!playing || ready < 1) return;
    let raf = 0;
    let acc = 0;
    const loop = () => {
      shownSpeed.current += (speed - shownSpeed.current) * (m.reduced ? 1 : 0.12);
      acc += shownSpeed.current;
      const n = Math.floor(acc);
      acc -= n;
      const t = Math.min(run.ticks, ctrl.engine.tick + n);
      seek(t);
      if (t >= run.ticks) {
        setPlaying(false);
        return;
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [playing, ready, speed, ctrl, run.ticks, seek, m.reduced]);

  // J / K / L and , / . (not while typing).
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (isTyping(e.target) || e.metaKey || e.ctrlKey || ready < 1) return;
      const k = e.key.toLowerCase();
      if (k === 'k' || e.code === 'Space') {
        e.preventDefault();
        track.click(playing ? 'Pause replay' : 'Play replay', { via: `${e.key} key` });
        setPlaying((p) => !p);
      } else if (k === 'j' || k === 'l') {
        const t = Math.min(run.ticks, Math.max(0, tick + (k === 'l' ? 100 : -100)));
        track.gesture('jump', `jumped to tick ${t} (was ${tick}, ${e.key} key)`);
        seek(t);
      } else if (e.key === ',' || e.key === '.') {
        setPlaying(false);
        seek(Math.min(run.ticks, Math.max(0, tick + (e.key === '.' ? 1 : -1))));
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [ready, playing, tick, run.ticks, seek]);

  const v = ctrl.verification;
  const at = ready >= 1 ? ctrl.history[Math.max(0, tick - 1)] : undefined;

  if (ready < 1) {
    return (
      <Loading label={`Re-simulating ${run.ticks} ticks`}>
        <div className="panel grid min-h-80 place-items-center">
          <div className="w-72 text-center">
            <p className="text-sm text-muted">Re-simulating {run.ticks.toLocaleString()} ticks from the saved seed and events</p>
            <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-sunken">
              <motion.div className="h-full origin-left bg-[image:var(--accent-gradient)]" animate={{ scaleX: ready }} transition={{ duration: 0.2 }} />
            </div>
          </div>
        </div>
      </Loading>
    );
  }

  return (
    <div className="space-y-4">
      <div
        className={`flex flex-wrap items-center gap-3 rounded-[var(--radius-md)] border px-4 py-3 text-sm ${
          !run.params_current || v.mismatches.length
            ? v.mismatches.length
              ? 'border-[color-mix(in_oklab,var(--danger)_40%,transparent)] bg-tint-danger'
              : 'border-[color-mix(in_oklab,var(--warn)_40%,transparent)] bg-tint-warn'
            : v.checked
              ? 'border-[color-mix(in_oklab,var(--success)_40%,transparent)] bg-tint-ok'
              : 'border-line bg-sunken'
        }`}
        data-testid="verification"
      >
        {!run.params_current ? (
          <span className="inline-flex items-center gap-2 text-warn">
            <CircleAlert size={17} strokeWidth={1.5} aria-hidden="true" /> Recorded with a different sim_params.json, so the replay cannot match exactly.
          </span>
        ) : v.mismatches.length ? (
          <span className="inline-flex items-center gap-2 text-danger">
            <CircleAlert size={17} strokeWidth={1.5} aria-hidden="true" /> Replay differs from the recording at tick {v.mismatches[0]!.tick} ({v.mismatches.length} of {v.checked} checkpoints).
          </span>
        ) : v.checked ? (
          <span className="inline-flex items-center gap-2 font-medium text-ok">
            <CircleCheck size={17} strokeWidth={1.5} aria-hidden="true" /> Verified: the replay matches the recording at all {v.checked} checkpoints.
          </span>
        ) : (
          <span className="text-muted">This run is shorter than one checkpoint, so there is nothing to verify yet.</span>
        )}
      </div>
      <div className="panel p-3 sm:p-4">
        <SimCanvas engine={ctrl.engine} options={{ ...DEFAULT_RENDER, showRadius: false, reducedMotion: m.reduced, showTrails: follow }} zoomable label={`Replay of ${run.name ?? run.id} at tick ${tick}`} />
      </div>
      <div className="panel p-4">
        <div className="flex flex-wrap items-center gap-4">
          <Button
            variant="primary"
            size="sm"
            onClick={() => {
              if (tick >= run.ticks) seek(0);
              track.click(playing ? 'Pause replay' : 'Play replay');
              setPlaying(!playing);
            }}
            shortcut="K"
            icon={playing ? <Pause size={14} strokeWidth={1.5} fill="currentColor" aria-hidden="true" /> : <Play size={14} strokeWidth={1.5} fill="currentColor" aria-hidden="true" />}
            className="w-28"
          >
            {playing ? 'Pause' : 'Play'}
          </Button>
          <div className="min-w-52 flex-1">
            <Timeline
              value={tick}
              max={run.ticks}
              events={inputs.events}
              onSeek={(t) => {
                setPlaying(false);
                seek(t);
              }}
              onScrubEnd={(from, to) => from !== to && track.gesture('scrub', `scrubbed the timeline to tick ${to} (was ${from})`)}
            />
          </div>
          <span className="num w-36 text-right text-sm">
            <span className="font-semibold text-fg">{tick.toLocaleString()}</span> <span className="text-subtle">/ {run.ticks.toLocaleString()}</span>
          </span>
        </div>
        <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-line pt-3">
          <div className="w-56">
            <Segmented label="Playback speed" hideLabel options={[1, 4, 16].map((x) => ({ value: x, label: `${x}x` }))} value={speed} onChange={setSpeed} />
          </div>
          <div className="w-56">
            <Toggle name="Replay trails" label="Robot trails" checked={follow} onChange={setFollow} />
          </div>
          <p className="text-xs text-muted">
            <Kbd>J</Kbd> <Kbd>K</Kbd> <Kbd>L</Kbd> back, play, forward; <Kbd>,</Kbd> <Kbd>.</Kbd> one tick; drag, click or swipe the timeline.
          </p>
        </div>
      </div>
      {at && (
        <StatStrip className="xl:grid-cols-4">
          <Stat label="Food delivered" value={at.collected} tone={3} />
          <Stat label="Coverage" value={at.coverage * 100} format={(x) => x.toFixed(1)} unit="%" tone={2} />
          <Stat label="Bytes this tick" value={at.rxBytes} format={(x) => Math.round(x).toLocaleString()} unit="B" tone={1} />
          <Stat label="Lost this tick" value={at.droppedBytes} format={(x) => Math.round(x).toLocaleString()} unit="B" />
        </StatStrip>
      )}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Panel title="Recorded: food delivered">
          <LineChart label="Recorded food delivered" xs={run.series.tick} series={[{ name: 'delivered', color: 'var(--chart-2)', values: run.series.collected }]} />
        </Panel>
        <Panel title="Recorded: bytes delivered per tick">
          <LineChart label="Recorded bytes delivered per tick" xs={run.series.tick} series={[{ name: 'delivered', color: 'var(--chart-1)', values: run.series.rx_bytes }, { name: 'lost', color: 'var(--text-subtle)', values: run.series.dropped_bytes, dashed: true }]} />
        </Panel>
      </div>
    </div>
  );
}

export default function Replay() {
  const toast = useToast();
  const [params, setParams] = useSearchParams();
  const [sort, setSort] = useState('-created_at');
  const [savedOnly, setSavedOnly] = useState(false);
  const runs = useApi(() => api.listRuns({ limit: 100, sort, saved: savedOnly }), `runs:${sort}:${savedOnly}`);
  const selected = params.get('run') ?? runs.data?.items[0]?.id ?? null;
  const detail = useApi<RunDetail | null>(() => (selected ? api.getRun(selected) : Promise.resolve(null)), `run:${selected ?? ''}`);
  const list: Run[] = runs.data?.items ?? [];
  const presets = useApi(() => api.presets(), 'presets');

  const remove = async (r: Run) => {
    if (!window.confirm(`Delete ${r.name ?? r.id}? This removes its telemetry from the database.`)) return;
    track.click('Delete run', { run: r.id });
    try {
      await api.deleteRun(r.id);
      toast(`Deleted ${r.id}.`, 'success');
      if (selected === r.id) setParams({});
      runs.reload();
    } catch (e) {
      toast(errorMessage(e), 'error');
    }
  };

  return (
    <Page wide>
      <PageHeader
        eyebrow="Verified playback"
        title="Replay"
        description="A saved run stores its seed, settings and every edit, not a video. Opening one re-runs it and checks it against the recording, tick for tick."
      />
      {runs.error && (
        <div>
          <ErrorState title="Could not load saved runs" message={runs.error} onRetry={runs.reload} />
        </div>
      )}
      {runs.loading && !runs.data ? (
        <Loading label="Loading saved runs">
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-[320px_minmax(0,1fr)]">
            <Skeleton className="h-80 w-full" />
            <Skeleton className="h-80 w-full" />
          </div>
        </Loading>
      ) : list.length === 0 && !runs.error ? (
        <div>
          <EmptyState
            title="No saved runs yet"
            body="Every run you start in the Simulator is recorded here automatically. Press Run there, let it go for a few seconds, then come back."
            action={
              <Link to="/simulator" viewTransition className="inline-flex h-10 items-center rounded-[var(--radius-md)] bg-[image:var(--button-primary)] px-4 font-medium text-on-accent shadow-glow hover:brightness-110">
                Open the simulator
              </Link>
            }
          />
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-[320px_minmax(0,1fr)]">
          <aside className="panel self-start p-3" aria-label="Saved runs">
            <div className="mb-3 flex items-center justify-between gap-2 border-b border-line px-1 pb-3">
              <label className="sr-only" htmlFor="run-sort">
                Sort runs
              </label>
              <select id="run-sort" value={sort} onChange={(e) => setSort(e.currentTarget.value)} className="field field-sm text-xs">
                <option value="-created_at">Newest first</option>
                <option value="created_at">Oldest first</option>
                <option value="-ticks">Longest first</option>
                <option value="name">By name</option>
              </select>
              <div className="w-32">
                <Toggle name="Saved runs only" label={<span className="text-xs">Saved only</span>} checked={savedOnly} onChange={setSavedOnly} />
              </div>
            </div>
            <ul className="max-h-[70vh] space-y-1 overflow-y-auto">
              {list.map((r) => (
                <li key={r.id} className="flex items-stretch gap-1">
                  <button
                    type="button"
                    onClick={() => {
                      track.click('Open run', { run: r.id });
                      setParams({ run: r.id });
                    }}
                    aria-current={r.id === selected}
                    className={`min-w-0 flex-1 rounded-[var(--radius-md)] border px-3 py-2.5 text-left transition-colors ${
                      r.id === selected ? 'border-[color-mix(in_oklab,var(--accent-primary)_40%,transparent)] bg-tint' : 'border-transparent hover:bg-sunken'
                    }`}
                  >
                    <span className={`block truncate text-sm font-medium ${r.id === selected ? 'text-accent' : ''}`}>{r.name ?? r.id}</span>
                    <span className="num mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted">
                      {r.id} · {r.ticks.toLocaleString()} ticks
                      <Badge tone={r.status === 'finished' ? 'ok' : r.status === 'running' ? 'warn' : 'neutral'} className="h-5 px-1.5 text-[10px]">
                        {r.status}
                      </Badge>
                      {r.saved ? (
                        <Badge tone="accent" className="h-5 px-1.5 text-[10px]">
                          saved
                        </Badge>
                      ) : null}
                    </span>
                  </button>
                  <button type="button" onClick={() => void remove(r)} className="grid w-10 place-items-center rounded-[var(--radius-md)] text-subtle hover:bg-tint-danger hover:text-danger" aria-label={`Delete ${r.name ?? r.id}`}>
                    <Trash2 size={16} strokeWidth={1.5} aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ul>
          </aside>
          <div className="min-w-0">
            {detail.error && <ErrorState title="Could not load this run" message={detail.error} onRetry={detail.reload} />}
            {detail.data ? (
              <>
                <p className="mb-3 text-sm text-muted">
                  {getPreset(detail.data.preset).label}, {detail.data.robots} robots, seed {detail.data.seed}, {platformLabel(presets.data?.comms, detail.data.platform_id)}, {detail.data.events.length} recorded events.
                </p>
                <ReplayView key={detail.data.id} run={detail.data} />
              </>
            ) : (
              !detail.error && <Skeleton className="h-96 w-full" />
            )}
          </div>
        </div>
      )}
    </Page>
  );
}
