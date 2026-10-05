import { Pause, Play, RotateCcw, Save, Signpost, StepForward } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { api } from '../api/client';
import { track } from '../api/track';
import { useApi } from '../api/useApi';
import type { CommsPreset } from '../api/validators';
import { LineChart } from '../components/charts/LineChart';
import { isTyping, onCommand } from '../components/layout/commands';
import { ByteStrip } from '../components/sim/ByteStrip';
import { PatchView } from '../components/sim/PatchView';
import { SimCanvas, type Brush } from '../components/sim/SimCanvas';
import { BottomSheet } from '../components/ui/BottomSheet';
import { Button } from '../components/ui/Button';
import { Gauge } from '../components/ui/Gauge';
import { InfoTip } from '../components/ui/InfoTip';
import { Section } from '../components/ui/Section';
import { Segmented } from '../components/ui/Segmented';
import { Slider } from '../components/ui/Slider';
import { Page, PageHeader, Panel } from '../components/ui/Page';
import { Stat, StatStrip } from '../components/ui/Stat';
import { ErrorState, Skeleton } from '../components/ui/States';
import { Term } from '../components/ui/Term';
import { useToast } from '../components/ui/toastContext';
import { Toggle } from '../components/ui/Toggle';
import { Tour, type TourStep } from '../components/ui/Tour';
import { Tween } from '../components/ui/Tween';
import { useMediaQuery } from '../hooks/useMediaQuery';
import { useSimulation, type SimHooks } from '../hooks/useSimulation';
import { useMotionPreference } from '../motion/useMotionPreference';
import type { SimEvent, SwarmEngine } from '../sim/engine';
import { decodeMessage } from '../sim/messages';
import { getParams, getPreset, presetNames, unitsOf, type ConfigOverrides } from '../sim/params';
import { decodePayload, extractPatch, patchLength } from '../sim/patches';
import { bandwidthReadout, bitsLabel, platformEvents, platformSettings } from '../sim/platform';
import { DEFAULT_RENDER, TIER_LABEL, type ArenaTarget, type RenderOptions, type Tier, type WipeStats } from '../sim/render';
import { RunStreamer, type RunStreamState } from '../sim/runStream';

interface Comms {
  quantBits: number;
  msgHz: number;
  commsRadius: number;
}

type ArenaTool = 'food' | 'obstacle' | 'clear' | 'spawn';
const TOOL_LABEL: Record<ArenaTool, string> = { food: 'Drop food', obstacle: 'Add obstacle', clear: 'Clear scent', spawn: 'Spawn robot' };
/** Cells each arena tool affects (spawn adds one robot, so it marks a single cell). */
const TOOL_RADIUS: Record<ArenaTool, number> = { food: 2.5, obstacle: 2.5, clear: 6, spawn: 0.5 };
/** How long the pin stays on the arena after the last edit to the tool fields. */
const TOOL_PREVIEW_MS = 4000;

const TOUR: TourStep[] = [
  { target: 'canvas', title: 'This is the arena', body: 'Robots (triangles) leave the nest on the left to find food. Amber is the food trail. Blue is the scent that points home.' },
  { target: 'platform', title: 'Pick a real robot', body: 'Each robot has a real radio. Picking one sets how far robots can talk, how fast they move, and how much data the radio can carry.' },
  { target: 'bits', title: 'Choose the bit depth', body: 'This is how finely each scent value is rounded before it is sent. An 8-bit message is about a third of the size of a float32 one.' },
  { target: 'headline', title: 'Read the headline', body: 'This shows how much of the chosen radio the robots’ messages use. Over 100% means messages get lost.' },
  { target: 'run', title: 'Press Run', body: 'Each pulse is a real message. Switch between float32 and 8-bit to see the traffic shrink. Space also runs and pauses.' },
];

function fmtKbps(v: number): string {
  if (v >= 1000) return `${(v / 1000).toFixed(v >= 10000 ? 0 : 1)} Mbit/s`;
  if (v >= 10) return `${v.toFixed(0)} kbit/s`;
  return `${v.toFixed(2)} kbit/s`;
}

const pct = (v: number) => `${v.toFixed(v < 10 ? 2 : 1)}%`;

