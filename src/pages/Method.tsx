import { ChevronRight } from 'lucide-react';
import { useMemo, type ReactNode } from 'react';
import { Link } from 'react-router';
import { api } from '../api/client';
import { track } from '../api/track';
import { useApi } from '../api/useApi';
import { computeFacts, round } from '../content/facts';
import { Badge, PageHeader } from '../components/ui/Page';
import { Term } from '../components/ui/Term';
import { HEADER_BYTES, OVERHEAD_BYTES } from '../sim/messages';
import { getParams, presetNames, getPreset } from '../sim/params';

const SECTIONS = [
  ['question', 'The question'],
  ['why', 'Why it matters'],
  ['scent', 'How robots use scent'],
  ['squeeze', 'Squeezing the map'],
  ['measure', 'How airtime is measured'],
  ['robots', 'Real robots, real radios'],
  ['parity', 'Two simulators, one swarm'],
  ['limits', 'Limits and assumptions'],
] as const;

function Section({ id, title, children, technical }: { id: string; title: string; children: ReactNode; technical?: ReactNode }) {
  const n = SECTIONS.findIndex(([k]) => k === id) + 1;
  return (
    <section id={id} aria-labelledby={`${id}-h`} className="scroll-mt-24 border-t border-line pt-10 first:border-t-0 first:pt-0">
      <span className="micro block text-accent">{String(n).padStart(2, '0')}</span>
      <h2 id={`${id}-h`} className="mt-2 text-h2 font-semibold">
        {title}
      </h2>
      <div className="measure mt-4 space-y-4 text-[17px] leading-relaxed">{children}</div>
      {technical && (
        <details
          className="group measure mt-6 rounded-[var(--radius-lg)] border border-line bg-surface shadow-1 open:shadow-2"
          onToggle={(e) => (e.currentTarget.open ? track.click('For the technical reader', { section: title }) : undefined)}
        >
          <summary className="flex min-h-12 cursor-pointer list-none items-center gap-2.5 rounded-[var(--radius-lg)] px-4 font-medium hover:bg-tint [&::-webkit-details-marker]:hidden">
            <ChevronRight size={16} strokeWidth={1.5} className="text-accent transition-transform group-open:rotate-90" aria-hidden="true" />
            For the technical reader
            <Badge tone="neutral" className="ml-auto">
              details
            </Badge>
          </summary>
          <div className="space-y-3 border-t border-line px-4 pb-4 pt-3 text-sm leading-relaxed text-muted">{technical}</div>
        </details>
      )}
    </section>
  );
}

