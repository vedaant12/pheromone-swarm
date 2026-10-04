import { Activity, ArrowRight, ArrowUpRight, BookOpen, Bot, FlaskConical, History, Library, Scale } from 'lucide-react';
import { motion } from 'motion/react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router';
import { api } from '../api/client';
import { track } from '../api/track';
import { useApi } from '../api/useApi';
import type { CommsPreset, SweepDetail } from '../api/validators';
import { SimCanvas } from '../components/sim/SimCanvas';
import { Slider } from '../components/ui/Slider';
import { Stat } from '../components/ui/Stat';
import { Skeleton } from '../components/ui/States';
import { Term } from '../components/ui/Term';
import { useSimulation } from '../hooks/useSimulation';
import { useMotionPreference } from '../motion/useMotionPreference';
import { computeFacts, round, sweepEvidence, useMeasuredNeighbours, utilisation, type SweepEvidence } from '../content/facts';
import { getParams, getPreset } from '../sim/params';
import { levels } from '../sim/patches';
import { bitsLabel } from '../sim/platform';
import { DEFAULT_RENDER, type RenderOptions } from '../sim/render';

const STEPS: { title: string; body: string; view: Partial<RenderOptions> }[] = [
  { title: 'Robots wander', body: 'Each robot leaves the nest and wanders. At first nobody knows where the food is.', view: { showFood: false, showHome: false, showLinks: false, wipe: null } },
  { title: 'One finds food', body: 'When a robot bumps into food (the amber blobs), it picks some up and turns for home.', view: { showFood: false, showHome: false, showLinks: false, wipe: null } },
  { title: 'It lays a scent trail', body: 'On the way home it leaves a food scent, like an ant. The trail is strongest near the food.', view: { showFood: true, showHome: true, showLinks: false, wipe: null } },
  { title: 'Scent fades', body: 'Every scent slowly fades and spreads out. Trails that nobody uses disappear on their own.', view: { showFood: true, showHome: true, showLinks: false, wipe: null } },
  { title: 'Others follow', body: 'Other robots climb the scent toward the food. They also share what they smell with nearby robots by radio. Each pulse is one message.', view: { showFood: true, showHome: true, showLinks: true, wipe: null } },
  { title: 'The map is squeezed to save airtime', body: 'Each message rounds the scent values to a few bits. The right half shows 2-bit rounding so you can see it. At 8 bits the two halves look the same.', view: { showFood: true, showHome: true, showLinks: true, wipe: 0.5, wipeBits: 2 } },
];

function useEvidence() {
  const sweeps = useApi(() => api.listSweeps({ limit: 50 }), 'sweeps');
  const target = sweeps.data?.items.find((s) => s.status === 'finished' && s.request.bit_depths.includes(8) && s.request.bit_depths.includes(32));
  const detail = useApi<SweepDetail | null>(() => (target ? api.getSweep(target.id) : Promise.resolve(null)), `sweep:${target?.id ?? 'none'}`);
  const evidence: SweepEvidence | null = detail.data ? sweepEvidence(detail.data) : null;
  return { loading: sweeps.loading || detail.loading, error: sweeps.error ?? detail.error, evidence };
}

