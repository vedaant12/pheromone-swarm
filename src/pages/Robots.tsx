import { ChevronDown, ChevronsUpDown, ChevronUp, ExternalLink, GitCompareArrows } from 'lucide-react';
import { useMemo, useState } from 'react';
import { api } from '../api/client';
import { track } from '../api/track';
import { useApi } from '../api/useApi';
import type { RadioSpec, RobotSpec, SpecValue, TextSpec } from '../api/validators';
import { Button } from '../components/ui/Button';
import { Drawer } from '../components/ui/Drawer';
import { InfoTip } from '../components/ui/InfoTip';
import { Badge, Page, PageHeader } from '../components/ui/Page';
import { Segmented } from '../components/ui/Segmented';
import { ErrorState, Loading, Skeleton } from '../components/ui/States';

type Status = SpecValue['status'];

const STATUS_LABEL: Record<Status, string> = { published: 'published', derived: 'derived', unavailable: 'not published' };
const STATUS_TONE = { published: 'ok', derived: 'warn', unavailable: 'neutral' } as const;

function ProvenanceBadge({ status }: { status: Status }) {
  return (
    <Badge tone={STATUS_TONE[status]} className="h-5 px-1.5 text-[10px]">
      {STATUS_LABEL[status]}
    </Badge>
  );
}

function primary(r: RobotSpec): RadioSpec | undefined {
  return r.radios.find((x) => x.primary) ?? r.radios[0];
}

function fmt(v: SpecValue, digits = 2): string {
  if (v.value === null) return '-';
  const n = v.value;
  return `${Number.isInteger(n) ? n.toLocaleString() : n.toLocaleString(undefined, { maximumFractionDigits: digits })} ${v.unit}`;
}

function fmtRate(v: SpecValue): string {
  if (v.value === null) return '-';
  return v.value >= 1000 ? `${(v.value / 1000).toLocaleString(undefined, { maximumFractionDigits: 1 })} Mbit/s` : `${v.value.toLocaleString(undefined, { maximumFractionDigits: 1 })} kbit/s`;
}

/** A value with a small provenance mark (shape and text, not colour alone). */
function Cell({ v, text }: { v: SpecValue; text: string }) {
  const mark = v.status === 'published' ? '' : v.status === 'derived' ? '≈' : '';
  // Number and unit apart: the unit is a muted suffix, and the pair never wraps.
  const cut = text.lastIndexOf(' ');
  const [n, unit] = cut > 0 ? [text.slice(0, cut), text.slice(cut + 1)] : [text, ''];
  return (
    <span className="num inline-flex items-baseline justify-end gap-1 whitespace-nowrap" title={STATUS_LABEL[v.status]}>
      {mark && (
        <span className="text-warn" aria-hidden="true">
          {mark}
        </span>
      )}
      <span className={v.status === 'unavailable' ? 'text-subtle' : 'text-fg'}>{n}</span>
      {unit && <span className="text-xs text-subtle">{unit}</span>}
      <span className="sr-only">({STATUS_LABEL[v.status]})</span>
    </span>
  );
}

function Spec({ label, v, text }: { label: string; v: SpecValue | TextSpec; text: string }) {
  return (
    <div className="border-b border-line py-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <dt className="micro text-muted">{label}</dt>
        <ProvenanceBadge status={v.status} />
      </div>
      <dd className="m-0 mt-1">
        <span className={`num text-lg ${v.value === null ? 'text-subtle' : ''}`}>{text}</span>
        {v.quote && (
          <blockquote className="mt-2 rounded-r-[var(--radius-sm)] border-l-2 border-accent bg-sunken py-1.5 pl-3 pr-2 text-sm text-muted">
            &ldquo;{v.quote}&rdquo;
          </blockquote>
        )}
        {v.notes && <p className="mt-1 text-sm text-muted">{v.notes}</p>}
        {v.source_url && (
          <a href={v.source_url} target="_blank" rel="noreferrer" className="mt-1 inline-flex items-center gap-1 break-all text-sm text-accent underline underline-offset-2">
            Source <ExternalLink size={12} strokeWidth={1.5} aria-hidden="true" />
          </a>
        )}
      </dd>
    </div>
  );
}

type SortKey = 'name' | 'class' | 'diameter' | 'mass' | 'speed' | 'bitrate' | 'range';

