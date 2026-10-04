import { CircleAlert, RotateCw } from 'lucide-react';
import type { ReactNode } from 'react';
import { Button } from './Button';

export function Skeleton({ className = '' }: { className?: string }) {
  return <div className={`skeleton ${className}`} aria-hidden="true" />;
}

/** Shown while data loads; `label` is announced to screen readers. */
export function Loading({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div role="status" aria-live="polite" aria-busy="true">
      <span className="sr-only">{label}</span>
      {children}
    </div>
  );
}

export function ErrorState({ title, message, onRetry }: { title: string; message: string; onRetry?: () => void }) {
  return (
    <div role="alert" className="flex items-start gap-3 rounded-[var(--radius-lg)] border border-[color-mix(in_oklab,var(--danger)_40%,transparent)] bg-tint-danger p-4">
      <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-[color-mix(in_oklab,var(--danger)_16%,transparent)] text-danger">
        <CircleAlert size={18} strokeWidth={1.5} aria-hidden="true" />
      </span>
      <div className="min-w-0 flex-1">
        <p className="font-medium text-fg">{title}</p>
        <p className="mt-0.5 text-sm text-muted">{message}</p>
      </div>
      {onRetry && (
        <Button size="sm" onClick={onRetry} icon={<RotateCw size={14} strokeWidth={1.5} aria-hidden="true" />}>
          Retry
        </Button>
      )}
    </div>
  );
}

/** A few ants on a scent trail: the empty-state illustration. */
function AntTrail() {
  return (
    <div className="relative mx-auto mb-4 h-10 w-44" aria-hidden="true">
      <div className="absolute inset-x-0 top-1/2 h-1.5 -translate-y-1/2 rounded-full bg-[image:var(--accent-gradient)] opacity-40 blur-[2px]" />
      {[12, 46, 84, 126].map((x, i) => (
        <span
          key={x}
          className="absolute top-1/2 h-2.5 w-4 -translate-y-1/2 rounded-full border-2 border-fg bg-raised"
          style={{ left: x, transform: `translateY(-50%) rotate(${i % 2 ? -8 : 6}deg)` }}
        />
      ))}
      <span className="absolute right-0 top-1/2 h-5 w-5 -translate-y-1/2 rounded-full bg-trail-food opacity-90 shadow-glow" />
    </div>
  );
}

export function EmptyState({ title, body, action }: { title: string; body: ReactNode; action?: ReactNode }) {
  return (
    <div className="grid place-items-center rounded-[var(--radius-xl)] border border-dashed border-line-strong bg-[color-mix(in_oklab,var(--surface)_60%,transparent)] px-6 py-14 text-center">
      <div className="max-w-[46ch]">
        <AntTrail />
        <h2 className="text-h3 font-semibold">{title}</h2>
        <div className="mt-1.5 text-muted">{body}</div>
        {action && <div className="mt-5 flex justify-center">{action}</div>}
      </div>
    </div>
  );
}
