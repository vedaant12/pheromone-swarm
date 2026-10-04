import { Download, Play, Square } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { api, errorMessage } from '../api/client';
import { stream } from '../api/stream';
import { track } from '../api/track';
import { useApi } from '../api/useApi';
import type { Sweep, SweepDetail, SweepRunResult } from '../api/validators';
import { DotPlot, type DotGroup } from '../components/charts/DotPlot';
import { Button } from '../components/ui/Button';
import { InfoTip } from '../components/ui/InfoTip';
import { Badge, Page, PageHeader, Panel } from '../components/ui/Page';
import { Segmented } from '../components/ui/Segmented';
import { EmptyState, ErrorState, Loading, Skeleton } from '../components/ui/States';
import { Term } from '../components/ui/Term';
import { useToast } from '../components/ui/toastContext';
import { useMotionPreference } from '../motion/useMotionPreference';
import { getParams, getPreset, presetNames } from '../sim/params';
import { bitsLabel, platformLabel } from '../sim/platform';

/** Colour follows the bit depth, never its rank (fixed map, validated palette). */
function colourFor(bits: number, chosen: number[]): string {
  if (bits === 8) return 'var(--chart-1)';
  if (bits === 32) return 'var(--chart-2)';
  const others = chosen.filter((b) => b !== 8 && b !== 32);
  return others.indexOf(bits) === 0 ? 'var(--chart-3)' : 'var(--text-subtle)';
}

const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
const sd = (xs: number[]) => {
  if (xs.length < 2) return 0;
  const m = mean(xs);
  return Math.sqrt(xs.reduce((a, b) => a + (b - m) ** 2, 0) / (xs.length - 1));
};

function toCsv(s: SweepDetail): string {
  const cols = ['robots', 'seed', 'bit_depth', 'status', 'collected', 'coverage', 'tx_bytes', 'rx_bytes', 'dropped_bytes', 'bits_sent', 'mean_degree', 'delivery_ratio', 'demand_kbps_per_robot', 'utilisation_pct', 'field_error_mean', 'field_error_max', 'duration_ms'];
  const rows = s.results.map((r) => {
    const mm = r.metrics;
    const v: Record<string, unknown> = { robots: r.robots, seed: r.seed, bit_depth: r.bit_depth, status: r.status, duration_ms: r.duration_ms, ...(mm ?? {}) };
    return cols.map((c) => v[c] ?? '').join(',');
  });
  return [`# sweep ${s.id}, params sha256 ${s.params_sha256}`, cols.join(','), ...rows].join('\n');
}

