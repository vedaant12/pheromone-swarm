import { Play, Save } from 'lucide-react';
import { useEffect, useId, useState } from 'react';
import { DotPlot } from '../components/charts/DotPlot';
import { LineChart } from '../components/charts/LineChart';
import { Button } from '../components/ui/Button';
import { Gauge } from '../components/ui/Gauge';
import { InfoTip } from '../components/ui/InfoTip';
import { Kbd } from '../components/ui/Kbd';
import { Badge, Page, PageHeader, Panel } from '../components/ui/Page';
import { Segmented } from '../components/ui/Segmented';
import { Slider } from '../components/ui/Slider';
import { Stat, StatStrip } from '../components/ui/Stat';
import { EmptyState, ErrorState, Skeleton } from '../components/ui/States';
import { Term } from '../components/ui/Term';
import { useToast } from '../components/ui/toastContext';
import { Toggle } from '../components/ui/Toggle';

const COLOR_GROUPS: [string, string[]][] = [
  ['Surfaces', ['bg-canvas', 'bg-sunken', 'surface', 'surface-raised', 'border-subtle', 'border-strong', 'border-input']],
  ['Text', ['text', 'text-muted', 'text-subtle']],
  ['Accent', ['accent-primary', 'accent-on', 'accent-hot', 'focus-ring']],
  ['Status', ['success', 'warn', 'danger', 'info']],
  ['Stats', ['stat-1', 'stat-2', 'stat-3', 'stat-4']],
  ['Charts', ['chart-1', 'chart-2', 'chart-3', 'chart-4']],
  ['Arena', ['field-bg', 'trail-food', 'trail-home', 'robot-fill', 'robot-stroke', 'robot-carry', 'pulse', 'nest', 'obstacle']],
];
const TYPE: [string, string, string][] = [
  ['display', 'text-display', 'font-display font-semibold tracking-[-0.03em]'],
  ['h1', 'text-h1', 'font-display font-semibold'],
  ['h2', 'text-h2', 'font-display font-semibold'],
  ['h3', 'text-h3', 'font-display font-semibold'],
  ['body', 'text-base', ''],
  ['small', 'text-sm', ''],
];

