import { Search } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useLocation } from 'react-router';
import { track } from '../api/track';
import { Page, PageHeader } from '../components/ui/Page';
import { GLOSSARY } from '../content/glossary';

export default function Glossary() {
  const loc = useLocation();
  const [q, setQ] = useState('');
  const hit = loc.hash.slice(1);
  const items = useMemo(() => {
    const t = q.trim().toLowerCase();
    return t ? GLOSSARY.filter((g) => `${g.term} ${g.plain} ${g.technical ?? ''}`.toLowerCase().includes(t)) : GLOSSARY;
  }, [q]);
  useEffect(() => {
    if (!hit) return;
    document.getElementById(hit)?.scrollIntoView({ block: 'center' });
  }, [hit]);
  return (
    <Page>
      <PageHeader eyebrow="Plain words" title="Glossary" description={<p>One plain sentence for each word used in this project. Every entry has its own link.</p>} />
      <div className="max-w-xl">
        <label htmlFor="gq" className="block text-sm font-medium">
          Search the glossary
        </label>
        <div className="relative mt-1.5">
          <Search size={17} strokeWidth={1.5} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-subtle" aria-hidden="true" />
          <input
            id="gq"
            type="search"
            value={q}
            onChange={(e) => setQ(e.currentTarget.value)}
            onBlur={() => q && track.set('Glossary search', '', q)}
            placeholder="For example: tick"
            className="field h-12 w-full pl-10 pr-3.5 text-[15px]"
          />
        </div>
        <p className="micro mt-2 text-subtle">
          {items.length} of {GLOSSARY.length} terms
        </p>
      </div>
      <dl className="mt-8 grid grid-cols-1 gap-4 md:grid-cols-2">
        {items.map((g) => (
          <div
            key={g.id}
            id={g.id}
            className={`panel panel-hover scroll-mt-24 p-5 ${hit === g.id ? 'border-[color-mix(in_oklab,var(--accent-primary)_55%,var(--border-subtle))] ring-1 ring-[color-mix(in_oklab,var(--accent-primary)_35%,transparent)]' : ''}`}
          >
            <dt className="flex items-baseline justify-between gap-2">
              <span className="font-display text-[17px] font-semibold tracking-[-0.01em]">{g.term}</span>
              <a href={`#${g.id}`} className="num grid h-7 w-7 place-items-center rounded-[var(--radius-sm)] text-sm text-subtle hover:bg-tint hover:text-accent" aria-label={`Link to ${g.term}`}>
                #
              </a>
            </dt>
            <dd className="m-0 mt-2">
              <p>{g.plain}</p>
              {g.technical && <p className="mt-2 border-t border-line pt-2 text-sm text-muted">{g.technical}</p>}
            </dd>
          </div>
        ))}
        {items.length === 0 && <p className="text-muted">No entry matches &ldquo;{q}&rdquo;.</p>}
      </dl>
    </Page>
  );
}