function SweepCharts({ s }: { s: SweepDetail }) {
  const done = s.results.filter((r) => r.metrics);
  const sizes = [...new Set(s.request.sizes)].sort((a, b) => a - b);
  const bits = s.request.bit_depths;
  const hasPlatform = done.some((r) => r.metrics!.utilisation_pct !== null);
  const groups = (f: (r: SweepRunResult) => number): DotGroup[] =>
    sizes.map((n) => ({
      x: String(n),
      series: bits.map((b) => ({ name: bitsLabel(b), color: colourFor(b, bits), values: done.filter((r) => r.robots === n && r.bit_depth === b).map(f) })),
    }));
  const legend = (
    <div className="flex flex-wrap items-center gap-2 text-sm">
      {bits.map((b) => (
        <span key={b} className="num inline-flex h-7 items-center gap-2 rounded-[var(--radius-pill)] border border-line bg-surface px-3 text-[13px]">
          <span className="h-2.5 w-2.5 rounded-full ring-2" style={{ background: 'var(--surface)', ['--tw-ring-color' as string]: colourFor(b, bits) }} aria-hidden="true" />
          {bitsLabel(b)}
        </span>
      ))}
      <span className="ml-1 text-muted">Dots are seeds; bars are means.</span>
    </div>
  );
  const card = (title: string, hint: React.ReactNode, children: React.ReactNode) => (
    <Panel title={title} hint={hint}>
      {children}
    </Panel>
  );
  return (
    <div className="space-y-4">
      {legend}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        {hasPlatform
          ? card(
              'Radio use',
              <>
                Share of the platform&rsquo;s usable radio capacity (<Term id="utilisation">radio use</Term>). The dotted line is 100%: above it, messages are lost.
              </>,
              <DotPlot groups={groups((r) => r.metrics!.utilisation_pct ?? 0)} label="Radio use percent by swarm size and bit depth" xLabel="robots" format={(v) => `${v.toFixed(0)}%`} refs={[{ label: 'budget', value: 100, color: 'var(--danger)' }]} />,
            )
          : card('Sent per robot', 'Measured kbit/s each robot transmits. No platform was chosen, so there is no budget line.', <DotPlot groups={groups((r) => r.metrics!.demand_kbps_per_robot)} label="Kilobits per second sent per robot" xLabel="robots" format={(v) => v.toFixed(1)} />)}
        {card('Food delivered', 'Task performance: units of food returned to the nest in each run.', <DotPlot groups={groups((r) => r.metrics!.collected)} label="Food delivered by swarm size and bit depth" xLabel="robots" />)}
        {card(
          'Messages that arrived',
          <>
            <Term id="delivery-ratio">Delivery ratio</Term>: the share of messages that reached neighbours instead of being lost on a busy channel.
          </>,
          <DotPlot groups={groups((r) => r.metrics!.delivery_ratio * 100)} label="Percent of messages delivered" xLabel="robots" format={(v) => `${v.toFixed(0)}%`} max={100} />,
        )}
        {card(
          'Error in what neighbours hear',
          'Mean difference between the true scent and the value in a message, sampled every 50 ticks (scent units).',
          <DotPlot groups={groups((r) => r.metrics!.field_error_mean)} label="Mean absolute error of transmitted scent values" xLabel="robots" format={(v) => (v === 0 ? '0' : v.toFixed(v < 0.01 ? 4 : 3))} />,
        )}
      </div>
      <section className="panel overflow-hidden p-0">
        <div className="flex flex-wrap items-center justify-between gap-2 px-5 py-4">
          <h3 className="font-display text-[17px] font-semibold tracking-[-0.01em]">Summary (mean ± standard deviation over seeds)</h3>
          <Button
            size="sm"
            icon={<Download size={14} strokeWidth={1.5} aria-hidden="true" />}
            onClick={() => {
              track.click('Download CSV', { sweep: s.id });
              const url = URL.createObjectURL(new Blob([toCsv(s)], { type: 'text/csv' }));
              const a = document.createElement('a');
              a.href = url;
              a.download = `${s.id}.csv`;
              a.click();
              URL.revokeObjectURL(url);
            }}
          >
            Download CSV
          </Button>
        </div>
        <div className="relative max-h-[28rem] overflow-auto border-t border-line">
          <table className="data-table min-w-[680px]">
            <thead>
              <tr>
                <th className="num-cell">Robots</th>
                <th>Bits</th>
                <th className="num-cell">Runs</th>
                <th className="num-cell">Food</th>
                <th className="num-cell">Radio use</th>
                <th className="num-cell">Arrived</th>
                <th className="num-cell">kbit/s per robot</th>
              </tr>
            </thead>
            <tbody>
              {sizes.flatMap((n) =>
                bits.map((b) => {
                  const rs = done.filter((r) => r.robots === n && r.bit_depth === b).map((r) => r.metrics!);
                  if (!rs.length) return null;
                  const util = rs.map((x) => x.utilisation_pct).filter((v): v is number => v !== null);
                  return (
                    <tr key={`${n}-${b}`}>
                      <td className="num-cell">{n}</td>
                      <td>
                        <span className="num inline-flex items-center gap-2">
                          <span className="h-2 w-2 rounded-full" style={{ background: colourFor(b, bits) }} aria-hidden="true" />
                          {bitsLabel(b)}
                        </span>
                      </td>
                      <td className="num-cell text-muted">{rs.length}</td>
                      <td className="num-cell">
                        {mean(rs.map((x) => x.collected)).toFixed(1)} <span className="text-subtle">± {sd(rs.map((x) => x.collected)).toFixed(1)}</span>
                      </td>
                      <td className="num-cell">{util.length ? `${mean(util).toFixed(1)}%` : '-'}</td>
                      <td className="num-cell">{(mean(rs.map((x) => x.delivery_ratio)) * 100).toFixed(1)}%</td>
                      <td className="num-cell">{mean(rs.map((x) => x.demand_kbps_per_robot)).toFixed(2)}</td>
                    </tr>
                  );
                }),
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

export default function Experiments() {
  const P = getParams();
  const sw = P.ui.sweep;
  const toast = useToast();
  const m = useMotionPreference();
  const presets = useApi(() => api.presets(), 'presets');
  const sweeps = useApi(() => api.listSweeps({ limit: 50 }), 'sweeps');
  const runs = useApi(() => api.listRuns({ limit: 8 }), 'runs');
  const [selected, setSelected] = useState<string | null>(null);
  const current = selected ?? sweeps.data?.items[0]?.id ?? null;
  const detail = useApi<SweepDetail | null>(() => (current ? api.getSweep(current) : Promise.resolve(null)), `sweep:${current ?? ''}`);

  // form
  const [preset, setPreset] = useState('crowd' in P.presets ? 'crowd' : P.defaultPreset);
  const [platformId, setPlatformId] = useState<string>('crazyflie-2-1');
  const [sizes, setSizes] = useState<number[]>(sw.sizes);
  const [seedCount, setSeedCount] = useState(sw.seeds.length);
  const [ticks, setTicks] = useState(sw.ticks[1] ?? sw.ticks[0] ?? 1000);
  const [bits, setBits] = useState<number[]>(sw.bitDepths);
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const total = sizes.length * seedCount * bits.length;

  // Live progress over the WebSocket.
  const [live, setLive] = useState<Record<string, { done: number; total: number; status: Sweep['status'] }>>({});
  const reloadTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const reloadDetail = useRef(detail.reload);
  const reloadList = useRef(sweeps.reload);
  useEffect(() => {
    reloadDetail.current = detail.reload;
    reloadList.current = sweeps.reload;
  });
  useEffect(() => {
    stream.start();
    return stream.on((msg) => {
      if (msg.type !== 'sweep_progress') return;
      setLive((l) => ({ ...l, [msg.sweep_id]: { done: msg.done, total: msg.total, status: msg.status } }));
      if (reloadTimer.current) return;
      reloadTimer.current = setTimeout(() => {
        reloadTimer.current = null;
        reloadDetail.current();
        if (msg.status !== 'running') reloadList.current();
      }, 700);
    });
  }, []);

  const start = async () => {
    setFormError(null);
    if (!sizes.length || !bits.length) {
      setFormError('Choose at least one swarm size and one bit depth.');
      return;
    }
    const body = { preset, platform_id: platformId || null, sizes, seeds: sw.seeds.slice(0, seedCount).length === seedCount ? sw.seeds.slice(0, seedCount) : Array.from({ length: seedCount }, (_, i) => i + 1), ticks, bit_depths: bits };
    track.click('Run sweep', { summary: `${total} runs, ${getPreset(preset).label}, ${platformLabel(presets.data?.comms, platformId)}, ${bits.map(bitsLabel).join(' vs ')}` });
    setBusy(true);
    try {
      const r = await api.createSweep(body);
      setSelected(r.sweep_id);
      sweeps.reload();
      toast(`Sweep ${r.sweep_id} started: ${total} runs on the server.`, 'success');
    } catch (e) {
      setFormError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const toggle = <T,>(xs: T[], x: T, max = Infinity): T[] => (xs.includes(x) ? xs.filter((y) => y !== x) : xs.length >= max ? xs : [...xs, x]);
  const sweepList = sweeps.data?.items ?? [];
  const progressOf = (s: Sweep) => live[s.id] ?? { done: s.done, total: s.total, status: s.status };

  const chip = (on: boolean, label: string, onClick: () => void, name: string) => (
    <button
      key={label}
      type="button"
      aria-pressed={on}
      onClick={() => {
        track.set(name, on ? `${label} on` : `${label} off`, on ? `${label} off` : `${label} on`);
        onClick();
      }}
      className={`num h-9 min-w-12 rounded-[var(--radius-md)] border px-3 text-sm transition-colors ${on ? 'border-[color-mix(in_oklab,var(--accent-primary)_55%,transparent)] bg-tint font-medium text-accent' : 'border-line-strong bg-raised text-muted hover:border-input hover:text-fg'}`}
    >
      {label}
    </button>
  );

  const sorted = P.ui.bitDepths;

  return (
    <Page wide>
      <PageHeader
        eyebrow="Server experiments"
        title="Experiments"
        description={
          <>
            A sweep runs many simulations on the server (the Python research simulator), varying swarm size, random seed and bit depth. Results are saved, so they are still
            here after a refresh or a restart.
          </>
        }
      />

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-[360px_minmax(0,1fr)]">
        <aside className="space-y-5" aria-label="New sweep">
          <section className="panel p-5">
            <span className="micro text-subtle">Configure</span>
            <h2 className="mt-1 font-display text-[17px] font-semibold tracking-[-0.01em]">New sweep</h2>
            <div className="mt-4 space-y-5">
              <div>
                <label htmlFor="sw-arena" className="mb-1.5 block text-sm font-medium">
                  Arena
                </label>
                <select id="sw-arena" value={preset} onChange={(e) => setPreset(e.currentTarget.value)} className="field w-full">
                  {presetNames().map((p) => (
                    <option key={p} value={p}>
                      {getPreset(p).label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="sw-platform" className="mb-1.5 flex items-center gap-1.5 text-sm font-medium">
                  Robot platform <InfoTip label="Robot platform" text="Sets the radio budget, comms radius and speed for every run, from the robot catalogue." />
                </label>
                {presets.data ? (
                  <select id="sw-platform" value={platformId} onChange={(e) => setPlatformId(e.currentTarget.value)} className="field w-full">
                    <option value="">Ideal channel (no radio limit)</option>
                    {presets.data.comms.map((c) => (
                      <option key={c.id} value={c.robot_id}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                ) : presets.error ? (
                  <ErrorState title="Platforms unavailable" message={presets.error} onRetry={presets.reload} />
                ) : (
                  <Skeleton className="h-10 w-full" />
                )}
              </div>
              <fieldset>
                <legend className="mb-2 text-sm font-medium">Swarm sizes</legend>
                <div className="flex flex-wrap gap-2">{[...new Set([...sw.sizes, 100])].map((n) => chip(sizes.includes(n), String(n), () => setSizes((x) => toggle(x, n).sort((a, b) => a - b)), 'Sweep sizes'))}</div>
              </fieldset>
              <fieldset>
                <legend className="mb-1.5 flex items-center gap-1.5 text-sm font-medium">
                  Bit depths <span className="micro font-normal text-subtle">up to 3</span>
                </legend>
                <div className="flex flex-wrap gap-2">{sorted.map((b) => chip(bits.includes(b), bitsLabel(b), () => setBits((x) => toggle(x, b, 3).sort((p, q) => p - q)), 'Sweep bit depths'))}</div>
              </fieldset>
              <Segmented label="Seeds per setting" options={[1, 3, 5].map((v) => ({ value: v, label: String(v) }))} value={seedCount} onChange={setSeedCount} />
              <Segmented label="Ticks per run" options={sw.ticks.map((t) => ({ value: t, label: t.toLocaleString() }))} value={ticks} onChange={setTicks} />
              <p className="rounded-[var(--radius-md)] border border-line bg-sunken px-3 py-2.5 text-sm text-muted">
                <span className="num text-base font-semibold text-fg">{total}</span> runs ({sizes.length} sizes × {seedCount} seeds × {bits.length} bit depths)
                {total > sw.maxRuns ? `, over the limit of ${sw.maxRuns}` : ''}.
              </p>
              {formError && (
                <p className="text-sm text-danger" role="alert">
                  {formError}
                </p>
              )}
              <div className="[&>span]:flex [&>span]:w-full">
                <Button
                  variant="primary"
                  size="lg"
                  className="w-full"
                  disabled={busy}
                  disabledReason={total === 0 ? 'Choose at least one swarm size and one bit depth.' : total > sw.maxRuns ? `That is ${total} runs; the limit is ${sw.maxRuns}. Choose fewer sizes, seeds or bit depths.` : null}
                  onClick={() => void start()}
                  icon={<Play size={16} strokeWidth={1.5} fill="currentColor" aria-hidden="true" />}
                >
                  {busy ? 'Starting' : 'Run sweep'}
                </Button>
              </div>
            </div>
          </section>

          <section className="panel p-5">
            <h2 className="font-display text-[15px] font-semibold">Recent interactive runs</h2>
            {runs.data ? (
              runs.data.items.length ? (
                <ul className="mt-3 divide-y divide-line text-sm">
                  {runs.data.items.map((r) => (
                    <li key={r.id} className="flex min-h-9 items-center justify-between gap-2 py-1.5">
                      <Link to={`/replay?run=${r.id}`} viewTransition className="num truncate text-accent underline-offset-2 hover:underline">
                        {r.name ?? r.id}
                      </Link>
                      <span className="num shrink-0 text-xs text-subtle">{r.ticks.toLocaleString()} ticks</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="mt-2 text-sm text-muted">None yet. Runs from the Simulator appear here.</p>
              )
            ) : runs.error ? (
              <ErrorState title="Runs unavailable" message={runs.error} onRetry={runs.reload} />
            ) : (
              <Skeleton className="mt-2 h-20 w-full" />
            )}
          </section>
        </aside>

        <div className="min-w-0 space-y-4">
          {sweeps.error && <ErrorState title="Could not load sweeps" message={sweeps.error} onRetry={sweeps.reload} />}
          {sweeps.loading && !sweeps.data ? (
            <Loading label="Loading sweeps">
              <Skeleton className="h-12 w-full" />
              <Skeleton className="mt-4 h-72 w-full" />
            </Loading>
          ) : sweepList.length === 0 && !sweeps.error ? (
            <EmptyState
              title="No sweeps yet"
              body="A sweep runs the same arena many times with different swarm sizes and bit depths, then compares radio use and food delivered. The default sweep of 24 short runs takes a few seconds."
              action={
                <motion.span {...(m.reduced ? {} : { animate: { scale: [1, 1.04, 1] } })} transition={{ duration: 0.9, delay: 0.6 }}>
                  <Button variant="primary" size="lg" onClick={() => void start()} icon={<Play size={16} strokeWidth={1.5} fill="currentColor" aria-hidden="true" />}>
                    Run your first sweep
                  </Button>
                </motion.span>
              }
            />
          ) : (
            <>
              <div className="relative flex gap-3 overflow-x-auto pb-1" role="tablist" aria-label="Saved sweeps">
                {sweepList.map((s) => {
                  const p = progressOf(s);
                  const on = s.id === current;
                  return (
                    <button
                      key={s.id}
                      type="button"
                      role="tab"
                      aria-selected={on}
                      onClick={() => {
                        track.click('Open sweep', { sweep: s.id });
                        setSelected(s.id);
                      }}
                      className={`min-w-60 shrink-0 rounded-[var(--radius-lg)] border p-3.5 text-left text-sm transition-[border-color,box-shadow,background] duration-200 ${
                        on ? 'border-[color-mix(in_oklab,var(--accent-primary)_55%,var(--border-subtle))] bg-surface shadow-2 ring-1 ring-[color-mix(in_oklab,var(--accent-primary)_30%,transparent)]' : 'border-line bg-[color-mix(in_oklab,var(--surface)_60%,transparent)] hover:border-line-strong hover:bg-surface'
                      }`}
                    >
                      <span className="flex items-center justify-between gap-2">
                        <span className={`num block font-medium ${on ? 'text-accent' : ''}`}>{s.id}</span>
                        <Badge tone={p.status === 'finished' ? 'ok' : p.status === 'running' || p.status === 'queued' ? 'warn' : 'danger'}>{p.status}</Badge>
                      </span>
                      <span className="mt-1.5 block truncate text-xs text-muted">
                        {getPreset(s.request.preset).label}, {s.request.bit_depths.map(bitsLabel).join(' vs ')}
                      </span>
                      <span className="num mt-1 block text-xs text-subtle">
                        {p.done}/{p.total} runs
                      </span>
                      {(p.status === 'running' || p.status === 'queued') && (
                        <span className="mt-2 block h-1 overflow-hidden rounded-full bg-sunken" aria-hidden="true">
                          <motion.span className="block h-full origin-left bg-[image:var(--accent-gradient)]" animate={{ scaleX: p.total ? p.done / p.total : 0 }} transition={m.gentle} />
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
              <AnimatePresence mode="wait">
                {detail.data && (
                  <motion.div key={detail.data.id} initial={{ opacity: 0, y: m.slide(8) }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={m.fade} className="space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <p className="text-sm text-muted">
                        {getPreset(detail.data.request.preset).label}, {platformLabel(presets.data?.comms, detail.data.request.platform_id)}, {detail.data.request.ticks.toLocaleString()} ticks per run.
                        {!detail.data.params_current && <span className="ml-1 text-warn">Recorded with an older sim_params.json; rerun to compare with today&rsquo;s physics.</span>}
                        {detail.data.error && <span className="ml-1 text-danger">{detail.data.error}</span>}
                      </p>
                      {(progressOf(detail.data).status === 'running' || progressOf(detail.data).status === 'queued') && (
                        <Button
                          variant="danger"
                          size="sm"
                          icon={<Square size={13} strokeWidth={1.5} fill="currentColor" aria-hidden="true" />}
                          onClick={() => {
                            track.click('Cancel sweep', { sweep: detail.data!.id });
                            api.cancelSweep(detail.data!.id).then(
                              () => toast('Cancel requested; runs in progress will finish first.'),
                              (e: unknown) => toast(errorMessage(e), 'error'),
                            );
                          }}
                        >
                          Cancel
                        </Button>
                      )}
                    </div>
                    {detail.data.results.some((r) => r.metrics) ? (
                      <SweepCharts s={detail.data} />
                    ) : (
                      <Loading label="Waiting for the first results">
                        <Skeleton className="h-64 w-full" />
                      </Loading>
                    )}
                  </motion.div>
                )}
              </AnimatePresence>
              {detail.error && <ErrorState title="Could not load this sweep" message={detail.error} onRetry={detail.reload} />}
            </>
          )}
        </div>
      </div>
    </Page>
  );
}
