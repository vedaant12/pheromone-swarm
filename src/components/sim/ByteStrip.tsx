import { decodeMessage, HEADER_BYTES } from '../../sim/messages';

/**
 * One real frame, byte by byte: 13-byte header, payload, 2-byte CRC.
 * Lengths come from the bytes, never from a formula.
 */
export function ByteStrip({ bytes }: { bytes: Uint8Array | null }) {
  if (!bytes) return <p className="text-sm text-muted">This robot has not sent a message yet. It sends on its next scheduled tick.</p>;
  const d = decodeMessage(bytes);
  const n = bytes.length;
  const payloadEnd = n - 2;
  const hex = (b: number) => b.toString(16).padStart(2, '0');
  const shown = Math.min(n, 96);
  return (
    <div>
      <div className="grid gap-[3px]" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(22px, 1fr))' }} aria-hidden="true">
        {Array.from(bytes.slice(0, shown), (b, i) => {
          const kind = i < HEADER_BYTES ? 'bg-tint-info text-info ring-1 ring-inset ring-[color-mix(in_oklab,var(--info)_30%,transparent)]' : i < payloadEnd ? 'bg-sunken text-fg' : 'bg-tint-hot text-hot ring-1 ring-inset ring-[color-mix(in_oklab,var(--accent-hot)_30%,transparent)]';
          return (
            <span key={i} className={`num grid h-5 place-items-center rounded-[3px] text-[10px] ${kind}`} title={`byte ${i}: 0x${hex(b)}`}>
              {hex(b)}
            </span>
          );
        })}
      </div>
      {n > shown && <p className="mt-1 text-xs text-muted">{n - shown} more payload bytes not shown.</p>}
      <dl className="mt-3 grid grid-cols-3 gap-x-4 gap-y-1 text-sm">
        <div>
          <dt className="micro flex items-center gap-1.5 text-muted">
            <span className="h-2 w-2 rounded-[2px] bg-info" aria-hidden="true" />
            Header
          </dt>
          <dd className="num m-0">{HEADER_BYTES} B</dd>
        </div>
        <div>
          <dt className="micro flex items-center gap-1.5 text-muted">
            <span className="h-2 w-2 rounded-[2px] bg-line-strong" aria-hidden="true" />
            Payload
          </dt>
          <dd className="num m-0">{payloadEnd - HEADER_BYTES} B</dd>
        </div>
        <div>
          <dt className="micro flex items-center gap-1.5 text-muted">
            <span className="h-2 w-2 rounded-[2px] bg-hot" aria-hidden="true" />
            Checksum
          </dt>
          <dd className="num m-0">2 B {d.crcOk ? 'ok' : 'bad'}</dd>
        </div>
      </dl>
      <p className="mt-2 text-sm text-muted">
        Robot {d.robotId}, message {d.seq}, tick {d.tick}, {d.quantBits === 32 ? 'float32 values' : `${d.quantBits}-bit values`}, {n} bytes in all.
      </p>
    </div>
  );
}
