import type { Transition, Variants } from 'motion/react';

/**
 * Motion tokens aligned with Figma Custom Animation Styles (`ocf42Eb2RHs5Wee4NLPPVy`)
 * and Spec 1:37 (60/120fps compositor-only transforms, zero scale on large cards).
 */
export const EASE_EDITORIAL = [0.22, 1, 0.36, 1] as const;
export const EASE_TACTILE = [0.2, 0, 0, 1] as const;

export const DURATION = {
  fast: 0.16,
  base: 0.2,
  chip: 0.28,
  slow: 0.32,
  terminal: 0.36,
  header: 0.42,
  card: 0.44,
  enter: 0.44,
  hero: 0.48,
  wordStagger: 0.5,
  horizon: 0.55,
} as const;

export const enterTransition: Transition = {
  duration: DURATION.card,
  ease: EASE_EDITORIAL,
};

/** 1. Motion/Entrances/Header Dock In: 0.42s, -10px Y slide + fade. */
export const headerDockIn: Variants = {
  hidden: { opacity: 0, y: -10 },
  show: {
    opacity: 1,
    y: 0,
    transition: { duration: DURATION.header, ease: EASE_EDITORIAL },
  },
};

/** 2. Motion/Entrances/Hero Fade Up: 0.48s, +12px Y rise + fade. */
export const heroFadeUp: Variants = {
  hidden: { opacity: 0, y: 12 },
  show: {
    opacity: 1,
    y: 0,
    transition: { duration: DURATION.hero, ease: EASE_EDITORIAL },
  },
};

/** 3. Motion/Entrances/Card Scroll Reveal: 0.44s, +14px Y rise + fade (zero scale). */
export const cardScrollReveal: Variants = {
  hidden: { opacity: 0, y: 14 },
  show: {
    opacity: 1,
    y: 0,
    transition: { duration: DURATION.card, ease: EASE_EDITORIAL },
  },
};

/** 4. Motion/Entrances/Terminal Row In: 0.36s, +6px Y rise + fade. */
export const terminalRowIn: Variants = {
  hidden: { opacity: 0, y: 6 },
  show: {
    opacity: 1,
    y: 0,
    transition: { duration: DURATION.terminal, ease: EASE_EDITORIAL },
  },
};

/** 5. Motion/Entrances/Chip Pop In: 0.28s, scale 0.95 -> 1.0 (isolated <=44px chips only). */
export const chipPopIn: Variants = {
  hidden: { opacity: 0, scale: 0.95 },
  show: {
    opacity: 1,
    scale: 1,
    transition: { duration: DURATION.chip, ease: EASE_EDITORIAL },
  },
};

/** One-shot settle for large blurred horizon washes (0.55s opacity only). */
export const horizonSettle: Variants = {
  hidden: { opacity: 0 },
  show: {
    opacity: 1,
    transition: { duration: DURATION.horizon, ease: EASE_EDITORIAL },
  },
};

/** Child of a stagger group: fades in while rising 14px (compositor-only). */
export const fadeRise: Variants = {
  hidden: { opacity: 0, y: 14 },
  show: { opacity: 1, y: 0, transition: enterTransition },
};

/** Parent that reveals its `fadeRise` children sequentially (capped <= 50ms default). */
export function staggerChildren(stagger = 0.045, delayChildren = 0): Variants {
  return {
    hidden: {},
    show: { transition: { staggerChildren: stagger, delayChildren } },
  };
}