export default function Overview() {
  const P = getParams();
  const m = useMotionPreference();
  const facts = useMemo(() => computeFacts(), []);
  const presets = useApi(() => api.presets(), 'presets');
  const { evidence, loading: evLoading } = useEvidence();
  const crazyflie: CommsPreset | undefined = presets.data?.comms.find((c) => c.robot_id === 'crazyflie-2-1');
  const slowest: CommsPreset | undefined = presets.data?.comms
    .filter((c) => c.bitrate_kbps !== null)
    .sort((a, b) => (a.bitrate_kbps ?? 0) - (b.bitrate_kbps ?? 0))[0];

  const hero = P.ui.hero;
  const overrides = useMemo(() => ({ robots: hero.robots }), [hero.robots]);
  const sim = useSimulation({ preset: hero.preset, seed: hero.seed, overrides, ticksPerFrame: m.reduced ? 1 : 2, running: true, keepHistory: false, warmup: hero.warmupTicks });

  // Scroll story: the sticky mini-sim follows the step in view.
  const [step, setStep] = useState(0);
  const stepRefs = useRef<(HTMLLIElement | null)[]>([]);
  useEffect(() => {
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) if (e.isIntersecting) setStep(Number((e.target as HTMLElement).dataset.step));
      },
      { rootMargin: '-45% 0px -45% 0px' },
    );
    for (const el of stepRefs.current) if (el) io.observe(el);
    return () => io.disconnect();
  }, []);
  const storyView: RenderOptions = { ...DEFAULT_RENDER, showRadius: false, reducedMotion: m.reduced, ...STEPS[step]?.view };

  // File-size analogy: the real field, rounded to the chosen bit depth.
  const [bits, setBits] = useState(8);
  const fieldCells = P.grid.width * P.grid.height * 2;
  const sizeBytes = (b: number) => (fieldCells * b) / 8;
  const maxErrPct = bits === 32 ? 0 : (0.5 / levels(bits)) * 100;

  const neighbours = useMeasuredNeighbours();
  const u8 = crazyflie && neighbours !== null ? utilisation(crazyflie, 8, neighbours) : null;
  const u32 = crazyflie && neighbours !== null ? utilisation(crazyflie, 32, neighbours) : null;
  const s8 = slowest && neighbours !== null ? utilisation(slowest, 8, neighbours) : null;
  const s32 = slowest && neighbours !== null ? utilisation(slowest, 32, neighbours) : null;

  const st = sim.stats;
  const guide = [
    ['/simulator', 'Simulator', 'Watch the swarm live. Click first: Robot platform, then Run. The headline says how busy that robot’s radio would be.', Activity],
    ['/experiments', 'Experiments', 'Run many simulations at once on the server to compare 8-bit with float32. Click first: Run sweep.', FlaskConical],
    ['/replay', 'Replay', 'Watch a saved run again, tick by tick. The replay is checked against the recording, so it is exact.', History],
    ['/robots', 'Robots', 'The real robots and radios behind the numbers, with a source for every spec.', Bot],
    ['/method', 'Method', 'How the simulation works, what it assumes, and where it differs from real robots.', BookOpen],
    ['/glossary', 'Glossary', 'Plain meanings for every term, like tick, quantisation and comms radius.', Library],
  ] as const;

  return (
    <div>
      {/* ---------------------------------------------------------- hero */}
      <section className="mx-auto w-full max-w-[1280px] px-4 pb-14 pt-10 sm:px-6 lg:px-10 lg:pt-16">
        <div className="grid grid-cols-1 items-end gap-x-12 gap-y-8 lg:grid-cols-12">
          <div className="lg:col-span-7">
            <motion.span initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.4 }} className="micro inline-flex items-center gap-2 text-accent">
              <span className="h-px w-6 bg-accent" aria-hidden="true" />
              Swarm robotics · radio lab
            </motion.span>
            <motion.h1
              initial={{ opacity: 0, y: m.slide(12) }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.55, delay: 0.08, ease: [0.16, 1, 0.3, 1] }}
              className="mt-4 max-w-[15ch] text-display font-semibold tracking-[-0.03em]"
            >
              Can a robot swarm share its scent map over a <span className="text-gradient">small radio?</span>
            </motion.h1>
          </div>
          <div className="lg:col-span-5 lg:pb-3">
            <motion.p initial={{ opacity: 0, y: m.slide(8) }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.5, delay: 0.2 }} className="text-[17px] leading-relaxed text-muted">
              Robots here find food the way ants do, with scent trails. The trails live on a shared digital map, and every robot keeps telling its neighbours what it
              smells. This project asks one question: if each number is squeezed to 8 bits, does that chatter fit inside a real robot&rsquo;s radio?
            </motion.p>
            <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.4, delay: 0.32 }} className="mt-7 flex flex-wrap gap-3">
              <Link
                to="/simulator"
                viewTransition
                onClick={() => track.click('Open the simulator')}
                className="inline-flex h-12 items-center gap-2 rounded-[var(--radius-md)] bg-[image:var(--button-primary)] px-6 text-[15px] font-semibold text-on-accent shadow-glow transition-[filter] hover:brightness-110"
              >
                Open the simulator <ArrowRight size={17} strokeWidth={1.5} aria-hidden="true" />
              </Link>
              <Link
                to="/method"
                viewTransition
                onClick={() => track.click('How it works')}
                className="inline-flex h-12 items-center rounded-[var(--radius-md)] border border-line-strong bg-raised px-6 text-[15px] font-medium text-fg shadow-1 transition-colors hover:bg-tint"
              >
                How it works
              </Link>
            </motion.div>
          </div>
        </div>

        <motion.div
          initial={{ opacity: 0, y: m.slide(16) }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.6, delay: 0.25, ease: [0.16, 1, 0.3, 1] }}
          className="panel mt-12 overflow-hidden p-0 shadow-2"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line bg-sunken px-4 py-2.5">
            <span className="micro flex items-center gap-2 text-muted">
              <span className="h-2 w-2 rounded-full bg-ok" style={{ animation: 'live-pulse 1.8s var(--ease-out) infinite' }} aria-hidden="true" />
              Live arena
            </span>
            <span className="num text-xs text-subtle">
              {hero.robots} robots · seed {hero.seed} · {getPreset(hero.preset).label}
            </span>
          </div>
          <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_240px]">
            <div className="p-3 sm:p-4">
              <SimCanvas
                engine={sim.engine}
                options={{ ...DEFAULT_RENDER, showRadius: false, reducedMotion: m.reduced }}
                label={`Live simulation: ${hero.robots} robots carrying food from two patches back to the nest, leaving amber food trails and blue home scent.`}
              />
            </div>
            <dl className="m-0 grid grid-cols-2 gap-3 border-t border-line p-3 sm:grid-cols-4 sm:p-4 lg:grid-cols-1 lg:content-start lg:border-l lg:border-t-0" aria-live="off">
              <Stat label="Tick" value={st.tick} format={(v) => Math.round(v).toLocaleString()} />
              <Stat label="Food delivered" value={st.collected} tone={3} />
              <Stat label="Explored" value={st.coverage * 100} format={(v) => v.toFixed(0)} unit="%" tone={2} />
              <Stat label="Neighbours" value={st.avgDegree} format={(v) => v.toFixed(1)} unit="mean" tone={4} />
            </dl>
          </div>
          <p className="max-w-none border-t border-line px-4 py-2.5 text-sm text-muted">Live in your browser. Amber is the food trail, blue is the way home, and each pulse is a radio message.</p>
        </motion.div>
      </section>

      {/* ---------------------------------------------------------- the claim, with real numbers */}
      <section className="border-y border-line bg-sunken" aria-labelledby="claim">
        <div className="mx-auto max-w-[1280px] px-4 py-16 sm:px-6 lg:px-10">
          <span className="micro text-accent">Result</span>
          <h2 id="claim" className="mt-2 text-h2 font-semibold">
            The short answer
          </h2>
          <div className="mt-8 grid grid-cols-1 gap-5 lg:grid-cols-3">
            <div className="panel panel-hover relative overflow-hidden p-6">
              <span className="absolute inset-x-0 top-0 h-0.5 bg-chart-2" aria-hidden="true" />
              <span className="micro text-muted">One message, full precision</span>
              <p className="num mt-3 text-[clamp(2rem,1.6rem+1.2vw,2.75rem)] font-semibold leading-none tracking-[-0.02em]">
                {facts.bytes32} <span className="text-[0.55em] font-medium text-muted">bytes</span>
              </p>
              <p className="mt-3 text-sm text-muted">
                {facts.values} scent values as <Term id="float32" />, plus a {facts.overhead}-byte label and checksum.
              </p>
            </div>
            <div className="panel panel-hover relative overflow-hidden p-6">
              <span className="absolute inset-x-0 top-0 h-0.5 bg-[image:var(--button-primary)]" aria-hidden="true" />
              <span className="micro text-muted">The same message at 8 bits</span>
              <p className="num mt-3 text-[clamp(2rem,1.6rem+1.2vw,2.75rem)] font-semibold leading-none tracking-[-0.02em] text-accent">
                {facts.bytes8} <span className="text-[0.55em] font-medium">bytes</span>
              </p>
              <p className="mt-3 text-sm text-muted">
                That is {round(facts.ratio, 1)} times smaller. Each value is off by at most {round(facts.err8pct, 2)}% of full scale.
              </p>
            </div>
            <div className="panel panel-hover relative overflow-hidden p-6">
              <span className="absolute inset-x-0 top-0 h-0.5 bg-stat-1" aria-hidden="true" />
              <span className="micro text-muted">On a real radio</span>
              {presets.data && crazyflie && u8 !== null && u32 !== null ? (
                <>
                  <p className="mt-3 text-lg leading-snug">
                    A Crazyflie 2.1 radio: <span className="num font-semibold text-accent">{round(u8, 1)}%</span> busy at 8 bits, <span className="num font-semibold">{round(u32, 1)}%</span> at
                    float32.
                  </p>
                  {slowest && s8 !== null && s32 !== null && (
                    <p className="mt-2 text-sm text-muted">
                      On the slowest link in the catalogue ({slowest.label}, {round(slowest.bitrate_kbps ?? 0)} kbit/s): {round(s8)}% at 8 bits versus {round(s32)}% at float32.
                      Over 100% means messages are lost.
                    </p>
                  )}
                  <p className="mt-2 text-xs text-subtle">
                    Based on the bandwidth model with {neighbours === null ? '…' : round(neighbours, 1)} neighbours each, measured in a short run of the default arena.
                  </p>
                </>
              ) : presets.error ? (
                <p className="mt-3 text-sm text-danger">Robot data unavailable: {presets.error}</p>
              ) : (
                <Skeleton className="mt-3 h-20 w-full" />
              )}
            </div>
          </div>
          <div className="panel mt-5 flex flex-col gap-4 p-6 md:flex-row md:items-start">
            <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-tint text-accent" aria-hidden="true">
              <Scale size={19} strokeWidth={1.5} />
            </span>
            <div className="min-w-0">
              <h3 className="text-h3 font-semibold">Does squeezing cost the swarm anything?</h3>
              {evLoading ? (
                <Skeleton className="mt-3 h-10 w-full" />
              ) : evidence ? (
                <p className="mt-2 text-muted">
                  In the latest saved sweep ({evidence.runs} runs of {evidence.robots} robots{evidence.platform ? ` on ${presets.data?.comms.find((c) => c.robot_id === evidence.platform)?.label ?? evidence.platform}` : ''}), robots
                  delivered <span className="num font-medium text-fg">{round(evidence.food8, 1)}</span> units of food on average at 8 bits and{' '}
                  <span className="num font-medium text-fg">{round(evidence.food32, 1)}</span> at float32. {round(evidence.delivery8 * 100)}% of 8-bit messages arrived, against{' '}
                  {round(evidence.delivery32 * 100)}% of float32 ones.{' '}
                  <Link to="/experiments" viewTransition className="font-medium text-accent underline underline-offset-2">
                    See the sweep
                  </Link>
                </p>
              ) : (
                <p className="mt-2 text-muted">
                  No sweep comparing 8-bit with float32 has been saved yet, so there are no measured numbers to show here.{' '}
                  <Link to="/experiments" viewTransition className="font-medium text-accent underline underline-offset-2">
                    Run your first sweep
                  </Link>{' '}
                  and this paragraph will fill in from it.
                </p>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* ---------------------------------------------------------- scroll story */}
      <section className="mx-auto max-w-[1280px] px-4 py-16 sm:px-6 lg:px-10" aria-labelledby="story">
        <span className="micro text-accent">How it works</span>
        <h2 id="story" className="mt-2 text-h2 font-semibold">
          How the swarm finds food, step by step
        </h2>
        <div className="mt-10 grid grid-cols-1 gap-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]">
          <ol className="space-y-[30vh] pb-[20vh] lg:space-y-[45vh]">
            {STEPS.map((s, i) => (
              <li
                key={s.title}
                ref={(el) => {
                  stepRefs.current[i] = el;
                }}
                data-step={i}
                className={`rounded-[var(--radius-lg)] border p-6 transition-[background,border-color,box-shadow] duration-300 ${
                  step === i ? 'border-[color-mix(in_oklab,var(--accent-primary)_40%,var(--border-subtle))] bg-surface shadow-2' : 'border-transparent'
                }`}
              >
                <p className={`num text-sm ${step === i ? 'text-accent' : 'text-subtle'}`}>
                  Step {i + 1} of {STEPS.length}
                </p>
                <h3 className="mt-1.5 text-h3 font-semibold">{s.title}</h3>
                <p className="mt-2 text-muted">{s.body}</p>
              </li>
            ))}
          </ol>
          <div className={m.reduced ? '' : 'lg:sticky lg:top-24 lg:self-start'}>
            <div className="panel p-3">
              <SimCanvas engine={sim.engine} options={storyView} label={`Story view, step ${step + 1}: ${STEPS[step]?.title ?? ''}`} />
            </div>
            <p className="micro mt-3 text-subtle" aria-live="polite">
              {STEPS[step]?.title}
            </p>
          </div>
        </div>
      </section>

      {/* ---------------------------------------------------------- file-size analogy */}
      <section className="border-y border-line bg-sunken" aria-labelledby="analogy">
        <div className="mx-auto grid max-w-[1280px] grid-cols-1 gap-10 px-4 py-16 sm:px-6 lg:grid-cols-2 lg:px-10">
          <div>
            <span className="micro text-accent">Compression</span>
            <h2 id="analogy" className="mt-2 text-h2 font-semibold">
              Like saving a photo with fewer colours
            </h2>
            <p className="mt-3 text-muted">
              A photo saved with fewer colours gets smaller but a little blotchier. The scent map works the same way. Drag the slider to change how many bits each value
              uses. The size below is for the whole map in this simulation: {P.grid.width} by {P.grid.height} cells, two scents per cell.
            </p>
            <div className="panel mt-6 p-5">
              <Slider
                label="Bits per value"
                value={bits === 32 ? 17 : bits}
                min={1}
                max={17}
                snaps={[8, 16, 17]}
                marks={[1, 8, 17]}
                format={(v) => (v >= 17 ? 'float32' : `${v}-bit`)}
                help="1 to 16 bits round each value; float32 keeps full precision."
                onChange={(v) => setBits(v >= 17 ? 32 : v)}
              />
              <dl className="mt-5 grid grid-cols-2 gap-3">
                <div className="rounded-[var(--radius-md)] border border-line bg-sunken p-3">
                  <dt className="micro text-muted">Size of the whole map</dt>
                  <dd className="num m-0 mt-1.5 text-xl font-semibold text-accent">
                    {round(sizeBytes(bits) / 1024, 1)} <span className="text-sm font-normal text-muted">KB</span>
                  </dd>
                </div>
                <div className="rounded-[var(--radius-md)] border border-line bg-sunken p-3">
                  <dt className="micro text-muted">Worst rounding error</dt>
                  <dd className="num m-0 mt-1.5 text-xl font-semibold">{bits === 32 ? 'about 0' : `${round(maxErrPct, maxErrPct < 1 ? 2 : 1)}%`}</dd>
                </div>
              </dl>
              <div className="mt-4 h-2.5 overflow-hidden rounded-full bg-sunken ring-1 ring-line ring-inset" aria-hidden="true">
                <motion.div className="h-full origin-left bg-[image:var(--accent-gradient)]" animate={{ scaleX: sizeBytes(bits) / sizeBytes(32) }} transition={m.gentle} />
              </div>
              <p className="micro mt-2 text-subtle">Bar: size compared with float32</p>
            </div>
          </div>
          <div className="lg:pt-14">
            <div className="panel p-3">
              <SimCanvas
                engine={sim.engine}
                options={{ ...DEFAULT_RENDER, showRobots: false, showLinks: false, showRadius: false, wipe: 0, wipeBits: bits, reducedMotion: m.reduced }}
                label={`The current scent map rounded to ${bitsLabel(bits)}`}
              />
            </div>
            <p className="mt-3 text-sm text-muted">The live scent map from the simulation above, rounded to {bitsLabel(bits)}.</p>
          </div>
        </div>
      </section>

      {/* ---------------------------------------------------------- page guide */}
      <section className="mx-auto max-w-[1280px] px-4 py-16 sm:px-6 lg:px-10" aria-labelledby="guide">
        <span className="micro text-accent">Explore</span>
        <h2 id="guide" className="mt-2 text-h2 font-semibold">
          Where to go next
        </h2>
        <dl className="mt-8 grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-3">
          {guide.map(([to, title, body, Icon]) => (
            <div key={to} className="panel panel-hover group relative p-6">
              <dt className="flex items-center gap-3">
                <span className="grid h-10 w-10 place-items-center rounded-[var(--radius-md)] bg-tint text-accent" aria-hidden="true">
                  <Icon size={19} strokeWidth={1.5} />
                </span>
                <Link to={to} viewTransition className="font-display text-[17px] font-semibold text-fg after:absolute after:inset-0 after:content-[''] group-hover:text-accent">
                  {title}
                </Link>
                <ArrowUpRight size={16} strokeWidth={1.5} className="ml-auto text-subtle transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:text-accent" aria-hidden="true" />
              </dt>
              <dd className="mt-3 text-muted">{body}</dd>
            </div>
          ))}
        </dl>
      </section>
    </div>
  );
}