function Swatches() {
  const [vals, setVals] = useState<Record<string, string>>({});
  useEffect(() => {
    const read = () => {
      const el = document.querySelector('[data-swatch-root]');
      if (!el) return;
      const cs = getComputedStyle(el);
      setVals(Object.fromEntries(COLOR_GROUPS.flatMap(([, ts]) => ts).map((t) => [t, cs.getPropertyValue(`--${t}`).trim()])));
    };
    read();
    const mo = new MutationObserver(read);
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    return () => mo.disconnect();
  }, []);
  return (
    <div data-swatch-root className="space-y-6">
      {COLOR_GROUPS.map(([group, tokens]) => (
        <div key={group}>
          <span className="micro block text-subtle">{group}</span>
          <div className="mt-2 grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-7">
            {tokens.map((t) => (
              <div key={t} className="rounded-[var(--radius-md)] border border-line bg-surface p-2">
                <div className="h-12 rounded-[var(--radius-sm)] ring-1 ring-line" style={{ background: `var(--${t})` }} />
                <p className="mt-2 font-mono text-[11px] text-fg">--{t}</p>
                <p className="num truncate text-[11px] text-subtle">{vals[t]}</p>
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

function Kit() {
  const toast = useToast();
  const [v, setV] = useState(8);
  const [seg, setSeg] = useState(8);
  const [on, setOn] = useState(true);
  const uid = useId();
  return (
    <div className="space-y-8">
      <div className="space-y-3">
        <span className="micro block text-subtle">Buttons · 32 / 40 / 48 px</span>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="primary" size="lg" icon={<Play size={16} strokeWidth={1.5} fill="currentColor" aria-hidden="true" />}>
            Primary large
          </Button>
          <Button variant="primary" shortcut="Space">
            Primary
          </Button>
          <Button>Secondary</Button>
          <Button variant="ghost">Ghost</Button>
          <Button variant="danger">Danger</Button>
          <Button size="sm" onClick={() => toast('This is a toast. Swipe or press the close button to dismiss.', 'success')}>
            Show toast
          </Button>
          <Button disabledReason="Disabled buttons say why on hover and keyboard focus." icon={<Save size={16} strokeWidth={1.5} aria-hidden="true" />}>
            Disabled, explained
          </Button>
          <Kbd>?</Kbd>
        </div>
      </div>
      <div className="space-y-3">
        <span className="micro block text-subtle">Badges</span>
        <div className="flex flex-wrap gap-2">
          <Badge tone="accent">accent</Badge>
          <Badge tone="ok">finished</Badge>
          <Badge tone="warn">running</Badge>
          <Badge tone="danger">failed</Badge>
          <Badge tone="info">info</Badge>
          <Badge tone="hot">hot</Badge>
          <Badge>neutral</Badge>
        </div>
      </div>
      <div className="space-y-3">
        <span className="micro block text-subtle">Stat strip</span>
        <StatStrip className="xl:grid-cols-4">
          <Stat label="Tick" value={1840} format={(x) => Math.round(x).toLocaleString()} />
          <Stat label="Food delivered" value={56} unit="of 396" tone={3} />
          <Stat label="Coverage" value={39.2} format={(x) => x.toFixed(1)} unit="%" tone={2} />
          <Stat label="Neighbours" value={15.1} format={(x) => x.toFixed(1)} unit="mean" tone={4} />
        </StatStrip>
      </div>
      <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
        <Slider label="Slider" value={v} min={1} max={32} snaps={[8, 16]} marks={[1, 8, 16, 32]} help="Plain-words help for this control." onChange={setV} />
        <Segmented label="Segmented" options={[2, 4, 8, 32].map((b) => ({ value: b, label: `${b}` }))} value={seg} onChange={setSeg} help="Arrow keys move between options." />
        <div>
          <label htmlFor={`${uid}-select`} className="mb-1.5 block text-sm font-medium">
            Select
          </label>
          <select id={`${uid}-select`} className="field w-full" defaultValue="b">
            <option value="a">Option A</option>
            <option value="b">Option B</option>
          </select>
          <p className="mt-1.5 text-xs text-subtle">Helper text sits below the control.</p>
        </div>
        <div>
          <label htmlFor={`${uid}-input`} className="mb-1.5 block text-sm font-medium">
            Number input
          </label>
          <input id={`${uid}-input`} type="number" defaultValue={7} className="field num w-full" />
          <p className="mt-1.5 text-xs text-subtle">Form controls use the 3:1 input border.</p>
        </div>
        <Toggle name="Design toggle" label="Toggle" checked={on} onChange={setOn} swatch="var(--trail-food)" />
        <p className="flex items-center gap-2">
          An inline <Term id="quantisation" /> term and a tooltip <InfoTip label="Example" text="Tooltips open on hover, focus or tap." />
        </p>
        <Gauge pct={42} label="Gauge, within budget" />
        <Gauge pct={130} label="Gauge, over budget" />
      </div>
      <div className="overflow-x-auto rounded-[var(--radius-lg)] border border-line">
        <table className="data-table">
          <thead>
            <tr>
              <th>Robots</th>
              <th>Bits</th>
              <th className="num-cell">Food</th>
              <th className="num-cell">Radio use</th>
            </tr>
          </thead>
          <tbody>
            {[
              [10, '8-bit', '36.0 ± 9.5', '4.7%'],
              [10, 'float32', '43.3 ± 4.0', '15.4%'],
              [50, '8-bit', '191.3 ± 32.3', '24.0%'],
            ].map((r) => (
              <tr key={r.join()}>
                <td className="num">{r[0]}</td>
                <td className="num">{r[1]}</td>
                <td className="num-cell">{r[2]}</td>
                <td className="num-cell">{r[3]}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="space-y-3">
        <Skeleton className="h-8 w-1/2" />
        <ErrorState title="Error state" message="Explains what failed and how to fix it." onRetry={() => toast('Retry pressed')} />
        <EmptyState title="Empty state" body="Says what to do next, with one clear action." action={<Button variant="primary">Do the thing</Button>} />
      </div>
      <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
        <LineChart label="Example line chart" series={[{ name: 'series', color: 'var(--chart-1)', values: Array.from({ length: 60 }, (_, i) => 20 + 10 * Math.sin(i / 6) + i / 3) }]} refs={[{ label: 'budget', value: 40, color: 'var(--danger)' }]} />
        <DotPlot
          label="Example dot plot"
          xLabel="robots"
          groups={[5, 20, 50].map((n) => ({
            x: String(n),
            series: [
              { name: '8-bit', color: 'var(--chart-1)', values: [n, n * 1.1, n * 0.9] },
              { name: 'float32', color: 'var(--chart-2)', values: [n * 2, n * 2.2, n * 1.9] },
              { name: '4-bit', color: 'var(--chart-3)', values: [n * 0.6, n * 0.7, n * 0.65] },
            ],
          }))}
        />
      </div>
    </div>
  );
}

export default function Design() {
  return (
    <Page wide className="space-y-14">
      <PageHeader
        eyebrow="Review sheet"
        title="Design system"
        description="Tokens, type and every component state, for visual review. The two columns at the bottom render the same kit in each theme. Values on this page are illustrative shapes for reviewing components; they are not results."
      />
      <Panel title="Colour tokens" eyebrow="Current theme">
        <Swatches />
      </Panel>
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        <Panel title="Type" eyebrow="Space Grotesk · Inter · JetBrains Mono">
          <div className="space-y-4">
            {TYPE.map(([name, cls, extra]) => (
              <div key={name} className="flex items-baseline gap-4 border-b border-line pb-3 last:border-0">
                <span className="micro w-16 shrink-0 text-subtle">{name}</span>
                <span className={`${cls} ${extra} truncate leading-[1.1]`}>Scent trails fade</span>
              </div>
            ))}
            <div className="flex items-baseline gap-4">
              <span className="micro w-16 shrink-0 text-subtle">mono</span>
              <span className="num text-lg">1,234.56 kbit/s</span>
            </div>
            <div className="flex items-baseline gap-4">
              <span className="micro w-16 shrink-0 text-subtle">micro</span>
              <span className="micro text-muted">Stat label · table header</span>
            </div>
            <div className="flex items-baseline gap-4">
              <span className="micro w-16 shrink-0 text-subtle">gradient</span>
              <span className="text-gradient font-display text-h2 font-semibold">small radio?</span>
            </div>
          </div>
        </Panel>
        <Panel title="Space, radius, elevation" eyebrow="4 px scale">
          <div className="space-y-5">
            <div className="flex flex-wrap items-end gap-2">
              {[1, 2, 3, 4, 6, 8, 12, 16].map((n) => (
                <div key={n} className="text-center">
                  <div className="rounded-[2px] bg-accent" style={{ width: `var(--space-${n})`, height: `var(--space-${n})` }} />
                  <span className="num mt-1 block text-[10px] text-subtle">{n * 4}</span>
                </div>
              ))}
            </div>
            <div className="flex flex-wrap gap-3">
              {['sm', 'md', 'lg', 'xl'].map((r) => (
                <div key={r} className="grid h-14 w-14 place-items-center border border-line-strong bg-sunken" style={{ borderRadius: `var(--radius-${r})` }}>
                  <span className="micro text-[10px] text-subtle">{r}</span>
                </div>
              ))}
            </div>
            <div className="flex flex-wrap gap-4">
              {[1, 2, 3].map((n) => (
                <div key={n} className="grid h-16 w-24 place-items-center rounded-[var(--radius-md)] border border-line bg-surface" style={{ boxShadow: `var(--shadow-${n})` }}>
                  <span className="micro text-[10px] text-subtle">shadow {n}</span>
                </div>
              ))}
            </div>
          </div>
        </Panel>
      </div>
      <Panel title="Components" eyebrow="Current theme">
        <Kit />
      </Panel>
      <section aria-labelledby="both-themes">
        <h2 id="both-themes" className="text-h2 font-semibold">
          Both themes
        </h2>
        <div className="mt-5 grid grid-cols-1 gap-5 xl:grid-cols-2">
          {(['light', 'dark'] as const).map((t) => (
            <div key={t} data-theme={t} className="rounded-[var(--radius-xl)] border border-line p-5 text-fg" style={{ background: 'var(--page-mesh), var(--bg-canvas)' }}>
              <p className="micro mb-5 text-muted">data-theme=&quot;{t}&quot;</p>
              <Kit />
            </div>
          ))}
        </div>
      </section>
    </Page>
  );
}
