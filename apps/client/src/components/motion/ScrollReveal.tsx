import * as React from 'react';
import { useEffect, useRef, useState } from 'react';
import { cn } from '@/lib/utils';

export type ScrollRevealVariant = 'card' | 'hero' | 'terminal' | 'horizon';

const ANIMATION_NAME: Record<ScrollRevealVariant, string> = {
  card: 'cospace-card-reveal',
  hero: 'cospace-hero-fade-up',
  terminal: 'cospace-terminal-row-in',
  horizon: 'cospace-horizon-settle',
};

const ANIMATION_DURATION_MS: Record<ScrollRevealVariant, number> = {
  card: 440,
  hero: 480,
  terminal: 360,
  horizon: 550,
};

function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
    : false;
}

interface ScrollRevealProps extends React.HTMLAttributes<HTMLElement> {
  as?: 'div' | 'section' | 'article' | 'header' | 'footer' | 'aside' | 'li';
  variant?: ScrollRevealVariant;
  delayMs?: number;
  immediate?: boolean;
}

/**
 * Compositor-only scroll/entrance reveal matching Figma's 5 custom styles:
 * - Zero scrollY/scrollTop/rAF polling.
 * - Uses one-shot IntersectionObserver with immediate `unobserve()`.
 * - Promotes `will-change: transform, opacity` strictly during animation and clears on `animationend`.
 * - Falls back to immediate visible state in reduced-motion or non-layout environments.
 */
export function ScrollReveal({
  as = 'div',
  variant = 'card',
  delayMs = 0,
  immediate = false,
  className,
  style,
  children,
  ...props
}: ScrollRevealProps) {
  const ref = useRef<HTMLElement>(null);
  const [revealed, setRevealed] = useState(() => immediate || prefersReducedMotion());
  const [isPendingBelowFold, setIsPendingBelowFold] = useState(false);
  const [animDone, setAnimDone] = useState(() => prefersReducedMotion());

  useEffect(() => {
    if (immediate || prefersReducedMotion()) {
      setRevealed(true);
      return;
    }
    const el = ref.current;
    if (!el || typeof window.IntersectionObserver !== 'function') {
      setRevealed(true);
      return;
    }

    const rect = el.getBoundingClientRect();
    // In real viewports with layout, defer reveal only if strictly below the initial fold.
    const isBelowFold = rect.height > 0 && rect.top > (window.innerHeight || 0);
    if (!isBelowFold) {
      setRevealed(true);
      return;
    }

    setIsPendingBelowFold(true);
    const observer = new window.IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            setIsPendingBelowFold(false);
            setRevealed(true);
            observer.unobserve(entry.target);
          }
        }
      },
      { threshold: 0.1, rootMargin: '0px 0px -16px 0px' },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [immediate]);

  const reduced = prefersReducedMotion();
  const shouldAnimate = revealed && !reduced && !animDone;

  useEffect(() => {
    if (!shouldAnimate) return;
    const el = ref.current;
    if (!el) return;
    const handleEnd = (event: Event) => {
      if (event.target !== el) return;
      setAnimDone(true);
    };
    el.addEventListener('animationend', handleEnd);
    return () => el.removeEventListener('animationend', handleEnd);
  }, [shouldAnimate]);

  const Tag = as as React.ElementType;

  return (
    <Tag
      ref={ref}
      className={cn(isPendingBelowFold && 'opacity-0', className)}
      style={{
        ...style,
        ...(shouldAnimate
          ? {
              animationName: ANIMATION_NAME[variant],
              animationDuration: `${ANIMATION_DURATION_MS[variant]}ms`,
              animationTimingFunction: 'var(--ease-editorial)',
              animationDelay: delayMs ? `${delayMs}ms` : undefined,
              animationFillMode: 'both',
              willChange: variant === 'horizon' ? 'opacity' : 'transform, opacity',
            }
          : undefined),
      }}
      onAnimationEnd={(event: React.AnimationEvent<HTMLElement>) => {
        if (event.target === event.currentTarget) {
          setAnimDone(true);
        }
        props.onAnimationEnd?.(event);
      }}
      {...props}
    >
      {children}
    </Tag>
  );
}

/**
 * Shared IntersectionObserver hook that toggles `data-in-view` so off-screen
 * ambient animations pause (`animation-play-state: paused`) without scroll listeners.
 */
function useInViewportState() {
  const ref = useRef<HTMLSpanElement>(null);
  const [inView, setInView] = useState(true);

  useEffect(() => {
    if (prefersReducedMotion()) return;
    const el = ref.current;
    if (!el || typeof window.IntersectionObserver !== 'function') return;

    const observer = new window.IntersectionObserver(
      (entries) => {
        const entry = entries[entries.length - 1];
        if (!entry) return;
        // Ignore zero-rect synthetic observers that never measure real geometry.
        if (entry.boundingClientRect.width === 0 && entry.boundingClientRect.height === 0) return;
        setInView(entry.isIntersecting);
      },
      { threshold: 0 },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  return { ref, inView };
}

/**
 * Isolated 8x8px live availability indicator dot (Figma `Live Status Pulse Dot`).
 * Pauses automatically when scrolled out of viewport.
 */
export function LivePulseDot({ className }: { className?: string }) {
  const { ref, inView } = useInViewportState();
  return (
    <span
      ref={ref}
      aria-hidden="true"
      data-in-view={inView ? 'true' : 'false'}
      className={cn(
        'cospace-pulse-dot inline-block size-2 shrink-0 rounded-full bg-status-success',
        className,
      )}
    />
  );
}

/**
 * Isolated 6x12px `HOLD` blink cursor for dark terminal receipt & audit cards
 * (Figma `Terminal Blink Cursor`, 1.05s steps(2, start), paused off-screen).
 */
export function TerminalCursor({ className }: { className?: string }) {
  const { ref, inView } = useInViewportState();
  return (
    <span
      ref={ref}
      aria-hidden="true"
      data-in-view={inView ? 'true' : 'false'}
      className={cn(
        'cospace-terminal-cursor inline-block h-3 w-1.5 shrink-0 rounded-[1px] bg-primary',
        className,
      )}
    />
  );
}