export default function Method() {
  const P = getParams();
  const f = useMemo(() => computeFacts(), []);
  const robots = useApi(() => api.robots(), 'robots');
  const withRate = robots.data?.items.filter((r) => r.radios.some((x) => x.primary && x.nominal_bitrate_kbps.value !== null)).length;
  const a = P.assumptions;

  return (
    <div className="mx-auto grid max-w-[1280px] grid-cols-1 gap-12 px-4 pb-20 pt-8 sm:px-6 lg:grid-cols-[220px_minmax(0,1fr)] lg:px-10 lg:pt-10">
      <nav aria-label="On this page" className="hidden lg:block">
        <div className="sticky top-24 border-l border-line pl-4">
          <span className="micro mb-3 block text-subtle">On this page</span>
          <ul className="space-y-0.5 text-sm">
            {SECTIONS.map(([id, t]) => (
              <li key={id}>
                <a href={`#${id}`} className="block rounded-[var(--radius-sm)] px-2 py-1.5 text-muted transition-colors hover:bg-tint hover:text-accent">
                  {t}
                </a>
              </li>
            ))}
            <li>
              <Link to="/glossary" viewTransition className="block rounded-[var(--radius-sm)] px-2 py-1.5 text-muted transition-colors hover:bg-tint hover:text-accent">
                Glossary
              </Link>
            </li>
          </ul>
        </div>
      </nav>

      <article className="min-w-0 space-y-10">
        <div className="-mb-2">
          <PageHeader
            eyebrow="How it works"
            title="Method"
            description={<p>How the simulation works, what it measures, and what it assumes. Each part starts in plain words. The details sit in a box below each part.</p>}
          />
        </div>

        <Section id="question" title="The question">
          <p>Small robots can work together like ants. Ants leave scent on the ground and follow each other&rsquo;s trails. Our robots keep the scent as a digital map instead.</p>
          <p>
            To share that map, each robot tells its neighbours what it smells, by radio. The question is simple: <strong>if each number in those messages is squeezed to 8 bits, does the chatter fit inside a real robot&rsquo;s radio?</strong> And does
            squeezing hurt the swarm?
          </p>
        </Section>

        <Section
          id="why"
          title="Why it matters"
          technical={
            <p>
              Radios share the air. When several robots in range transmit at once, they split one channel. A radio&rsquo;s advertised bitrate is a best case; protocol overhead, acknowledgements and retries take a share. The model below reflects
              both: capacity is split among neighbours and discounted by an efficiency factor.
            </p>
          }
        >
          <p>Think of a walkie-talkie. Only one person can talk at a time, and everyone nearby hears the same channel. The more people talk, the less airtime each one gets.</p>
          <p>
            Robot radios work the same way, and many are slow. If every robot tries to send too much, messages collide and get lost. So the size of each message really matters.
          </p>
        </Section>

        <Section
          id="scent"
          title="How robots use scent"
          technical={
            <>
              <p>
                The arena is {P.grid.width} by {P.grid.height} cells. Each cell holds two values: food scent and home scent. Every <Term id="tick" />, each value keeps a share of {round(P.fields.food.decay * 100, 1)}% (food) or{' '}
                {round(P.fields.home.decay * 100, 1)}% (home) and spreads a little to its four neighbours.
              </p>
              <p>
                A searching robot steers with three &ldquo;whiskers&rdquo; that sample the food scent ahead. A returning robot follows the home scent and also uses <Term id="path-integration" />. Scent is laid only on the way home, after a robot has
                really found food. An earlier version also laid scent on the way out, which piled up near the nest and trapped large swarms.
              </p>
              <p>
                Messages change behaviour in one way, called <Term id="recruitment" />: a searching robot that smells nothing turns toward a neighbour whose message reports food. That is how rounding and lost messages can affect how much food is
                found.
              </p>
            </>
          }
        >
          <p>Robots start at the nest and wander. When one finds food, it carries some home and leaves a food scent on the way. That trail is strongest near the food.</p>
          <p>Other robots smell the trail and climb it toward the food. A second scent points the way home. Every scent slowly fades, so old trails disappear unless robots keep using them.</p>
        </Section>

        <Section
          id="squeeze"
          title="Squeezing the map"
          technical={
            <>
              <p>
                A message carries the robot&rsquo;s {f.patchSize} by {f.patchSize} <Term id="patch" />: {f.values} values. Each value is divided by a fixed scale of {P.fields.normScale}, clipped to 0 to 1, and rounded to one of 2<sup>bits</sup> levels
                (round half up). At float32 the raw values are sent instead.
              </p>
              <p>
                Every frame has a {HEADER_BYTES}-byte header (robot id, sequence number, tick, flags, model version) and a 2-byte checksum, so {OVERHEAD_BYTES} bytes of overhead. Payload bits are packed tightly, so an 8-bit frame is {f.bytes8} bytes and a
                float32 frame is {f.bytes32} bytes.
              </p>
            </>
          }
        >
          <p>
            Each message holds the scent around one robot: {f.values} numbers. Sent at full precision (<Term id="float32" />), one message is {f.bytes32} bytes. Rounded to 8 bits each, it is {f.bytes8} bytes, about {round(f.ratio, 1)} times smaller.
          </p>
          <p>
            It works like saving a photo with fewer colours. The file shrinks, and the picture gets a little blotchier. At 8 bits, each scent value is off by at most {round(f.err8pct, 2)}% of its full range.
          </p>
        </Section>

        <Section
          id="measure"
          title="How airtime is measured"
          technical={
            <>
              <p className="font-mono text-[13px] text-fg">
                patch_bits = cells × bits × 2 + header_bits
                <br />
                demand = patch_bits × sends per second
                <br />
                available = nominal bitrate × efficiency / (1 + neighbours)
                <br />
                radio use = demand / available × 100%
              </p>
              <p>
                In the simulation, robots in range share one channel per tick. If the bits sent around a receiver exceed the capacity, each copy arrives with probability capacity / load, drawn from its own random stream, so radio losses never change
                other random choices.
              </p>
              <div className="overflow-x-auto rounded-[var(--radius-md)] border border-line">
                <table className="data-table">
                  <caption className="bg-sunken px-4 pt-3 text-left font-medium text-fg">Assumptions (from sim_params.json)</caption>
                  <thead>
                    <tr>
                      <th>Name</th>
                      <th className="num-cell">Value</th>
                      <th>Status and why</th>
                    </tr>
                  </thead>
                  <tbody>
                    {Object.entries(a).map(([k, v]) => (
                      <tr key={k} className="align-top">
                        <td className="font-mono text-[13px] text-fg">{k}</td>
                        <td className="num-cell text-fg">
                          {v.value} <span className="text-subtle">{v.unit}</span>
                        </td>
                        <td>
                          <Badge tone={v.status === 'assumption' ? 'warn' : v.status === 'derived' ? 'info' : 'ok'} className="mr-1.5">
                            {v.status}
                          </Badge>
                          {v.note}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          }
        >
          <p>
            Nothing here is estimated from a formula. Every message is built as real bytes, and the simulator counts them. A robot sends {f.msgHz} messages a second, and one tick stands for {f.tickSeconds} s of real time.
          </p>
          <p>
            To compare with a real radio, we use a simple model: how many bits a robot sends each second, against the radio&rsquo;s advertised rate, shared with its neighbours and reduced by an efficiency factor. Over 100% means the radio cannot keep
            up.
          </p>
        </Section>

        <Section
          id="robots"
          title="Real robots, real radios"
          technical={
            <p>
              The catalogue is built by <code className="font-mono text-[13px]">scripts/fetch_robots.py</code>. It fetches each source page, caches it with its content hash, and refuses to write the catalogue unless every quoted value appears on its
              page. Radio range in metres becomes a comms radius by dividing by the cell size, clamped to {P.ui.commsRadius.min}-{P.ui.commsRadius.max} cells; top speed becomes cells per tick the same way.
            </p>
          }
        >
          <p>
            The radios come from real robots in the{' '}
            <Link to="/robots" viewTransition className="font-medium text-accent underline underline-offset-2">
              robot catalogue
            </Link>
            {robots.data ? (
              <>
                : {robots.data.total} robots, {withRate} of which have a published or derived radio bitrate.
              </>
            ) : (
              '.'
            )}{' '}
            Every number has a source. When no source states a value, it is marked as not published rather than guessed.
          </p>
        </Section>

        <Section
          id="parity"
          title="Two simulators, one swarm"
          technical={
            <p>
              Both use the same seeded random generator (Mulberry32), sine and cosine built from plain arithmetic, and the same order of operations. A test replays recorded runs from the browser simulator through the Python one and compares every
              robot&rsquo;s position, every message byte, and a checksum of the whole state. Saved runs store checkpoints of that checksum, and the Replay page verifies them.
            </p>
          }
        >
          <p>The browser runs one copy of the simulation so you can watch it. The server runs a second copy, written in Python, for the sweeps and the report.</p>
          <p>Both read the same settings file and make the same random choices. A test checks that they produce exactly the same swarm, so the demo and the results never disagree.</p>
        </Section>

        <Section id="limits" title="Limits and assumptions">
          <ul className="list-disc space-y-2 pl-5">
            <li>This is a simulation. No physical robots were run for these results.</li>
            <li>
              One tick is assumed to be {f.tickSeconds} s and one cell {f.cellSizeM} m, so the arena is {round(f.arenaW_m, 1)} m by {round(f.arenaH_m, 1)} m. Both are assumptions, listed above.
            </li>
            <li>A radio&rsquo;s advertised bitrate is a ceiling. Real throughput is lower; the efficiency factor is our assumption, not a measurement.</li>
            <li>
              The channel model is simple. It ignores signal strength, walls blocking radio, and retransmissions. Long-range radios are clamped to {P.ui.commsRadius.max} cells so neighbourhoods stay local.
            </li>
            <li>Robots still smell the scent near them directly. Messages only add recruitment, so in this model task performance depends only a little on the radio. The main cost of squeezing is the accuracy of what neighbours hear.</li>
            <li>Some robots use infrared or have no radio. The catalogue keeps them, but the simulator treats every link as one shared channel.</li>
            <li>Arenas in this build: {presetNames().map((p) => getPreset(p).label).join(', ')}. Results may differ in other layouts.</li>
          </ul>
        </Section>
      </article>
    </div>
  );
}
