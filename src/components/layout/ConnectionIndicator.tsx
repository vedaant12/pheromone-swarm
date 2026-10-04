import { stream, useStreamStatus } from '../../api/stream';

const LABEL = { open: 'Live', connecting: 'Connecting', reconnecting: 'Reconnecting', offline: 'Backend offline' } as const;

const TONE = {
  open: { pill: 'border-[color-mix(in_oklab,var(--success)_40%,transparent)] bg-tint-ok text-ok', dot: 'bg-ok' },
  connecting: { pill: 'border-[color-mix(in_oklab,var(--warn)_40%,transparent)] bg-tint-warn text-warn', dot: 'bg-warn' },
  reconnecting: { pill: 'border-[color-mix(in_oklab,var(--warn)_40%,transparent)] bg-tint-warn text-warn', dot: 'bg-warn' },
  offline: { pill: 'border-[color-mix(in_oklab,var(--danger)_40%,transparent)] bg-tint-danger text-danger', dot: 'bg-danger' },
} as const;

/** The real WebSocket state as a status pill; offers a retry when the backend is unreachable. */
export function ConnectionIndicator() {
  const status = useStreamStatus();
  const t = TONE[status];
  return (
    <div className="flex items-center gap-1.5" role="status" aria-live="polite">
      <span className={`inline-flex h-8 items-center gap-2 rounded-[var(--radius-pill)] border px-2.5 ${t.pill}`}>
        <span
          className={`h-2 w-2 shrink-0 rounded-full ${t.dot}`}
          style={status === 'open' ? { animation: 'live-pulse 1.8s var(--ease-out) infinite' } : undefined}
          aria-hidden="true"
        />
        <span className="micro hidden whitespace-nowrap md:inline">{LABEL[status]}</span>
        <span className="sr-only md:hidden">{LABEL[status]}</span>
      </span>
      {status === 'offline' && (
        <button type="button" onClick={() => stream.retryNow()} className="micro rounded-[var(--radius-sm)] px-1.5 py-1 text-fg underline underline-offset-2">
          Retry
        </button>
      )}
    </div>
  );
}