export default function Simulator() {
  const P = getParams();
  const ui = P.ui;
  const units = unitsOf(P);
  const toast = useToast();
  const m = useMotionPreference();
  const desktop = useMediaQuery('(min-width: 1280px)');
  const presets = useApi(() => api.presets(), 'presets');

  // ------------------------------------------------------------ run inputs
  const [preset, setPreset] = useState(P.defaultPreset);
  const [seed, setSeed] = useState(ui.defaultSeed);
  const [robots, setRobots] = useState(getPreset(P.defaultPreset).robots);
  const [platformId, setPlatformId] = useState<string | null>(null);
  const [speedTpf, setSpeedTpf] = useState(ui.ticksPerFrame[1] ?? ui.ticksPerFrame[0] ?? 1);
  const [running, setRunning] = useState(false);
  const [comms, setComms] = useState<Comms>({
    quantBits: P.comms.quantBits,
    msgHz: P.comms.msgHz,
    commsRadius: P.comms.commsRadius,
  });
  const [efficiency, setEfficiency] = useState(units.channelEfficiency);
  // What the current engine was built from; comms and platform changes during a run are recorded events.
  const [built, setBuilt] = useState({ comms, platformId: null as string | null, speed: P.robot.speed, bitrate: P.radio.bitrateKbps });

  const platform: CommsPreset | null = useMemo(
    () => (platformId ? (presets.data?.comms.find((c) => c.robot_id === platformId) ?? null) : null),
    [platformId, presets.data],
  );

  const overrides = useMemo<ConfigOverrides>(
    () => ({ robots, comms: { ...built.comms }, robot: { speed: built.speed }, radio: { bitrateKbps: built.bitrate } }),
    [robots, built],
  );

  // ------------------------------------------------------------ view state
  const [view, setView] = useState<RenderOptions>({ ...DEFAULT_RENDER, selected: 0, reducedMotion: m.reduced });
  const [brush, setBrush] = useState<Brush>('food');
  const [tier, setTier] = useState<Tier>(0);
  const [wipeStats, setWipeStats] = useState<WipeStats | null>(null);
  const [tourOpen, setTourOpen] = useState(false);
  const shownView = useMemo(() => ({ ...view, reducedMotion: m.reduced }), [view, m.reduced]);

  // ------------------------------------------------------------ streaming to the backend
  const streamerRef = useRef<{ engine: SwarmEngine | null; s: RunStreamer | null }>({ engine: null, s: null });
  const [stream, setStream] = useState<{ state: RunStreamState; runId: string | null; error: string | null; engine: SwarmEngine | null }>({
    state: 'idle',
    runId: null,
    error: null,
    engine: null,
  });
  // The platform is the one selected when the run registers (its first tick). A
  // platform picked after the engine was built is applied by recorded events, so
  // replay stays exact either way; this only labels the run correctly.
  const metaRef = useRef({ preset, seed, robots, platformId, overrides });
  useEffect(() => {
    metaRef.current = { preset, seed, robots, platformId, overrides };
  });
  const streamerFor = useCallback((e: SwarmEngine): RunStreamer => {
    const cur = streamerRef.current;
    if (cur.engine === e && cur.s) return cur.s;
    cur.s?.finish();
    const st = new RunStreamer(() => metaRef.current, () => setStream({ state: st.state, runId: st.runId, error: st.error, engine: e }));
    streamerRef.current = { engine: e, s: st };
    return st;
  }, []);
  const hooks = useMemo<SimHooks>(
    () => ({
      afterStep: (e, s, k) => {
        const st = streamerFor(e);
        st.register();
        st.row(s);
        if (k) st.keyframe(k);
      },
      onEvent: (rec, e) => streamerFor(e).event(rec),
    }),
    [streamerFor],
  );

  const sim = useSimulation({ preset, seed, overrides, ticksPerFrame: speedTpf, running, hooks });
  const engine = sim.engine;
  const s = sim.stats;
  const runState = stream.engine === engine ? stream : { state: 'idle' as RunStreamState, runId: null, error: null };

  // Replacing the engine (restart, new inputs) or leaving the page closes the run.
  useEffect(() => {
    return () => {
      const cur = streamerRef.current;
      if (cur.engine === engine) {
        cur.s?.finish();
        streamerRef.current = { engine: null, s: null };
      }
    };
  }, [engine]);
  const wasRunning = useRef(false);
  useEffect(() => {
    if (wasRunning.current && !running) streamerRef.current.s?.pause();
    wasRunning.current = running;
  }, [running]);

  // ------------------------------------------------------------ actions
  const summary = `${engine.robots.length} robots, seed ${seed}, ${bitsLabel(comms.quantBits)}, ${speedTpf}x ticks`;
  const toggleRun = (via = 'button') => {
    track.click(running ? 'Pause' : 'Run', { summary, via });
    setRunning(!running);
  };
  const stepOnce = (via = 'button') => {
    if (running) return;
    track.click('Step', { tick: engine.tick + 1, via });
    sim.step(1);
  };
  const restart = (via = 'button') => {
    track.click('Restart', { summary, via });
    setRunning(false);
    const next = {
      comms,
      platformId,
      speed: platform ? platform.speed_cells_per_tick : P.robot.speed,
      bitrate: platform ? platform.bitrate_kbps : P.radio.bitrateKbps,
    };
    if (JSON.stringify(next) === JSON.stringify(built)) sim.reset();
    else setBuilt(next);
  };
  const save = async () => {
    track.click('Save run', { tick: engine.tick });
    const st = streamerRef.current.s;
    if (!st || !st.runId) {
      toast(runState.error ? `Not saved: ${runState.error}` : 'Run the simulation first; there is nothing to save yet.', 'error');
      return;
    }
    try {
      await st.save(`${getPreset(preset).label}, seed ${seed}, ${platform?.label ?? 'ideal channel'}, ${bitsLabel(comms.quantBits)}`);
      toast(`Saved ${st.runId} (${engine.tick.toLocaleString()} ticks). It is on the Replay page.`, 'success');
    } catch (e) {
      toast(`Could not save: ${e instanceof Error ? e.message : String(e)}`, 'error');
    }
  };
  const applyEvent = (e: SimEvent) => sim.apply(e);

  const updateComms = (patch: Partial<Comms>) => {
    setComms((c) => ({ ...c, ...patch }));
    for (const [k, v] of Object.entries(patch) as [keyof Comms, number][]) sim.apply({ kind: 'set', path: `comms.${k}`, value: v });
  };
  const choosePlatform = (id: string | null) => {
    const next = id ? (presets.data?.comms.find((c) => c.robot_id === id) ?? null) : null;
    track.set('Robot platform', platform?.label ?? 'Ideal channel', next?.label ?? 'Ideal channel');
    setPlatformId(id);
    const ps = platformSettings(next, { commsRadius: P.comms.commsRadius, speed: P.robot.speed });
    for (const ev of platformEvents(ps)) sim.apply(ev);
    setComms((c) => ({ ...c, commsRadius: ps.commsRadius }));
  };

  // Keyboard shortcuts (off while typing) and command-palette commands.
  const actions = useRef({ toggleRun, stepOnce, restart, choosePlatform });
  useEffect(() => {
    actions.current = { toggleRun, stepOnce, restart, choosePlatform };
  });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (isTyping(e.target) || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.code === 'Space' && !(e.target instanceof HTMLButtonElement)) {
        e.preventDefault();
        actions.current.toggleRun('Space key');
      } else if (e.key === 's' || e.key === 'S') {
        e.preventDefault();
        actions.current.stepOnce('S key');
      } else if (e.key === 'r' || e.key === 'R') {
        e.preventDefault();
        actions.current.restart('R key');
      }
    };
    window.addEventListener('keydown', onKey);
    const off = onCommand((c) => {
      if (c.kind === 'run-toggle') actions.current.toggleRun('command palette');
      else if (c.kind === 'step') actions.current.stepOnce('command palette');
      else if (c.kind === 'restart') actions.current.restart('command palette');
      else if (c.kind === 'platform') actions.current.choosePlatform(c.robotId);
      else if (c.kind === 'tour') setTourOpen(true);
    });
    return () => {
      window.removeEventListener('keydown', onKey);
      off();
    };
  }, []);

  // First visit: open the tour once.
  useEffect(() => {
    let seen = true;
    try {
      seen = localStorage.getItem('pheromone-swarm.tour') === 'seen' || navigator.webdriver;
    } catch {
      /* no storage: no auto tour */
    }
    if (!seen) {
      const t = setTimeout(() => setTourOpen(true), 600);
      return () => clearTimeout(t);
    }
  }, []);

  // ------------------------------------------------------------ derived readouts
  const neighbours = s.tick > 0 ? s.avgDegree : 0;
  const readout = bandwidthReadout({
    patchSize: P.comms.patchSize,
    bitDepth: comms.quantBits,
    msgHz: comms.msgHz,
    neighbours,
    nominalBitrateKbps: platform?.bitrate_kbps ?? null,
    channelEfficiency: efficiency,
    headerBits: units.headerBits,
  });
  const util = readout.model.utilisationPct;
  const utilF32 = readout.float32.utilisationPct;
  const budgetKbps = readout.model.availableBps === null ? null : readout.model.availableBps / 1000;
  const h = sim.history;
  const measuredKbps = h.demandKbps.length ? h.demandKbps[h.demandKbps.length - 1]! : 0;
  const dropPct = s.rxBytes + s.droppedBytes > 0 ? (s.droppedBytes / (s.rxBytes + s.droppedBytes)) * 100 : 0;
  const totalFood = s.collected + s.foodRemaining;
  const sel = view.selected !== null ? engine.robots[view.selected] : undefined;
  const selPatch = sel ? extractPatch(engine.field, sel.x, sel.y, engine.cfg.comms.patchSize) : null;
  const lastMsg = sel ? (engine.lastMessage[sel.id] ?? null) : null;
  let heard: Float64Array | null = null;
  if (lastMsg) {
    const d = decodeMessage(lastMsg);
    const size = Math.round(Math.sqrt(((d.quantBits === 32 ? d.payload.length / 4 : (d.payload.length * 8) / d.quantBits) | 0) / 2));
    heard = decodePayload(d.payload, patchLength(size), engine.cfg.fields.normScale, d.quantBits);
  }
  const bitIdx = Math.max(0, ui.bitDepths.indexOf(comms.quantBits));

  // ------------------------------------------------------------ panels
  const [toolX, setToolX] = useState(60);
  const [toolY, setToolY] = useState(40);
  const [tool, setTool] = useState<ArenaTool>('food');
  // The pin shows on the arena while the tool fields are hovered or focused, and briefly after each edit.
  const [toolHover, setToolHover] = useState(false);
  const [toolFocus, setToolFocus] = useState(false);
  const [toolRecent, setToolRecent] = useState(false);
  const recentTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const touchTool = () => {
    setToolRecent(true);
    if (recentTimer.current) clearTimeout(recentTimer.current);
    recentTimer.current = setTimeout(() => setToolRecent(false), TOOL_PREVIEW_MS);
  };
  useEffect(
    () => () => {
      if (recentTimer.current) clearTimeout(recentTimer.current);
    },
    [],
  );
  const toolCellX = Math.min(engine.world.width - 1, Math.max(0, Number.isFinite(toolX) ? toolX : 0));
  const toolCellY = Math.min(engine.world.height - 1, Math.max(0, Number.isFinite(toolY) ? toolY : 0));
  const toolTarget = useMemo<ArenaTarget>(
    () => ({ x: toolCellX + 0.5, y: toolCellY + 0.5, radius: TOOL_RADIUS[tool], kind: tool, label: `${TOOL_LABEL[tool]} (${Math.floor(toolCellX)}, ${Math.floor(toolCellY)})` }),
    [toolCellX, toolCellY, tool],
  );
  const showTarget = toolHover || toolFocus || toolRecent;
  // The locator map in the tools panel always shows the pin, so it stays visible when the arena is scrolled away.
  const mapView = useMemo<RenderOptions>(
    () => ({ ...DEFAULT_RENDER, showLinks: false, showTrails: false, showRadius: false, selected: null, reducedMotion: m.reduced, target: toolTarget }),
    [m.reduced, toolTarget],
  );
  const pickOnMap = (e: ReactPointerEvent<HTMLDivElement>) => {
    const c = e.currentTarget.querySelector('canvas');
    if (!c) return;
    const r = c.getBoundingClientRect();
    const gx = Math.min(engine.world.width - 1, Math.max(0, Math.floor(((e.clientX - r.left) / r.width) * engine.world.width)));
    const gy = Math.min(engine.world.height - 1, Math.max(0, Math.floor(((e.clientY - r.top) / r.height) * engine.world.height)));
    setToolX(gx);
    setToolY(gy);
    touchTool();
    track.gesture('locator map', `placed the ${TOOL_LABEL[tool].toLowerCase()} pin at (${gx}, ${gy})`);
  };

  const runSection = (
    <Section
      id="sim-run"
      title="Run"
      hint="Changing these starts a new run."
      onReset={() => {
        setPreset(P.defaultPreset);
        setRobots(getPreset(P.defaultPreset).robots);
        setSeed(ui.defaultSeed);
        setSpeedTpf(ui.ticksPerFrame[1] ?? 1);
      }}
    >
      <div className="space-y-4">
        <div>
          <label htmlFor="arena" className="mb-1.5 flex items-center gap-1.5 text-sm font-medium">
            Arena <InfoTip label="Arena" text="The layout: where the nest, food and walls are. Each arena is defined in the parameter file." />
          </label>
          <select
            id="arena"
            value={preset}
            onChange={(e) => {
              const v = e.currentTarget.value;
              track.set('Arena', getPreset(preset).label, getPreset(v).label);
              setRunning(false);
              setPreset(v);
              setRobots(getPreset(v).robots);
            }}
            className="field w-full"
          >
            {presetNames().map((p) => (
              <option key={p} value={p}>
                {getPreset(p).label}
              </option>
            ))}
          </select>
        </div>
        <div data-tour="platform">
          <label htmlFor="platform" className="mb-1.5 flex items-center gap-1.5 text-sm font-medium">
            Robot platform
            <InfoTip label="Robot platform" text="A real robot from the catalogue. It sets the comms radius (from its radio range), the robots' speed, and the radio's bandwidth budget." />
          </label>
          {presets.data ? (
            <select
              id="platform"
              value={platformId ?? ''}
              onChange={(e) => choosePlatform(e.currentTarget.value || null)}
              className="field w-full"
            >
              <option value="">Ideal channel (no radio limit)</option>
              {presets.data.comms.map((c) => (
                <option key={c.id} value={c.robot_id}>
                  {c.label} ({c.radio_name}
                  {c.bitrate_kbps !== null ? `, ${fmtKbps(c.bitrate_kbps)}` : ''})
                </option>
              ))}
            </select>
          ) : presets.error ? (
            <ErrorState title="Platforms unavailable" message={presets.error} onRetry={presets.reload} />
          ) : (
            <Skeleton className="h-10 w-full" />
          )}
          {platform && (
            <dl className="mt-2.5 grid grid-cols-3 gap-2 rounded-[var(--radius-md)] border border-line bg-sunken p-2.5 text-xs">
              <div>
                <dt className="micro text-subtle">Radius</dt>
                <dd className="num m-0" data-testid="platform-radius">
                  {platform.comms_radius_cells.toFixed(0)} cells
                </dd>
              </div>
              <div>
                <dt className="micro text-subtle">Speed</dt>
                <dd className="num m-0">{platform.speed_cells_per_tick.toFixed(2)} cells/tick</dd>
              </div>
              <div>
                <dt className="micro text-subtle">Bitrate</dt>
                <dd className="num m-0">{platform.bitrate_kbps === null ? 'unpublished' : fmtKbps(platform.bitrate_kbps)}</dd>
              </div>
            </dl>
          )}
          {platform?.notes.map((n) => (
            <p key={n} className="mt-1.5 text-xs leading-snug text-muted">
              {n}
            </p>
          ))}
        </div>
        <div className="grid grid-cols-[1fr_auto] items-start gap-4">
          <Slider
            label="Robots"
            value={robots}
            min={ui.robots.min}
            max={ui.robots.max}
            marks={[ui.robots.min, 50, ui.robots.max]}
            help="How many robots are in the swarm."
            onChange={(v) => {
              setRunning(false);
              setRobots(v);
            }}
          />
          <div className="w-24">
            <label htmlFor="seed" className="mb-0.5 block text-sm font-medium">
              Seed
            </label>
            <input
              id="seed"
              type="number"
              min={0}
              value={seed}
              onChange={(e) => {
                setRunning(false);
                setSeed(Math.max(0, Math.floor(Number(e.currentTarget.value) || 0)));
              }}
              onBlur={(e) => track.set('Seed', String(ui.defaultSeed), e.currentTarget.value)}
              className="field num w-full px-2"
            />
          </div>
        </div>
        <Segmented
          label="Ticks per frame"
          help="How many simulation steps run per screen refresh. Higher is faster."
          options={ui.ticksPerFrame.map((t) => ({ value: t, label: `${t}x` }))}
          value={speedTpf}
          onChange={setSpeedTpf}
        />
      </div>
    </Section>
  );

  const commsSection = (
    <Section
      id="sim-comms"
      title="Communication"
      hint="Applied live and recorded, so replays match."
      onReset={() =>
        updateComms({ quantBits: P.comms.quantBits, msgHz: P.comms.msgHz, commsRadius: platform?.comms_radius_cells ?? P.comms.commsRadius })
      }
    >
      <div className="space-y-4">
        <div data-tour="bits">
          <Slider
            label="Bit depth"
            value={bitIdx}
            min={0}
            max={ui.bitDepths.length - 1}
            step={1}
            format={(i) => bitsLabel(ui.bitDepths[Math.round(i)] ?? 8)}
            snaps={[ui.bitDepths.indexOf(8), ui.bitDepths.indexOf(16), ui.bitDepths.indexOf(32)].filter((i) => i >= 0)}
            marks={[0, ui.bitDepths.indexOf(8), ui.bitDepths.length - 1].filter((i) => i >= 0)}
            help="How many bits each scent value uses in a message. float32 is full precision; 8-bit rounds each value to one of 256 levels."
            onChange={(i) => updateComms({ quantBits: ui.bitDepths[Math.round(i)] ?? 8 })}
          />
        </div>
        <Slider
          label="Comms radius"
          value={comms.commsRadius}
          min={ui.commsRadius.min}
          max={ui.commsRadius.max}
          unit="cells"
          marks={[ui.commsRadius.min, ui.commsRadius.max]}
          help={`How far a robot's messages reach. One cell is ${units.cellSizeM} m (an assumption).`}
          onChange={(v) => updateComms({ commsRadius: v })}
        />
        <Slider
          label="Send rate"
          value={comms.msgHz}
          min={ui.msgHz.min}
          max={units.tickHz}
          unit="Hz"
          marks={[ui.msgHz.min, units.tickHz]}
          help="Messages each robot sends per second."
          onChange={(v) => updateComms({ msgHz: v })}
        />
      </div>
    </Section>
  );

  const assumptionsSection = (
    <Section id="sim-assumptions" title="Assumptions" defaultOpen={false} hint="What the model assumes. Defaults come from sim_params.json." onReset={() => setEfficiency(units.channelEfficiency)}>
      <div className="space-y-4">
        <Slider
          label="Channel efficiency"
          value={efficiency}
          min={0.1}
          max={1}
          step={0.05}
          format={(v) => v.toFixed(2)}
          marks={[0.1, 1]}
          help="The share of a radio's advertised bitrate left for our messages after protocol overhead and retries. Changes the headline estimate; the simulated channel keeps the value in the parameter file."
          onChange={setEfficiency}
        />
        <dl className="grid grid-cols-2 gap-3 text-sm">
          {(
            [
              ['tickSeconds', 'Tick length', `${units.tickSeconds} s`],
              ['cellSizeM', 'Cell size', `${units.cellSizeM} m`],
              ['headerBits', 'Frame overhead', `${units.headerBits} bits`],
              ['channelEfficiency', 'Efficiency in file', units.channelEfficiency.toFixed(2)],
            ] as const
          ).map(([k, label, value]) => (
            <div key={k}>
              <dt className="micro flex items-center gap-1 text-muted">
                {label} <InfoTip label={label} text={P.assumptions[k].note} />
              </dt>
              <dd className="num m-0">
                {value} <span className="font-sans text-xs text-muted">({P.assumptions[k].status})</span>
              </dd>
            </div>
          ))}
        </dl>
      </div>
    </Section>
  );

  const viewSection = (
    <Section id="sim-view" title="View" defaultOpen={false}>
      <div className="space-y-1">
        <Toggle name="Food pheromone" label="Food pheromone" swatch="var(--trail-food)" checked={view.showFood} onChange={(v) => setView((o) => ({ ...o, showFood: v }))} />
        <Toggle name="Home scent" label="Home scent" swatch="var(--trail-home)" checked={view.showHome} onChange={(v) => setView((o) => ({ ...o, showHome: v }))} />
        <Toggle name="Message pulses" label="Message pulses" checked={view.showLinks} onChange={(v) => setView((o) => ({ ...o, showLinks: v }))} />
        <Toggle name="Robots" label="Robots" checked={view.showRobots} onChange={(v) => setView((o) => ({ ...o, showRobots: v }))} />
        <Toggle name="Robot trails" label="Robot trails" checked={view.showTrails} onChange={(v) => setView((o) => ({ ...o, showTrails: v }))} />
        <Toggle name="Selected robot's ranges" label="Selected robot's ranges" checked={view.showRadius} onChange={(v) => setView((o) => ({ ...o, showRadius: v }))} />
        <Toggle name="Precision wipe" label={`Precision wipe (float32 | ${bitsLabel(view.wipeBits)})`} checked={view.wipe !== null} onChange={(v) => setView((o) => ({ ...o, wipe: v ? 0.5 : null }))} />
      </div>
      {view.wipe !== null && (
        <div className="mt-3 space-y-3 rounded-[var(--radius-md)] border border-line bg-sunken p-3">
          <Slider
            label="Divider"
            value={Math.round(view.wipe * 100)}
            min={0}
            max={100}
            unit="%"
            help="Left of the line is the true field; right of it is what neighbours hear at the chosen bit depth. You can also drag the line on the arena."
            onChange={(v) => setView((o) => ({ ...o, wipe: v / 100 }))}
          />
          <Segmented label="Right side" options={[2, 4, 8, 32].map((b) => ({ value: b, label: bitsLabel(b) }))} value={view.wipeBits} onChange={(b) => setView((o) => ({ ...o, wipeBits: b }))} />
          {wipeStats && (
            <p className="text-sm">
              Difference from the true field: mean <span className="num">{wipeStats.meanAbs.toPrecision(2)}</span>, max <span className="num">{wipeStats.maxAbs.toPrecision(2)}</span>{' '}
              <span className="text-muted">(scent units; full scale is {P.fields.normScale})</span>
            </p>
          )}
        </div>
      )}
      <p className="mt-3 text-xs text-muted">
        Render quality: <span className="num text-fg">{TIER_LABEL[tier]}</span>. It drops automatically if frames take over 20 ms for 2 s.
      </p>
    </Section>
  );

  const inspectSection = (
    <Section
      id="sim-inspect"
      title="Inspect"
      actions={
        <select
          aria-label="Robot to inspect"
          value={view.selected ?? ''}
          onChange={(e) => {
            const v = e.currentTarget.value === '' ? null : Number(e.currentTarget.value);
            track.set('Inspected robot', view.selected === null ? 'none' : `#${view.selected}`, v === null ? 'none' : `#${v}`);
            setView((o) => ({ ...o, selected: v }));
          }}
          className="field field-sm num"
        >
          <option value="">None</option>
          {engine.robots.map((r) => (
            <option key={r.id} value={r.id}>
              Robot #{r.id}
            </option>
          ))}
        </select>
      }
    >
      {sel ? (
        <div className="space-y-4">
          <dl className="grid grid-cols-3 gap-3 text-sm">
            <div>
              <dt className="micro text-muted">State</dt>
              <dd className={`m-0 font-medium ${sel.state === 'RETURN' ? 'text-stat-3' : ''}`}>{sel.state === 'RETURN' ? 'Carrying food' : 'Searching'}</dd>
            </div>
            <div>
              <dt className="micro text-muted">Position</dt>
              <dd className="num m-0">
                {sel.x.toFixed(1)}, {sel.y.toFixed(1)}
              </dd>
            </div>
            <div>
              <dt className="micro text-muted">In range</dt>
              <dd className="num m-0">{engine.neighbours[sel.id]?.length ?? 0}</dd>
            </div>
          </dl>
          <div className="flex flex-wrap gap-4">
            <PatchView patch={selPatch} patchSize={engine.cfg.comms.patchSize} max={engine.cfg.fields.normScale} caption="True patch now" />
            {heard && <PatchView patch={heard} patchSize={Math.round(Math.sqrt(heard.length / 2))} max={engine.cfg.fields.normScale} caption="What neighbours heard" />}
          </div>
          <div>
            <p className="micro mb-2 text-muted">Last message sent</p>
            <ByteStrip bytes={lastMsg} />
          </div>
        </div>
      ) : (
        <p className="text-sm text-muted">Click or tap a robot on the arena, or pick one above. Esc deselects.</p>
      )}
      <div className="mt-4 border-t border-line pt-3">
        <p className="micro mb-2.5 flex items-center gap-1.5 text-muted">
          Arena tools
          <InfoTip label="Arena tools" text="The same edits as right-click or long-press on the arena, by keyboard. Shift-drag on the arena paints with the brush." />
        </p>
        <div
          onPointerEnter={() => setToolHover(true)}
          onPointerLeave={() => setToolHover(false)}
          onFocus={() => setToolFocus(true)}
          onBlur={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setToolFocus(false);
          }}
        >
          <div className="grid grid-cols-[1fr_auto_auto_auto] items-end gap-2">
            <select
              aria-label="Arena tool"
              value={tool}
              onChange={(e) => {
                setTool(e.currentTarget.value as ArenaTool);
                touchTool();
              }}
              className="field field-sm h-9"
            >
              <option value="food">Drop food</option>
              <option value="obstacle">Add obstacle</option>
              <option value="clear">Clear scent</option>
              <option value="spawn">Spawn robot</option>
            </select>
            <label className="text-xs text-muted">
              x
              <input
                type="number"
                value={toolX}
                min={0}
                max={engine.world.width - 1}
                onChange={(e) => {
                  setToolX(Number(e.currentTarget.value));
                  touchTool();
                }}
                className="field num block w-16 px-2"
              />
            </label>
            <label className="text-xs text-muted">
              y
              <input
                type="number"
                value={toolY}
                min={0}
                max={engine.world.height - 1}
                onChange={(e) => {
                  setToolY(Number(e.currentTarget.value));
                  touchTool();
                }}
                className="field num block w-16 px-2"
              />
            </label>
            <Button
              size="sm"
              onClick={() => {
                const x = toolCellX + 0.5;
                const y = toolCellY + 0.5;
                const ev: SimEvent =
                  tool === 'food'
                    ? { kind: 'food', x, y, radius: TOOL_RADIUS.food, units: 3 }
                    : tool === 'obstacle'
                      ? { kind: 'obstacle', x, y, radius: TOOL_RADIUS.obstacle }
                      : tool === 'clear'
                        ? { kind: 'clear', x, y, radius: TOOL_RADIUS.clear }
                        : { kind: 'spawn', x, y, heading: 0 };
                applyEvent(ev);
                track.click('Apply arena tool', { tool, x: toolX, y: toolY });
              }}
            >
              Apply
            </Button>
          </div>
          <p className="mt-1.5 text-xs text-muted">
            The pin marks where Apply will act. x runs 0–{engine.world.width - 1} left to right and y runs 0–{engine.world.height - 1} top to bottom. Click the map to move the pin.
          </p>
          <div className="mt-2 cursor-crosshair overflow-hidden rounded-[var(--radius-md)] border border-line" onPointerUp={pickOnMap}>
            <SimCanvas
              engine={engine}
              options={mapView}
              label={`Locator map: the pin marks where ${TOOL_LABEL[tool].toLowerCase()} will be applied, at x ${Math.floor(toolCellX)}, y ${Math.floor(toolCellY)}.`}
            />
          </div>
        </div>
        <div className="mt-3">
          <Segmented
            label="Shift-drag brush"
            options={[
              { value: 'food' as Brush, label: 'Food' },
              { value: 'obstacle' as Brush, label: 'Obstacle' },
            ]}
            value={brush}
            onChange={setBrush}
          />
        </div>
      </div>
    </Section>
  );

  const canvasView = useMemo(() => ({ ...shownView, target: showTarget ? toolTarget : null }), [shownView, showTarget, toolTarget]);

  const panel = (
    <div className="space-y-3">
      {runSection}
      {commsSection}
      {assumptionsSection}
      {viewSection}
      {inspectSection}
    </div>
  );

  return (
    <Page wide className="pb-28 xl:pb-20">
      <PageHeader
        eyebrow="Live instrument"
        title="Simulator"
        description={
          <>
            {getPreset(preset).description} Robots share their patch of the scent map by radio. The numbers below count those real messages.
          </>
        }
        actions={
          <>
            <Button
              variant="primary"
              data-tour="run"
              onClick={() => toggleRun()}
              shortcut="Space"
              icon={running ? <Pause size={16} strokeWidth={1.5} fill="currentColor" aria-hidden="true" /> : <Play size={16} strokeWidth={1.5} fill="currentColor" aria-hidden="true" />}
              className="min-w-28"
            >
              {running ? 'Pause' : 'Run'}
            </Button>
            <Button onClick={() => stepOnce()} disabledReason={running ? 'Pause first: Step moves one tick at a time.' : null} shortcut="S" icon={<StepForward size={16} strokeWidth={1.5} aria-hidden="true" />}>
              Step
            </Button>
            <Button onClick={() => restart()} shortcut="R" icon={<RotateCcw size={16} strokeWidth={1.5} aria-hidden="true" />}>
              Restart
            </Button>
            <Button onClick={() => void save()} disabledReason={s.tick === 0 ? 'Run the simulation first; there is nothing to save yet.' : null} icon={<Save size={16} strokeWidth={1.5} aria-hidden="true" />}>
              Save run
            </Button>
            <Button
              variant="ghost"
              onClick={() => {
                track.click('Tour');
                setTourOpen(true);
              }}
              icon={<Signpost size={16} strokeWidth={1.5} aria-hidden="true" />}
            >
              Tour
            </Button>
          </>
        }
      />

      {/* Headline: the one claim, computed live from the bandwidth model. */}
      <section data-tour="headline" aria-label="Radio use" className="panel relative grid gap-5 overflow-hidden p-5 shadow-2 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)] lg:p-6">
        <span className="absolute inset-y-0 left-0 w-1 bg-[image:var(--accent-gradient)]" aria-hidden="true" />
        <div className="pl-1">
          <span className="micro text-subtle">Radio use</span>
          {platform && util !== null ? (
            <p className="mt-2 font-display text-[clamp(1.25rem,1rem+0.8vw,1.6rem)] leading-snug tracking-[-0.01em]" data-testid="headline">
              Your <strong className="font-semibold">{bitsLabel(comms.quantBits)}</strong> patches use{' '}
              <Tween value={util} format={pct} className={`text-[1.35em] font-semibold ${util > 100 ? 'text-danger' : 'text-accent'}`} /> of a real{' '}
              <strong className="font-semibold">{platform.label}</strong> radio.
            </p>
          ) : platform ? (
            <p className="mt-2 font-display text-[clamp(1.25rem,1rem+0.8vw,1.6rem)] leading-snug tracking-[-0.01em]" data-testid="headline">
              {platform.label} does not publish its radio bitrate, so there is no budget to compare against.
            </p>
          ) : (
            <p className="mt-2 font-display text-[clamp(1.25rem,1rem+0.8vw,1.6rem)] leading-snug tracking-[-0.01em]" data-testid="headline">
              Pick a <strong className="font-semibold text-accent">robot platform</strong> to see how much of its radio these {bitsLabel(comms.quantBits)} patches would use.
            </p>
          )}
          <div className="mt-4">
            <Gauge pct={util} label={`Share of the ${platform?.label ?? 'radio'} budget used`} />
          </div>
          <p className="mt-3 text-xs leading-relaxed text-subtle">
            Model: {readout.model.patchBits.toFixed(0)} bits per message × {comms.msgHz} per second, against{' '}
            {platform?.bitrate_kbps != null ? `${fmtKbps(platform.bitrate_kbps)} × ${efficiency.toFixed(2)} efficiency, shared with ${neighbours.toFixed(1)} neighbours` : 'no budget'}. A radio&rsquo;s
            nominal bitrate is a ceiling, not real throughput.
          </p>
        </div>
        <div className="self-start rounded-[var(--radius-md)] border border-line bg-sunken p-4">
          <p className="micro text-muted">Same swarm, float32 vs {bitsLabel(comms.quantBits === 32 ? 8 : comms.quantBits)}</p>
          {platform && utilF32 !== null && util !== null ? (
            <>
              <div className="mt-3 grid grid-cols-2 gap-3">
                <div className="rounded-[var(--radius-sm)] border border-line bg-surface p-3">
                  <p className="micro text-subtle">float32</p>
                  <p className={`num mt-1 text-xl font-semibold ${utilF32 > 100 ? 'text-danger' : ''}`}>{pct(utilF32)}</p>
                </div>
                <div className="rounded-[var(--radius-sm)] border border-[color-mix(in_oklab,var(--accent-primary)_35%,var(--border-subtle))] bg-tint p-3">
                  <p className="micro text-muted">{bitsLabel(comms.quantBits)}</p>
                  <p className={`num mt-1 text-xl font-semibold ${util > 100 ? 'text-danger' : 'text-accent'}`}>{pct(util)}</p>
                </div>
              </div>
              <p className="mt-3 text-sm">{comms.quantBits === 32 ? 'Move the bit-depth slider to 8-bit to compare.' : `${(100 - (util / utilF32) * 100).toFixed(0)}% less airtime than float32.`}</p>
              {comms.quantBits !== 32 && (
                <Button
                  size="sm"
                  className="mt-3"
                  onClick={() => {
                    track.click('Try float32 now');
                    updateComms({ quantBits: 32 });
                    toast('Now sending float32. Watch the pulses grow; switch back with the bit-depth slider.');
                  }}
                >
                  Try float32 now
                </Button>
              )}
            </>
          ) : (
            <p className="mt-3 text-sm text-muted">
              One message is <span className="num text-fg">{readout.float32.patchBits.toFixed(0)}</span> bits at float32 and{' '}
              <span className="num font-semibold text-accent">{readout.model.patchBits.toFixed(0)}</span> bits at {bitsLabel(comms.quantBits)}.
            </p>
          )}
        </div>
      </section>

      <div className="mt-6 grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1fr)_380px]">
        <div className="min-w-0 space-y-5">
          <div className="panel overflow-hidden p-0">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line bg-sunken px-4 py-2.5">
              <span className="micro flex items-center gap-2 text-muted">
                <span
                  className={`h-2 w-2 rounded-full ${running ? 'bg-ok' : 'bg-line-strong'}`}
                  style={running ? { animation: 'live-pulse 1.8s var(--ease-out) infinite' } : undefined}
                  aria-hidden="true"
                />
                Arena · {getPreset(preset).label}
              </span>
              <p className="num m-0 text-xs text-muted" aria-live="polite" data-testid="run-status">
                Run:{' '}
                {runState.state === 'live' ? (
                  <span className="text-ok">recording to {runState.runId}</span>
                ) : runState.state === 'registering' ? (
                  'registering with the backend'
                ) : runState.state === 'failed' ? (
                  <span className="text-danger">not recorded ({runState.error})</span>
                ) : runState.state === 'closed' ? (
                  'closed'
                ) : (
                  'starts recording when you press Run'
                )}
              </p>
            </div>
            <div className="p-3 sm:p-4" data-tour="canvas">
              <SimCanvas
                engine={engine}
                options={canvasView}
                interactive
                brush={brush}
                onEvent={applyEvent}
                onSelect={(r) => setView((v) => ({ ...v, selected: r }))}
                onWipe={(f) => setView((v) => ({ ...v, wipe: f }))}
                onTier={setTier}
                onWipeStats={setWipeStats}
                label={`Swarm arena with ${engine.robots.length} robots at tick ${s.tick}. Amber is food scent, blue is home scent. ${s.collected} of ${totalFood} food delivered.`}
              />
            </div>
          </div>
          <StatStrip>
            <Stat testId="stat-tick" label="Tick" value={s.tick} format={(v) => Math.round(v).toLocaleString()} />
            <Stat label="Food delivered" value={s.collected} unit={`of ${totalFood}`} tone={3} />
            <Stat label={<Term id="coverage">Coverage</Term>} value={s.coverage * 100} format={(v) => v.toFixed(1)} unit="%" tone={2} />
            <Stat label="Sent per robot" value={measuredKbps} format={(v) => v.toFixed(2)} unit="kbit/s" how="measured" tone={1} />
            <Stat label="Messages lost" value={dropPct} format={(v) => v.toFixed(1)} unit="%" how="this tick" />
            <Stat label="Neighbours" value={s.avgDegree} format={(v) => v.toFixed(1)} unit="mean" tone={4} />
          </StatStrip>
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
            <Panel title="Radio use per robot" hint={<>Measured kbit/s sent per robot (one-second mean), with the platform&rsquo;s per-robot budget.</>}>
              <LineChart
                label="Measured kilobits per second sent per robot, with the radio budget"
                series={[{ name: `sent (${bitsLabel(comms.quantBits)})`, color: 'var(--chart-1)', values: h.demandKbps }]}
                refs={budgetKbps !== null ? [{ label: 'budget', value: budgetKbps, color: 'var(--danger)' }] : []}
                format={(v) => (v >= 100 ? v.toFixed(0) : v.toFixed(1))}
              />
            </Panel>
            <Panel title="Food delivered" hint="Units of food returned to the nest so far.">
              <LineChart label="Food delivered over time" series={[{ name: 'delivered', color: 'var(--chart-2)', values: h.collected }]} />
            </Panel>
          </div>
        </div>
        {desktop ? <aside aria-label="Simulation controls">{panel}</aside> : <BottomSheet title="Controls">{panel}</BottomSheet>}
      </div>

      <Tour
        steps={TOUR}
        open={tourOpen}
        onClose={() => {
          setTourOpen(false);
          try {
            localStorage.setItem('pheromone-swarm.tour', 'seen');
          } catch {
            /* not remembered */
          }
        }}
      />
    </Page>
  );
}
