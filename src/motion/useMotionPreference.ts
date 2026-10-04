import { useReducedMotion } from 'motion/react';
import type { Transition } from 'motion/react';
import { DUR, EASE_OUT, SPRING_GENTLE, SPRING_SNAPPY } from './presets';

export interface MotionPreference {
  /** True when the user asked for reduced motion: no movement, opacity fades only. */
  reduced: boolean;
  snappy: Transition;
  gentle: Transition;
  fade: Transition;
  /** A y-offset to slide by, or 0 under reduced motion. */
  slide: (px: number) => number;
}

/** The single source of motion settings for components. */
export function useMotionPreference(): MotionPreference {
  const reduced = useReducedMotion() ?? false;
  const fade: Transition = { duration: DUR.fast, ease: EASE_OUT };
  return {
    reduced,
    snappy: reduced ? fade : SPRING_SNAPPY,
    gentle: reduced ? fade : SPRING_GENTLE,
    fade,
    slide: (px) => (reduced ? 0 : px),
  };
}

/** Non-React check (canvas loops, gestures). */
export function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}
