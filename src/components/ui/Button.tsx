import { motion, type HTMLMotionProps } from 'motion/react';
import { forwardRef, useId, type ButtonHTMLAttributes, type MouseEvent, type ReactNode } from 'react';
import { useMotionPreference } from '../../motion/useMotionPreference';
import { Kbd } from './Kbd';

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger';
type Size = 'sm' | 'md' | 'lg';

interface ButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'onAnimationStart' | 'onDrag' | 'onDragStart' | 'onDragEnd'> {
  variant?: Variant;
  size?: Size;
  icon?: ReactNode;
  /** Keyboard shortcut shown on the button, e.g. "Space". */
  shortcut?: string;
  /**
   * When set, the button is disabled and says why on hover and keyboard focus.
   * It stays focusable (aria-disabled) so keyboard users can read the reason.
   */
  disabledReason?: string | null;
}

const VARIANT: Record<Variant, string> = {
  primary: 'bg-[image:var(--button-primary)] text-on-accent shadow-glow hover:brightness-110',
  secondary: 'border border-line-strong bg-raised text-fg shadow-1 hover:border-[color-mix(in_oklab,var(--border-strong)_60%,var(--accent-primary))] hover:bg-[color-mix(in_oklab,var(--surface-raised)_88%,var(--accent-primary))]',
  ghost: 'text-muted hover:bg-tint hover:text-fg',
  danger: 'border border-[color-mix(in_oklab,var(--danger)_45%,transparent)] bg-tint-danger text-danger hover:bg-[color-mix(in_oklab,var(--danger)_18%,transparent)]',
};
const SIZE: Record<Size, string> = {
  sm: 'h-8 min-w-8 gap-1.5 px-2.5 text-[13px] font-medium',
  md: 'h-10 min-w-10 gap-2 px-4 text-sm font-medium',
  lg: 'h-12 min-w-12 gap-2.5 px-6 text-[15px] font-semibold',
};

/** Button with press feedback (scale), an optional shortcut hint, and explained disabled states. */
export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = 'secondary', size = 'md', icon, shortcut, className = '', children, type = 'button', disabledReason, onClick, ...rest },
  ref,
) {
  const m = useMotionPreference();
  const tipId = useId();
  const blocked = Boolean(disabledReason) || Boolean(rest.disabled);
  const explained = Boolean(disabledReason);
  const props = {
    ...rest,
    ...(explained ? { disabled: undefined, 'aria-disabled': true, 'aria-describedby': tipId } : {}),
    type,
    onClick: (e: MouseEvent<HTMLButtonElement>) => {
      if (explained) {
        e.preventDefault();
        return;
      }
      onClick?.(e);
    },
    whileTap: m.reduced || blocked ? undefined : { scale: 0.97 },
    transition: m.snappy,
    className: `inline-flex shrink-0 select-none items-center justify-center whitespace-nowrap rounded-[var(--radius-md)] transition-[background,border-color,color,box-shadow,filter] duration-150 ${VARIANT[variant]} ${SIZE[size]} ${
      blocked ? 'pointer-events-auto cursor-not-allowed opacity-45 shadow-none hover:brightness-100' : ''
    } ${className}`,
    'aria-keyshortcuts': shortcut,
  } as HTMLMotionProps<'button'>;
  const button = (
    <motion.button ref={ref} {...props}>
      {icon}
      {children}
      {shortcut && (
        // Wrapped: the Kbd's own inline-flex would override `hidden` on small screens.
        <span className="ml-0.5 hidden lg:inline-flex" aria-hidden="true">
          <Kbd tone={variant === 'primary' ? 'on-accent' : 'default'}>{shortcut}</Kbd>
        </span>
      )}
    </motion.button>
  );
  if (!explained) return button;
  return (
    <span className="group/disabled relative inline-flex">
      {button}
      <span
        id={tipId}
        role="tooltip"
        className="pointer-events-none absolute right-0 top-full z-30 mt-2 hidden w-max max-w-60 rounded-[var(--radius-sm)] border border-line bg-raised px-2.5 py-1.5 text-xs font-normal whitespace-normal text-fg shadow-2 group-focus-within/disabled:block group-hover/disabled:block"
      >
        {disabledReason}
      </span>
    </span>
  );
});
