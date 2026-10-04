/**
 * Motion presets. Durations mirror the CSS tokens in src/styles/tokens.css
 * (--dur-*, --ease-*); springs are for interactive UI (panels, sheets, toasts).
 * Rule: animate transform and opacity only.
 */
import type { Transition } from 'motion/react';

export const DUR = { instant: 0.08, fast: 0.15, base: 0.25, slow: 0.45 } as const;
export const EASE_OUT = [0.16, 1, 0.3, 1] as const;

export const SPRING_SNAPPY: Transition = { type: 'spring', stiffness: 520, damping: 38, mass: 0.8 };
export const SPRING_GENTLE: Transition = { type: 'spring', stiffness: 220, damping: 28 };

