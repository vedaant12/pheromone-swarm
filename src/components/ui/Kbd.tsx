import type { ReactNode } from 'react';

const TONE = {
  default: 'border-line-strong bg-sunken text-muted',
  'on-accent': 'border-[color-mix(in_oklab,var(--accent-on)_35%,transparent)] bg-[color-mix(in_oklab,var(--accent-on)_12%,transparent)] text-on-accent',
};

export function Kbd({ children, className = '', tone = 'default' }: { children: ReactNode; className?: string; tone?: keyof typeof TONE }) {
  return (
    <kbd
      className={`num inline-flex h-5 min-w-5 items-center justify-center rounded-[5px] border px-1 text-[10.5px] font-medium leading-none ${TONE[tone]} ${className}`}
    >
      {children}
    </kbd>
  );
}