export default function Robots() {
  const robots = useApi(() => api.robots(), 'robots');
  const [cls, setCls] = useState<'all' | 'ground' | 'aerial'>('all');
  const [medium, setMedium] = useState('all');
  const [size, setSize] = useState<'all' | 'small' | 'medium' | 'large'>('all');
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>({ key: 'name', dir: 1 });
  const [open, setOpen] = useState<RobotSpec | null>(null);
  const [compare, setCompare] = useState<string[]>([]);
  const [showCompare, setShowCompare] = useState(false);

  const items = useMemo(() => robots.data?.items ?? [], [robots.data]);
  const media = useMemo(() => [...new Set(items.flatMap((r) => r.radios.map((x) => x.medium)))].sort(), [items]);
  function value(r: RobotSpec, k: SortKey): number | string | null {
    const p = primary(r);
    switch (k) {
      case 'name':
        return r.name.toLowerCase();
      case 'class':
        return r.class;
      case 'diameter':
        return r.diameter_mm.value;
      case 'mass':
        return r.mass_g.value;
      case 'speed':
        return r.max_speed_m_s.value;
      case 'bitrate':
        return p?.nominal_bitrate_kbps.value ?? null;
      case 'range':
        return p?.range_m.value ?? null;
    }
  }
  const rows = useMemo(() => {
    const filtered = items.filter((r) => {
      if (cls !== 'all' && r.class !== cls) return false;
      if (medium !== 'all' && !r.radios.some((x) => x.medium === medium)) return false;
      const d = r.diameter_mm.value;
      if (size === 'small' && !(d !== null && d < 60)) return false;
      if (size === 'medium' && !(d !== null && d >= 60 && d <= 200)) return false;
      if (size === 'large' && !(d !== null && d > 200)) return false;
      return true;
    });
    return filtered.sort((a, b) => {
      const x = value(a, sort.key);
      const y = value(b, sort.key);
      if (x === null && y === null) return 0;
      if (x === null) return 1; // unknowns last, whatever the direction
      if (y === null) return -1;
      return (x < y ? -1 : x > y ? 1 : 0) * sort.dir;
    });
  }, [items, cls, medium, size, sort]);

  const th = (key: SortKey, label: string, numeric = false) => {
    const active = sort.key === key;
    return (
      <th scope="col" className={numeric ? 'num-cell' : ''} aria-sort={active ? (sort.dir === 1 ? 'ascending' : 'descending') : 'none'}>
        <button
          type="button"
          onClick={() => {
            const next = { key, dir: (active ? -sort.dir : 1) as 1 | -1 };
            track.set('Robots sort', `${sort.key} ${sort.dir === 1 ? 'up' : 'down'}`, `${key} ${next.dir === 1 ? 'up' : 'down'}`);
            setSort(next);
          }}
          className={`inline-flex items-center gap-1 uppercase tracking-[inherit] hover:text-fg ${active ? 'text-accent' : ''}`}
        >
          {label}
          {active ? (
            sort.dir === 1 ? (
              <ChevronUp size={13} strokeWidth={1.5} aria-hidden="true" />
            ) : (
              <ChevronDown size={13} strokeWidth={1.5} aria-hidden="true" />
            )
          ) : (
            <ChevronsUpDown size={12} strokeWidth={1.5} className="opacity-50" aria-hidden="true" />
          )}
        </button>
      </th>
    );
  };

  const chosen = items.filter((r) => compare.includes(r.id));
  const gapCount = robots.data ? Object.values(robots.data.gaps).reduce((a, g) => a + g.length, 0) : 0;

  return (
    <Page wide>
      <PageHeader
        eyebrow="Hardware catalogue"
        title="Robots"
        description={
          <>
            Real swarm robots and their radios. Every number links to the page it came from. A value is marked <em>derived</em> when it was worked out from published facts,
            and <em>not published</em> when no source we could reach states it. Gaps are left as gaps.
          </>
        }
      />
      {robots.error && (
        <div>
          <ErrorState title="Could not load the robot catalogue" message={robots.error} onRetry={robots.reload} />
        </div>
      )}
      {robots.loading && !robots.data ? (
        <Loading label="Loading robots">
          <Skeleton className="mt-6 h-10 w-full" />
          <Skeleton className="mt-3 h-96 w-full" />
        </Loading>
      ) : robots.data ? (
        <>
          <p className="flex flex-wrap items-center gap-2 text-sm text-muted">
            <Badge tone="accent">{robots.data.total} robots</Badge>
            <Badge tone="neutral">{gapCount} gaps</Badge>
            <span>
              <span className="num text-fg">{robots.data.total}</span> robots, catalogue built {robots.data.generated_at ? new Date(robots.data.generated_at).toLocaleDateString() : 'unknown'};{' '}
            <span className="num text-fg">{gapCount}</span> fields are not published by any source we reached.
            </span>
          </p>
          <div className="panel mt-5 flex flex-wrap items-end gap-x-5 gap-y-4 p-4">
            <div className="w-full sm:w-72">
              <Segmented
                label="Class"
                options={[
                  { value: 'all' as const, label: 'All' },
                  { value: 'ground' as const, label: 'Ground' },
                  { value: 'aerial' as const, label: 'Aerial' },
                ]}
                value={cls}
                onChange={setCls}
              />
            </div>
            <div>
              <label htmlFor="medium" className="mb-1.5 block text-sm font-medium">
                Radio type
              </label>
              <select id="medium" value={medium} onChange={(e) => setMedium(e.currentTarget.value)} className="field w-full sm:w-auto">
                <option value="all">All</option>
                {media.map((m) => (
                  <option key={m} value={m}>
                    {m === 'ir' ? 'Infrared' : m === 'rf' ? 'Radio (other)' : m === 'ble' ? 'Bluetooth LE' : m === 'wifi' ? 'Wi-Fi' : m === 'bluetooth' ? 'Bluetooth' : m}
                  </option>
                ))}
              </select>
            </div>
            <div className="w-full sm:w-80">
              <Segmented
                label="Size"
                options={[
                  { value: 'all' as const, label: 'All' },
                  { value: 'small' as const, label: '< 6 cm' },
                  { value: 'medium' as const, label: '6-20 cm' },
                  { value: 'large' as const, label: '> 20 cm' },
                ]}
                value={size}
                onChange={setSize}
              />
            </div>
            <div className="ml-auto flex items-center gap-3">
              <span className="num text-sm text-muted">{compare.length} selected</span>
              <Button
                variant="primary"
                disabledReason={compare.length < 2 ? 'Tick two or three robots in the table to compare them.' : null}
                icon={<GitCompareArrows size={16} strokeWidth={1.5} aria-hidden="true" />}
                onClick={() => {
                  track.click('Compare robots', { robots: compare.join(' / ') });
                  setShowCompare(true);
                }}
              >
                Compare
              </Button>
            </div>
          </div>
          <div className="panel relative mt-5 max-h-[75vh] overflow-auto p-0">
            <table className="data-table min-w-[1000px]">
              <caption className="sr-only">Robot catalogue. Activate a robot's name for full details and sources.</caption>
              <thead>
                <tr>
                  <th scope="col" className="w-10">
                    <span className="sr-only">Compare</span>
                  </th>
                  {th('name', 'Robot')}
                  {th('class', 'Class')}
                  {th('diameter', 'Size', true)}
                  {th('mass', 'Mass', true)}
                  {th('speed', 'Top speed', true)}
                  <th scope="col">Main link</th>
                  {th('bitrate', 'Bitrate', true)}
                  {th('range', 'Range', true)}
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => {
                  const p = primary(r);
                  return (
                    <tr key={r.id}>
                      <td>
                        <input
                          type="checkbox"
                          aria-label={`Compare ${r.name}`}
                          checked={compare.includes(r.id)}
                          disabled={!compare.includes(r.id) && compare.length >= 3}
                          onChange={(e) => {
                            const on = e.currentTarget.checked;
                            track.set(`Compare ${r.name}`, on ? 'off' : 'on', on ? 'on' : 'off');
                            setCompare((c) => (on ? [...c, r.id] : c.filter((x) => x !== r.id)));
                          }}
                          className="h-4 w-4 accent-[var(--accent-primary)]"
                        />
                      </td>
                      <td>
                        <button
                          type="button"
                          onClick={() => {
                            track.click('Robot details', { robot: r.name });
                            setOpen(r);
                          }}
                          className="text-left font-medium text-accent underline-offset-2 hover:underline"
                        >
                          {r.name}
                        </button>
                        <span className="block text-xs text-subtle">{r.maker.value ?? 'maker not published'}</span>
                      </td>
                      <td>
                        <Badge tone={r.class === 'aerial' ? 'info' : 'neutral'}>{r.class}</Badge>
                      </td>
                      <td className="num-cell">
                        <Cell v={r.diameter_mm} text={fmt(r.diameter_mm, 0)} />
                      </td>
                      <td className="num-cell">
                        <Cell v={r.mass_g} text={fmt(r.mass_g, 0)} />
                      </td>
                      <td className="num-cell">
                        <Cell v={r.max_speed_m_s} text={fmt(r.max_speed_m_s)} />
                      </td>
                      <td className="max-w-56 truncate" title={p?.name}>
                        {p ? p.name : <span className="text-subtle">none built in</span>}
                      </td>
                      <td className="num-cell">{p ? <Cell v={p.nominal_bitrate_kbps} text={fmtRate(p.nominal_bitrate_kbps)} /> : '-'}</td>
                      <td className="num-cell">{p ? <Cell v={p.range_m} text={fmt(p.range_m)} /> : '-'}</td>
                    </tr>
                  );
                })}
                {rows.length === 0 && (
                  <tr>
                    <td colSpan={9} className="py-10 text-center text-muted">
                      No robots match these filters.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          <p className="mt-3 flex items-center gap-1.5 text-xs text-muted">
            <span className="text-warn">≈</span> derived from published facts; grey means not published.
            <InfoTip label="Provenance" text="Published values were checked against the exact quote on the source page by scripts/fetch_robots.py. Derived values explain their reasoning in the details." />
          </p>
        </>
      ) : null}

      <Drawer open={open !== null} onClose={() => setOpen(null)} title={open?.name ?? ''}>
        {open && (
          <div>
            {open.identity_notes && <p className="mb-3 rounded-[var(--radius-md)] border border-line bg-sunken p-3 text-sm text-muted">{open.identity_notes}</p>}
            <dl>
              <Spec label="Maker" v={open.maker} text={open.maker.value ?? 'not published'} />
              <Spec label="Year" v={open.year} text={open.year.value === null ? 'not published' : String(open.year.value)} />
              <Spec label="Size" v={open.diameter_mm} text={fmt(open.diameter_mm, 0)} />
              <Spec label="Mass" v={open.mass_g} text={fmt(open.mass_g, 0)} />
              <Spec label="Top speed" v={open.max_speed_m_s} text={fmt(open.max_speed_m_s)} />
              <Spec label="Battery" v={open.battery_min} text={fmt(open.battery_min, 0)} />
              <Spec label="On-board computer" v={open.onboard_compute} text={open.onboard_compute.value ?? 'not published'} />
            </dl>
            <h3 className="micro mt-6 text-muted">Links</h3>
            {open.radios.length === 0 && <p className="mt-1 text-sm text-muted">No built-in wireless link.</p>}
            {open.radios.map((x) => (
              <div key={x.name} className="mt-3 rounded-[var(--radius-md)] border border-line bg-sunken p-4">
                <p className="font-medium">
                  {x.name} {x.primary && <Badge tone="accent" className="ml-1 h-5 px-1.5 text-[10px]">main link</Badge>}
                </p>
                <p className="text-sm text-muted">
                  {x.protocol}, medium: {x.medium}
                </p>
                <dl>
                  <Spec label="Nominal bitrate" v={x.nominal_bitrate_kbps} text={fmtRate(x.nominal_bitrate_kbps)} />
                  <Spec label="Range" v={x.range_m} text={fmt(x.range_m)} />
                </dl>
              </div>
            ))}
            <h3 className="micro mt-6 text-muted">Sensors</h3>
            <ul className="mt-1 list-disc pl-5 text-sm text-muted">
              {open.sensors.map((x) => (
                <li key={x}>{x}</li>
              ))}
            </ul>
            <p className="mt-4 text-xs text-muted">
              Sources fetched {new Date(open.retrieved_at).toLocaleString()}. Main source:{' '}
              <a href={open.source_url} target="_blank" rel="noreferrer" className="break-all font-medium text-accent underline underline-offset-2">
                {open.source_url}
              </a>
            </p>
          </div>
        )}
      </Drawer>

      <Drawer open={showCompare} onClose={() => setShowCompare(false)} title="Compare robots" width={860}>
        <div className="relative overflow-x-auto">
          <table className="data-table">
            <thead>
              <tr>
                <th scope="col">Spec</th>
                {chosen.map((r) => (
                  <th key={r.id} scope="col" className="num-cell">
                    {r.name}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {(
                [
                  ['Size', (r: RobotSpec) => <Cell v={r.diameter_mm} text={fmt(r.diameter_mm, 0)} />],
                  ['Mass', (r: RobotSpec) => <Cell v={r.mass_g} text={fmt(r.mass_g, 0)} />],
                  ['Top speed', (r: RobotSpec) => <Cell v={r.max_speed_m_s} text={fmt(r.max_speed_m_s)} />],
                  ['Battery', (r: RobotSpec) => <Cell v={r.battery_min} text={fmt(r.battery_min, 0)} />],
                  ['Main link', (r: RobotSpec) => primary(r)?.name ?? 'none'],
                  ['Bitrate', (r: RobotSpec) => (primary(r) ? <Cell v={primary(r)!.nominal_bitrate_kbps} text={fmtRate(primary(r)!.nominal_bitrate_kbps)} /> : '-')],
                  ['Range', (r: RobotSpec) => (primary(r) ? <Cell v={primary(r)!.range_m} text={fmt(primary(r)!.range_m)} /> : '-')],
                  ['Computer', (r: RobotSpec) => r.onboard_compute.value ?? 'not published'],
                ] as const
              ).map(([label, f]) => (
                <tr key={label}>
                  <th scope="row" className="micro px-4 py-2.5 text-left font-medium text-muted">
                    {label}
                  </th>
                  {chosen.map((r) => (
                    <td key={r.id} className="num-cell whitespace-normal">
                      {f(r)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Drawer>
    </Page>
  );
}
