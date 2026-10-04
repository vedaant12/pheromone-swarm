import type { ReactNode } from 'react';

/** Page container: one max width and gutter everywhere. `wide` is for data-heavy screens. */
export function Page({ children, wide = false, className = '' }: { children: ReactNode; wide?: boolean; className?: string }) {
  return <div className={`mx-auto w-full ${wide ? 'max-w-[1520px]' : 'max-w-[1280px]'} px-4 pb-20 pt-8 sm:px-6 lg:px-10 lg:pt-10 ${className}`}>{children}</div>;
}

interface PageHeaderProps {
  /** Mono eyebrow above the title, e.g. "Live instrument". */
  eyebrow: string;
  title: string;
  description?: ReactNode;
  /** The page's primary action (and at most a few secondary ones), right-aligned. */
  actions?: ReactNode;
}

/** The same header on every page: eyebrow, h1, one-sentence description, actions on the right. */
export function PageHeader({ eyebrow, title, description, actions }: PageHeaderProps) {
  return (
    <header className="flex flex-wrap items-end justify-between gap-x-10 gap-y-5 pb-8">
      <div className="min-w-0 max-w-[68ch]">
        <span className="micro block text-accent">{eyebrow}</span>
        <h1 className="mt-2.5 text-h1 font-semibold">{title}</h1>
        {description && <div className="mt-3 text-[17px] leading-relaxed text-muted [&>p]:max-w-none">{description}</div>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </header>
  );
}

interface PanelProps {
  title?: ReactNode;
  /** Optional micro-label above the title. */
  eyebrow?: string;
  /** Controls on the right of the header. */
  actions?: ReactNode;
  /** One sentence under the title. */
  hint?: ReactNode;
  children: ReactNode;
  className?: string;
  /** Lift on hover (for panels that are themselves interactive). */
  interactive?: boolean;
  labelledBy?: string;
}

/** A panel: one radius, one padding, one header style (title left, controls right). */
export function Panel({ title, eyebrow, actions, hint, children, className = '', interactive = false, labelledBy }: PanelProps) {
  return (
    <section className={`panel p-5 ${interactive ? 'panel-hover' : ''} ${className}`} aria-labelledby={labelledBy}>
      {(title || actions) && (
        <div className="mb-3 flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
          <div className="min-w-0">
            {eyebrow && <span className="micro mb-1.5 block text-subtle">{eyebrow}</span>}
            {title && (
              <h2 id={labelledBy} className="font-display text-[17px] font-semibold tracking-[-0.01em]">
                {title}
              </h2>
            )}
            {hint && <div className="mt-1 text-sm leading-snug text-muted">{hint}</div>}
          </div>
          {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
        </div>
      )}
      {children}
    </section>
  );
}

type BadgeTone = 'neutral' | 'accent' | 'ok' | 'warn' | 'danger' | 'info' | 'hot';

const BADGE: Record<BadgeTone, string> = {
  neutral: 'border-line-strong bg-sunken text-muted',
  accent: 'border-[color-mix(in_oklab,var(--accent-primary)_40%,transparent)] bg-tint text-accent',
  ok: 'border-[color-mix(in_oklab,var(--success)_40%,transparent)] bg-tint-ok text-ok',
  warn: 'border-[color-mix(in_oklab,var(--warn)_40%,transparent)] bg-tint-warn text-warn',
  danger: 'border-[color-mix(in_oklab,var(--danger)_40%,transparent)] bg-tint-danger text-danger',
  info: 'border-[color-mix(in_oklab,var(--info)_40%,transparent)] bg-tint-info text-info',
  hot: 'border-[color-mix(in_oklab,var(--accent-hot)_40%,transparent)] bg-tint-hot text-hot',
};

/** Status chip: tinted background, matching text and a 1 px border. Never colour alone: always words. */
export function Badge({ tone = 'neutral', children, className = '' }: { tone?: BadgeTone; children: ReactNode; className?: string }) {
  return <span className={`micro inline-flex h-6 items-center gap-1.5 whitespace-nowrap rounded-[var(--radius-pill)] border px-2 ${BADGE[tone]} ${className}`}>{children}</span>;
}
